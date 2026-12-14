// End-to-end: runs scripts/dev.mjs for real. The tests that start Django are skipped when
// the project's Python can't import Django (e.g. before `npm run setup`).
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { statSync, utimesSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { venvPython } from '../ui.mjs';
import { canConnect, findPython } from '../dev/preflight.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEV = fileURLToPath(new URL('../dev.mjs', import.meta.url));
const hasDjango = (() => {
    const p = findPython({ cwd: ROOT, venv: venvPython() });
    return p.ok && p.info.django && p.info.django_extensions;
})();
const needsDjango = { skip: !hasDjango && 'Python with Django and django-extensions not available', timeout: 90_000 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (url) =>
    new Promise((resolve, reject) => {
        http.get(url, { agent: false }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
        }).on('error', reject);
    });

/** Starts dev.mjs with an IPC channel; `stop()` asks it to stop the way Ctrl+C does. */
function launch(args, env = {}) {
    const clean = { ...process.env, NO_COLOR: '1', UI_ANIMATE: '0' };
    delete clean.FORCE_COLOR;
    const child = fork(DEV, args, { cwd: ROOT, env: { ...clean, ...env }, stdio: ['pipe', 'pipe', 'pipe', 'ipc'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const exited = new Promise((r) => child.on('exit', (code) => r(code)));
    return {
        child,
        exited,
        output: () => out,
        async waitFor(re, ms = 30_000) {
            const t0 = Date.now();
            while (!re.test(out)) {
                if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${re}\n--- output ---\n${out}`);
                await sleep(100);
            }
        },
        stop: () => child.connected && child.send({ type: 'dev:stop' }),
    };
}
const run = (args, env = {}) => {
    const clean = { ...process.env, NO_COLOR: '1' };
    delete clean.FORCE_COLOR;
    return spawnSync(process.execPath, [DEV, ...args], { cwd: ROOT, env: { ...clean, ...env }, encoding: 'utf8', timeout: 30_000 });
};

test('--help prints usage and exits 0', () => {
    const r = run(['--help']);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Usage/);
});

test('an invalid address exits 2 before starting anything', () => {
    const r = run(['8000;calc']);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /Invalid address/);
});

test('a missing Python executable exits 1 with a clear message', () => {
    const r = run(['8790'], { PYTHON: 'definitely-not-python-xyz' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Python was not found/);
    assert.match(r.stdout, /PYTHON=definitely-not-python-xyz/);
});

test('a busy port exits 1 and suggests a free one', needsDjango, async () => {
    const server = createServer();
    await new Promise((r) => server.listen(8791, '127.0.0.1', r));
    try {
        const r = run(['8791']);
        assert.equal(r.status, 1);
        assert.match(r.stdout, /Port 8791 is already in use/);
        assert.match(r.stdout, /npm run dev -- 87\d\d/);
    } finally {
        server.close();
    }
});

test('serves, counts requests, reloads on change and stops cleanly', needsDjango, async () => {
    const dev = launch(['127.0.0.1:8792']);
    await dev.waitFor(/Ready in/);
    assert.match(dev.output(), /Developer Studio/);
    assert.match(dev.output(), /Local +http:\/\/127\.0\.0\.1:8792\//);
    assert.match(dev.output(), /CSS built in/);

    const base = 'http://127.0.0.1:8792';
    for (let i = 0; i < 5; i++) assert.equal(await get(`${base}/`), 200);
    assert.equal(await get(`${base}/definitely-missing/`), 404);
    await dev.waitFor(/GET +404 +\/definitely-missing\//);
    // Every request is logged when output isn't a terminal.
    assert.equal(dev.output().match(/GET +200 +\/$/gm)?.length, 5);

    // Touching a Python file makes Werkzeug reload Django.
    const file = `${ROOT}dashboard/urls.py`;
    const { atime, mtime } = statSync(file);
    utimesSync(file, new Date(), new Date());
    try {
        await dev.waitFor(/Reloaded/, 30_000);
    } finally {
        utimesSync(file, atime, mtime);
    }
    await dev.waitFor(/Reloaded/);
    assert.match(dev.output(), /urls\.py changed, reloading/);
    assert.equal(await get(`${base}/`), 200);

    dev.stop();
    assert.equal(await dev.exited, 0);
    const out = dev.output();
    assert.match(out, /Dev server stopped/);
    assert.match(out, /Requests +7 requests/);
    assert.match(out, /2xx 6 +4xx 1/);
    assert.match(out, /Django +1 reload/);
    await sleep(500);
    assert.equal(await canConnect('127.0.0.1', 8792), false, 'nothing may keep listening after the stop');
});

test('a Django startup failure stops Tailwind and explains the error', needsDjango, async () => {
    const dev = launch(['127.0.0.1:8793'], { DJANGO_SETTINGS_MODULE: 'definitely_missing.settings' });
    assert.equal(await dev.exited, 1);
    const out = dev.output();
    assert.match(out, /Django stopped with an error/);
    assert.match(out, /No module named 'definitely_missing'/);
    assert.match(out, /Tailwind CSS was stopped too/);
    assert.match(out, /never became ready/);
});

test('IPv6 loopback works end to end', { ...needsDjango, skip: needsDjango.skip || (!(await canBindV6()) && 'no IPv6 loopback') }, async () => {
    const dev = launch(['[::1]:8794']);
    await dev.waitFor(/Ready in/);
    assert.match(dev.output(), /http:\/\/\[::1\]:8794\//);
    assert.equal(await get('http://[::1]:8794/'), 200);
    dev.stop();
    assert.equal(await dev.exited, 0);
});

async function canBindV6() {
    const s = createServer();
    return new Promise((r) => {
        s.once('error', () => r(false));
        s.listen(0, '::1', () => s.close(() => r(true)));
    });
}
