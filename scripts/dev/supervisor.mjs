/**
 * Runs the dev processes with concurrently, but without a shell: each command is a file and
 * an argument list (see exec.mjs), handed to concurrently through its `spawn` hook. Exit
 * tracking is done here, per process, so a failure is reported with the right name, exit
 * code and reason even when a process never managed to start.
 *
 *   const sup = supervise([{ name, file, args, env, options }], {
 *       onOutput(name, stream, chunk), onExit({ name, code, signal, error, killed }),
 *   });
 *   sup.stop('SIGINT');   // ask every process to stop (tree-kill: children of children too)
 *   sup.kill();           // force (SIGKILL); for a second Ctrl+C or a stuck process
 *   await sup.done;       // every process has ended; resolves to their exit records
 *   await sup.settled();  // every kill command (taskkill /T …) has finished
 */
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { createConcurrently, InputHandler, Logger } from 'concurrently';

/** Every process below `pid` (POSIX), from one `ps` listing. */
function descendants(pid) {
    const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' });
    if (r.status !== 0 || !r.stdout) return [];
    const children = new Map();
    for (const line of r.stdout.split('\n')) {
        const [p, pp] = line.trim().split(/\s+/).map(Number);
        if (!p || !pp) continue;
        if (!children.has(pp)) children.set(pp, []);
        children.get(pp).push(p);
    }
    const found = [];
    const queue = [pid];
    while (queue.length) {
        for (const c of children.get(queue.shift()) ?? []) {
            found.push(c);
            queue.push(c);
        }
    }
    return found;
}

/**
 * Stops a process and everything it started, and resolves once that is done.
 *
 * On Windows a venv's python.exe is a launcher that starts the real interpreter, and
 * Werkzeug's reloader starts another pair: four processes deep. `taskkill /T` walks that
 * whole tree; we wait for it to finish, because exiting while it runs would leave the
 * rest of the tree (and the port) behind.
 */
export function killTree(pid, signal = 'SIGTERM', platform = process.platform) {
    if (!pid) return Promise.resolve();
    if (platform === 'win32') {
        const taskkill = join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe');
        return new Promise((resolve) => {
            const p = nodeSpawn(taskkill, ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
            p.on('error', resolve);
            p.on('exit', resolve);
        });
    }
    // Children first is not needed: each process gets the signal directly.
    for (const p of [pid, ...descendants(pid)]) {
        try {
            process.kill(p, signal);
        } catch {
            /* already gone */
        }
    }
    return Promise.resolve();
}

/** A stand-in child process for a spawn that threw synchronously (EINVAL, EACCES…). */
function failedChild(err) {
    const child = new EventEmitter();
    child.pid = undefined;
    setImmediate(() => {
        child.emit('error', err);
        child.emit('close', null, null);
    });
    return child;
}

export function supervise(specs, { cwd, onOutput = () => {}, onExit = () => {}, onNote = () => {}, inputTarget, spawn = nodeSpawn, kill = killTree } = {}) {
    const byCommand = new Map(specs.map((spec) => [`@${spec.name}`, spec]));
    const exits = new Map();
    /** Kill commands still running; exiting before they finish could orphan processes. */
    const kills = new Set();
    const killProcess = (pid, signal) => {
        const p = Promise.resolve(kill(pid, signal)).catch(() => {});
        kills.add(p);
        p.finally(() => kills.delete(p));
    };
    let resolveDone;
    const done = new Promise((r) => (resolveDone = r));

    const spawnCommand = (command, spawnOpts) => {
        const spec = byCommand.get(command);
        try {
            return spawn(spec.file, spec.args, { ...spawnOpts, ...spec.options, windowsHide: true });
        } catch (err) {
            return failedChild(err);
        }
    };

    // concurrently reports its own notes (e.g. "unable to send input") through a logger.
    const logger = new Logger({ prefixFormat: 'none' });
    logger.output.subscribe(({ command, text }) => {
        if (!command && text.trim()) onNote(text.trim());
    });

    const controllers = [];
    if (process.stdin && inputTarget !== null) {
        // Typed input goes to Django by default (pdb / breakpoint() prompts); "css:..." to Tailwind.
        controllers.push(new InputHandler({ logger, defaultInputTarget: inputTarget ?? specs[specs.length - 1].name, inputStream: process.stdin }));
    }

    const { commands, result } = createConcurrently(
        specs.map((spec) => ({ name: spec.name, command: `@${spec.name}`, env: spec.env ?? {}, cwd })),
        { spawn: spawnCommand, kill: killProcess, controllers, cwd },
    );
    // concurrently's own verdict rejects when any exit code is non-zero (killed processes
    // included). Exits are tracked per process below instead, so only keep it from going unhandled.
    result.catch(() => {});

    const record = (command, info) => {
        const name = command.name;
        const prev = exits.get(name);
        if (prev) {
            // 'error' then 'close' for the same failure: keep the first, add what's new.
            if (info.error && !prev.error) prev.error = info.error;
            return;
        }
        const entry = { name, killed: command.killed, ...info };
        exits.set(name, entry);
        onExit(entry);
        if (exits.size === commands.length) resolveDone([...exits.values()]);
    };

    for (const command of commands) {
        command.stdout.subscribe((chunk) => onOutput(command.name, 'stdout', chunk));
        command.stderr.subscribe((chunk) => onOutput(command.name, 'stderr', chunk));
        command.error.subscribe((err) => record(command, { code: null, signal: null, error: err }));
        command.close.subscribe((ev) => {
            const code = typeof ev.exitCode === 'number' ? ev.exitCode : null;
            const signal = typeof ev.exitCode === 'string' && ev.exitCode !== 'null' ? ev.exitCode : null;
            record(command, { code, signal, error: null });
        });
    }

    const alive = () => commands.filter((c) => !exits.has(c.name));
    return {
        commands,
        done,
        alive: () => alive().map((c) => c.name),
        /** Resolves when every kill issued so far has finished (at most `timeoutMs`). */
        settled(timeoutMs = 3000) {
            let timer;
            const cap = new Promise((r) => (timer = setTimeout(r, timeoutMs)));
            return Promise.race([Promise.all([...kills]), cap]).finally(() => clearTimeout(timer));
        },
        stop(signal = 'SIGTERM') {
            for (const c of alive()) {
                try {
                    c.kill(signal);
                } catch {
                    /* already gone */
                }
            }
        },
        kill() {
            for (const c of alive()) {
                try {
                    c.kill('SIGKILL');
                } catch {
                    /* already gone */
                }
            }
        },
    };
}
