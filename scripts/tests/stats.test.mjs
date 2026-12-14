import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUCKET_MS, createStats } from '../dev/stats.mjs';

const clock = (start = 1_000_000) => {
    let t = start;
    const now = () => t;
    now.advance = (ms) => (t += ms);
    return now;
};

test('counts requests by method, status class and code', () => {
    const stats = createStats(clock());
    const req = (method, status) => stats.apply('web', { kind: 'request', method, path: '/', status });
    req('GET', 200);
    req('GET', 200);
    req('POST', 302);
    req('GET', 404);
    req('DELETE', 500);
    const r = stats.requests;
    assert.equal(r.total, 5);
    assert.deepEqual(r.methods, { GET: 3, POST: 1, DELETE: 1 });
    assert.deepEqual([r.classes[2], r.classes[3], r.classes[4], r.classes[5]], [2, 1, 1, 1]);
    assert.equal(r.codes[200], 2);
    assert.equal(stats.errors, 1); // the 500
});

test('an error log, its traceback and the 500 count as one incident', () => {
    const now = clock();
    const stats = createStats(now);
    stats.apply('web', { kind: 'log', level: 'error', text: 'Internal Server Error: /x' });
    stats.apply('web', { kind: 'trace', part: 'start' });
    stats.apply('web', { kind: 'trace', part: 'exception', text: 'ValueError: boom' });
    stats.apply('web', { kind: 'request', method: 'GET', path: '/x', status: 500 });
    assert.equal(stats.errors, 1);
    now.advance(5000);
    stats.apply('web', { kind: 'log', level: 'error', text: 'again' });
    assert.equal(stats.errors, 2);
    assert.equal(stats.lastError, 'again');
    stats.apply('web', { kind: 'log', level: 'warning', text: 'careful' });
    assert.equal(stats.warnings, 1);
});

test('tracks Django starts, reloads and reload duration', () => {
    const now = clock();
    const stats = createStats(now);
    const first = stats.apply('web', { kind: 'ready', url: 'u' });
    assert.equal(first.first, true);
    assert.equal(stats.django.state, 'running');
    stats.apply('web', { kind: 'reload', file: 'D:\\p\\views.py' });
    assert.equal(stats.django.state, 'reloading');
    assert.equal(stats.django.file, 'views.py');
    now.advance(420);
    const second = stats.apply('web', { kind: 'ready', url: 'u' });
    assert.equal(second.first, false);
    assert.equal(second.took, 420);
    assert.equal(stats.django.reloads, 1);
    assert.deepEqual(stats.django.reloadMs, [420]);
});

test('tracks CSS builds, rebuilds and errors', () => {
    const stats = createStats(clock());
    assert.equal(stats.apply('css', { kind: 'css-built', ms: 80, took: '80ms' }).first, true);
    stats.apply('css', { kind: 'css-error', text: 'Error: x' });
    assert.equal(stats.css.state, 'error');
    assert.equal(stats.apply('css', { kind: 'css-built', ms: 10, took: '10ms' }).first, false);
    assert.deepEqual([stats.css.builds, stats.css.errors, stats.css.totalMs, stats.css.state], [2, 1, 90, 'built']);
});

test('activity buckets cover the last minute, oldest first', () => {
    const now = clock();
    const stats = createStats(now);
    const hit = () => stats.apply('web', { kind: 'request', method: 'GET', path: '/', status: 200 });
    hit();
    now.advance(BUCKET_MS * 3);
    hit();
    hit();
    const a = stats.activity();
    assert.equal(a.length, 12);
    assert.equal(a.at(-1), 2);
    assert.equal(a.at(-4), 1);
    now.advance(120_000);
    assert.deepEqual(stats.activity(), new Array(12).fill(0));
    assert.equal(stats.requests.peakPerMin, 3);
});

test('startup duration and uptime', () => {
    const now = clock();
    const stats = createStats(now);
    assert.equal(stats.startupMs(), null);
    now.advance(1400);
    stats.readyAt = now();
    now.advance(600);
    assert.equal(stats.startupMs(), 1400);
    assert.equal(stats.uptime(), 2000);
});
