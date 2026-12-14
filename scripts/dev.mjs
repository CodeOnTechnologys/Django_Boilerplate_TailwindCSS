#!/usr/bin/env node
/**
 * `npm run dev` — runs the Tailwind watcher and the Django dev server side by side,
 * behind a compact "Developer Studio" dashboard.
 *
 *   - preflight: finds Python (PYTHON, the active/project venv, or the system one), checks
 *     Django, django-extensions and the Tailwind CLI are installed, and that the port is free
 *   - a startup panel with the local, network and admin URLs and the tool versions
 *   - one line per event with a time and a source tag; requests with a colored status pill,
 *     tracebacks highlighted, a divider on each reload, duplicate lines collapsed
 *   - on a terminal, a live status bar: server states, request counters and activity,
 *     errors, warnings, reloads, CSS rebuilds and uptime
 *   - a session summary when it stops; a clear explanation when something fails
 *
 * Usage:
 *   npm run dev                    # serves on 127.0.0.1:8000
 *   npm run dev -- 0.0.0.0:9000    # custom address (or set DJANGO_ADDR); [::1]:8000 for IPv6
 *   npm run dev -- --help
 *
 * Uses the project's venv/.venv Python automatically; override with PYTHON=...
 * NO_COLOR=1 turns colors off, UI_ASCII=1 uses plain ASCII symbols, UI_ANIMATE=0 turns the
 * status bar off (it is always off in CI and when output is piped).
 *
 * The modules in scripts/dev/ do the work: address (arguments), preflight (tool checks),
 * exec (shell-free spawning), supervisor (processes), lines (output buffering), parser
 * (log classification), stats (counters), render (drawing) and terminal (output + status bar).
 */
import { existsSync } from 'node:fs';
import { basename, delimiter, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, adminPath, animate, color, g, plain, s, siteName, venvPython } from './ui.mjs';
import { lanUrls, localUrl, parseArgs, probeHost } from './dev/address.mjs';
import { spawnSpec } from './dev/exec.mjs';
import { LineBuffer } from './dev/lines.mjs';
import { createCssParser, createWebParser } from './dev/parser.mjs';
import { canConnect, checkPort, findPython, findTailwind, nextFreePort } from './dev/preflight.mjs';
import { banner, failure, lineWidth, note, prefix, readyLine, renderEvent, statusBar, summary, usage } from './dev/render.mjs';
import { createStats } from './dev/stats.mjs';
import { supervise } from './dev/supervisor.mjs';
import { Terminal, keyOf } from './dev/terminal.mjs';

const cwd = fileURLToPath(ROOT);
const out = process.stdout;
const CSS = { input: 'static_src/input.css', output: 'static/css/tailwind.css' };
const NAMES = { web: 'Django', css: 'Tailwind CSS' };
/** How long Django may take to report it is serving before we look for ourselves. */
const SLOW_START_MS = 20_000;
/** How long processes get to stop before they are killed. */
const STOP_TIMEOUT_MS = 5000;

// stdout closed early (`npm run dev | head`): stop quietly instead of crashing.
out.on('error', (err) => {
    if (err.code !== 'EPIPE') return;
    try {
        shutdown({ kind: 'signal', signal: 'SIGTERM', quiet: true });
    } catch {
        process.exit(0); // nothing has been started yet
    }
});

const print = (lines) => {
    for (const l of lines) console.log(l);
};

/** Prints a failure panel and exits; used before any process has started. */
function fail(title, lines, hints, code = 1) {
    print(['', ...failure({ title, lines, hints }, out), '']);
    process.exit(code);
}

// ── arguments ──────────────────────────────────────────────────────────────

const args = parseArgs(process.argv.slice(2));
if (args.help) {
    print(usage());
    process.exit(0);
}
if (args.error) {
    fail('Invalid address', [args.error, args.source === 'DJANGO_ADDR' ? s('dim', `from DJANGO_ADDR=${args.value}`) : ''].filter(Boolean), [
        `Examples: ${s('cyan', 'npm run dev -- 8001')}, ${s('cyan', 'npm run dev -- 0.0.0.0:9000')}, ${s('cyan', 'npm run dev -- [::1]:8000')}`,
        `${s('cyan', 'npm run dev -- --help')} for all options`,
    ], 2);
}
const address = args.address;
const url = localUrl(address);

// ── preflight ──────────────────────────────────────────────────────────────

const venv = venvPython();
const python = findPython({ cwd, venv });
if (!python.ok) {
    const c = python.candidate;
    const where =
        c?.source === 'PYTHON' ? `PYTHON=${c.label}` : c?.source === 'venv' ? `the virtualenv in ${c.label}` : `any of: ${python.tried.join(', ')}`;
    fail(
        python.reason === 'not-found' ? 'Python was not found' : 'Python could not be started',
        [`Tried ${where}`, s('dim', python.detail)],
        [
            c?.source === 'PYTHON' ? `Check the PYTHON variable, or unset it to use the project's venv` : `Run ${s('cyan', 'npm run setup')} to create the virtualenv and install everything`,
            `Or point to a Python 3.10+: ${s('cyan', process.platform === 'win32' ? 'set PYTHON=C:\\path\\to\\python.exe' : 'PYTHON=/usr/bin/python3 npm run dev')}`,
        ],
    );
}
const py = python.info;
/** "venv/", "../myenv (active)", "PYTHON=py -3" or "system python, no venv found". */
function pythonLabel({ source, label, active }) {
    if (source === 'PYTHON') return `PYTHON=${label}`;
    if (source !== 'venv') return `system ${label}, no venv found (run npm run setup)`;
    // An activated venv outside the project has an absolute path: show it relative when short.
    const rel = isAbsolute(label) ? relative(cwd, label) : label;
    const shown = rel.length <= 36 ? rel : basename(label);
    return `${shown.replace(/\\/g, '/')}${active ? ' (active)' : ''}`;
}
const pyLabel = pythonLabel(python.candidate);
const missing = ['django', 'django_extensions', 'werkzeug'].filter((m) => !py[m]);
if (missing.length) {
    const names = { django: 'Django', django_extensions: 'django-extensions', werkzeug: 'Werkzeug' };
    fail(`${missing.map((m) => names[m]).join(', ')} ${missing.length === 1 ? 'is' : 'are'} not installed`, [
        `Python ${py.python} ${s('dim', `(${pyLabel})`)} can't import ${missing.join(', ')}`,
        s('dim', 'runserver_plus needs Django, django-extensions and Werkzeug'),
    ], [
        python.candidate.source === 'system' ? `Run ${s('cyan', 'npm run setup')} to create a virtualenv with everything installed` : `Install the requirements: ${s('cyan', `"${python.file}" -m pip install -r requirements.txt`)}`,
    ]);
}

const tailwind = findTailwind(cwd);
if (!tailwind) {
    fail('Tailwind CSS is not installed', [`node_modules/@tailwindcss/cli was not found`], [`Run ${s('cyan', 'npm install')} (or ${s('cyan', 'npm run setup')})`]);
}
if (!existsSync(join(cwd, CSS.input))) {
    fail('The Tailwind input file is missing', [`${CSS.input} does not exist`], [`Restore it from git: ${s('cyan', `git checkout -- ${CSS.input}`)}`]);
}

const port = await checkPort(address.host, address.port);
if (!port.ok) {
    const free = port.code === 'EADDRINUSE' ? await nextFreePort(address.host, address.port) : null;
    const target = (p) => (address.host === '127.0.0.1' ? String(p) : `${address.ipv6 ? `[${address.host}]` : address.host}:${p}`);
    const reasons = {
        EADDRINUSE: `Port ${address.port} is already in use (another dev server?)`,
        EACCES: `No permission to listen on port ${address.port}${address.port < 1024 ? ' (ports below 1024 need admin rights)' : ''}`,
        EADDRNOTAVAIL: `${address.host} is not an address of this computer`,
        ENOTFOUND: `The host name ${address.host} could not be resolved`,
    };
    fail(`Can't listen on ${address.arg}`, [reasons[port.code] ?? port.message ?? port.code], [
        free ? `Use a free port: ${s('cyan', `npm run dev -- ${target(free)}`)}` : `Try another port: ${s('cyan', `npm run dev -- ${target(address.port + 1)}`)}`,
        ...(port.code === 'EADDRNOTAVAIL' || port.code === 'ENOTFOUND' ? [`Use ${s('cyan', '127.0.0.1')} or ${s('cyan', '0.0.0.0')} as the host`] : []),
    ]);
}

// ── dashboard ──────────────────────────────────────────────────────────────

const stats = createStats();
stats.django.version = py.django;
stats.css.version = `v${tailwind.version}`;
const live = animate && out.isTTY;
const term = new Terminal({ stream: out, live, status: (cols) => statusBar(stats, cols) });

term.block([
    '',
    ...banner(
        {
            name: siteName(),
            url,
            lan: lanUrls(address),
            everywhere: address.everywhere,
            port: address.port,
            admin: adminPath(),
            python: { version: py.python, label: pyLabel },
            django: { version: py.django },
            tailwind: { version: tailwind.version },
            css: CSS,
        },
        out,
    ),
    '',
]);

const W = () => lineWidth(out);
const log = (source, text, opts) => term.line(prefix(source), text, opts);
const dev = (text) => log('dev', text);

// ── processes ──────────────────────────────────────────────────────────────

// Put node_modules/.bin on PATH (npm does this for its scripts) for anything Django shells out to.
// Windows spells the key "Path", so reuse whatever key exists.
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const env = {
    PYTHONUNBUFFERED: '1',
    // Python on Windows writes cp1252 to pipes; UTF-8 keeps non-ASCII log lines intact.
    PYTHONIOENCODING: process.env.PYTHONIOENCODING || 'utf-8',
    [pathKey]: `${join(cwd, 'node_modules', '.bin')}${delimiter}${process.env[pathKey] ?? ''}`,
    // Colors on: ask the tools for color even though their output is piped to us.
    // Colors off: drop the FORCE_COLOR concurrently would otherwise add (undefined removes it).
    FORCE_COLOR: color ? '1' : undefined,
};

const specs = [
    {
        name: 'css',
        file: process.execPath,
        args: [tailwind.bin, '-i', `./${CSS.input}`, '-o', `./${CSS.output}`, '--watch'],
        env,
    },
    {
        name: 'web',
        file: python.file,
        args: [...python.pre, 'manage.py', 'runserver_plus', address.arg],
        env,
    },
];
// .cmd/.bat Pythons (pyenv-win shims) can only run through cmd.exe; exec.mjs quotes them.
for (const spec of specs) Object.assign(spec, spawnSpec(spec.file, spec.args));

const parsers = { web: createWebParser(), css: createCssParser() };
/** The last lines of each process, for the failure explanation. */
const tails = { web: [], css: [] };
/** The last exception line of a Django traceback, repeated if Django stops. */
let lastException = '';

function onLine(source, raw, { cont, open }) {
    const shownRaw = color ? raw : plain(raw);
    if (cont) return term.continueLine(shownRaw.replace(/\r/g, ''), open);
    const text = plain(raw).trim();
    if (text) {
        tails[source].push(text);
        if (tails[source].length > 20) tails[source].shift();
    }
    if (open) return term.prompt(prefix(source), shownRaw);

    const ev = stats.apply(source, parsers[source](raw));
    if (!ev) return;
    if (ev.kind === 'trace' && ev.part === 'exception') lastException = ev.text;
    if (ev.kind === 'request') lastException = '';
    const shown = renderEvent(ev, { width: W(), stats });
    if (shown !== null) {
        // Requests collapse only on a live terminal (the count is shown in place); logs keep every request.
        const collapse = ev.kind === 'trace' ? null : ev.kind === 'request' ? (live ? keyOf(source, shown) : null) : keyOf(source, shown);
        log(source, shown, { key: collapse });
    }
    if (ev.kind === 'ready') {
        webReady = true;
        checkReady();
    }
    if (ev.kind === 'css-built' || ev.kind === 'css-error') checkReady();
}

const buffers = {};
const bufferFor = (name, stream) =>
    (buffers[`${name}:${stream}`] ??= new LineBuffer((text, info) => onLine(name, text, info)));

let webReady = false;
let readyShown = false;
/** Why we are stopping (set once); see shutdown(). */
let stopping = null;
const timers = new Set();
const later = (fn, ms) => {
    const t = setTimeout(() => {
        timers.delete(t);
        fn();
    }, ms);
    timers.add(t);
    return t;
};
const clearTimers = () => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
};

let readyTimer = null;
/** Prints the "Ready" line once Django serves and the first CSS build is done (or failed). */
function checkReady() {
    if (readyShown || stopping || !webReady) return;
    if (stats.css.builds === 0 && stats.css.state !== 'error') return;
    if (readyTimer) clearTimeout(readyTimer);
    const readyAt = Date.now(); // the short wait below only lets startup output settle
    readyTimer = later(() => {
        if (readyShown || stopping) return;
        readyShown = true;
        stats.readyAt = readyAt;
        dev(readyLine({ stats, url, cssFailed: stats.css.state === 'error' }));
    }, 250);
}

// If Django never says it is serving, check the port ourselves before warning.
later(async () => {
    if (webReady || stopping) return;
    if (await canConnect(probeHost(address), address.port)) {
        dev(note.info(`Django accepts connections on ${address.arg} ${s('dim', "(it didn't print its usual ready message)")}`));
        webReady = true;
        stats.django.state = 'running';
        checkReady();
    } else if (!stopping) {
        dev(note.warn(`Django hasn't started listening after ${SLOW_START_MS / 1000}s; still waiting${g.ellipsis}`));
    }
}, SLOW_START_MS);

const sup = supervise(specs, {
    cwd,
    inputTarget: 'web',
    onOutput: (name, stream, chunk) => bufferFor(name, stream).push(chunk),
    onNote: (text) => dev(s('dim', text)),
    onExit: (exit) => {
        for (const key of Object.keys(buffers)) if (key.startsWith(`${exit.name}:`)) buffers[key].flush();
        if (exit.name === 'web') stats.django.state = 'stopped';
        else stats.css.state = stats.css.state === 'error' ? 'error' : 'stopped';
        if (!stopping) shutdown({ kind: 'exit', exit });
    },
});
term.start();

// ── stopping ───────────────────────────────────────────────────────────────

let forceTimer = null;

/**
 * Stops everything once. `reason`:
 *   { kind: 'signal', signal }   Ctrl+C, SIGTERM, terminal closed
 *   { kind: 'exit', exit }       a process ended by itself (crash or clean exit)
 */
function shutdown(reason) {
    if (stopping) return;
    stopping = reason;
    clearTimers();
    sup.stop(reason.kind === 'signal' ? reason.signal : 'SIGTERM');
    forceTimer = setTimeout(() => {
        sup.kill();
        finish(true);
    }, STOP_TIMEOUT_MS);
    sup.done.then(() => finish(false));
}

let finished = false;
/** Exits once every kill command (taskkill /T on Windows) has finished, so nothing is orphaned. */
const exitAfterKills = async (code) => {
    await sup.settled();
    process.exit(code);
};

function finish(forced) {
    if (finished) return;
    finished = true;
    clearTimeout(forceTimer);
    clearTimers();
    for (const b of Object.values(buffers)) b.flush();
    for (const b of Object.values(buffers)) b.dispose();
    term.stop();
    if (stopping.quiet) return exitAfterKills(0);

    const exit = stopping.kind === 'exit' ? stopping.exit : null;
    const crashed = exit && (exit.error || (exit.code !== 0 && exit.code !== null) || (exit.signal && !['SIGINT', 'SIGTERM'].includes(exit.signal)));
    const lines = [''];
    if (crashed) {
        lines.push(...failure(explain(exit), out), '');
    }
    const other = exit ? Object.keys(NAMES).find((n) => n !== exit.name) : null;
    const extra = [];
    if (exit && !crashed) extra.push(`${s('yellow', g.warn)} ${NAMES[exit.name]} exited on its own ${s('dim', `(code ${exit.code ?? exit.signal})`)}${other ? s('dim', `, so ${NAMES[other]} was stopped too`) : ''}`);
    if (forced) extra.push(`${s('yellow', g.warn)} ${s('yellow', `A process didn't stop within ${STOP_TIMEOUT_MS / 1000}s and was killed`)}`);
    lines.push(
        ...summary(stats, {
            title: crashed ? s(['bold', 'red'], `${g.stop} Dev server stopped`) : `${s('gray', g.stop)} ${s('bold', 'Dev server stopped')}`,
            tone: crashed ? 'red' : 'gradient',
            stream: out,
            extra,
        }),
        '',
    );
    print(lines);
    return exitAfterKills(crashed ? 1 : 0);
}

/** Works out why a process failed and what to do about it, from its exit and last output lines. */
function explain(exit) {
    const name = NAMES[exit.name];
    const other = exit.name === 'web' ? NAMES.css : NAMES.web;
    const tail = tails[exit.name].join('\n');
    const code = exit.error ? exit.error.code : exit.code ?? exit.signal;
    const lines = [];
    const hints = [];
    if (exit.error) {
        lines.push(`${name} could not be started: ${exit.error.message}`);
        hints.push(exit.name === 'web' ? `Check your Python: ${s('cyan', python.file)}` : `Reinstall packages: ${s('cyan', 'npm install')}`);
    } else if (exit.code === 9009 || exit.code === 127) {
        lines.push(`${name}'s program was not found ${s('dim', `(exit code ${exit.code})`)}`);
        hints.push(`Run ${s('cyan', 'npm run setup')}`);
    } else if (exit.name === 'web') {
        const busy = /already in use|Address already in use|Only one usage of each socket address/i.test(tail);
        const unknownCommand = /Unknown command: 'runserver_plus'/.test(tail);
        const module = tail.match(/No module named '([^']+)'/);
        if (lastException) lines.push(s('red', lastException));
        if (busy) {
            lines.push(`Port ${address.port} is already in use`);
            hints.push(`Try another port: ${s('cyan', `npm run dev -- ${address.port + 1}`)}`);
        } else if (unknownCommand) {
            lines.push(`runserver_plus is not available`);
            hints.push(`Make sure ${s('cyan', "'django_extensions'")} is in INSTALLED_APPS and installed: ${s('cyan', 'pip install -r requirements.txt')}`);
        } else if (module) {
            hints.push(`If ${s('cyan', module[1])} is a package, install it: ${s('cyan', 'pip install -r requirements.txt')}`);
            hints.push('If it is your own module, check the import or settings named in the traceback above');
        } else if (lastException) {
            hints.push(`The full traceback is above. Fix it, then run ${s('cyan', 'npm run dev')} again`);
        } else {
            const last = tails.web.at(-1);
            if (last) lines.push(s('dim', last));
            hints.push(`Check the lines above${stats.django.starts ? '' : ' (Django stopped before it started serving)'}`);
        }
    } else {
        const last = [...tails.css].reverse().find((l) => /error|cannot|not found/i.test(l)) ?? tails.css.at(-1);
        if (last) lines.push(s('red', last.replace(/^[│|]\s*/, ''))); // Tailwind boxes its errors
        hints.push(/Cannot find module|MODULE_NOT_FOUND/.test(tail) ? `Reinstall packages: ${s('cyan', 'npm install')}` : `Check ${s('cyan', CSS.input)} and the lines above`);
    }
    hints.push(s('dim', `${other} was stopped too`));
    return { title: `${name} stopped with an error`, right: code != null ? `exit ${code}` : '', lines, hints };
}

let interrupts = 0;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    try {
        process.on(signal, () => {
            if (signal === 'SIGINT' && ++interrupts > 1) {
                // Second Ctrl+C: don't wait any longer.
                sup.kill();
                term.stop();
                console.log(`\n  ${s('yellow', g.warn)} ${s('yellow', 'Forced stop')}\n`);
                sup.settled(2000).then(() => process.exit(130));
                return;
            }
            shutdown({ kind: 'signal', signal });
        });
    } catch {
        /* signal not supported on this platform */
    }
}
// Lets tests (and tools) stop the server the same way Ctrl+C does, on every OS.
if (process.send) {
    process.on('message', (m) => m?.type === 'dev:stop' && shutdown({ kind: 'signal', signal: 'SIGINT' }));
    process.channel?.unref?.();
}
process.on('exit', () => {
    clearTimers();
    term.stop();
});
process.on('uncaughtException', (err) => {
    term.stop();
    console.error(`\n  ${s('red', g.fail)} ${s(['bold', 'red'], 'The dev launcher crashed:')} ${err?.stack ?? err}\n`);
    try {
        sup.kill();
    } catch {
        /* nothing running */
    }
    process.exit(1);
});

