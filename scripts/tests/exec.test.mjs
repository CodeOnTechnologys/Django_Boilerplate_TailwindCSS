import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { resolveExecutable, spawnSpec, splitCommand } from '../dev/exec.mjs';

const dir = mkdtempSync(join(tmpdir(), 'devexec-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('splitCommand honors quotes and keeps backslashes', () => {
    assert.deepEqual(splitCommand('py -3'), ['py', '-3']);
    assert.deepEqual(splitCommand('"C:\\Program Files\\Python312\\python.exe" -X utf8'), ['C:\\Program Files\\Python312\\python.exe', '-X', 'utf8']);
    assert.deepEqual(splitCommand("  python3   '-c'  ''  "), ['python3', '-c', '']);
    assert.deepEqual(splitCommand('python; rm -rf /'), ['python;', 'rm', '-rf', '/']); // no shell meaning, just words
    assert.throws(() => splitCommand('"unterminated'), /unbalanced/);
});

test('resolveExecutable searches PATH with PATHEXT on Windows', () => {
    writeFileSync(join(dir, 'tool.exe'), '');
    writeFileSync(join(dir, 'shim.cmd'), '');
    const env = { Path: `C:\\nowhere;${dir}`, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
    assert.equal(resolveExecutable('tool', { env, platform: 'win32' }), join(dir, 'tool.exe'));
    assert.equal(resolveExecutable('shim', { env, platform: 'win32' }), join(dir, 'shim.cmd'));
    assert.equal(resolveExecutable('missing', { env, platform: 'win32' }), null);
    assert.equal(resolveExecutable(join(dir, 'tool'), { env, platform: 'win32' }), join(dir, 'tool.exe'));
});

test('resolveExecutable needs the executable bit on POSIX', { skip: process.platform === 'win32' && 'POSIX permissions' }, () => {
    writeFileSync(join(dir, 'runme'), '#!/bin/sh\n');
    writeFileSync(join(dir, 'noexec'), '');
    chmodSync(join(dir, 'runme'), 0o755);
    chmodSync(join(dir, 'noexec'), 0o644);
    const env = { PATH: dir };
    assert.equal(resolveExecutable('runme', { env, platform: 'linux' }), join(dir, 'runme'));
    assert.equal(resolveExecutable('noexec', { env, platform: 'linux' }), null);
});

test('spawnSpec runs normal programs directly, never through a shell', () => {
    const spec = spawnSpec('/usr/bin/python3', ['manage.py', 'runserver_plus', '[::1]:8000'], { platform: 'linux' });
    assert.deepEqual(spec, { file: '/usr/bin/python3', args: ['manage.py', 'runserver_plus', '[::1]:8000'], options: {} });
    const win = spawnSpec('C:\\Program Files\\Python\\python.exe', ['manage.py'], { platform: 'win32' });
    assert.equal(win.file, 'C:\\Program Files\\Python\\python.exe');
});

test('spawnSpec quotes .cmd/.bat files for cmd.exe and refuses expandable characters', () => {
    const spec = spawnSpec('C:\\Users\\me\\.pyenv\\shims\\python.bat', ['manage.py', 'runserver_plus', '127.0.0.1:8000'], { platform: 'win32', env: { ComSpec: 'C:\\Windows\\system32\\cmd.exe' } });
    assert.equal(spec.file, 'C:\\Windows\\system32\\cmd.exe');
    assert.deepEqual(spec.args.slice(0, 3), ['/d', '/s', '/c']);
    assert.equal(spec.args[3], '"C:\\Users\\me\\.pyenv\\shims\\python.bat manage.py runserver_plus 127.0.0.1:8000"');
    assert.equal(spec.options.windowsVerbatimArguments, true);
    const spaced = spawnSpec('C:\\My Tools\\py.cmd', ['a&b'], { platform: 'win32', env: {} });
    assert.equal(spaced.args[3], '""C:\\My Tools\\py.cmd" "a&b""');
    assert.throws(() => spawnSpec('x.bat', ['%PATH%'], { platform: 'win32', env: {} }), /can't safely pass/);
    assert.throws(() => spawnSpec('x.bat', ['a"b'], { platform: 'win32', env: {} }), /can't safely pass/);
});
