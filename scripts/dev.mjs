#!/usr/bin/env node
/**
 * `npm run dev` — runs the Tailwind watcher and the Django dev server side by side
 * with a startup banner, badge-style timestamped log lines, colored request logs,
 * a "ready" line once both are up and a short note when they stop.
 *
 * Usage:
 *   npm run dev                    # serves on 127.0.0.1:8000
 *   npm run dev -- 0.0.0.0:9000    # custom address (or set DJANGO_ADDR)
 *
 * Uses the project's venv/.venv Python automatically; override with PYTHON=...
 * NO_COLOR=1 turns colors off, UI_ASCII=1 uses plain ASCII symbols.
 */
import concurrently, { Logger } from 'concurrently';
import { networkInterfaces } from 'node:os';
import { delimiter } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ROOT, adminPath, badge, box, color, g, gradient, plain, s, secs, siteName, venvPython } from './ui.mjs';

const addr = process.argv[2] || process.env.DJANGO_ADDR || '127.0.0.1:8000';
const venv = venvPython();
const python = process.env.PYTHON || (venv ? `"${venv.path}"` : 'python');
const started = Date.now();

// ── banner ─────────────────────────────────────────────────────────────────

const [host, port = '8000'] = addr.includes(':') ? [addr.slice(0, addr.lastIndexOf(':')), addr.slice(addr.lastIndexOf(':') + 1)] : ['127.0.0.1', addr];
const everywhere = host === '0.0.0.0' || host === '' || host === '[::]';
const url = `http://${everywhere ? 'localhost' : host}:${port}/`;
const lan = everywhere
    ? Object.values(networkInterfaces())
          .flat()
          .filter((i) => i && i.family === 'IPv4' && !i.internal)
          .map((i) => `http://${i.address}:${port}/`)
    : [];

console.log();
box(
    [
        [s('dim', 'Local'), s(['bold', 'cyan'], url)],
        ...lan.slice(0, 3).map((u) => [s('dim', 'Network'), s('cyan', u)]),
        ...(!everywhere ? [[s('dim', 'Network'), s('gray', `use ${s('white', 'npm run dev -- 0.0.0.0:' + port)} to expose`)]] : []),
        [s('dim', 'Admin'), s('cyan', url + adminPath())],
        null,
        [s('dim', 'CSS'), `static_src/input.css ${s('dim', g.arrow)} static/css/tailwind.css`],
        [s('dim', 'Python'), process.env.PYTHON ? process.env.PYTHON : venv ? (venv.active ? `${venv.dir} ${s('dim', '(active)')}` : `${venv.dir}/`) : s('yellow', 'system, no venv found (run npm run setup)')],
        null,
        `${s('dim', 'Press')} ${s(['bold', 'white'], 'Ctrl+C')} ${s('dim', 'to stop both processes')}`,
    ],
    { title: `${gradient(`${g.logo} ${siteName()}`)} ${s('dim', 'dev server')}`, labelWidth: 9 },
);
console.log();

// ── log lines ──────────────────────────────────────────────────────────────

const now = () => new Date().toTimeString().slice(0, 8);
const LABELS = [badge('css', 'bgCyan'), badge('web', 'bgGreen')];
const SYSTEM = color ? s(['bgGray', 'white', 'bold'], ' DEV ') : '[dev]';
const sep = s('gray', g.v);
const print = (label, text) => console.log(`${s('gray', now())}  ${label} ${sep} ${text}`);

const ready = { css: false, web: false, shown: false };
let readyTimer = null;
/** Prints the "Ready" line once both processes are up and their startup output has settled. */
function checkReady() {
    if (ready.shown || !ready.css || !ready.web) return;
    clearTimeout(readyTimer);
    readyTimer = setTimeout(() => {
        ready.shown = true;
        print(SYSTEM, `${s(['bold', 'green'], `${g.ok} Ready`)} ${s('dim', `in ${secs(Date.now() - started)}`)}  ${s('dim', g.arrow)}  ${s(['bold', 'cyan'], url)}`);
    }, 300);
}

const METHOD_COLORS = { GET: 'cyan', POST: 'magenta', PUT: 'yellow', PATCH: 'yellow', DELETE: 'red', HEAD: 'gray', OPTIONS: 'gray' };
/** Each kind of status gets its own color: 2xx green, 304 gray, other 3xx blue, 401/403 magenta,
 *  404 red, other 4xx yellow, 5xx white on red. Errors also color the path. */
const statusStyle = (code) =>
    code >= 500 ? ['bold', 'white', 'bgRed']
    : code === 404 ? ['bold', 'red']
    : code === 401 || code === 403 ? ['bold', 'magenta']
    : code >= 400 ? ['bold', 'yellow']
    : code === 304 ? ['bold', 'gray']
    : code >= 300 ? ['bold', 'blue']
    : ['bold', 'green'];
const pathStyle = (code) => (code >= 500 ? ['bold', 'red'] : code === 404 ? 'red' : code === 401 || code === 403 ? 'magenta' : code >= 400 ? 'yellow' : null);
const size = (b) => (!/^\d+$/.test(b) ? '' : b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} kB`);

/** Request log line from Werkzeug (runserver_plus) or Django's runserver. */
const REQUEST = /^(?:\S+ - - )?\[[^\]]+\] "(\w+) (\S+) [^"]*" (\d{3}) (\S+)/;
/** A line from Python's logging with a timestamp: "2026-12-14 01:25:05,271 WARNING Not Found: /x". */
const PYLOG = /^\d{4}-\d\d-\d\d [\d:,.]+ (DEBUG|INFO|WARNING|ERROR|CRITICAL) (.*)$/;
/** Startup chatter that the banner and the Ready line already cover. */
const NOISE = [
    /^WARNING: This is a development server/,
    /^Press CTRL\+C to quit/,
    /^\* Running on /,
    /^\* Serving Flask app/,
    /^Using the Werkzeug debugger/,
    /^Quit the server with/,
    /^\* Debugger is active/,
    /^Watching for file changes/,
    /^Performing system checks/,
    /^Not Found: /, // the request line already shows the 404
];

let cssBuilds = 0;
let djangoVersion = '';
let starts = 0;
let reloadAt = 0;
let lastMessage = '';
/** Inside a Python traceback: library frames are dimmed, your own files stay bright. */
const trace = { on: false, quiet: false, last: '' };
const LIBRARY = /[\\/](site-packages|dist-packages|lib[\\/]python[\d.]*|Python\d*[\\/]Lib)[\\/]|^<frozen /;

/** Restyles well-known lines, hides startup noise; anything else passes through unchanged. */
function format(name, raw) {
    const text = plain(raw).trimEnd();
    const t = text.trim();
    if (!t) return null;

    // Tracebacks always print in full: every frame, then the error itself in bold red.
    if (name === 'web' && /^Traceback \(most recent call last\)/.test(t)) {
        trace.on = true;
        trace.quiet = false;
        lastMessage = '';
        return s(['bold', 'red'], t);
    }
    if (name === 'web' && trace.on) {
        if (/^\s/.test(text) || /^\^+$/.test(t)) {
            const frame = t.match(/^File "([^"]+)"/);
            if (frame) trace.quiet = LIBRARY.test(frame[1]);
            return trace.quiet ? s('dim', text) : frame ? s('white', text) : text;
        }
        if (/^(During handling of the above exception|The above exception was the direct cause)/.test(t)) return s('red', t);
        trace.on = false;
        trace.last = t; // repeated in the closing note if Django stops
        return `${s(['bold', 'red'], t)}`;
    }
    if (name === 'web') trace.last = ''; // only an error from just before a stop is repeated

    const req = t.match(REQUEST);
    if (req) {
        const [, method, path, code, bytes] = req;
        const quiet = /^\/(static|media)\/|^\/favicon\.ico/.test(path);
        const m = s(METHOD_COLORS[method] ?? 'white', method.padEnd(6));
        const n = Number(code);
        lastMessage = ''; // a new request: its log lines are never repeats of the last one's
        const st = s(statusStyle(n), n >= 500 && color ? ` ${code} ` : code);
        const p = pathStyle(n) ? s(pathStyle(n), path) : quiet ? s('dim', path) : path;
        // A 5xx badge has a space on each side, so it takes the gaps around it to keep paths lined up.
        const [before, after] = n >= 500 && color ? ['', ' '] : [' ', '  '];
        return `${m}${before}${st}${after}${p}${size(bytes) ? '  ' + s('gray', size(bytes)) : ''}`;
    }

    if (name === 'css') {
        const done = t.match(/^Done in (.+)$/);
        if (done) {
            ready.css = true;
            cssBuilds += 1;
            return `${s('green', g.ok)} ${cssBuilds === 1 ? 'CSS built' : 'CSS rebuilt'} ${s('dim', `in ${done[1]}`)}`;
        }
        const version = t.match(/^\S*\s*(tailwindcss v[\d.]+\S*)/);
        if (version) return s('dim', `${version[1]} ${g.dot} watching for changes`);
    }

    if (name === 'web') {
        if (NOISE.some((re) => re.test(t))) return null;
        const log = t.match(PYLOG);
        if (log) {
            const [, level, message] = log;
            // Django and the project's logging can both print the same line; show it once.
            if (message === lastMessage) return null;
            if (level === 'ERROR' || level === 'CRITICAL') {
                lastMessage = message;
                return `${s('red', g.fail)} ${s(['bold', 'red'], message)}`;
            }
            if (/^Not Found: /.test(message)) return null;
            lastMessage = message;
            if (level === 'WARNING') return `${s('yellow', g.warn)} ${s('yellow', message)}`;
            return s('dim', message);
        }
        lastMessage = t;
        const version = t.match(/^Django version ([\d.]+\w*)/);
        if (version) {
            djangoVersion = version[1];
            return null;
        }
        if (/^System check identified no issues/.test(t)) return starts ? null : `${s('green', g.ok)} System checks passed`;
        if (/^System check identified/.test(t)) return `${s('yellow', g.warn)} ${s('yellow', t)}`;
        const running = t.match(/(?:Development server is running at|Starting development server at) (\S+)/);
        if (running) {
            ready.web = true;
            starts += 1;
            if (starts > 1) return `${s('green', g.ok)} Reloaded ${s('dim', reloadAt ? `in ${secs(Date.now() - reloadAt)}` : '')}`.trimEnd();
            return `${s('green', g.ok)} Django${djangoVersion ? ' ' + djangoVersion : ''} running at ${s('cyan', running[1])}`;
        }
        const changed = t.match(/^\* Detected change in '([^']+)'/) || t.match(/^(\S+) changed, reloading/);
        if (changed) {
            reloadAt = Date.now();
            return `${s('magenta', g.restart)} ${s('magenta', changed[1].split(/[\\/]/).pop())} ${s('dim', 'changed, reloading')}`;
        }
        if (/^\* Restarting with/.test(t)) return null;
        const pin = t.match(/^\* Debugger PIN: (\S+)/);
        if (pin) return starts > 1 ? null : s('dim', `Debugger PIN ${pin[1]}`);
    }

    if (/^(Forbidden|Bad Request|Unauthorized|Method Not Allowed)\b/.test(t)) return `${s('yellow', g.warn)} ${s('yellow', t)}`;
    if (/^(Internal Server Error|Service Unavailable|Bad Gateway|Gateway Timeout|Not Implemented)\b/.test(t)) return `${s('red', g.fail)} ${s(['bold', 'red'], t)}`;
    if (/^Traceback \(most recent call last\)|^\w*(Error|Exception)\b|^error\b/i.test(t)) return s('red', text);
    if (/^warning\b|\bWARNING\b/.test(t)) return s('yellow', text);
    return raw.replace(/\r/g, '').trimEnd();
}

let stopping = false;

/** Lines from concurrently itself ("… exited with code 1", "Sending SIGTERM …"). */
function event(text) {
    const exit = plain(text).match(/exited with code (\S+)/);
    if (!exit) return null;
    const code = exit[1];
    // A clean stop (Ctrl+C, or killed because the other process ended) is summed up at the end.
    if (stopping || code === '0' || code === 'SIGINT' || code === 'SIGTERM') {
        stopping = true;
        return null;
    }
    stopping = true;
    return `${s(['bold', 'red'], `${g.fail} exited with code ${code}`)}`;
}

// ── processes ──────────────────────────────────────────────────────────────

// Put node_modules/.bin on PATH so `tailwindcss` resolves even when run as `node scripts/dev.mjs`
// (npm does this itself). Windows spells the key "Path", so reuse whatever key exists.
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const binDir = fileURLToPath(new URL('node_modules/.bin', ROOT));
const env = {
    PYTHONUNBUFFERED: '1',
    [pathKey]: `${binDir}${delimiter}${process.env[pathKey] ?? ''}`,
    // Colors on: ask the tools for color even though their output is piped to us.
    // Colors off: drop the FORCE_COLOR that concurrently would otherwise add (undefined removes it).
    FORCE_COLOR: color ? '1' : undefined,
};

// concurrently runs and stops the processes; this logger hands us their raw output so
// every line can be restyled before it is printed.
const logger = new Logger({ prefixFormat: 'none' });
const partial = new Map();
logger.output.subscribe(({ command, text }) => {
    if (!command) return; // concurrently's own notes ("Sending SIGTERM to other processes")
    const name = command.name;
    const label = name === 'css' ? LABELS[0] : LABELS[1];
    if (/exited with code/.test(text) && !partial.get(name)) {
        const out = event(text);
        return out && print(label, out);
    }
    const buffered = (partial.get(name) ?? '') + text;
    const lines = buffered.split('\n');
    partial.set(name, lines.pop());
    for (const l of lines) {
        // Python on Windows ends lines with \r\n: drop that \r first. A \r inside a line means
        // the line was redrawn (progress output), so keep only its last version.
        const out = format(name, l.replace(/\r+$/, '').split('\r').pop());
        if (out !== null) print(label, out);
    }
    checkReady();
});

const { result } = concurrently(
    [
        { name: 'css', command: 'tailwindcss -i ./static_src/input.css -o ./static/css/tailwind.css --watch', env },
        { name: 'web', command: `${python} manage.py runserver_plus ${addr}`, env },
    ],
    {
        logger,
        outputStream: new Writable({ write: (_chunk, _enc, done) => done() }),
        killOthersOn: ['failure', 'success'],
        handleInput: true,
    },
);

const uptime = () => secs(Date.now() - started);
result.then(
    () => {
        console.log(`\n  ${s('gray', g.stop)} ${s('bold', 'Dev server stopped')} ${s('dim', `${g.dot} ran for ${uptime()}`)}\n`);
        process.exit(0);
    },
    (events) => {
        const failed = (Array.isArray(events) ? events : []).find((e) => e.exitCode !== 0 && !e.killed);
        const who = failed?.command?.name === 'web' ? 'Django' : failed?.command?.name === 'css' ? 'Tailwind' : 'A process';
        console.log(`\n  ${s(['bold', 'red'], `${g.fail} ${who} stopped with an error`)} ${s('dim', `${g.dot} the other process was stopped too`)}`);
        if (failed?.command?.name === 'web' && trace.last) {
            console.log(`  ${s('yellow', g.arrow)} ${s('red', trace.last)}`);
            console.log(`  ${s('yellow', g.arrow)} ${s('dim', 'The full traceback is above. Fix it, then run')} ${s('cyan', 'npm run dev')} ${s('dim', 'again')}`);
        } else if (failed?.command?.name === 'web') {
            console.log(`  ${s('yellow', g.arrow)} ${s('dim', 'Check the lines above. Port busy? Try')} ${s('cyan', 'npm run dev -- 127.0.0.1:8001')}`);
        }
        console.log();
        process.exit(1);
    },
);
