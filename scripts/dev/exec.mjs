/**
 * Running programs without a shell, portably.
 *
 * Commands are always spawned as a file plus an argument list, never as a shell string,
 * so nothing in an argument (an address, a path with spaces, `&`, `;`) is ever interpreted.
 * The one exception is a Windows .cmd/.bat file (a pyenv-win shim, say), which only cmd.exe
 * can run; for those every argument is quoted, and characters cmd.exe would still expand
 * inside quotes are refused.
 */
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join } from 'node:path';

/**
 * Splits a command such as `py -3` or `"C:\Program Files\Python312\python.exe" -X utf8`
 * into words. Quotes group words; backslashes are kept as-is (Windows paths). No variable
 * expansion, globbing or other shell syntax.
 */
export function splitCommand(text) {
    const words = [];
    let cur = '';
    let quote = null;
    let started = false;
    for (const ch of String(text).trim()) {
        if (quote) {
            if (ch === quote) quote = null;
            else cur += ch;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
            started = true;
        } else if (/\s/.test(ch)) {
            if (started) words.push(cur);
            cur = '';
            started = false;
        } else {
            cur += ch;
            started = true;
        }
    }
    if (quote) throw new Error(`unbalanced ${quote} quote in: ${text}`);
    if (started) words.push(cur);
    return words;
}

const isFile = (p) => {
    try {
        return statSync(p).isFile();
    } catch {
        // App execution aliases (WindowsApps\python.exe) can't be stat'ed but do exist.
        return existsSync(p);
    }
};
const isExecutable = (p, platform) => {
    if (!isFile(p)) return false;
    if (platform === 'win32') return true;
    try {
        accessSync(p, constants.X_OK);
        return true;
    } catch {
        return false;
    }
};

/**
 * Finds a program the way the OS would: a path is checked directly, a bare name is looked
 * up on PATH (with PATHEXT extensions on Windows). Returns the full path, or null.
 */
export function resolveExecutable(name, { env = process.env, platform = process.platform } = {}) {
    if (!name) return null;
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    const exts =
        platform === 'win32' && !extname(name)
            ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())
            : [''];
    const sep = platform === 'win32' ? ';' : delimiter;
    const hasDir = /[\\/]/.test(name) || isAbsolute(name);
    const dirs = hasDir ? [''] : (env[pathKey] || '').split(sep).filter(Boolean);
    for (const dir of dirs) {
        for (const ext of exts) {
            const candidate = dir ? join(dir.replace(/^"|"$/g, ''), name + ext) : name + ext;
            if (isExecutable(candidate, platform)) return candidate;
        }
    }
    return null;
}

/** Quotes one argument for `cmd.exe /d /s /c "..."`. */
function cmdQuote(arg) {
    if (/["%!^\r\n]/.test(arg)) throw new Error(`can't safely pass ${JSON.stringify(arg)} to a .cmd/.bat file; point PYTHON at python.exe instead`);
    return /^[\w\-.:\\/=@+,[\]]+$/.test(arg) ? arg : `"${arg}"`;
}

/**
 * Returns { file, args, options } for child_process.spawn. Batch files on Windows go through
 * cmd.exe with quoted arguments (Node refuses to spawn them directly); everything else is
 * spawned as-is.
 */
export function spawnSpec(file, args = [], { env = process.env, platform = process.platform } = {}) {
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
        const line = [file, ...args].map(cmdQuote).join(' ');
        return { file: env.ComSpec || env.COMSPEC || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], options: { windowsVerbatimArguments: true } };
    }
    return { file, args, options: {} };
}
