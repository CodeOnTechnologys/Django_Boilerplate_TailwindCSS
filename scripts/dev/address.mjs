/**
 * Parses and validates the address `npm run dev` serves on.
 *
 * Accepted forms (the same ones `manage.py runserver` takes, plus a few conveniences):
 *   8000                 port only, on 127.0.0.1
 *   0.0.0.0:9000         IPv4 and port
 *   localhost:8000       hostname and port
 *   [::1]:8000  [::]:80  IPv6 in brackets, with port
 *   [::1]  ::1  ::       IPv6 without port (port 8000)
 *   0.0.0.0  localhost   host without port (port 8000)
 *
 * Anything else is rejected before a process is started, so the value can never smuggle
 * extra arguments or shell syntax into the Django command.
 */
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 8000;

const HOSTNAME = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

function parsePort(text) {
    if (!/^\d{1,5}$/.test(text)) return null;
    const n = Number(text);
    return n >= 1 && n <= 65535 ? n : null;
}

/**
 * Returns { host, port, ipv6, arg, everywhere } on success or { error } on failure.
 *   host        the bare host (no brackets)
 *   arg         the value to hand to runserver: "127.0.0.1:8000" or "[::1]:8000"
 *   everywhere  true for 0.0.0.0 / :: (listening on every interface)
 */
export function parseAddress(input) {
    const raw = String(input ?? '').trim();
    if (!raw) return parseAddress(`${DEFAULT_HOST}:${DEFAULT_PORT}`);

    let host;
    let portText;
    const bracket = raw.match(/^\[([^\]]*)\](?::(.*))?$/);
    if (bracket) {
        [, host, portText] = bracket;
        if (isIP(host) !== 6) return { error: `"${host}" is not a valid IPv6 address` };
    } else if (/^\d+$/.test(raw)) {
        host = DEFAULT_HOST;
        portText = raw;
    } else if ((raw.match(/:/g) ?? []).length > 1) {
        // Several colons and no brackets: a bare IPv6 address, never "address:port".
        host = raw;
        if (isIP(host) !== 6) return { error: `"${raw}" is not a valid address. Put IPv6 addresses in brackets: [::1]:8000` };
    } else if (raw.includes(':')) {
        const i = raw.lastIndexOf(':');
        host = raw.slice(0, i) || DEFAULT_HOST; // ":8000" means 127.0.0.1, as with runserver
        portText = raw.slice(i + 1);
    } else {
        host = raw;
    }

    if (bracket || isIP(host) === 6) {
        // validated above
    } else if (isIP(host) !== 4 && !HOSTNAME.test(host)) {
        return { error: `"${host}" is not a valid host name or IP address` };
    }

    let port = DEFAULT_PORT;
    if (portText !== undefined) {
        port = parsePort(portText);
        if (port === null) return { error: `"${portText}" is not a valid port (use a number from 1 to 65535)` };
    }

    const ipv6 = isIP(host) === 6;
    const everywhere = host === '0.0.0.0' || host === '::';
    return { host, port, ipv6, everywhere, arg: `${ipv6 ? `[${host}]` : host}:${port}` };
}

/** "http://127.0.0.1:8000/" — brackets IPv6, and shows "localhost" for 0.0.0.0 / ::. */
export function localUrl({ host, port, ipv6, everywhere }) {
    if (everywhere) return `http://localhost:${port}/`;
    return `http://${ipv6 ? `[${host}]` : host}:${port}/`;
}

/** Addresses other devices on the network can use, when listening on every interface. */
export function lanUrls({ port, everywhere, ipv6 }, interfaces = networkInterfaces()) {
    if (!everywhere) return [];
    const urls = [];
    for (const i of Object.values(interfaces).flat()) {
        if (!i || i.internal) continue;
        const family = typeof i.family === 'number' ? `IPv${i.family}` : i.family;
        if (family === 'IPv4') urls.push(`http://${i.address}:${port}/`);
        // [::] listens on IPv6 too; link-local (fe80::) addresses need a zone id, so skip them.
        else if (ipv6 && family === 'IPv6' && !/^fe80:/i.test(i.address)) urls.push(`http://[${i.address}]:${port}/`);
    }
    return [...new Set(urls)];
}

/** The address to probe to see whether the server accepts connections. */
export function probeHost({ host, everywhere }) {
    if (host === '0.0.0.0') return '127.0.0.1';
    if (host === '::') return '::1';
    return everywhere ? '127.0.0.1' : host;
}

/**
 * Reads the command line: an optional address and -h/--help.
 * Returns { help } | { error } | { address, source }.
 */
export function parseArgs(argv, env = process.env) {
    const rest = [];
    for (const a of argv) {
        if (a === '-h' || a === '--help') return { help: true };
        if (a === '--') continue;
        if (a.startsWith('-') && !/^-?\d/.test(a)) return { error: `Unknown option ${a}` };
        rest.push(a);
    }
    if (rest.length > 1) return { error: `Expected one address, got ${rest.length}: ${rest.join(' ')}` };
    const value = rest[0] ?? env.DJANGO_ADDR ?? '';
    const source = rest[0] ? 'argument' : env.DJANGO_ADDR ? 'DJANGO_ADDR' : 'default';
    const address = parseAddress(value);
    if (address.error) return { error: address.error, value, source };
    return { address, source };
}
