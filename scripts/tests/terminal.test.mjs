import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { g, plain } from '../ui.mjs';
import { Terminal } from '../dev/terminal.mjs';

/** A fake output stream that records everything written. */
function stream(columns = 100) {
    const s = new EventEmitter();
    s.columns = columns;
    s.out = '';
    s.write = (t) => {
        s.out += t;
        return true;
    };
    return s;
}

test('plain mode: no cursor movement, repeats summarized once', () => {
    const out = stream();
    const term = new Terminal({ stream: out, live: false, status: () => 'STATUS' });
    term.start();
    term.line('10:00:00  [web]  ', 'same', { key: 'k' });
    term.line('10:00:01  [web]  ', 'same', { key: 'k' });
    term.line('10:00:02  [web]  ', 'same', { key: 'k' });
    term.line('10:00:03  [web]  ', 'different');
    term.stop();
    assert.doesNotMatch(out.out, /\x1b\[(1A|2K)/, 'no cursor movement');
    assert.equal(out.out.includes('STATUS'), false, 'no status bar');
    const lines = plain(out.out).split('\n');
    assert.equal(lines[0], '10:00:00  [web]  same');
    assert.match(lines[1], /repeated 2 more times/);
    assert.equal(lines[2], '10:00:03  [web]  different');
});

test('live mode: status bar redrawn under each line, repeats counted in place', () => {
    const out = stream();
    let n = 0;
    const term = new Terminal({ stream: out, live: true, status: () => `STATUS ${++n}`, tickMs: 60_000 });
    term.start();
    term.line('P ', 'hello', { key: 'k' });
    term.line('P ', 'hello', { key: 'k' });
    term.line('P ', 'hello', { key: 'k' });
    assert.ok(out.out.includes('\x1b[1A\r\x1b[2KP hello'), 'previous line rewritten');
    assert.ok(plain(out.out).includes(`P hello ${g.times}3\n`), 'with a ×3 count');
    assert.match(out.out, /STATUS \d+\x1b\[0m$/, 'status bar is the last thing on screen');
    term.stop();
    assert.ok(out.out.endsWith('\r\x1b[2K'), 'status bar cleared on stop');
    term.stop(); // idempotent
});

test('live mode: a prompt suspends the status bar until it is answered', () => {
    const out = stream();
    const term = new Terminal({ stream: out, live: true, status: () => 'BAR', tickMs: 60_000 });
    term.start();
    out.out = '';
    term.prompt('P ', '(Pdb) ');
    term.refresh();
    assert.equal(out.out.includes('BAR'), false);
    assert.ok(out.out.endsWith('(Pdb) '));
    term.continueLine('> views.py(12)');
    assert.ok(out.out.endsWith('> views.py(12)\n\r\x1b[2KBAR\x1b[0m'), 'bar comes back once the line is finished');
    term.stop();
});

test('other output while a prompt is open starts on a new line', () => {
    const out = stream();
    const term = new Terminal({ stream: out, live: false });
    term.prompt('P ', 'Continue? ');
    term.line('Q ', 'css rebuilt');
    assert.equal(out.out, 'P Continue? \nQ css rebuilt\n');
});

test('lines wider than the terminal are not collapsed in place', () => {
    const out = stream(20);
    const term = new Terminal({ stream: out, live: true, status: () => '', tickMs: 60_000 });
    const long = 'x'.repeat(30);
    term.line('', long, { key: 'k' });
    term.line('', long, { key: 'k' });
    assert.equal(out.out.includes('\x1b[1A'), false);
    term.line('', 'next');
    assert.match(plain(out.out), /repeated 1 more time\n/);
});
