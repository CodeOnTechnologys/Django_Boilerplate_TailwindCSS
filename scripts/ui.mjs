// Shared terminal styling for the npm scripts (no dependencies beyond Node itself).
//
// Environment switches (all optional):
//   NO_COLOR=1      no colors (https://no-color.org)
//   FORCE_COLOR=1   colors even when output is piped
//   UI_ASCII=1      plain ASCII symbols, for consoles that can't draw ✔ ╭ ⠋
//   UI_UNICODE=1    Unicode symbols even where auto-detection picks ASCII
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { styleText } from 'node:util';

export const ROOT = new URL('../', import.meta.url);
const env = process.env;
const out = process.stdout;

export const color = Boolean(out.isTTY || env.FORCE_COLOR) && !env.NO_COLOR && env.FORCE_COLOR !== '0';
/** Live redraws (spinners, cursor moves) only on a real terminal, never in CI logs or pipes. */
export const animate = Boolean(out.isTTY) && !env.CI && env.TERM !== 'dumb';
export const s = (fmt, text) => (color ? styleText(fmt, String(text), { validateStream: false }) : String(text));
export const plain = (t) => String(t).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
export const visibleLength = (t) => [...plain(t)].length;

// ── symbols ────────────────────────────────────────────────────────────────
//
// Modern terminals (Windows Terminal, VS Code, macOS, Linux desktops) draw Unicode fine.
// The classic Windows console (conhost) and the Linux text console often can't,
// so they get plain ASCII instead.

function detectUnicode() {
    if (env.UI_ASCII) return false;
    if (env.UI_UNICODE) return true;
    if (process.platform !== 'win32') return env.TERM !== 'linux';
    return (
        Boolean(env.WT_SESSION) || // Windows Terminal
        Boolean(env.TERMINUS_SUBLIME) ||
        env.ConEmuTask === '{cmd::Cmder}' ||
        env.TERM_PROGRAM === 'vscode' ||
        env.TERM_PROGRAM === 'Terminus-Sublime' ||
        env.TERM === 'xterm-256color' ||
        env.TERM === 'alacritty' ||
        env.TERMINAL_EMULATOR === 'JetBrains-JediTerm'
    );
}
export const unicode = detectUnicode();

const UNICODE = {
    logo: '◆', step: '◆', ok: '✔', fail: '✖', warn: '▲', info: '●', skip: '○', pending: '…', ask: '?', answered: '◇',
    pointer: '❯', radioOn: '●', radioOff: '○', arrow: '→', dot: '·', prompt: '$', restart: '↻', stop: '■', ellipsis: '…',
    barOn: '━', barOff: '─', h: '─', v: '│', tl: '╭', tr: '╮', bl: '╰', br: '╯', railTop: '┌', railEnd: '└',
    spinner: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'],
};
const ASCII = {
    logo: '*', step: '>', ok: '+', fail: 'x', warn: '!', info: '*', skip: 'o', pending: '.', ask: '?', answered: '*',
    pointer: '>', radioOn: '(*)', radioOff: '( )', arrow: '->', dot: '-', prompt: '$', restart: '~', stop: '#', ellipsis: '~',
    barOn: '#', barOff: '-', h: '-', v: '|', tl: '+', tr: '+', bl: '+', br: '+', railTop: '+', railEnd: '+',
    spinner: ['|', '/', '-', '\\'],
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
    const chars = [...text];
    const n = Math.max(chars.length - 1, 1);
    const painted = chars.map((c, i) => fg(from.map((f, k) => Math.round(f + (to[k] - f) * (i / n)))) + c);
    return `\x1b[1m${painted.join('')}\x1b[39m\x1b[22m`;
}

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
