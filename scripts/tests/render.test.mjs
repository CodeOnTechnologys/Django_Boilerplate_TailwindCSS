// Colors and symbols are decided when ui.mjs is imported (from NO_COLOR, UI_ASCII, …),
// so each case renders in a fresh Node process with its own environment.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const ui = new URL('../ui.mjs', import.meta.url).href;
const render = new URL('../dev/render.mjs', import.meta.url).href;
const stats = new URL('../dev/stats.mjs', import.meta.url).href;

/** Runs `body` (an async function body with ui, r and makeStats in scope) and returns its stdout. */
function run(env, body) {
    const code = `
        const ui = await import(${JSON.stringify(ui)});
        const r = await import(${JSON.stringify(render)});
        const { createStats } = await import(${JSON.stringify(stats)});
        const makeStats = () => {
            const st = createStats();
            st.apply('web', { kind: 'version', version: '5.2.20' });
            st.apply('web', { kind: 'ready', url: 'http://127.0.0.1:8000/' });
            st.apply('css', { kind: 'css-built', ms: 84, took: '84ms' });
            for (const [m, c] of [['GET', 200], ['GET', 200], ['POST', 302], ['GET', 404], ['GET', 500]]) st.apply('web', { kind: 'request', method: m, path: '/', status: c });
            st.apply('web', { kind: 'log', level: 'warning', text: 'careful' });
            st.readyAt = st.startedAt + 1400;
            return st;
        };
        ${body}`;
    const clean = { ...process.env };
    for (const k of ['NO_COLOR', 'FORCE_COLOR', 'UI_ASCII', 'UI_UNICODE', 'COLORTERM', 'CI']) delete clean[k];
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...clean, ...env }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
}

const INFO = `{ name: 'Django Boilerplate', url: 'http://127.0.0.1:8000/', lan: [], everywhere: false, port: 8000, admin: 'management/',
    python: { version: '3.12.7', label: 'venv' }, django: { version: '5.2.20' }, tailwind: { version: '4.3.5' },
    css: { input: 'static_src/input.css', output: 'static/css/tailwind.css' } }`;

test('NO_COLOR: no escape codes anywhere', () => {
    const out = run({ NO_COLOR: '1' }, `
        const stream = { columns: 100 };
        const st = makeStats();
        const lines = [...r.banner(${INFO}, stream), r.statusBar(st, 100), ...r.summary(st, { title: 'Stopped', stream }),
            ...r.failure({ title: 'Boom', lines: ['x'], hints: ['fix it'] }, stream), r.prefix('web') + r.requestLine({ method: 'GET', path: '/', status: 404, bytes: 2048 }, 100),
            r.renderEvent({ kind: 'text', text: '\\x1b[32mcolored by the tool\\x1b[0m' }, { width: 100, stats: st })];
        console.log(lines.join('\\n'));`);
    assert.doesNotMatch(out, /\x1b/);
    assert.match(out, /\[web\] {2}GET {4}404 {2}\/ +2\.0 kB/);
    assert.match(out, /colored by the tool/);
});

test('UI_ASCII: only ASCII characters', () => {
    const out = run({ UI_ASCII: '1', NO_COLOR: '1' }, `
        const stream = { columns: 90 };
        const st = makeStats();
        console.log([...r.banner(${INFO}, stream), r.statusBar(st, 90), ...r.summary(st, { title: 'Stopped', stream })].join('\\n'));`);
    assert.doesNotMatch(out, /[^\x00-\x7f]/, 'non-ASCII character found');
    assert.match(out, /\+- \* Django Boilerplate -/);
});

test('panels: every line has the same visible width, with or without colors', () => {
    for (const env of [{ NO_COLOR: '1' }, { FORCE_COLOR: '3' }, { FORCE_COLOR: '1' }]) {
        const out = run(env, `
            const st = makeStats();
            for (const cols of [60, 80, 120]) {
                const stream = { columns: cols };
                for (const p of [r.banner(${INFO}, stream), r.summary(st, { title: 'Stopped', stream }),
                                 r.failure({ title: 'Boom', lines: ['a very long line '.repeat(12)], hints: ['another long hint '.repeat(8)] }, stream)]) {
                    const widths = new Set(p.map((l) => ui.visibleLength(l)));
                    console.log([cols, widths.size, Math.max(...widths)].join(' '));
                }
            }`);
        for (const line of out.trim().split('\n')) {
            const [cols, distinct, widest] = line.split(' ').map(Number);
            assert.equal(distinct, 1, `uneven panel at ${cols} columns (${JSON.stringify(env)})`);
            assert.ok(widest <= Math.max(66, cols), `panel ${widest} wider than ${cols} columns`);
        }
    }
});

test('status bar never exceeds the terminal width and keeps the essentials', () => {
    const out = run({ FORCE_COLOR: '3' }, `
        const st = makeStats();
        for (const cols of [30, 50, 70, 90, 120, 200]) console.log([cols, ui.visibleLength(r.statusBar(st, cols)), JSON.stringify(ui.plain(r.statusBar(st, cols)))].join(' '));`);
    for (const line of out.trim().split('\n')) {
        const [cols, len] = line.split(' ').map(Number);
        assert.ok(len <= cols - 1, `status bar is ${len} wide at ${cols} columns`);
        if (cols >= 70) assert.match(line, /Django running.*CSS built/);
    }
    assert.match(out, /200 \d+ ".*2xx 2.*3xx 1.*4xx 1.*5xx 1.*GET 4.*POST 1.*1.*1.*up /);
});

test('traceback frames from your code are highlighted, library frames dimmed', () => {
    const out = run({ FORCE_COLOR: '1' }, `
        const st = makeStats();
        const own = r.renderEvent({ kind: 'trace', part: 'frame', file: 'D:/p/views.py', line: 12, func: 'index', library: false, text: '  File "D:/p/views.py", line 12, in index' }, { width: 100, stats: st });
        const lib = r.renderEvent({ kind: 'trace', part: 'frame', file: 'x/site-packages/y.py', line: 1, func: 'f', library: true, text: '  File "x/site-packages/y.py", line 1, in f' }, { width: 100, stats: st });
        const exc = r.renderEvent({ kind: 'trace', part: 'exception', type: 'ValueError', message: 'boom', text: 'ValueError: boom' }, { width: 100, stats: st });
        console.log(JSON.stringify([own, lib, exc]));`);
    const [own, lib, exc] = JSON.parse(out);
    assert.match(own, /\x1b\[1m.*D:\/p\/views\.py/, 'own file in bold');
    assert.match(own, /\x1b\[33m12/, 'line number in yellow');
    assert.ok(lib.startsWith('\x1b[2m'), 'library frame dimmed');
    assert.match(exc, /ValueError/);
    assert.match(exc, /boom/);
});

test('usage text lists the address forms and switches', () => {
    const out = run({ NO_COLOR: '1' }, `console.log(r.usage().join('\\n'));`);
    for (const needle of ['0.0.0.0:9000', '[::1]:8000', 'DJANGO_ADDR', 'PYTHON', 'NO_COLOR', 'UI_ASCII', 'UI_ANIMATE']) assert.ok(out.includes(needle), needle);
});
