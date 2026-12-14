/**
 * Classifies output lines from Django (runserver_plus / runserver) and the Tailwind CLI
 * into events. No styling here: render.mjs turns events into colored lines, stats.mjs
 * counts them. Each parser is stateful (tracebacks span many lines).
 *
 * Event kinds:
 *   request    { method, path, status, bytes, asset }
 *   trace      { part: 'start' | 'frame' | 'code' | 'marker' | 'chain' | 'exception', … }
 *   log        { level: 'info' | 'warning' | 'error', text }
 *   version    { version }                  Django's version banner (hidden)
 *   checks     { ok, text }                 system checks
 *   ready      { url }                      Django is serving
 *   reload     { file }                     a change triggered a reload
 *   pin        { pin }                      Werkzeug debugger PIN
 *   css-version{ version }   css-built { took, ms }   css-error { text }
 *   text       { text }                     anything else, passed through
 * `null` means "hide this line".
 */
import { plain } from '../ui.mjs';

/** Request log line from Werkzeug (runserver_plus) or Django's runserver. */
export const REQUEST = /^(?:\S+ - - )?\[[^\]]+\] "([A-Z]+) (\S+) [^"]*" (\d{3}) (\S+)/;
/** A line from Python's logging with a timestamp: "2026-12-14 01:25:05,271 WARNING Not Found: /x". */
export const PYLOG = /^\d{4}-\d\d-\d\d [\d:,.]+ (DEBUG|INFO|WARNING|ERROR|CRITICAL) (.*)$/;
/** Frames from installed packages and the standard library (dimmed in tracebacks). */
export const LIBRARY = /[\\/](site-packages|dist-packages|lib[\\/]python[\d.]*|Python\d*[\\/]Lib)[\\/]|^<frozen |^<string>/;

/** Startup chatter that the dashboard and the Ready line already cover. */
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
    /^\* Restarting with/,
    /^Not Found: /, // the request line already shows the 404
];

const ASSET = /^\/(static|media)\/|^\/favicon\.ico|^\/__reload__\//;
const READY = /(?:Development server is running at|Starting development server at|Starting ASGI\/\w+ version \S+ development server at) (\S+)/;
const RELOAD = /^\* Detected change in '([^']+)'|^(\S+) (?:changed|previous version), reloading/;

export function createWebParser() {
    const trace = { on: false, quiet: false };
    /** The last log message and whether it had a timestamp, to drop the twin line Django
     *  and the project's logging both print for the same event. */
    let twin = { text: '', stamped: false };

    return function parse(raw) {
        const text = plain(raw).trimEnd();
        const t = text.trim();
        if (!t) return null;

        // Tracebacks print in full: every frame, then the error itself.
        if (/^Traceback \(most recent call last\)/.test(t)) {
            trace.on = true;
            trace.quiet = false;
            twin = { text: '', stamped: false };
            return { kind: 'trace', part: 'start', text: t };
        }
        if (trace.on) {
            if (/^\s/.test(text) || /^[~^]+$/.test(t)) {
                const frame = t.match(/^File "([^"]+)", line (\d+)(?:, in (.+))?$/);
                if (frame) {
                    trace.quiet = LIBRARY.test(frame[1]);
                    return { kind: 'trace', part: 'frame', file: frame[1], line: Number(frame[2]), func: frame[3] ?? '', library: trace.quiet, text };
                }
                if (/^[~^]+$/.test(t)) return { kind: 'trace', part: 'marker', library: trace.quiet, text };
                return { kind: 'trace', part: 'code', library: trace.quiet, text };
            }
            if (/^(During handling of the above exception|The above exception was the direct cause)/.test(t)) {
                return { kind: 'trace', part: 'chain', text: t };
            }
            trace.on = false;
            const exc = t.match(/^([A-Za-z_][\w.]*)(?::\s?(.*))?$/) ?? t.match(/^([A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt)):\s?(.*)$/);
            return { kind: 'trace', part: 'exception', type: exc ? exc[1] : '', message: exc ? (exc[2] ?? '') : t, text: t };
        }

        const req = t.match(REQUEST);
        if (req) {
            const [, method, path, code, bytes] = req;
            twin = { text: '', stamped: false }; // a new request: its log lines are not twins of earlier ones
            return { kind: 'request', method, path, status: Number(code), bytes: /^\d+$/.test(bytes) ? Number(bytes) : null, asset: ASSET.test(path) };
        }

        const log = t.match(PYLOG);
        if (log) {
            const [, level, message] = log;
            if (twin.text === message && !twin.stamped) return null; // already shown without the timestamp
            twin = { text: message, stamped: true };
            if (/^Not Found: /.test(message)) return null;
            if (level === 'ERROR' || level === 'CRITICAL') return { kind: 'log', level: 'error', text: message };
            if (level === 'WARNING') return { kind: 'log', level: 'warning', text: message };
            return { kind: 'log', level: 'info', text: message };
        }
        if (twin.text === t && twin.stamped) return null; // already shown with the timestamp
        twin = { text: t, stamped: false };

        if (NOISE.some((re) => re.test(t))) return null;

        const version = t.match(/^Django version ([\d.]+\w*)/);
        if (version) return { kind: 'version', version: version[1] };
        if (/^System check identified no issues/.test(t)) return { kind: 'checks', ok: true, text: t };
        if (/^System check identified/.test(t)) return { kind: 'checks', ok: false, text: t };
        const running = t.match(READY);
        if (running) return { kind: 'ready', url: running[1] };
        const changed = t.match(RELOAD);
        if (changed) return { kind: 'reload', file: changed[1] ?? changed[2] };
        const pin = t.match(/^\* Debugger PIN: (\S+)/);
        if (pin) return { kind: 'pin', pin: pin[1] };

        if (/^(Forbidden|Bad Request|Unauthorized|Method Not Allowed|Gone|Conflict)\b/.test(t)) return { kind: 'log', level: 'warning', text: t };
        if (/^(Internal Server Error|Service Unavailable|Bad Gateway|Gateway Timeout|Not Implemented|Error on request)\b/.test(t)) {
            return { kind: 'log', level: 'error', text: t.replace(/:$/, '') };
        }
        if (/^\w*(Error|Exception)\b|^error\b|^CommandError\b/i.test(t)) return { kind: 'log', level: 'error', text: t };
        if (/^warning\b|\bWARNING\b|^\S+Warning:/.test(t)) return { kind: 'log', level: 'warning', text: t };
        return { kind: 'text', text: String(raw).replace(/\r/g, '').trimEnd() };
    };
}

export function createCssParser() {
    let failing = false;
    return function parse(raw) {
        // Tailwind v4 frames errors in a box: "Error:", "┌", "│ Error: …", "└". Keep the message only.
        const text = plain(raw).trimEnd().replace(/^\s*[│|] ?/, '');
        const t = text.trim();
        if (!t || /^[┌└├─╭╰]+$/.test(t)) return null;
        if (/^Error:$/.test(t)) {
            failing = true;
            return null;
        }
        const done = t.match(/^Done in ([\d.]+)\s*(ns|µs|μs|us|ms|s)(?![a-z])/);
        if (done) {
            failing = false;
            const ms = Number(done[1]) * { ns: 1e-6, µs: 1e-3, μs: 1e-3, us: 1e-3, ms: 1, s: 1000 }[done[2]];
            return { kind: 'css-built', took: `${done[1]}${done[2]}`, ms };
        }
        const version = t.match(/^\S*\s*tailwindcss (v[\d.]+\S*)/);
        if (version) return { kind: 'css-version', version: version[1] };
        if (/^(Error|\[Error|SyntaxError|TypeError|CssSyntaxError)\b|^error\b|\bError:/i.test(t)) {
            failing = true;
            return { kind: 'css-error', text: t };
        }
        // Lines right after an error (file positions, code frames) belong to it.
        if (failing && /^\s|^[│|>]|^at /.test(text)) return { kind: 'css-detail', text };
        if (/^warn(ing)?\b/i.test(t)) return { kind: 'log', level: 'warning', text: t };
        return { kind: 'text', text: String(raw).replace(/\r/g, '').trimEnd() };
    };
}
