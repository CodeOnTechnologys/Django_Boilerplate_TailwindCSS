import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCssParser, createWebParser } from '../dev/parser.mjs';

// Real lines captured from runserver_plus (Werkzeug) and Django 5.2 on Windows.
test('request lines, with Werkzeug colors and either log format', () => {
    const parse = createWebParser();
    assert.deepEqual(parse('127.0.0.1 - - [14/Dec/2026 10:21:26] "GET / HTTP/1.1" 200 -\r'), {
        kind: 'request', method: 'GET', path: '/', status: 200, bytes: null, asset: false,
    });
    const colored = parse('127.0.0.1 - - [14/Dec/2026 10:21:26] "\x1b[33mGET /nope HTTP/1.1\x1b[0m" 404 -');
    assert.equal(colored.status, 404);
    assert.equal(colored.path, '/nope');
    const django = parse('[14/Dec/2026 10:21:26] "POST /api/items/ HTTP/1.1" 201 512');
    assert.equal(django.method, 'POST');
    assert.equal(django.bytes, 512);
    assert.equal(parse('::1 - - [14/Dec/2026 10:21:26] "GET /static/css/tailwind.css HTTP/1.1" 200 -').asset, true);
});

test('the "Not Found" twin lines are hidden (the request line shows the 404)', () => {
    const parse = createWebParser();
    assert.equal(parse('Not Found: /nope'), null);
    assert.equal(parse('2026-12-14 10:21:26,755 WARNING Not Found: /nope'), null);
});

test('a message printed by both Django and the project logger is shown once', () => {
    const parse = createWebParser();
    assert.deepEqual(parse('Forbidden (CSRF cookie not set.): /login/'), { kind: 'log', level: 'warning', text: 'Forbidden (CSRF cookie not set.): /login/' });
    assert.equal(parse('2026-12-14 10:21:26,755 WARNING Forbidden (CSRF cookie not set.): /login/'), null);
    // …in either order
    assert.equal(parse('2026-12-14 10:21:27,000 ERROR Internal Server Error: /boom/').level, 'error');
    assert.equal(parse('Internal Server Error: /boom/'), null);
});

test('startup chatter, version, checks, ready and PIN', () => {
    const parse = createWebParser();
    for (const noise of ['\x1b[31m\x1b[1mWARNING: This is a development server. Do not use it in a production deployment.\x1b[0m', ' * Running on http://127.0.0.1:8123', ' * Restarting with stat', 'Performing system checks...', 'Quit the server with CTRL-BREAK.', ' * Debugger is active!']) {
        assert.equal(parse(noise), null, noise);
    }
    assert.deepEqual(parse("Django version 5.2.20, using settings 'x.settings'"), { kind: 'version', version: '5.2.20' });
    assert.equal(parse('System check identified no issues (0 silenced).').ok, true);
    assert.equal(parse('System check identified some issues:').ok, false);
    assert.deepEqual(parse('Development server is running at http://127.0.0.1:8123/'), { kind: 'ready', url: 'http://127.0.0.1:8123/' });
    assert.deepEqual(parse('Starting development server at http://127.0.0.1:8000/'), { kind: 'ready', url: 'http://127.0.0.1:8000/' });
    assert.deepEqual(parse(' * Debugger PIN: 860-968-251'), { kind: 'pin', pin: '860-968-251' });
});

test('reloads from Werkzeug and from Django runserver', () => {
    const parse = createWebParser();
    assert.deepEqual(parse(" * Detected change in 'D:\\proj\\dashboard\\urls.py', reloading"), { kind: 'reload', file: 'D:\\proj\\dashboard\\urls.py' });
    assert.deepEqual(parse('/srv/app/views.py changed, reloading.'), { kind: 'reload', file: '/srv/app/views.py' });
});

test('tracebacks: frames (own vs library), code, markers, chains and the exception', () => {
    const parse = createWebParser();
    const lines = [
        'Traceback (most recent call last):',
        '  File "D:\\proj\\myenv\\Lib\\site-packages\\django\\core\\handlers\\exception.py", line 55, in inner',
        '    response = get_response(request)',
        '  File "D:\\proj\\dashboard\\views\\dashboard.py", line 12, in index',
        '    raise ValueError("boom")',
        '    ^^^^^^^^^^^^^^^^^^^^^^^^',
        'ValueError: boom',
    ];
    const ev = lines.map(parse);
    assert.equal(ev[0].part, 'start');
    assert.equal(ev[1].part, 'frame');
    assert.equal(ev[1].library, true);
    assert.equal(ev[2].part, 'code');
    assert.equal(ev[2].library, true);
    assert.deepEqual([ev[3].part, ev[3].library, ev[3].line, ev[3].func], ['frame', false, 12, 'index']);
    assert.equal(ev[4].library, false);
    assert.equal(ev[5].part, 'marker');
    assert.deepEqual([ev[6].part, ev[6].type, ev[6].message], ['exception', 'ValueError', 'boom']);
    // after the exception, normal parsing resumes
    assert.equal(parse('127.0.0.1 - - [x] "GET / HTTP/1.1" 500 -').kind, 'request');
});

test('chained tracebacks stay inside the traceback', () => {
    const parse = createWebParser();
    parse('Traceback (most recent call last):');
    parse('  File "a.py", line 1, in <module>');
    assert.equal(parse('KeyError: 1').part, 'exception');
    assert.equal(parse('Traceback (most recent call last):').part, 'start');
    parse('  File "b.py", line 2, in f');
    assert.equal(parse('django.core.exceptions.ImproperlyConfigured: bad').type, 'django.core.exceptions.ImproperlyConfigured');
});

test('Tailwind: version, build times in any unit, and errors', () => {
    const parse = createCssParser();
    assert.deepEqual(parse('\x1b[3m\x1b[1m\x1b[34m≈\x1b[39m\x1b[22m\x1b[23m tailwindcss \x1b[34mv4.3.5\x1b[39m'), { kind: 'css-version', version: 'v4.3.5' });
    assert.deepEqual(parse('Done in \x1b[34m100ms\x1b[39m'), { kind: 'css-built', took: '100ms', ms: 100 });
    assert.equal(parse('Done in \x1b[32m582µs\x1b[39m').ms, 0.582);
    assert.equal(parse('Done in 1.2s').ms, 1200);
    assert.equal(parse('Error: Cannot apply unknown utility class `bg-nope`').kind, 'css-error');
    // Tailwind v4's error box: only the message counts, once.
    const boxed = ['Error:', '┌', '│ Error: Cannot apply unknown utility class `x`', '└'].map(parse).filter(Boolean);
    assert.deepEqual(boxed, [{ kind: 'css-error', text: 'Error: Cannot apply unknown utility class `x`' }]);
    assert.equal(parse('  at input.css:3:5').kind, 'css-detail');
    assert.equal(parse('Done in 9ms').kind, 'css-built');
    assert.equal(parse('  indented but fine').kind, 'text');
});
