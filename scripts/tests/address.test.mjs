import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lanUrls, localUrl, parseAddress, parseArgs, probeHost } from '../dev/address.mjs';

test('default and port-only addresses', () => {
    assert.deepEqual(parseAddress(''), { host: '127.0.0.1', port: 8000, ipv6: false, everywhere: false, arg: '127.0.0.1:8000' });
    assert.equal(parseAddress('9000').arg, '127.0.0.1:9000');
    assert.equal(parseAddress(':8001').arg, '127.0.0.1:8001');
});

test('IPv4, hostnames and every-interface addresses', () => {
    const all = parseAddress('0.0.0.0:9000');
    assert.equal(all.arg, '0.0.0.0:9000');
    assert.equal(all.everywhere, true);
    assert.equal(localUrl(all), 'http://localhost:9000/');
    assert.equal(parseAddress('localhost:8000').arg, 'localhost:8000');
    assert.equal(parseAddress('0.0.0.0').arg, '0.0.0.0:8000');
    assert.equal(parseAddress('my-box.local:8080').arg, 'my-box.local:8080');
});

test('IPv6 with and without brackets', () => {
    const v6 = parseAddress('[::1]:8000');
    assert.equal(v6.host, '::1');
    assert.equal(v6.ipv6, true);
    assert.equal(v6.arg, '[::1]:8000');
    assert.equal(localUrl(v6), 'http://[::1]:8000/');
    assert.equal(parseAddress('[::1]').arg, '[::1]:8000');
    assert.equal(parseAddress('::1').arg, '[::1]:8000');
    const any = parseAddress('[::]:9000');
    assert.equal(any.everywhere, true);
    assert.equal(probeHost(any), '::1');
    // Link-local addresses with a zone id are valid IPv6.
    assert.equal(parseAddress('[fe80::1%eth0]:8000').arg, '[fe80::1%eth0]:8000');
    assert.match(parseAddress('[nope]:80').error, /not a valid IPv6/);
});

test('rejects anything that could smuggle shell syntax or extra arguments', () => {
    for (const bad of ['8000;calc', '8000 && rm -rf /', '127.0.0.1:8000 --noreload', '$(whoami):80', '`id`', 'host|x:80', '127.0.0.1:80"', "a'b:80"]) {
        assert.ok(parseAddress(bad).error, `should reject ${bad}`);
    }
    assert.match(parseAddress('127.0.0.1:0').error, /valid port/);
    assert.match(parseAddress('127.0.0.1:70000').error, /valid port/);
    assert.match(parseAddress('127.0.0.1:http').error, /valid port/);
});

test('LAN URLs only when listening on every interface', () => {
    const ifaces = {
        eth0: [
            { address: '192.168.1.5', family: 'IPv4', internal: false },
            { address: 'fe80::1', family: 'IPv6', internal: false },
            { address: '2001:db8::5', family: 'IPv6', internal: false },
        ],
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    };
    assert.deepEqual(lanUrls(parseAddress('127.0.0.1:8000'), ifaces), []);
    assert.deepEqual(lanUrls(parseAddress('0.0.0.0:9000'), ifaces), ['http://192.168.1.5:9000/']);
    assert.deepEqual(lanUrls(parseAddress('[::]:9000'), ifaces), ['http://192.168.1.5:9000/', 'http://[2001:db8::5]:9000/']);
    // Node 18 reported family as a number.
    assert.deepEqual(lanUrls(parseAddress('0.0.0.0:1'), { x: [{ address: '10.0.0.2', family: 4, internal: false }] }), ['http://10.0.0.2:1/']);
});

test('command-line arguments', () => {
    assert.deepEqual(parseArgs(['--help']), { help: true });
    assert.equal(parseArgs(['--', '0.0.0.0:9000'], {}).address.arg, '0.0.0.0:9000');
    assert.equal(parseArgs([], { DJANGO_ADDR: '8005' }).address.arg, '127.0.0.1:8005');
    assert.equal(parseArgs([], { DJANGO_ADDR: '8005' }).source, 'DJANGO_ADDR');
    assert.equal(parseArgs(['9001'], { DJANGO_ADDR: '8005' }).address.port, 9001);
    assert.match(parseArgs(['--bogus'], {}).error, /Unknown option/);
    assert.match(parseArgs(['1', '2'], {}).error, /one address/);
    assert.match(parseArgs([], { DJANGO_ADDR: 'x y' }).error, /not a valid/);
});
