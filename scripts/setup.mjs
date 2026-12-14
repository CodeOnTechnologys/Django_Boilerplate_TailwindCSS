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
 *
 * Output adapts to the terminal: spinners and prompts on a real terminal, plain
 * lines in CI or when piped, no colors with NO_COLOR, ASCII symbols with UI_ASCII.
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { createInterface, emitKeypressEvents } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
    ROOT, animate, bar, box, clip, color, g, gradient, plain, projectPackage, s, secs, siteName, spread,
    toPackageName, unicode, venvPython, visibleLength, width, wrap,
} from './ui.mjs';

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
//   ◆  Python packages                      step 3 of 8  ━━━━━───────
//   │  ⠹ Installing requirements.txt   Collecting Django==5.2      4.1s
//   │  ✔ Installing requirements.txt                              25.0s
//   │
//   └  Done in 55.2s
//
// then a summary box of every step and a box of next steps.

const W = width(60, 76);
const STEPS = ['Checking tools', 'Virtual environment', 'Python packages', 'Local settings & logs', 'Project name', 'Tailwind CSS', 'Database', 'Admin account'];
const TOTAL = STEPS.length;

/** One entry per step for the summary: status is 'done' (did work), 'skipped' (nothing to do) or 'warn'. */
const steps = [];
const warnings = [];
const current = () => steps[steps.length - 1];

const rail = s('gray', g.v);
const cursor = (show) => animate && process.stdout.write(show ? '\x1b[?25h' : '\x1b[?25l');
process.on('exit', () => cursor(true));

/** Prints one line on the rail; long text without a right-hand column wraps, indented. Returns the line count. */
function line(text = '', right = '') {
    if (!text && !right) return console.log(rail), 1;
    if (right || visibleLength(text) <= W - 3) return console.log(`${rail}  ${spread(text, right, W - 3)}`), 1;
    const [first, ...rest] = wrap(text, W - 3);
    const more = rest.length ? wrap(rest.join(' '), W - 7) : [];
    console.log(`${rail}  ${first}`);
    for (const l of more) console.log(`${rail}    ${l}`);
    return 1 + more.length;
}

/** Moves the cursor up `n` lines, clearing each one. */
const clearUp = (n) => process.stdout.write('\r\x1b[2K' + '\x1b[1A\r\x1b[2K'.repeat(n));

function note(status, text) {
    const st = current();
    if (!st) return;
    if (status === 'done' || status === 'warn') st.status = st.status === 'warn' ? 'warn' : status;
    if (text) st.note = text;
}
const ok = (msg, detail = '', right = '') => {
    line(`${s('green', g.ok)} ${msg}${detail ? '  ' + s('dim', detail) : ''}`, right && s('dim', right));
    note('done');
};
const skip = (msg, detail = '') => line(`${s('gray', g.skip)} ${s('dim', msg)}${detail ? '  ' + s('gray', detail) : ''}`);
const warn = (msg) => {
    line(`${s('yellow', g.warn)} ${s('yellow', msg)}`);
    warnings.push(msg);
    note('warn');
};
const showCmd = (cmd) => line(`${s('magenta', g.prompt)} ${s('white', cmd)}`);

function finishStep() {
    const st = current();
    if (st && st.ms == null) st.ms = Date.now() - st.t0;
}

function step(title) {
    finishStep();
    steps.push({ title, status: 'skipped', note: '', t0: Date.now(), ms: null });
    const n = steps.length;
    line();
    const right = `${s('dim', `step ${n} of ${TOTAL}`)}  ${bar(n, TOTAL)}`;
    console.log(spread(`${s('cyan', g.step)}  ${s('bold', title)}`, right, W));
}

function die(msg, hint, output = '') {
    finishStep();
    const r = s('red', g.v);
    const st = current();
    console.log(r);
    console.log(`${s('red', g.warn)}  ${s(['bold', 'red'], msg)}${st ? '  ' + s('dim', `step ${steps.length} of ${TOTAL} ${g.dot} ${st.title}`) : ''}`);
    // The end of the command's output, wrapped to fit, with error lines highlighted.
    const tail = plain(output)
        .split(/\r?\n|\r/)
        .filter((l) => l.trim())
        .slice(-12)
        .flatMap((l) => {
            const bad = /error|exception|failed|not found|denied|traceback/i.test(l);
            return wrap(l, W - 9).map((piece, i) => (i ? '  ' : '') + (bad ? s('red', piece) : s('dim', piece)));
        })
        .slice(-16);
    if (tail.length) {
        console.log(r);
        box(tail, { title: s('red', 'Last lines of output'), tone: 'red', indent: 0, minWidth: W - 5 });
    }
    if (hint) console.log(`${r}\n${r}  ${s('yellow', g.arrow)} ${hint}`);
    console.log(r);
    console.log(`${s('red', g.railEnd)}  ${s(['bold', 'red'], 'Setup failed')} ${s('dim', `after ${secs(Date.now() - started)} ${g.dot} fix the problem and run npm run setup again`)}\n`);
    process.exit(1);
}

function cancel() {
    cursor(true);
    process.stdout.write('\n');
    console.log(`${s('gray', g.railEnd)}  ${s('yellow', 'Setup cancelled')} ${s('dim', `${g.dot} run npm run setup to pick up where you left off`)}\n`);
    process.exit(130);
}

// ── commands ───────────────────────────────────────────────────────────────

/**
 * Runs a command with a spinner on the rail. The newest output line shows dimmed next to
 * the spinner; full output is captured and shown only on failure.
 */
function run(label, cmd, cmdArgs, { shell = false } = {}) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        let i = 0;
        let timer = null;
        let output = '';
        let latest = '';
        if (animate) {
            cursor(false);
            const draw = () => {
                const frame = s('cyan', g.spinner[i++ % g.spinner.length]);
                const time = s('dim', secs(Date.now() - t0));
                const room = W - 3 - visibleLength(label) - 2 - 6 - 4;
                const activity = latest && room > 12 ? '   ' + s('gray', clip(latest, room)) : '';
                process.stdout.write(`\r\x1b[2K${rail}  ${spread(`${frame} ${label}${activity}`, time, W - 3)}`);
            };
            draw();
            timer = setInterval(draw, 80);
        } else {
            line(`${s('gray', g.pending)} ${label}`);
        }
        const collect = (d) => {
            output += d;
            const last = String(d).split(/\r?\n|\r/).map((l) => plain(l).trim()).filter(Boolean).pop();
            if (last) latest = last;
        };
        // With a shell, pass one command string (passing args alongside shell is deprecated in Node).
        const child = spawn(shell ? [cmd, ...cmdArgs].join(' ') : cmd, shell ? [] : cmdArgs, { cwd, shell, env: { ...process.env, PYTHONUNBUFFERED: '1' } });
        child.stdout.on('data', collect);
        child.stderr.on('data', collect);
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

const answered = (question, value) => line(`${s('green', g.answered)} ${question} ${s('dim', g.dot)} ${s('cyan', value)}`);
const hintLine = (text) => s('gray', text);

/** Text prompt with an editable, pre-filled default. */
async function ask(question, fallback) {
    if (!interactive) return fallback;
    const q = line(`${s('cyan', g.ask)} ${s('bold', question)}  ${hintLine('Enter to accept')}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on('SIGINT', cancel);
    const answer = await new Promise((resolve) => {
        rl.question(`${rail}  ${s('cyan', g.pointer)} `, resolve);
        rl.write(fallback);
    });
    rl.close();
    const value = answer.trim() || fallback;
    process.stdout.write(`\x1b[${q + 1}A\r\x1b[J`);
    answered(question, value);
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
        const opt = (label, on) => (on ? s(['bold', 'cyan'], `${g.radioOn} ${label}`) : s('dim', `${g.radioOff} ${label}`));
        process.stdout.write(`\r\x1b[2K${rail}  ${opt('Yes', value)}   ${opt('No', !value)}   ${hintLine('y/n, arrows, Enter')}`);
    };
    const q = line(`${s('cyan', g.ask)} ${s('bold', question)}`);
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
    clearUp(q);
    answered(question, result ? 'Yes' : 'No');
    return result;
}

/** Vertical list: ↑/↓ (or Tab, j/k) to move, number keys to jump, Enter to pick. */
async function select(question, options, initial = 0) {
    if (!interactive) return options[initial];
    let idx = initial;
    const render = (first = false) => {
        if (!first) process.stdout.write(`\x1b[${options.length}A`);
        options.forEach((o, i) => {
            const label = i === idx ? `${s('cyan', g.pointer)} ${s(['bold', 'cyan'], `${g.radioOn} ${o.label}`)}` : `  ${s('dim', `${g.radioOff} ${o.label}`)}`;
            process.stdout.write(`\r\x1b[2K${rail}  ${label}${o.hint ? '  ' + s('gray', o.hint) : ''}\n`);
        });
    };
    const q = line(`${s('cyan', g.ask)} ${s('bold', question)}  ${hintLine('arrows or 1-' + options.length + ', Enter')}`);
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
    process.stdout.write(`\x1b[${options.length + q}A\r\x1b[J`);
    answered(question, options[idx].label);
    return options[idx];
}

// ── intro ──────────────────────────────────────────────────────────────────

const OS_NAMES = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' };
console.log();
box(
    [
        s('dim', 'Python, settings, Tailwind and the database in one go.'),
        null,
        [s('dim', 'Mode'), interactive ? 'interactive' : `no prompts ${s('dim', `(${args.includes('-y') || args.includes('--yes') ? '--yes' : 'not a terminal'})`)}`],
        [s('dim', 'Folder'), clip(cwd.replace(/[\\/]$/, ''), W - 20)],
        [s('dim', 'System'), `${OS_NAMES[platform()] ?? platform()} ${arch()} ${s('dim', g.dot)} Node ${process.versions.node}`],
        [s('dim', 'Steps'), `${TOTAL} ${s('dim', `${g.dot} safe to re-run, finished steps are skipped`)}`],
    ],
    { title: `${gradient(`${g.logo} Django Boilerplate`)} ${s('dim', 'setup')}`, minWidth: W - 4 },
);
console.log();
console.log(`${s('gray', g.railTop)}  ${s('bold', "Let's get you set up")}`);

// 1. Toolchain
step(STEPS[0]);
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
    note('done', `Node ${process.versions.node}, Python ${version}`);
} else if (sysPython) {
    const [maj, min] = sysPython.version.split('.').map(Number);
    if (maj < 3 || (maj === 3 && min < 10)) die(`Python ${sysPython.version} is too old`, 'Install Python 3.10 or newer (3.12 recommended).');
    ok('Python', 'system', `v${sysPython.version}`);
    note('done', `Node ${process.versions.node}, Python ${sysPython.version}`);
} else {
    die('Python was not found', 'Install Python 3.12 from https://www.python.org/ and re-run npm run setup.');
}

// 2. Virtualenv
step(STEPS[1]);
if (venv) {
    skip(venv.active ? `Using active virtualenv ${venv.dir}` : `Using existing ${venv.dir}/`);
    note('skipped', `using ${venv.active ? venv.dir : venv.dir + '/'}`);
} else {
    await run('Creating venv/', sysPython.cmd, [...sysPython.pre, '-m', 'venv', 'venv']);
    venv = venvPython();
    if (!venv) die('venv/ was created but its Python could not be found');
    note('done', 'created venv/');
}

// 3. Python packages
step(STEPS[2]);
await run('Upgrading pip', venv.path, ['-m', 'pip', 'install', '--upgrade', 'pip', '-q', '--disable-pip-version-check']);
await run('Installing requirements.txt', venv.path, ['-m', 'pip', 'install', '-r', 'requirements.txt', '--disable-pip-version-check']);
{
    let count = 0;
    try {
        count = readFileSync(new URL('requirements.txt', ROOT), 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;
    } catch {
        /* the install above already succeeded */
    }
    note('done', count ? `${count} packages from requirements.txt` : 'requirements.txt installed');
}

// 4. Local settings
step(STEPS[3]);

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

if (existsSync(new URL(SETTINGS, ROOT))) {
    skip('local_settings.py already exists', 'left untouched');
    note('skipped', 'local_settings.py kept');
} else {
    const name = await ask('What is your site called?', 'Django Boilerplate');
    os = await select('Which OS are you on?', systems, detected);
    line(s('gray', `${os.label} ${g.dot} ${os.shell}`));
    showCmd(os.copy);

    copyFileSync(new URL(EXAMPLE, ROOT), new URL(SETTINGS, ROOT));
    if (name !== 'Django Boilerplate') {
        const file = new URL(SETTINGS, ROOT);
        const safe = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        writeFileSync(file, readFileSync(file, 'utf8').replace("'SITE_NAME', 'Django Boilerplate'", `'SITE_NAME', '${safe}'`));
    }
    ok('Created local_settings.py', `SITE_NAME = ${name}`);
    warn('Email settings are placeholders, edit local_settings.py to send mail');
    note('warn', 'created, email not set up yet');
}

if (existsSync(new URL('logs/', ROOT))) {
    skip('logs/ already exists');
} else {
    showCmd(os.mkdir);
    mkdirSync(new URL('logs/', ROOT), { recursive: true });
    ok('Created logs/', 'debug.log and warnings.log are written here');
    if (!current().note) note('done', 'created logs/');
}

// 5. Project name
step(STEPS[4]);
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
    const text = (t) => (unicode ? t : t.replace(/–/g, '-').replace(/…/g, '...'));
    line(`${s('red', g.fail)} ${s('bold', `"${name}"`)} ${s('dim', `can't be used as the folder name (${failures(checks).length} of ${checks.length} checks failed)`)}`);
    for (const c of checks) line(`  ${c.pass ? s('green', g.ok) : s('red', g.fail)} ${c.pass ? s('dim', text(c.label)) : text(c.label)}`);
}

if (pkg !== 'Django_Boilerplate_TailwindCSS' && !renameFlag) {
    skip(`Project already renamed to ${pkg}/`);
    note('skipped', `already ${pkg}/`);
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
        note('skipped', 'kept the current name');
    } else {
        const checks = checkFolderName(target);
        if (failures(checks).length) {
            showChecks(target, checks);
            die(`Can't rename the project to ${target}`, `Try: npm run setup -- --rename ${suggestFolderName(target)}`);
        }
        ok(`Folder name ${s('cyan', target)} passed all ${checks.length} checks`);
        showCmd(`python manage.py renameproject ${pkg} ${target}`);
        await run(`Renaming ${pkg}/ ${g.arrow} ${target}/`, venv.path, ['manage.py', 'renameproject', pkg, target]);
        skip('Updated manage.py, settings, urls, wsgi and asgi');
        note('done', `renamed to ${target}/`);
    }
}

// 6. Frontend
step(STEPS[5]);
await npm('Installing npm packages', ['install', '--no-audit', '--no-fund', '--loglevel=error']);
await npm('Building static/css/tailwind.css', ['run', 'build:css', '--silent']);
note('done', 'built static/css/tailwind.css');

// 7. Database
step(STEPS[6]);
const migrateOut = await run('Applying migrations', venv.path, ['manage.py', 'migrate', '--noinput']);
const applied = (migrateOut.match(/Applying /g) || []).length;
skip(applied ? `${applied} migration(s) applied` : 'Already up to date');
note('done', applied ? `${applied} migration(s) applied` : 'already up to date');
if (!applied) current().status = 'skipped';

// 8. Superuser
step(STEPS[7]);
const hasSuperuser =
    spawnSync(
        venv.path,
        ['manage.py', 'shell', '-c', 'from django.contrib.auth import get_user_model as g; print(g().objects.filter(is_superuser=True).exists())'],
        { cwd, encoding: 'utf8' },
    ).stdout?.trim() === 'True';

const later = 'run: python manage.py createsuperuser';
if (hasSuperuser) {
    skip('A superuser already exists');
    note('skipped', 'a superuser already exists');
} else if (args.includes('--no-superuser') || !interactive) {
    skip('Skipped', later);
    note('skipped', 'none yet, see createsuperuser');
} else if (await confirm('Create a superuser now?')) {
    line();
    const r = spawnSync(venv.path, ['manage.py', 'createsuperuser'], { cwd, stdio: 'inherit' });
    line();
    if (r.status === 0) {
        ok('Superuser created');
        note('done', 'superuser created');
    } else {
        skip('Superuser not created', later);
        note('skipped', 'none yet, see createsuperuser');
    }
} else {
    skip('Skipped', later);
    note('skipped', 'none yet, see createsuperuser');
}
finishStep();

// ── outro ──────────────────────────────────────────────────────────────────

const total = secs(Date.now() - started);
line();
console.log(`${s('gray', g.railEnd)}  ${s(['bold', 'green'], `${g.ok} Ready`)} ${s('dim', `${g.dot} all ${TOTAL} steps finished in ${total}`)}`);
console.log();

// Summary of every step: what happened and how long it took.
const icon = { done: s('green', g.ok), skipped: s('gray', g.skip), warn: s('yellow', g.warn) };
const titleCol = Math.max(...steps.map((st) => st.title.length)) + 3;
const noteCol = W - 8 - 3 - titleCol - 8;
box(
    steps.map((st) => {
        const title = st.status === 'skipped' ? s('dim', st.title) : st.title;
        const left = `${icon[st.status]}  ${title}${' '.repeat(titleCol - st.title.length)}${s('dim', clip(st.note, noteCol))}`;
        return spread(left, s('dim', secs(st.ms ?? 0)), W - 8);
    }),
    {
        title: `${s(['bold', 'green'], 'Setup complete')} ${s('dim', `${g.dot} ${total}`)}`,
        tone: 'green',
        minWidth: W - 4,
    },
);

if (warnings.length) {
    console.log();
    for (const w of warnings) console.log(`  ${s('yellow', g.warn)} ${s('yellow', w)}`);
}

const activate = process.platform === 'win32' ? `${venv.dir}\\Scripts\\activate` : `source ${venv.dir}/bin/activate`;
const next = [
    ['npm run dev', 'start Django + Tailwind'],
    ['http://127.0.0.1:8000/', 'open the site'],
    [activate, 'for manage.py commands'],
];
const col = Math.max(...next.map(([c]) => c.length)) + 3;
console.log();
box(
    next.map(([cmd, desc], i) => `${gradient(String(i + 1))}  ${s(['bold', 'cyan'], cmd.padEnd(col))}${s('dim', desc)}`),
    { title: s('bold', 'Next steps'), minWidth: W - 4 },
);
console.log();

// Exit explicitly: raw-mode keyboard input can otherwise keep the process alive.
process.exit(0);
