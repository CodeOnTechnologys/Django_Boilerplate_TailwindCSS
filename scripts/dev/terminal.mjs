/**
 * Writes log lines, and on a real terminal keeps a one-line status bar pinned below them.
 *
 * Live mode (a TTY, not CI, UI_ANIMATE != 0):
 *   - the status bar is the last line on screen; each log line is written above it
 *   - it refreshes once a second (uptime, activity), never faster
 *   - a line repeated back-to-back is updated in place with a "×N" count
 * Plain mode (pipes, CI, logs):
 *   - no cursor movement at all; lines are written once, in order
 *   - a repeated line is printed once, followed by "↳ repeated N more times"
 *
 * Prompts (a partial line such as "(Pdb) ") are written without a newline and the status
 * bar steps aside until the line is finished, so typing at the prompt is never disturbed.
 */
import { g, plain, s, visibleLength } from '../ui.mjs';

export class Terminal {
    constructor({ stream = process.stdout, live = false, status = null, tickMs = 1000 } = {}) {
        this.stream = stream;
        this.live = live;
        this.status = status; // () => string, the status bar text
        this.tickMs = tickMs;
        this.barShown = false;
        this.openLine = false; // a prompt is waiting for input on the last line
        this.last = null; // { key, text, count, rows } for collapsing repeats
        this.ticker = null;
        this.closed = false;
        this.onResize = () => this.refresh();
    }

    start() {
        if (!this.live || this.ticker) return;
        this.ticker = setInterval(() => this.refresh(), this.tickMs);
        this.ticker.unref?.();
        this.stream.on?.('resize', this.onResize);
        this.refresh();
    }

    /** Removes the status bar and stops refreshing. Safe to call more than once. */
    stop() {
        if (this.ticker) clearInterval(this.ticker);
        this.ticker = null;
        this.stream.off?.('resize', this.onResize);
        this.#flushRepeat();
        this.#clearBar();
        if (this.openLine) this.#write('\n');
        this.openLine = false;
        this.closed = true;
    }

    #write(text) {
        try {
            this.stream.write(text);
        } catch {
            /* stdout closed (EPIPE): nothing more to show */
        }
    }

    #cols() {
        return this.stream.columns || 80;
    }

    #clearBar() {
        if (this.barShown) this.#write('\r\x1b[2K');
        this.barShown = false;
    }

    #drawBar() {
        if (!this.live || this.closed || this.openLine || !this.status) return;
        const text = this.status(this.#cols());
        if (!text) return;
        this.#write(`\r\x1b[2K${text}\x1b[0m`);
        this.barShown = true;
    }

    /** Redraws the status bar (live mode only). */
    refresh() {
        if (!this.live || this.closed || this.openLine) return;
        this.#drawBar();
    }

    /** Prints "↳ repeated N more times" for a repeat that was held back (plain mode). */
    #flushRepeat() {
        const last = this.last;
        if (!last || last.count < 2 || last.inPlace) return;
        this.#clearBar();
        this.#write(`${last.indent}${s('gray', `${g.sub} repeated ${last.count - 1} more ${last.count === 2 ? 'time' : 'times'}`)}\n`);
        last.count = 1;
    }

    /**
     * Writes one full line. `prefix` (time and source tag) is kept separate so repeats can be
     * compared on the message alone; `key` opts the line into repeat collapsing.
     */
    line(prefix, text, { key = null } = {}) {
        if (this.closed) return this.#write(`${prefix}${text}\n`);
        const last = this.last;
        if (key && last && last.key === key && !this.openLine) {
            last.count += 1;
            if (this.live && last.rows === 1 && last.inPlace !== false) {
                // Rewrite the previous line with a count, right above the status bar.
                last.inPlace = true;
                this.#clearBar();
                this.#write(`\x1b[1A\r\x1b[2K${last.full}${s('gray', ` ${g.times}${last.count}`)}\n`);
                this.#drawBar();
            }
            return;
        }
        this.#flushRepeat();
        this.#clearBar();
        if (this.openLine) {
            this.#write('\n');
            this.openLine = false;
        }
        const full = `${prefix}${text}`;
        this.#write(`${full}\n`);
        const rows = Math.max(1, Math.ceil(visibleLength(full) / this.#cols()));
        this.last = key ? { key, full, count: 1, rows, indent: ' '.repeat(visibleLength(prefix)), inPlace: rows === 1 ? undefined : false } : null;
        this.#drawBar();
    }

    /** Writes raw lines (the startup panel, summaries): no prefix, no collapsing. */
    block(lines) {
        this.#flushRepeat();
        this.#clearBar();
        if (this.openLine) this.#write('\n');
        this.openLine = false;
        this.last = null;
        for (const l of lines) this.#write(`${l}\n`);
        this.#drawBar();
    }

    /** Starts a prompt line (no newline); the status bar steps aside until it is finished. */
    prompt(prefix, text) {
        this.#flushRepeat();
        this.#clearBar();
        if (this.openLine) this.#write('\n');
        this.last = null;
        this.#write(`${prefix}${text}`);
        this.openLine = true;
    }

    /** Continues the open prompt line; `open` keeps it open (still no newline). */
    continueLine(text, open = false) {
        if (!this.openLine) {
            // The prompt was interrupted by other output; show the rest on its own line.
            this.#clearBar();
            this.#write(text);
        } else {
            this.#write(text);
        }
        this.openLine = open;
        this.last = null;
        if (!open) {
            this.#write('\n');
            this.#drawBar();
        }
    }
}

/** Plain text of a line, for repeat keys. */
export const keyOf = (source, text) => `${source}\0${plain(text)}`;
