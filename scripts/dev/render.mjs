/**
 * Everything the dev dashboard draws: the startup panel, log lines, the live status bar,
 * and the closing summary / failure panels. Pure functions of their inputs, so they are
 * easy to test; printing is done by terminal.mjs.
 */
import {
    CYAN, PURPLE, color, columns, duration, g, gradient, mix, paint, panel, plain, plural, s, sparkline, spread, tint, visibleLength,
} from '../ui.mjs';
import { average } from './stats.mjs';

// ── log line prefix ────────────────────────────────────────────────────────

export const clock = (d = new Date()) => d.toTimeString().slice(0, 8);

/** Source tags: a colored dot and a short name; `[css]` without colors. All are 5 wide. */
const TAG_COLORS = { web: mix(0.15), css: CYAN, dev: mix(0.55) };
const TAG_FALLBACK = { web: 'magenta', css: 'cyan', dev: 'blue' };
export function tag(name) {
    if (!color) return `[${name}]`;
    return tint(`${g.live} ${s('bold', name)}`, TAG_COLORS[name] ?? PURPLE, TAG_FALLBACK[name] ?? 'white');
}
export const PREFIX = 8 + 2 + 5 + 2; // time, gap, tag, gap
export const prefix = (name, time = clock()) => `${s('gray', time)}  ${tag(name)}  `;

/** Width that log lines right-align to (response sizes, dividers). */
export const lineWidth = (stream) => Math.max(64, Math.min(columns(stream) - 1, 118));

// ── requests ───────────────────────────────────────────────────────────────

const METHOD_COLORS = { GET: 'cyan', POST: 'magenta', PUT: 'yellow', PATCH: 'yellow', DELETE: 'red', HEAD: 'gray', OPTIONS: 'gray' };
/** 2xx green, 304 gray, other 3xx blue, 401/403 magenta, 404 red, other 4xx yellow, 5xx white on red. */
export const statusStyle = (code) =>
    code >= 500 ? ['bold', 'whiteBright', 'bgRed']
    : code === 404 ? ['bold', 'black', 'bgRedBright']
    : code === 401 || code === 403 ? ['bold', 'black', 'bgMagenta']
    : code >= 400 ? ['bold', 'black', 'bgYellow']
    : code === 304 ? ['bold', 'black', 'bgGray']
    : code >= 300 ? ['bold', 'black', 'bgBlue']
    : ['bold', 'black', 'bgGreen'];
const pathStyle = (code) => (code >= 500 ? ['bold', 'red'] : code === 404 ? 'red' : code === 401 || code === 403 ? 'magenta' : code >= 400 ? 'yellow' : null);
export const size = (b) => (b == null ? '' : b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} kB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
/** Status pill: colored background, or the plain code without colors. */
const pill = (code) => (color ? s(statusStyle(code), ` ${code} `) : String(code));

export function requestLine(ev, width) {
    const m = s(METHOD_COLORS[ev.method] ?? 'white', ev.method.padEnd(6));
    const p = pathStyle(ev.status) ? s(pathStyle(ev.status), ev.path) : ev.asset ? s('dim', ev.path) : ev.path;
    const flag = ev.status >= 500 ? `  ${s(['bold', 'red'], `${g.fail} server error`)}` : '';
    const left = `${m} ${pill(ev.status)}  ${p}${flag}`;
    return size(ev.bytes) ? spread(left, s('gray', size(ev.bytes)), width - PREFIX) : left;
}

// ── events → lines ─────────────────────────────────────────────────────────

const divider = (text, width) => `${s('gray', g.h.repeat(2))} ${text} ${s('gray', g.h.repeat(Math.max(2, width - PREFIX - visibleLength(text) - 4)))}`;

/** A traceback frame: `File "views.py", line 12, in index` with your own files highlighted. */
function frameLine(ev) {
    const indent = ev.text.match(/^\s*/)[0];
    if (ev.library) return s('dim', ev.text);
    return `${indent}${s('dim', 'File "')}${s(['bold', 'white'], ev.file)}${s('dim', '", line ')}${s('yellow', ev.line)}${ev.func ? `${s('dim', ', in ')}${s('magenta', ev.func)}` : ''}`;
}

/**
 * Turns an event into the text after the prefix, or null to hide it.
 * `ctx`: { width, stats }.
 */
export function renderEvent(ev, { width, stats }) {
    switch (ev.kind) {
        case 'request':
            return requestLine(ev, width);
        case 'trace':
            switch (ev.part) {
                case 'start':
                    return s(['bold', 'red'], ev.text);
                case 'frame':
                    return frameLine(ev);
                case 'code':
                    return ev.library ? s('dim', ev.text) : s('white', ev.text);
                case 'marker':
                    return s(ev.library ? 'dim' : 'red', ev.text);
                case 'chain':
                    return s('red', ev.text);
                default:
                    return ev.type && ev.message !== undefined && ev.text.startsWith(ev.type)
                        ? `${s(['bold', 'red'], `${g.fail} ${ev.type}`)}${ev.message ? s('red', ':') + ' ' + s(['bold', 'white'], ev.message) : ''}`
                        : `${s(['bold', 'red'], `${g.fail} ${ev.text}`)}`;
            }
        case 'log':
            if (ev.level === 'error') return `${s('red', g.fail)} ${s(['bold', 'red'], ev.text)}`;
            if (ev.level === 'warning') return `${s('yellow', g.warn)} ${s('yellow', ev.text)}`;
            return s('dim', ev.text);
        case 'version':
            return null;
        case 'checks':
            if (!ev.ok) return `${s('yellow', g.warn)} ${s('yellow', ev.text)}`;
            return stats.django.starts ? null : `${s('green', g.ok)} System checks passed`;
        case 'ready':
            if (!ev.first) return `${s('green', g.ok)} Reloaded${ev.took != null ? ' ' + s('dim', `in ${duration(ev.took)}`) : ''}`;
            return `${s('green', g.ok)} Django${stats.django.version ? ' ' + stats.django.version : ''} serving at ${s('cyan', ev.url)}`;
        case 'reload': {
            const file = ev.file.split(/[\\/]/).pop();
            return divider(`${tint(`${g.restart} ${file}`, PURPLE, 'magenta')} ${s('dim', 'changed, reloading')}`, width);
        }
        case 'pin':
            return stats.django.starts > 1 ? null : s('dim', `Debugger PIN ${ev.pin}`);
        case 'css-version':
            return s('dim', `tailwindcss ${ev.version} ${g.dot} watching for changes`);
        case 'css-built':
            return `${s('green', g.ok)} ${ev.first ? 'CSS built' : 'CSS rebuilt'} ${s('dim', `in ${ev.took}`)}${ev.first ? '' : s('gray', `  ${g.dot} #${stats.css.builds - 1}`)}`;
        case 'css-error':
            return `${s('red', g.fail)} ${s(['bold', 'red'], ev.text)}`;
        case 'css-detail':
            return s('red', ev.text);
        case 'text':
            // Tools add their own colors; with colors off (NO_COLOR, piped) strip them.
            return color ? ev.text : plain(ev.text);
        default:
            return null;
    }
}

// ── messages from the launcher itself ──────────────────────────────────────

export const note = {
    ok: (text, detail = '') => `${s('green', g.ok)} ${text}${detail ? ' ' + s('dim', detail) : ''}`,
    info: (text) => `${s('cyan', g.info)} ${text}`,
    warn: (text) => `${s('yellow', g.warn)} ${s('yellow', text)}`,
    error: (text) => `${s('red', g.fail)} ${s(['bold', 'red'], text)}`,
};

export function readyLine({ stats, url, cssFailed }) {
    const took = duration(stats.startupMs());
    const parts = [`${s(['bold', 'green'], `${g.ok} Ready`)} ${s('dim', `in ${took}`)}`];
    if (cssFailed) parts.push(s('yellow', `${g.warn} CSS has errors`));
    return `${parts.join('  ')}  ${s('dim', g.arrow)}  ${s(['bold', 'cyan'], url)}`;
}

// ── startup panel ──────────────────────────────────────────────────────────

/**
 * info: { name, url, lan[], everywhere, port, admin, python: { version, label }, django: { version, extensions },
 *         tailwind: { version }, css: { input, output }, node, hostHint }
 */
export function banner(info, stream) {
    const W = Math.min(lineWidth(stream), 86);
    const key = (icon, label, tone = 'cyan') => `${s(tone, icon)}  ${s('bold', label)}`;
    const dim = (t) => s('dim', t);
    const sep = dim(` ${g.dot} `);
    const rows = [null, [key(g.arrow, 'Local'), s(['bold', 'cyan'], info.url)]];
    for (const u of info.lan.slice(0, 3)) rows.push([key(g.arrow, 'Network'), s('cyan', u)]);
    if (info.lan.length > 3) rows.push(['', dim(`+${info.lan.length - 3} more`)]);
    if (!info.everywhere) rows.push([key(g.arrow, 'Network'), dim(`use ${s('white', `npm run dev -- 0.0.0.0:${info.port}`)} to expose`)]);
    else if (!info.lan.length) rows.push([key(g.arrow, 'Network'), dim('no network interfaces found')]);
    rows.push([key(g.arrow, 'Admin'), s('cyan', info.url + info.admin)]);
    rows.push(null);
    rows.push([key(g.bullet, 'Python', 'magenta'), `${info.python.version}${sep}${dim(info.python.label)}`]);
    rows.push([key(g.bullet, 'Django', 'magenta'), `${info.django.version || '?'}${sep}${dim('runserver_plus')}${sep}${dim('auto-reload')}`]);
    rows.push([key(g.bullet, 'Tailwind', 'magenta'), `${info.tailwind.version ? `v${info.tailwind.version.replace(/^v/, '')}` : '?'}${sep}${dim(`${info.css.input} ${g.arrow} ${info.css.output}`)}`]);
    rows.push(null);
    return panel(rows, {
        title: `${gradient(`${g.logo} ${info.name}`)}`,
        right: s('dim', 'Developer Studio'),
        footer: `${s('dim', 'press')} ${s('bold', 'Ctrl+C')} ${s('dim', 'to stop')}`,
        footerRight: s('dim', `node ${process.versions.node}`),
        width: W - 4,
        maxWidth: W,
        labelWidth: 13,
    });
}

// ── live status bar ────────────────────────────────────────────────────────

const STATE = {
    starting: () => [s('yellow', g.idle), s('yellow', 'starting')],
    running: () => [s('green', g.live), s('green', 'running')],
    reloading: () => [tint(g.restart, PURPLE, 'magenta'), tint('reloading', PURPLE, 'magenta')],
    built: () => [s('green', g.live), s('green', 'built')],
    error: () => [s('red', g.fail), s('red', 'error')],
    stopped: () => [s('gray', g.stop), s('gray', 'stopped')],
};
const state = (name, label, extra = '') => {
    const [icon, text] = (STATE[label] ?? STATE.starting)();
    return `${icon} ${s('bold', name)} ${text}${extra ? ' ' + s('dim', extra) : ''}`;
};

/** Status-class counters: "2xx 38  3xx 2  4xx 1"; only classes that happened. */
function classes(r) {
    const tone = { 2: 'green', 3: 'blue', 4: 'yellow', 5: 'red' };
    return [2, 3, 4, 5]
        .filter((c) => r.classes[c])
        .map((c) => `${s(tone[c], `${c}xx`)} ${r.classes[c]}`)
        .join('  ');
}
function methods(r, limit = 3) {
    return Object.entries(r.methods)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([m, n]) => `${s(METHOD_COLORS[m] ?? 'white', m)} ${n}`)
        .join('  ');
}

/**
 * One line, at most `cols - 1` wide, with the most important parts first:
 *   ◆ dev │ ● Django running │ ● CSS built 84ms │ ↕ 42 ▁▂▅▇ │ 2xx 38 4xx 2 │ GET 30 POST 12 │ ✖ 1 ▲ 3 │ ↻ 2 │ up 3m 12s
 * Lower-priority parts are dropped on narrow terminals.
 */
export function statusBar(stats, cols, now = Date.now()) {
    const r = stats.requests;
    const parts = [
        { p: 0, text: gradient(`${g.logo} dev`) },
        { p: 1, text: state('Django', stats.django.state) },
        { p: 1, text: state('CSS', stats.css.state, stats.css.state === 'built' && stats.css.lastMs != null ? duration(stats.css.lastMs) : '') },
        { p: 2, text: `${s('cyan', g.traffic)} ${s('bold', String(r.total))}${r.total ? ' ' + paint(sparkline(stats.activity(now))) : ''}` },
        { p: 4, text: classes(r) },
        { p: 6, text: methods(r) },
        { p: 3, text: `${stats.errors ? s('red', `${g.fail} ${stats.errors}`) : s('dim', `${g.fail} 0`)} ${stats.warnings ? s('yellow', `${g.warn} ${stats.warnings}`) : s('dim', `${g.warn} 0`)}` },
        { p: 5, text: stats.django.reloads || stats.css.builds > 1 ? `${tint(g.restart, PURPLE, 'magenta')} ${stats.django.reloads}  ${s('cyan', g.spark)} ${Math.max(0, stats.css.builds - 1)}` : '' },
        { p: 2, text: s('dim', `up ${duration(stats.uptime())}`) },
    ].filter((x) => x.text);
    const sep = s('gray', ` ${g.v} `);
    const max = Math.max(10, cols - 1);
    let shown = parts;
    const fits = (list) => visibleLength(' ' + list.map((x) => x.text).join(sep)) <= max;
    for (let p = 6; p > 0 && !fits(shown); p--) shown = shown.filter((x) => x.p < p);
    const line = ' ' + shown.map((x) => x.text).join(sep);
    return visibleLength(line) <= max ? line : ' ' + plain(line).slice(1, max);
}

// ── closing panels ─────────────────────────────────────────────────────────

/** The session summary shown when the dev server stops. */
export function summary(stats, { title, tone = 'gradient', stream, extra = [] } = {}) {
    const r = stats.requests;
    const dim = (t) => s('dim', t);
    const sep = dim(`  ${g.dot}  `);
    const label = (t) => s('bold', t);
    const rows = [...extra];
    if (extra.length) rows.push(null);
    rows.push([label('Startup'), stats.startupMs() != null ? `ready in ${duration(stats.startupMs())}` : dim('never became ready')]);
    rows.push([
        label('Requests'),
        r.total ? [s('bold', plural(r.total, 'request')), methods(r, 5), r.peakPerMin > 1 ? dim(`peak ${r.peakPerMin}/min`) : ''].filter(Boolean).join(sep) : dim('none'),
    ]);
    if (r.total) rows.push([label('Status'), classes(r)]);
    const d = stats.django;
    rows.push([label('Django'), d.reloads ? `${plural(d.reloads, 'reload')}${d.reloadMs.length ? sep + dim(`avg ${duration(average(d.reloadMs))}`) : ''}` : dim('no reloads')]);
    const c = stats.css;
    rows.push([
        label('CSS'),
        c.builds
            ? `${plural(1, 'build')}${c.builds > 1 ? sep + plural(c.builds - 1, 'rebuild') : ''}${sep}${dim(`avg ${duration(c.totalMs / c.builds)}`)}${c.errors ? sep + s('red', plural(c.errors, 'error')) : ''}`
            : c.errors ? s('red', plural(c.errors, 'error')) : dim('not built'),
    ]);
    rows.push([
        label('Issues'),
        `${stats.errors ? s('red', plural(stats.errors, 'error')) : dim('0 errors')}${sep}${stats.warnings ? s('yellow', plural(stats.warnings, 'warning')) : dim('0 warnings')}`,
    ]);
    const W = Math.min(lineWidth(stream), 86);
    return panel(rows, { title, right: dim(`ran ${duration(stats.uptime())}`), tone, width: W - 4, maxWidth: W, labelWidth: 11 });
}

/** A red panel explaining why something failed and what to do about it. */
export function failure({ title, right = '', lines = [], hints = [] }, stream) {
    const W = Math.min(lineWidth(stream), 86);
    const rows = [...lines];
    if (hints.length) {
        if (lines.length) rows.push(null);
        for (const h of hints) rows.push([s('yellow', g.arrow), h]);
    }
    return panel(rows, { title: s(['bold', 'red'], `${g.fail} ${title}`), right: right ? s('dim', right) : '', tone: 'red', width: W - 4, maxWidth: W, labelWidth: visibleLength(g.arrow) + 1 });
}

/** `npm run dev --help`. */
export function usage() {
    const c = (t) => s('cyan', t);
    const d = (t) => s('dim', t);
    return [
        '',
        `  ${gradient(`${g.logo} npm run dev`)}  ${d('Django + Tailwind, side by side')}`,
        '',
        `  ${s('bold', 'Usage')}`,
        `    ${c('npm run dev')}                    ${d('serve on 127.0.0.1:8000')}`,
        `    ${c('npm run dev -- 9000')}            ${d('another port')}`,
        `    ${c('npm run dev -- 0.0.0.0:9000')}    ${d('reachable from your network')}`,
        `    ${c('npm run dev -- [::1]:8000')}      ${d('IPv6')}`,
        '',
        `  ${s('bold', 'Environment')}`,
        `    ${c('DJANGO_ADDR')}=0.0.0.0:8000       ${d('default address')}`,
        `    ${c('PYTHON')}=python3                 ${d('Python to use (default: the active or project venv)')}`,
        `    ${c('NO_COLOR')}=1  ${c('FORCE_COLOR')}=1      ${d('colors off / on')}`,
        `    ${c('UI_ASCII')}=1                     ${d('ASCII symbols for limited consoles')}`,
        `    ${c('UI_ANIMATE')}=0                   ${d('no live status bar')}`,
        '',
    ];
}
