/**
 * Everything the dashboard counts during a session. `apply()` takes parser events and
 * updates the counters; it also adds a few facts to the event (e.g. how long a reload
 * took) that the renderer shows.
 */

/** Error or warning lines this close together count as one incident (a log line + its traceback). */
const INCIDENT_MS = 750;
/** Request activity is kept per bucket for the sparkline. */
export const BUCKET_MS = 5000;
export const BUCKETS = 12; // one minute

export function createStats(now = Date.now) {
    const stats = {
        startedAt: now(),
        readyAt: null,
        django: { state: 'starting', version: '', starts: 0, reloads: 0, reloadStartedAt: null, reloadMs: [], file: '' },
        css: { state: 'starting', version: '', builds: 0, lastMs: null, totalMs: 0, errors: 0 },
        requests: { total: 0, methods: {}, classes: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, codes: {}, times: [], peakPerMin: 0 },
        errors: 0,
        warnings: 0,
        lastError: '',
        lastWarning: '',
        lastErrorAt: 0,
        lastWarningAt: 0,

        uptime: () => now() - stats.startedAt,
        startupMs: () => (stats.readyAt ? stats.readyAt - stats.startedAt : null),

        error(message) {
            const t = now();
            if (t - stats.lastErrorAt > INCIDENT_MS) stats.errors += 1;
            stats.lastErrorAt = t;
            if (message) stats.lastError = message;
        },
        warning(message) {
            const t = now();
            if (t - stats.lastWarningAt > INCIDENT_MS) stats.warnings += 1;
            stats.lastWarningAt = t;
            if (message) stats.lastWarning = message;
        },

        /** Request counts per BUCKET_MS for the last BUCKETS buckets, oldest first. */
        activity(t = now()) {
            const counts = new Array(BUCKETS).fill(0);
            for (const at of stats.requests.times) {
                const age = Math.floor((t - at) / BUCKET_MS);
                if (age >= 0 && age < BUCKETS) counts[BUCKETS - 1 - age] += 1;
            }
            return counts;
        },

        apply(source, ev) {
            if (!ev) return ev;
            const t = now();
            switch (ev.kind) {
                case 'request': {
                    const r = stats.requests;
                    r.total += 1;
                    r.methods[ev.method] = (r.methods[ev.method] ?? 0) + 1;
                    const cls = Math.floor(ev.status / 100);
                    r.classes[cls] = (r.classes[cls] ?? 0) + 1;
                    r.codes[ev.status] = (r.codes[ev.status] ?? 0) + 1;
                    r.times.push(t);
                    while (r.times.length && t - r.times[0] > BUCKET_MS * BUCKETS) r.times.shift();
                    r.peakPerMin = Math.max(r.peakPerMin, r.times.filter((at) => t - at <= 60_000).length);
                    if (ev.status >= 500) stats.error(`${ev.method} ${ev.path} returned ${ev.status}`);
                    break;
                }
                case 'trace':
                    if (ev.part === 'exception') stats.error(ev.text);
                    else if (ev.part === 'start') stats.error('');
                    break;
                case 'log':
                    if (ev.level === 'error') stats.error(ev.text);
                    else if (ev.level === 'warning') stats.warning(ev.text);
                    break;
                case 'checks':
                    if (!ev.ok) stats.warning(ev.text);
                    break;
                case 'version':
                    stats.django.version = ev.version;
                    break;
                case 'reload':
                    stats.django.state = 'reloading';
                    stats.django.reloadStartedAt = t;
                    stats.django.file = ev.file.split(/[\\/]/).pop();
                    break;
                case 'ready': {
                    const d = stats.django;
                    d.starts += 1;
                    ev.first = d.starts === 1;
                    if (!ev.first) {
                        d.reloads += 1;
                        if (d.reloadStartedAt) {
                            ev.took = t - d.reloadStartedAt;
                            d.reloadMs.push(ev.took);
                        }
                    }
                    d.reloadStartedAt = null;
                    d.state = 'running';
                    break;
                }
                case 'css-version':
                    stats.css.version = ev.version;
                    break;
                case 'css-built':
                    stats.css.builds += 1;
                    stats.css.lastMs = ev.ms;
                    stats.css.totalMs += ev.ms;
                    stats.css.state = 'built';
                    ev.first = stats.css.builds === 1;
                    break;
                case 'css-error':
                    stats.css.errors += 1;
                    stats.css.state = 'error';
                    stats.error(ev.text);
                    break;
                default:
                    break;
            }
            return ev;
        },
    };
    return stats;
}

export const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
