/**
 * Checks done before anything is started, so a missing tool is reported as a clear
 * sentence with a fix instead of a cryptic error from a child process.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, Socket } from 'node:net';
import { dirname, join } from 'node:path';
import { resolveExecutable, spawnSpec, splitCommand } from './exec.mjs';

// ── Python ─────────────────────────────────────────────────────────────────

/** Prints the Python version and which of the packages the dev server needs are installed. */
export const PYTHON_PROBE = [
    'import sys, json',
    'info = {"python": "%d.%d.%d" % sys.version_info[:3], "executable": sys.executable, "prefix": sys.prefix, "base": getattr(sys, "base_prefix", sys.prefix)}',
    'for name in ("django", "django_extensions", "werkzeug"):',
    '    try:',
    '        m = __import__(name)',
    '        v = m.get_version() if hasattr(m, "get_version") else getattr(m, "__version__", "")',
    '        if not v:',
    '            from importlib.metadata import version',
    '            v = version({"django_extensions": "django-extensions"}.get(name, name))',
    '        info[name] = str(v)',
    '    except Exception:',
    '        info[name] = None',
    'print("DEVPROBE" + json.dumps(info))',
].join('\n');

/**
 * Which Python to try, in order:
 *   1. $PYTHON (may include arguments: "py -3")
 *   2. the project's virtualenv (from ui.venvPython())
 *   3. python / py -3 / python3 on Windows, python3 / python elsewhere
 * Returns a list of { argv, source, label }.
 */
export function pythonCandidates({ env = process.env, platform = process.platform, venv = null } = {}) {
    if (env.PYTHON) {
        const value = env.PYTHON.trim().replace(/^"(.*)"$/, '$1');
        // An unquoted path with spaces ("C:\Program Files\Python312\python.exe") is one word.
        const argv = existsSync(value) ? [value] : splitCommand(env.PYTHON);
        return [{ argv, source: 'PYTHON', label: env.PYTHON }];
    }
    if (venv) return [{ argv: [venv.path], source: 'venv', label: venv.dir, active: Boolean(venv.active) }];
    const names = platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']];
    return names.map((argv) => ({ argv, source: 'system', label: argv.join(' ') }));
}

/**
 * Runs the probe with one candidate. Returns
 *   { ok: true, file, args, info }                     Python ran
 *   { ok: false, reason: 'not-found' | 'failed', detail }
 */
export function probePython(candidate, { cwd, env = process.env, platform = process.platform, timeout = 20_000 } = {}) {
    const [cmd, ...pre] = candidate.argv;
    const file = resolveExecutable(cmd, { env, platform });
    if (!file) return { ok: false, reason: 'not-found', detail: `${cmd} was not found` };
    let spec;
    try {
        spec = spawnSpec(file, [...pre, '-c', PYTHON_PROBE], { env, platform });
    } catch (err) {
        return { ok: false, reason: 'failed', detail: err.message };
    }
    const r = spawnSync(spec.file, spec.args, { ...spec.options, cwd, env, encoding: 'utf8', timeout, windowsHide: true });
    if (r.error?.code === 'ENOENT') return { ok: false, reason: 'not-found', detail: `${cmd} was not found` };
    if (r.error) return { ok: false, reason: 'failed', detail: r.error.code === 'ETIMEDOUT' ? `${cmd} did not answer within ${timeout / 1000}s` : r.error.message };
    const line = (r.stdout || '').split(/\r?\n/).find((l) => l.startsWith('DEVPROBE'));
    if (r.status === 0 && line) {
        try {
            return { ok: true, file, pre, info: JSON.parse(line.slice('DEVPROBE'.length)) };
        } catch {
            /* fall through */
        }
    }
    // 9009: cmd.exe "is not recognized", and the Microsoft Store python.exe stub.
    const stubbed = r.status === 9009 || /Microsoft Store|was not found; run without arguments/i.test(`${r.stdout}${r.stderr}`);
    const tail = `${r.stderr || ''}${r.stdout || ''}`.trim().split(/\r?\n/).slice(-3).join(' ');
    return { ok: false, reason: stubbed ? 'not-found' : 'failed', detail: tail || `${cmd} exited with code ${r.status}` };
}

/** Tries each candidate until one runs. Returns the probe result plus the candidate used. */
export function findPython(options) {
    const candidates = pythonCandidates(options);
    let last = null;
    for (const candidate of candidates) {
        const result = probePython(candidate, options);
        if (result.ok) return { ...result, candidate };
        last = { ...result, candidate };
        // An explicit choice (PYTHON or the venv) is never silently swapped for another Python.
        if (candidate.source !== 'system') break;
    }
    return { ...last, tried: candidates.map((c) => c.label) };
}

// ── Tailwind ───────────────────────────────────────────────────────────────

const readJson = (file) => {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
        return null;
    }
};

/**
 * Locates the Tailwind CLI's JavaScript entry point inside node_modules, so it can be run
 * with this same Node (no .cmd shim, no shell, no PATH lookup). Returns { bin, version } or null.
 */
export function findTailwind(root) {
    const pkgFile = join(root, 'node_modules', '@tailwindcss', 'cli', 'package.json');
    const pkg = readJson(pkgFile);
    if (!pkg) return null;
    const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.tailwindcss;
    if (!rel) return null;
    const bin = join(dirname(pkgFile), rel);
    if (!existsSync(bin)) return null;
    const core = readJson(join(root, 'node_modules', 'tailwindcss', 'package.json'));
    return { bin, version: core?.version || pkg.version };
}

// ── Port ───────────────────────────────────────────────────────────────────

/**
 * Tries to listen on host:port for a moment. Resolves
 *   { ok: true }  or  { ok: false, code: 'EADDRINUSE' | 'EACCES' | 'EADDRNOTAVAIL' | 'ENOTFOUND' | … }
 * A check that can't decide (timeout) counts as ok; Django will report the real problem.
 */
export function checkPort(host, port, timeoutMs = 2000) {
    return new Promise((resolve) => {
        const server = createServer();
        const done = (result) => {
            clearTimeout(timer);
            server.removeAllListeners();
            server.on('error', () => {});
            try {
                server.close();
            } catch {
                /* not listening */
            }
            resolve(result);
        };
        const timer = setTimeout(() => done({ ok: true, unknown: true }), timeoutMs);
        server.once('error', (err) => done({ ok: false, code: err.code, message: err.message }));
        server.once('listening', () => done({ ok: true }));
        try {
            server.listen({ host, port, exclusive: true });
        } catch (err) {
            done({ ok: false, code: err.code, message: err.message });
        }
    });
}

/** The first free port after `port`, or null. */
export async function nextFreePort(host, port, tries = 20) {
    for (let p = port + 1; p <= Math.min(65535, port + tries); p++) {
        if ((await checkPort(host, p, 1000)).ok) return p;
    }
    return null;
}

/** Resolves true if something accepts a TCP connection on host:port. */
export function canConnect(host, port, timeoutMs = 800) {
    return new Promise((resolve) => {
        const socket = new Socket();
        const done = (ok) => {
            socket.destroy();
            resolve(ok);
        };
        socket.setTimeout(timeoutMs, () => done(false));
        socket.once('connect', () => done(true));
        socket.once('error', () => done(false));
        socket.connect(port, host);
    });
}
