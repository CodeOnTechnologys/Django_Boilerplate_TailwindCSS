import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { canConnect, checkPort, findPython, findTailwind, nextFreePort, probePython, pythonCandidates } from '../dev/preflight.mjs';

const dir = mkdtempSync(join(tmpdir(), 'devpre-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('Python candidates: PYTHON first, then the venv, then the system', () => {
    assert.deepEqual(pythonCandidates({ env: { PYTHON: 'py -3' }, platform: 'win32' })[0].argv, ['py', '-3']);
    assert.deepEqual(pythonCandidates({ env: { PYTHON: '"C:\\Program Files\\Py\\python.exe"' }, platform: 'win32' })[0].argv, ['C:\\Program Files\\Py\\python.exe']);
    const venv = pythonCandidates({ env: {}, venv: { dir: 'venv', path: '/p/venv/bin/python', active: true } });
    assert.deepEqual(venv, [{ argv: ['/p/venv/bin/python'], source: 'venv', label: 'venv', active: true }]);
    assert.deepEqual(pythonCandidates({ env: {}, platform: 'linux' }).map((c) => c.argv[0]), ['python3', 'python']);
    assert.deepEqual(pythonCandidates({ env: {}, platform: 'win32' }).map((c) => c.argv.join(' ')), ['python', 'py -3', 'python3']);
});

test('a missing Python is reported as not found', () => {
    const r = probePython({ argv: ['definitely-not-python-xyz'] }, { cwd: dir });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'not-found');
    const f = findPython({ cwd: dir, env: { ...process.env, PYTHON: 'definitely-not-python-xyz' } });
    assert.equal(f.ok, false);
    assert.equal(f.candidate.source, 'PYTHON');
});

test('a "Python" that runs but fails is reported with its output', () => {
    // Node stands in for a broken interpreter: it rejects Python's -c code.
    const r = probePython({ argv: [process.execPath] }, { cwd: dir });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'failed');
    assert.ok(r.detail.length > 0);
});

test('Tailwind CLI is found in node_modules, or reported missing', () => {
    assert.equal(findTailwind(dir), null);
    const cli = join(dir, 'node_modules', '@tailwindcss', 'cli');
    mkdirSync(join(cli, 'dist'), { recursive: true });
    writeFileSync(join(cli, 'package.json'), JSON.stringify({ version: '4.0.0', bin: { tailwindcss: './dist/index.mjs' } }));
    assert.equal(findTailwind(dir), null, 'bin file missing');
    writeFileSync(join(cli, 'dist', 'index.mjs'), '');
    assert.deepEqual(findTailwind(dir), { bin: join(cli, 'dist', 'index.mjs'), version: '4.0.0' });
});

test('busy ports are detected, and a free one is suggested', async () => {
    const server = createServer();
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    try {
        assert.deepEqual(await checkPort('127.0.0.1', port), { ok: false, code: 'EADDRINUSE', message: (await checkPort('127.0.0.1', port)).message });
        assert.equal(await canConnect('127.0.0.1', port), true);
        const free = await nextFreePort('127.0.0.1', port);
        assert.ok(free > port);
    } finally {
        server.close();
    }
    assert.equal((await checkPort('127.0.0.1', port)).ok, true);
    assert.equal((await checkPort('definitely-not-a-host.invalid', 8000)).ok, false);
});
