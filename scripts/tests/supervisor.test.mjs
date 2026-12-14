// Runs small Node scripts as stand-ins for Django and Tailwind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { supervise } from '../dev/supervisor.mjs';

const node = (code) => ({ file: process.execPath, args: ['-e', code], options: {} });
const FOREVER = 'setInterval(() => {}, 1000); console.log("up")';

function start(specs, opts = {}) {
    const output = {};
    const exits = [];
    const sup = supervise(specs, {
        inputTarget: null,
        onOutput: (name, _stream, chunk) => (output[name] = (output[name] ?? '') + chunk),
        onExit: (e) => {
            exits.push(e);
            opts.onExit?.(e, sup);
        },
    });
    return { sup, output, exits };
}

test('reports which process failed, with its exit code, and stops the other', async () => {
    const { sup, exits, output } = start(
        [
            { name: 'css', ...node(FOREVER) },
            { name: 'web', ...node('console.error("boom"); setTimeout(() => process.exit(3), 100)') },
        ],
        { onExit: (e, s) => e.name === 'web' && s.stop() },
    );
    const all = await sup.done;
    await sup.settled();
    assert.equal(exits[0].name, 'web');
    assert.equal(exits[0].code, 3);
    assert.equal(exits[0].killed, false);
    assert.equal(all.length, 2);
    assert.equal(all.find((e) => e.name === 'css').killed, true);
    assert.match(output.web, /boom/);
    assert.deepEqual(sup.alive(), []);
});

test('a program that does not exist is reported as an error, not a hang', async () => {
    const { sup, exits } = start(
        [
            { name: 'css', ...node(FOREVER) },
            { name: 'web', file: 'definitely-not-a-real-program-xyz', args: [], options: {} },
        ],
        { onExit: (_e, s) => s.stop() },
    );
    await sup.done;
    await sup.settled();
    const web = exits.find((e) => e.name === 'web');
    assert.equal(web.error?.code, 'ENOENT');
});

test('stop() ends everything, including grandchildren', async () => {
    // The "server" starts a child of its own, like Werkzeug's reloader.
    const parent = `
        const { spawn } = require('node:child_process');
        const kid = spawn(process.execPath, ['-e', ${JSON.stringify(FOREVER)}], { stdio: 'inherit' });
        console.log('kid ' + kid.pid);
        setInterval(() => {}, 1000);`;
    const { sup, output } = start([{ name: 'web', ...node(parent) }]);
    while (!/kid \d+/.test(output.web ?? '')) await new Promise((r) => setTimeout(r, 50));
    const kid = Number(output.web.match(/kid (\d+)/)[1]);
    sup.stop('SIGTERM');
    await sup.done;
    await sup.settled();
    await new Promise((r) => setTimeout(r, 200));
    assert.throws(() => process.kill(kid, 0), 'grandchild should be gone');
});

test('output arrives per process and per stream', async () => {
    const { sup, output } = start([
        { name: 'css', ...node('process.stdout.write("a\\nb"); process.stderr.write("c\\n")') },
        { name: 'web', ...node('console.log("✔ ünïcode")') },
    ]);
    await sup.done;
    assert.equal(output.css.split('').sort().join('').trim(), '\nabc'.split('').sort().join('').trim());
    assert.match(output.web, /✔ ünïcode/);
});
