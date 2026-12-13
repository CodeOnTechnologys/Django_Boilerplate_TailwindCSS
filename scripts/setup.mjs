#!/usr/bin/env node
/**
 * `npm run setup` — one-command project setup, step by step in the terminal.
 *
 *   1. checks Node and Python
 *   2. creates a virtualenv (venv/) if none exists
 *   3. installs Python requirements into it
 *   4. creates local_settings.py from the example (asks for a site name and OS) and logs/
 *   5. optionally renames the project package to match the site name
 *   6. installs npm packages and builds Tailwind CSS
 *   7. applies migrations
 *   8. optionally creates a superuser
 *
 * Safe to re-run: finished steps are skipped or are no-ops.
 *
 * Flags:
 *   -y, --yes          accept all defaults, never prompt
 *   --no-superuser     skip the superuser step
 *   --rename <name>    rename the project package without asking
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ROOT, color, gradient, plain, projectPackage, s, siteName, toPackageName, venvPython } from './ui.mjs';

const cwd = fileURLToPath(ROOT);
const args = process.argv.slice(2);
const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !args.includes('-y') && !args.includes('--yes');
const SETTINGS = `${projectPackage()}/local_settings.py`;
const EXAMPLE = 'examples/local_settings.example';
const started = Date.now();

// ── timeline output ────────────────────────────────────────────────────────
//
//   ┌  Let's get you set up
//   │
//   ◆  Python packages                         3/7 ━━━━━━──────
//   │  ✔ Installing requirements.txt                    25.0s
//   └  Ready in 55.2s

const W = Math.max(48, Math.min(process.stdout.columns || 72, 72));
const TOTAL = 8;
let stepNo = 0;

const rail = s('gray', '│');
const cursor = (show) => color && process.stdout.write(show ? '\x1b[?25h' : '\x1b[?25l');
process.on('exit', () => cursor(true));

/** Joins two strings with spaces so `rightText` ends at column `width`. */
const spread = (left, rightText, width) =>
    rightText ? left + ' '.repeat(Math.max(2, width - plain(left).length - plain(rightText).length)) + rightText : left;
const line = (text = '', rightText = '') => console.log(text || rightText ? `${rail}  ${spread(text, rightText, W - 3)}` : rail);
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;

const ok = (msg, note = '', time = '') => line(`${s('green', '✔')} ${msg}${note ? '  ' + s('dim', note) : ''}`, time && s('dim', time));
const skip = (msg, note = '') => line(`${s('gray', '○')} ${s('dim', msg)}${note ? '  ' + s('gray', note) : ''}`);
const warn = (msg) => line(`${s('yellow', '!')} ${s('dim', msg)}`);

function progress(n) {
    const filled = Math.round((n / TOTAL) * 12);
    return gradient('━'.repeat(filled)) + s('gray', '─'.repeat(12 - filled));
}

function step(title) {
    stepNo += 1;
    line();
    console.log(spread(`${s('cyan', '◆')}  ${s('bold', title)}`, `${s('dim', `${stepNo}/${TOTAL}`)} ${progress(stepNo)}`, W));
}

function die(msg, hint, output = '') {
    const r = s('red', '│');
    console.log(r);
    console.log(`${s('red', '▲')}  ${s(['bold', 'red'], msg)}`);
    for (const l of output.trim().split(/\r?\n/).filter(Boolean).slice(-20)) console.log(`${r}  ${s('dim', l)}`);
    if (hint) console.log(`${r}\n${r}  ${s('yellow', '→')} ${hint}`);
    console.log(`${s('red', '└')}  ${s('red', 'Setup failed')} ${s('dim', `after ${secs(Date.now() - started)}`)}\n`);
    process.exit(1);
}

function cancel() {
    cursor(true);
    process.stdout.write('\n');
    console.log(`${s('gray', '└')}  ${s('yellow', 'Setup cancelled')} ${s('dim', '— run npm run setup to pick up where you left off')}\n`);
    process.exit(130);
}

// ── commands ───────────────────────────────────────────────────────────────

/** Runs a command with a spinner on the rail; output is captured and shown only on failure. */
function run(label, cmd, cmdArgs, { shell = false } = {}) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
        let i = 0;
        let timer = null;
        if (color) {
            cursor(false);
            timer = setInterval(() => {
                const frame = s('cyan', frames[i++ % frames.length]);
                process.stdout.write(`\r\x1b[2K${rail}  ${spread(`${frame} ${label}`, s('dim', secs(Date.now() - t0)), W - 3)}`);
            }, 80);
        }
        let output = '';
        // With a shell, pass one command string (passing args alongside shell is deprecated in Node).
        const child = spawn(shell ? [cmd, ...cmdArgs].join(' ') : cmd, shell ? [] : cmdArgs, { cwd, shell, env: { ...process.env, PYTHONUNBUFFERED: '1' } });
        child.stdout.on('data', (d) => (output += d));
        child.stderr.on('data', (d) => (output += d));
        let finished = false;
        const done = (code, err) => {
            if (finished) return;
            finished = true;
            if (timer) {
                clearInterval(timer);
                process.stdout.write('\r\x1b[2K');
                cursor(true);
            }
            if (code === 0) {
                ok(label, '', secs(Date.now() - t0));
                resolve(output);
            } else {
                die(`${label} failed`, err?.message, output);
            }
        };
        child.on('error', (err) => done(1, err));
        child.on('close', (code) => done(code));
    });
}

/** Runs npm the same way this script was launched, so it works on Windows without a shell. */
function npm(label, npmArgs) {
    return process.env.npm_execpath
        ? run(label, process.execPath, [process.env.npm_execpath, ...npmArgs])
        : run(label, 'npm', npmArgs, { shell: true });
}

// ── prompts ────────────────────────────────────────────────────────────────

/** Text prompt with an editable, pre-filled default. */
async function ask(question, fallback) {
    if (!interactive) return fallback;
    line(`${s('cyan', '?')} ${s('bold', question)}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on('SIGINT', cancel);
    const answer = await new Promise((resolve) => {
        rl.question(`${rail}  ${s('cyan', '❯')} `, resolve);
        rl.write(fallback);
    });
    rl.close();
    const value = answer.trim() || fallback;
    process.stdout.write('\x1b[2A\r\x1b[J');
    line(`${s('green', '◇')} ${question} ${s('dim', '·')} ${s('cyan', value)}`);
    return value;
}

/** Reads raw keypresses until `handler` calls `done(value)`. Ctrl+C cancels setup. */
function readKeys(handler) {
    return new Promise((resolve) => {
        emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        const onKey = (str, key = {}) => {
            if (key.ctrl && key.name === 'c') return cancel();
            handler(key, str, (value) => {
                process.stdin.off('keypress', onKey);
                process.stdin.setRawMode(false);
                process.stdin.pause();
                resolve(value);
            });
        };
        process.stdin.on('keypress', onKey);
    });
}

/** Yes/No toggle: ←/→ or Tab to switch, Y/N to pick, Enter to confirm. */
async function confirm(question, initial = true) {
    if (!interactive) return initial;
    let value = initial;
    const render = () => {
        const opt = (label, on) => (on ? `${s('cyan', '●')} ${label}` : s('dim', `○ ${label}`));
        process.stdout.write(`\r\x1b[2K${rail}  ${opt('Yes', value)} ${s('gray', '/')} ${opt('No', !value)}`);
    };
    line(`${s('cyan', '?')} ${s('bold', question)}`);
    cursor(false);
    render();
    const result = await readKeys((key, _str, done) => {
        if (['left', 'right', 'up', 'down', 'tab', 'h', 'l'].includes(key.name)) value = !value;
        else if (key.name === 'y') value = true;
        else if (key.name === 'n') value = false;
        render();
        if (['y', 'n', 'return', 'enter'].includes(key.name)) done(value);
    });
    cursor(true);
    process.stdout.write('\r\x1b[2K\x1b[1A\r\x1b[2K');
    line(`${s('green', '◇')} ${question} ${s('dim', '·')} ${s('cyan', result ? 'Yes' : 'No')}`);
    return result;
}

/** Vertical list: ↑/↓ (or Tab, j/k) to move, number keys to jump, Enter to pick. */
async function select(question, options, initial = 0) {
    if (!interactive) return options[initial];
    let idx = initial;
    const render = (first = false) => {
        if (!first) process.stdout.write(`\x1b[${options.length}A`);
        options.forEach((o, i) => {
            const label = i === idx ? `${s('cyan', '❯ ●')} ${s('bold', o.label)}` : `  ${s('dim', `○ ${o.label}`)}`;
            process.stdout.write(`\r\x1b[2K${rail}  ${label}${o.hint ? '  ' + s('gray', o.hint) : ''}\n`);
        });
    };
    line(`${s('cyan', '?')} ${s('bold', question)}`);
    cursor(false);
    render(true);
    await readKeys((key, str, done) => {
        if (['up', 'k'].includes(key.name)) idx = (idx - 1 + options.length) % options.length;
        else if (['down', 'j', 'tab'].includes(key.name)) idx = (idx + 1) % options.length;
        else if (/^[1-9]$/.test(str ?? '') && Number(str) <= options.length) idx = Number(str) - 1;
        else if (['return', 'enter'].includes(key.name)) return done();
        else return;
        render();
    });
    cursor(true);
    process.stdout.write(`\x1b[${options.length + 1}A\r\x1b[J`);
    line(`${s('green', '◇')} ${question} ${s('dim', '·')} ${s('cyan', options[idx].label)}`);
    return options[idx];
}

// ── intro ──────────────────────────────────────────────────────────────────

console.log();
console.log(`  ${gradient('◆ Django Boilerplate')}  ${s('dim', 'project setup')}`);
console.log(`  ${s('gray', 'Python · settings · Tailwind · database')}`);
console.log();
console.log(`${s('gray', '┌')}  ${s('bold', "Let's get you set up")}${interactive ? '' : '  ' + s('dim', '(no prompts)')}`);

// 1. Toolchain
step('Checking tools');
ok('Node.js', '', `v${process.versions.node}`);

const pyVersion = (cmd, pre = []) => {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys; print("%d.%d.%d" % sys.version_info[:3])'], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
};
function findPython() {
    const candidates = process.platform === 'win32' ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]];
    for (const [cmd, pre] of candidates) {
        const version = pyVersion(cmd, pre);
        if (version) return { cmd, pre, version };
    }
    return null;
}

let venv = venvPython();
const sysPython = venv ? null : findPython();
if (venv) {
    const version = pyVersion(venv.path);
    if (!version) die(`The virtualenv in ${venv.dir} is broken`, `Delete ${venv.dir} and re-run npm run setup to recreate it.`);
    ok('Python', venv.active ? `${venv.dir} (active)` : `${venv.dir}/`, `v${version}`);
} else if (sysPython) {
    const [maj, min] = sysPython.version.split('.').map(Number);
    if (maj < 3 || (maj === 3 && min < 10)) die(`Python ${sysPython.version} is too old`, 'Install Python 3.10 or newer (3.12 recommended).');
    ok('Python', 'system', `v${sysPython.version}`);
} else {
    die('Python was not found', 'Install Python 3.12 from https://www.python.org/ and re-run npm run setup.');
}

// 2. Virtualenv
step('Virtual environment');
if (venv) {
    skip(venv.active ? `Using active virtualenv ${venv.dir}` : `Using existing ${venv.dir}/`);
} else {
    await run('Creating venv/', sysPython.cmd, [...sysPython.pre, '-m', 'venv', 'venv']);
    venv = venvPython();
    if (!venv) die('venv/ was created but its Python could not be found');
}

// 3. Python packages
step('Python packages');
await run('Upgrading pip', venv.path, ['-m', 'pip', 'install', '--upgrade', 'pip', '-q', '--disable-pip-version-check']);
await run('Installing requirements.txt', venv.path, ['-m', 'pip', 'install', '-r', 'requirements.txt', '-q', '--disable-pip-version-check']);

// 4. Local settings
step('Local settings & logs');

// Each step shows the manual command for the user's OS, then does the work portably.
const win = (p) => p.replace(/\//g, '\\');
const systems = [
    { id: 'darwin', label: 'macOS', shell: 'Terminal (zsh/bash)', copy: `cp ${EXAMPLE} ${SETTINGS}`, mkdir: 'mkdir -p logs' },
    { id: 'linux', label: 'Linux', shell: 'bash', copy: `cp ${EXAMPLE} ${SETTINGS}`, mkdir: 'mkdir -p logs' },
    { id: 'win32', label: 'Windows', shell: 'Command Prompt', copy: `copy ${win(EXAMPLE)} ${win(SETTINGS)}`, mkdir: 'mkdir logs' },
];
const detected = Math.max(0, systems.findIndex((o) => o.id === process.platform));
systems[detected].hint = '(detected)';
let os = systems[detected];
const showCmd = (cmd) => line(`${s('magenta', '$')} ${s('white', cmd)}`);

if (existsSync(new URL(SETTINGS, ROOT))) {
    skip('local_settings.py already exists', 'left untouched');
} else {
    const name = await ask('What is your site called?', 'Django Boilerplate');
    os = await select('Which OS are you on?', systems, detected);
    line(s('gray', `${os.label} · ${os.shell}`));
    showCmd(os.copy);

    copyFileSync(new URL(EXAMPLE, ROOT), new URL(SETTINGS, ROOT));
    if (name !== 'Django Boilerplate') {
        const file = new URL(SETTINGS, ROOT);
        const safe = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        writeFileSync(file, readFileSync(file, 'utf8').replace("'SITE_NAME', 'Django Boilerplate'", `'SITE_NAME', '${safe}'`));
    }
    ok('Created local_settings.py', `SITE_NAME = ${name}`);
    warn('Email settings are placeholders — edit local_settings.py to send mail');
}

if (existsSync(new URL('logs/', ROOT))) {
    skip('logs/ already exists');
} else {
    showCmd(os.mkdir);
    mkdirSync(new URL('logs/', ROOT), { recursive: true });
    ok('Created logs/', 'debug.log and warnings.log are written here');
}

// 5. Project name
step('Project name');
const pkg = projectPackage();
const renameFlag = args.includes('--rename') ? args[args.indexOf('--rename') + 1] : undefined;

// Folder names that would clash with the project layout or tooling (compared case-insensitively).
const RESERVED_FOLDERS = ['venv', 'env', 'node_modules', 'static', 'static_src', 'staticfiles', 'media', 'templates', 'logs', 'scripts', 'examples', 'customauth', 'dashboard'];
// Device names Windows won't allow as a folder name, in any case.
const WINDOWS_DEVICES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/**
 * Validates a new project folder name. Returns one { label, pass } entry per rule,
 * so the caller can show a checklist. The Python check only runs once the name is
 * syntactically valid.
 */
function checkFolderName(name) {
    const lower = name.toLowerCase();
    const syntax = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
    const taken = readdirSync(ROOT).some((entry) => entry.toLowerCase() === lower);
    let importable = false;
    if (syntax) {
        // Keywords and importable modules (django, test, logging, …) would shadow or break imports.
        const r = spawnSync(
            venv.path,
            ['-c', 'import importlib.util as u, keyword, sys; n = sys.argv[1]; print(keyword.iskeyword(n) or u.find_spec(n) is not None)', name],
            { cwd, encoding: 'utf8' },
        );
        importable = r.stdout?.trim() === 'True';
    }
    return [
        { label: '2–50 characters', pass: name.length >= 2 && name.length <= 50 },
        { label: 'Only letters, digits and underscores (no hyphens, spaces or dots)', pass: /^[A-Za-z0-9_]*$/.test(name) },
        { label: "Doesn't start with a digit or a double underscore", pass: /^[A-Za-z_]/.test(name) && !name.startsWith('__') },
        { label: 'Not a Windows device name (CON, NUL, COM1, …)', pass: !WINDOWS_DEVICES.test(name) },
        { label: 'Not a reserved project folder (venv, static, logs, …)', pass: !RESERVED_FOLDERS.includes(lower) },
        { label: 'No file or folder with that name exists here', pass: !taken },
        { label: 'Not a Python keyword or installed module (django, test, …)', pass: syntax && !importable },
    ];
}

const failures = (checks) => checks.filter((c) => !c.pass);

/** Suggests a name that passes every check: "nul" -> "nul_app", "my-app" -> "my_app". */
function suggestFolderName(name) {
    const base = toPackageName(name).replace(/^_+/, '').slice(0, 40) || 'project';
    const candidates = [base, `${base}_app`, `${base}_project`, `my_${base}`, `${base}_site`];
    return candidates.find((c) => !failures(checkFolderName(c)).length) ?? 'my_project';
}

/** Prints the checklist for a rejected name. */
function showChecks(name, checks) {
    line(`${s('red', '✖')} ${s('bold', `"${name}"`)} ${s('dim', `can't be used as the folder name (${failures(checks).length} of ${checks.length} checks failed)`)}`);
    for (const c of checks) line(`  ${c.pass ? s('green', '✔') : s('red', '✖')} ${c.pass ? s('dim', c.label) : c.label}`);
}

if (pkg !== 'Django_Boilerplate_TailwindCSS' && !renameFlag) {
    skip(`Project already renamed to ${pkg}/`);
} else {
    const suggestion = toPackageName(siteName());
    let target = renameFlag;
    if (!target && interactive) {
        const matches = suggestion !== 'django_boilerplate';
        if (await confirm(`Rename the project folder ${pkg}/ to match your site?`, matches)) {
            target = await ask('New project name? (letters, digits, underscores)', suggestion);
            for (let checks = checkFolderName(target); target !== pkg && failures(checks).length; checks = checkFolderName(target)) {
                showChecks(target, checks);
                line(s('gray', `  Enter ${pkg} to keep the current name.`));
                target = await ask('New project name?', suggestFolderName(target));
            }
        }
    }
    if (!target || target === pkg) {
        skip(`Keeping ${pkg}/`, 'rename later: npm run setup -- --rename <name>');
    } else {
        const checks = checkFolderName(target);
        if (failures(checks).length) {
            showChecks(target, checks);
            die(`Can't rename the project to ${target}`, `Try: npm run setup -- --rename ${suggestFolderName(target)}`);
        }
        ok(`Folder name ${s('cyan', target)} passed all ${checks.length} checks`);
        showCmd(`python manage.py renameproject ${pkg} ${target}`);
        await run(`Renaming ${pkg}/ → ${target}/`, venv.path, ['manage.py', 'renameproject', pkg, target]);
        skip('Updated manage.py, settings, urls, wsgi and asgi');
    }
}

// 6. Frontend
step('Tailwind CSS');
await npm('Installing npm packages', ['install', '--no-audit', '--no-fund', '--loglevel=error']);
await npm('Building static/css/tailwind.css', ['run', 'build:css', '--silent']);

// 7. Database
step('Database');
const migrateOut = await run('Applying migrations', venv.path, ['manage.py', 'migrate', '--noinput']);
const applied = (migrateOut.match(/Applying /g) || []).length;
skip(applied ? `${applied} migration(s) applied` : 'Already up to date');

// 8. Superuser
step('Admin account');
const hasSuperuser =
    spawnSync(
        venv.path,
        ['manage.py', 'shell', '-c', 'from django.contrib.auth import get_user_model as g; print(g().objects.filter(is_superuser=True).exists())'],
        { cwd, encoding: 'utf8' },
    ).stdout?.trim() === 'True';

const later = 'run: python manage.py createsuperuser';
if (hasSuperuser) {
    skip('A superuser already exists');
} else if (args.includes('--no-superuser') || !interactive) {
    skip('Skipped', later);
} else if (await confirm('Create a superuser now?')) {
    line();
    const r = spawnSync(venv.path, ['manage.py', 'createsuperuser'], { cwd, stdio: 'inherit' });
    line();
    r.status === 0 ? ok('Superuser created') : skip('Superuser not created', later);
} else {
    skip('Skipped', later);
}

// ── outro ──────────────────────────────────────────────────────────────────

const activate = process.platform === 'win32' ? `${venv.dir}\\Scripts\\activate` : `source ${venv.dir}/bin/activate`;
line();
console.log(`${s('gray', '└')}  ${s(['bold', 'green'], '✔ Ready')} ${s('dim', `in ${secs(Date.now() - started)}`)}`);
console.log();
console.log(`   ${s('bold', 'Next steps')}`);
const next = [
    ['npm run dev', 'start Django + Tailwind'],
    ['http://127.0.0.1:8000/', 'open the site'],
    [activate, 'for manage.py commands'],
];
const col = Math.max(...next.map(([c]) => c.length)) + 3;
next.forEach(([cmd, desc], i) => console.log(`   ${gradient(String(i + 1))}  ${s('cyan', cmd.padEnd(col))}${s('dim', desc)}`));
console.log();

// Exit explicitly: raw-mode keyboard input can otherwise keep the process alive.
process.exit(0);
