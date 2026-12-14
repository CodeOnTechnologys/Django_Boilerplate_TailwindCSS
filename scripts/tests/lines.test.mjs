import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { LineBuffer } from '../dev/lines.mjs';

const collect = (opts) => {
    const got = [];
    const buf = new LineBuffer((text, info) => got.push([text, info.cont, info.open]), opts);
    return { buf, got };
};

test('splits lines across chunks and handles CRLF', () => {
    const { buf, got } = collect();
    buf.push(Buffer.from('one\r\ntw'));
    buf.push(Buffer.from('o\nthree\r\n'));
    buf.dispose();
    assert.deepEqual(got, [['one', false, false], ['two', false, false], ['three', false, false]]);
});

test('keeps only the last version of a redrawn (\\r) line', () => {
    const { buf, got } = collect();
    buf.push('10%\r50%\r100%\n');
    assert.deepEqual(got, [['100%', false, false]]);
});

test('never splits a multi-byte UTF-8 character', () => {
    const { buf, got } = collect();
    const bytes = Buffer.from('café ✔\n');
    buf.push(bytes.subarray(0, 4)); // cuts "é" in half
    buf.push(bytes.subarray(4));
    assert.deepEqual(got, [['café ✔', false, false]]);
});

test('flushes a prompt after a pause, then marks the rest as its continuation', async () => {
    const { buf, got } = collect({ idleMs: 20 });
    buf.push('(Pdb) ');
    assert.deepEqual(got, []);
    await sleep(60);
    assert.deepEqual(got, [['(Pdb) ', false, true]]);
    buf.push('> views.py(12)index()\nnext\n');
    assert.deepEqual(got.slice(1), [['> views.py(12)index()', true, false], ['next', false, false]]);
    buf.dispose();
});

test('flush() emits the unterminated tail as a whole line on exit', () => {
    const { buf, got } = collect({ idleMs: 10_000 });
    buf.push('last words');
    buf.flush();
    assert.deepEqual(got, [['last words', false, false]]);
});
