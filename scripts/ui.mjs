// Shared terminal styling for the npm scripts (no dependencies beyond Node itself).
//
// Environment switches (all optional):
//   NO_COLOR=1      no colors (https://no-color.org)
//   FORCE_COLOR=1   colors even when output is piped
//   UI_ASCII=1      plain ASCII symbols, for consoles that can't draw ✔ ╭ ⠋
//   UI_UNICODE=1    Unicode symbols even on the Linux text console
//   UI_ANIMATE=0    no live redraws (spinners, the dev status bar) even on a terminal
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { styleText } from 'node:util';

export const ROOT = new URL('../', import.meta.url);
const env = process.env;
const out = process.stdout;

/** True for CI=1 / CI=true, false for an unset, empty, "0" or "false" CI variable. */
const isCI = Boolean(env.CI) && !/^(0|false)$/i.test(env.CI);

export const color = Boolean(out.isTTY || env.FORCE_COLOR) && !env.NO_COLOR && env.FORCE_COLOR !== '0';
/** Live redraws (spinners, cursor moves) only on a real terminal, never in CI logs or pipes. */
export const animate = Boolean(out.isTTY) && !isCI && env.TERM !== 'dumb' && env.UI_ANIMATE !== '0';
export const s = (fmt, text) => (color ? styleText(fmt, String(text), { validateStream: false }) : String(text));
export const plain = (t) => String(t).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
export const visibleLength = (t) => [...plain(t)].length;

// ── symbols ────────────────────────────────────────────────────────────────
//
// Unicode symbols are the default everywhere, Windows included: Windows Terminal, VS Code,
// PowerShell and cmd on Windows 10/11, macOS and Linux desktops all draw them.
// Only the Linux text console (TERM=linux) and dumb terminals get plain ASCII.
// If a console shows boxes or question marks instead of ✔ ╭ ⠋, set UI_ASCII=1.

function detectUnicode() {
    if (env.UI_ASCII) return false;
    if (env.UI_UNICODE) return true;
    return env.TERM !== 'linux' && env.TERM !== 'dumb';
}
export const unicode = detectUnicode();

const UNICODE = {
    logo: '◆', step: '◆', ok: '✔', fail: '✖', warn: '▲', info: '●', skip: '○', pending: '…', ask: '?', answered: '◇',
    pointer: '❯', radioOn: '●', radioOff: '○', arrow: '→', dot: '·', prompt: '$', restart: '↻', stop: '■', ellipsis: '…',
    barOn: '━', barOff: '─', h: '─', v: '│', tl: '╭', tr: '╮', bl: '╰', br: '╯', railTop: '┌', railEnd: '└',
    spinner: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
    // dev dashboard
    idle: '◌', live: '●', traffic: '↕', spark: '✦', sub: '↳', times: '×', bullet: '◇',
    blocks: ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'],
};
const ASCII = {
    logo: '*', step: '>', ok: '+', fail: 'x', warn: '!', info: '*', skip: 'o', pending: '.', ask: '?', answered: '*',
    pointer: '>', radioOn: '(*)', radioOff: '( )', arrow: '->', dot: '-', prompt: '$', restart: '~', stop: '#', ellipsis: '~',
    barOn: '#', barOff: '-', h: '-', v: '|', tl: '+', tr: '+', bl: '+', br: '+', railTop: '+', railEnd: '+',
    spinner: ['|', '/', '-', '\\'],
    idle: 'o', live: '*', traffic: '#', spark: '*', sub: '`-', times: 'x', bullet: '-',
    blocks: ['_', '.', '.', ':', ':', '=', '#', '#'],
};
/** The symbol set in use: Unicode, or the ASCII fallback. */
export const g = unicode ? UNICODE : ASCII;

/** Usable width for boxes and right-aligned columns. */
export const width = (min = 56, max = 78) => Math.max(min, Math.min((out.columns || 80) - 2, max));

// ── color helpers ──────────────────────────────────────────────────────────

const depth = !color
    ? 1
    : env.FORCE_COLOR === '3' || /truecolor|24bit/i.test(env.COLORTERM ?? '') || env.WT_SESSION
      ? 24
      : Math.max(out.getColorDepth?.() ?? 4, env.FORCE_COLOR === '2' || /256/.test(env.TERM ?? '') ? 8 : 4);

/** Nearest xterm-256 color for an RGB triple. */
function to256(rgb) {
    const [r, gr, b] = rgb.map((c) => (c < 48 ? 0 : c < 115 ? 1 : Math.min(5, Math.floor((c - 35) / 40))));
    return 16 + 36 * r + 6 * gr + b;
}
const fg = (rgb) => (depth >= 24 ? `\x1b[38;2;${rgb.join(';')}m` : `\x1b[38;5;${to256(rgb)}m`);

export const PURPLE = [192, 132, 252];
export const CYAN = [34, 211, 238];

/** Colors text with a left-to-right gradient (purple → cyan); bold magenta on 16-color terminals. */
export function gradient(text, from = PURPLE, to = CYAN) {
    if (!color) return text;
    if (depth < 8) return styleText(['bold', 'magenta'], text, { validateStream: false });
    return `\x1b[1m${paint(text, from, to)}\x1b[22m`;
}

/** The color `t` (0…1) of the way from `from` to `to`. */
export const mix = (t, from = PURPLE, to = CYAN) => from.map((f, k) => Math.round(f + (to[k] - f) * Math.min(1, Math.max(0, t))));

/**
 * Paints each character of `text` with the gradient color for its column, where the text
 * starts at column `start` of a `span`-column line. Lets borders and the title they surround
 * share one continuous gradient. Not bold. Magenta / cyan halves on 16-color terminals.
 */
export function paint(text, from = PURPLE, to = CYAN, start = 0, span = 0) {
    if (!color) return text;
    const chars = [...text];
    const n = Math.max((span || chars.length) - 1, 1);
    if (depth < 8) {
        return chars.map((c, i) => styleText((start + i) / n < 0.5 ? 'magenta' : 'cyan', c, { validateStream: false })).join('');
    }
    return chars.map((c, i) => (c === ' ' ? c : fg(mix((start + i) / n, from, to)) + c)).join('') + '\x1b[39m';
}

/** Colors text with one RGB color (nearest named color on 16-color terminals). */
export function tint(text, rgb, fallback = 'white') {
    if (!color) return String(text);
    if (depth < 8) return styleText(fallback, String(text), { validateStream: false });
    return `${fg(rgb)}${text}\x1b[39m`;
}

/** Current terminal width (80 when unknown, e.g. piped). */
export const columns = (stream = out) => stream.columns || 80;

/** A tiny bar chart, one block per value: ▁▂▅▇. Values are scaled to the largest one. */
export function sparkline(values) {
    const top = Math.max(...values, 0);
    return values.map((v) => (v <= 0 ? g.blocks[0] : g.blocks[Math.min(7, Math.max(1, Math.ceil((v / top) * 7)))])).join('');
}

/** Durations for the dev dashboard: 84ms, 1.4s, 3m 12s, 1h 04m. */
export function duration(ms) {
    if (ms == null || !Number.isFinite(ms)) return '';
    if (ms < 1000) return `${Math.round(ms)}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}s`;
    return `${Math.floor(ms / 3_600_000)}h ${String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0')}m`;
}

/** "1 request" / "3 requests". */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A small colored label like ` WEB `; plain `[web]` without colors. */
export function badge(text, bg = 'bgCyan') {
    return color ? styleText([bg, 'black', 'bold'], ` ${text.toUpperCase()} `, { validateStream: false }) : `[${text.toLowerCase()}]`;
}

/** A thin progress bar: `━━━━━━──────`. */
export function bar(done, total, size = 12) {
    const filled = Math.round((done / total) * size);
    return gradient(g.barOn.repeat(filled)) + s('gray', g.barOff.repeat(size - filled));
}

/** Pads `left` so `right` ends at column `cols`. */
export const spread = (left, right, cols) =>
    right ? left + ' '.repeat(Math.max(2, cols - visibleLength(left) - visibleLength(right))) + right : left;

/** Cuts text (colors removed) to `max` visible characters, ending in an ellipsis. */
export const clip = (text, max) => {
    const chars = [...plain(text)];
    return chars.length <= max ? chars.join('') : chars.slice(0, Math.max(0, max - 1)).join('') + g.ellipsis;
};

/**
 * Word-wraps text that may contain colors to lines of at most `max` visible characters.
 * Each continuation line replays the color codes seen so far, so styles carry over.
 */
export function wrap(text, max) {
    const lines = [];
    let cur = '';
    let len = 0;
    let codes = '';
    const push = () => {
        lines.push(cur + (color && cur.includes('\x1b[') ? '\x1b[0m' : ''));
        cur = codes;
        len = 0;
    };
    for (let word of String(text).split(' ')) {
        let wl = visibleLength(word);
        if (len && len + 1 + wl > max) push();
        // A single word longer than a line (a long path) is cut into pieces.
        while (wl > max && !word.includes('\x1b[')) {
            cur += (len ? ' ' : '') + [...word].slice(0, max - len - (len ? 1 : 0)).join('');
            word = [...word].slice(max - len - (len ? 1 : 0)).join('');
            wl = visibleLength(word);
            push();
        }
        cur += (len ? ' ' : '') + word;
        len += (len ? 1 : 0) + wl;
        codes += (word.match(/\x1b\[[0-9;]*m/g) ?? []).join('');
    }
    lines.push(cur);
    return lines;
}

export const secs = (ms) =>
    ms < 50 ? '' : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;

// ── boxes ──────────────────────────────────────────────────────────────────

/**
 * Prints a rounded box.
 *   rows   strings, [label, value] pairs, or null for a blank line
 *   title  optional text set into the top border
 *   tone   border color: 'gray' (default), 'green', 'red', 'yellow', 'cyan'
 */
export function box(rows, { title = '', tone = 'gray', labelWidth = 8, minWidth = 0, indent = 2 } = {}) {
    const lines = rows.map((r) => {
        if (!r) return '';
        if (!Array.isArray(r)) return r;
        if (r.length === 1) return r[0];
        return `${r[0]}${' '.repeat(Math.max(1, labelWidth - visibleLength(r[0])))}${r[1]}`;
    });
    const inner = Math.max(minWidth, visibleLength(title) + 6, ...lines.map((l) => visibleLength(l) + 4));
    const pad = ' '.repeat(indent);
    const edge = (t) => s(tone, t);
    const top = title
        ? edge(`${g.tl}${g.h} `) + title + edge(` ${g.h.repeat(Math.max(1, inner - visibleLength(title) - 3))}${g.tr}`)
        : edge(g.tl + g.h.repeat(inner) + g.tr);
    console.log(pad + top);
    for (const l of lines) console.log(`${pad}${edge(g.v)}  ${l}${' '.repeat(Math.max(0, inner - 2 - visibleLength(l)))}${edge(g.v)}`);
    console.log(pad + edge(g.bl + g.h.repeat(inner) + g.br));
}

/**
 * Builds a rounded panel and returns its lines (print them yourself). Unlike box(), the
 * border can carry a purple → cyan gradient, text in both the top and bottom border, and
 * long rows wrap to fit `maxWidth`.
 *
 *   rows      strings, [label, value] pairs, or null for a blank line
 *   title     text set into the top border on the left; `right` on the right
 *   footer    text set into the bottom border on the left; `footerRight` on the right
 *   tone      'gradient' (default) or a styleText color for the border: 'red', 'gray', …
 *   width     minimum inner width; maxWidth caps it (rows wrap)
 */
export function panel(rows, { title = '', right = '', footer = '', footerRight = '', tone = 'gradient', labelWidth = 11, width: minInner = 0, maxWidth = 0, indent = 2 } = {}) {
    const cap = maxWidth ? Math.max(24, maxWidth - indent - 2) : Infinity; // widest inner width allowed
    const room = cap - 4; // text room inside "│  text  │"
    const lines = [];
    for (const r of rows) {
        if (!r) lines.push('');
        else if (!Array.isArray(r) || r.length === 1) lines.push(...wrap(Array.isArray(r) ? r[0] : r, room));
        else {
            const [first, ...rest] = wrap(r[1], Math.max(8, room - labelWidth));
            lines.push(`${r[0]}${' '.repeat(Math.max(1, labelWidth - visibleLength(r[0])))}${first}`);
            for (const l of rest) lines.push(' '.repeat(labelWidth) + l);
        }
    }
    const label = (a, b) => (a || b ? visibleLength(a) + visibleLength(b) + (a ? 3 : 1) + (b ? 3 : 1) + 2 : 0);
    const inner = Math.min(cap, Math.max(minInner, label(title, right), label(footer, footerRight), ...lines.map((l) => visibleLength(l) + 4)));
    const span = inner + 2;
    const edge = (text, col) => (tone === 'gradient' ? paint(text, PURPLE, CYAN, col, span) : s(tone, text));
    /** One border line: corner, optional left text, rule, optional right text, corner. */
    const border = (l, left, rightText, r) => {
        const a = left ? `${l}${g.h} ` : l;
        const b = left ? ' ' : '';
        const c = rightText ? ` ` : '';
        const d = rightText ? ` ${g.h}${r}` : r;
        const used = visibleLength(a) + visibleLength(left) + b.length + c.length + visibleLength(rightText) + visibleLength(d);
        const fill = g.h.repeat(Math.max(1, span - used));
        let col = 0;
        let outLine = '';
        for (const [part, isEdge] of [[a, 1], [left, 0], [b, 0], [fill, 1], [c, 0], [rightText, 0], [d, 1]]) {
            if (!part) continue;
            outLine += isEdge ? edge(part, col) : part;
            col += visibleLength(part);
        }
        return outLine;
    };
    const pad = ' '.repeat(indent);
    const body = lines.map((l) => {
        const text = visibleLength(l) > inner - 4 ? clip(l, inner - 4) : l;
        return `${pad}${edge(g.v, 0)}  ${text}${' '.repeat(Math.max(0, inner - 2 - visibleLength(text)))}${edge(g.v, span - 1)}`;
    });
    return [pad + border(g.tl, title, right, g.tr), ...body, pad + border(g.bl, footer, footerRight, g.br)];
}

// ── project helpers ────────────────────────────────────────────────────────

/**
 * The virtualenv Python to use: the currently activated one (VIRTUAL_ENV) first,
 * then venv/, .venv/ or env/ inside the project. Returns null if there is none.
 */
export function venvPython() {
    const active = process.env.VIRTUAL_ENV;
    if (active) {
        const exe = join(active, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
        if (existsSync(exe)) {
            const rel = relative(fileURLToPath(ROOT), active);
            const inside = rel && !rel.startsWith('..') && !isAbsolute(rel);
            return { dir: inside ? rel.replace(/\\/g, '/') : active, path: exe, active: true };
        }
    }
    for (const dir of ['venv', '.venv', 'env']) {
        const exe = process.platform === 'win32' ? `${dir}/Scripts/python.exe` : `${dir}/bin/python`;
        const url = new URL(exe, ROOT);
        if (existsSync(url)) return { dir, path: fileURLToPath(url) };
    }
    return null;
}

/** The project package (the folder holding settings.py), read from manage.py so it survives renames. */
export function projectPackage() {
    try {
        const src = readFileSync(new URL('manage.py', ROOT), 'utf8');
        const m = src.match(/['"]([A-Za-z_]\w*)\.settings['"]/);
        if (m) return m[1];
    } catch {
        /* fall through to the template's name */
    }
    return 'Django_Boilerplate_TailwindCSS';
}

/** Turns a display name into a valid Python package name: "termora-remote" -> "termora_remote". */
export function toPackageName(name) {
    const pkg = name
        .normalize('NFKD')
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/[\s-]+/g, '_')
        .replace(/_+/g, '_')
        .toLowerCase();
    return /^[0-9]/.test(pkg) ? `_${pkg}` : pkg || 'project';
}

/** URL prefix the Django admin is mounted on, read from the project's urls.py. */
export function adminPath() {
    try {
        const src = readFileSync(new URL(`${projectPackage()}/urls.py`, ROOT), 'utf8');
        const m = src.match(/path\(\s*['"]([^'"]*)['"]\s*,\s*admin\.site\.urls/);
        if (m) return m[1];
    } catch {
        /* fall through to Django's default */
    }
    return 'admin/';
}

export function siteName() {
    if (process.env.SITE_NAME) return process.env.SITE_NAME;
    try {
        const src = readFileSync(new URL(`${projectPackage()}/local_settings.py`, ROOT), 'utf8');
        const m = src.match(/SITE_NAME\s*=\s*(?:os\.getenv\(\s*['"]SITE_NAME['"]\s*,\s*)?['"]([^'"]+)['"]/);
        if (m) return m[1];
    } catch {
        /* local_settings.py may not exist yet */
    }
    return 'Django Boilerplate';
}
