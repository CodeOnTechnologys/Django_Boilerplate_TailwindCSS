/**
 * Turns a child process's output chunks into lines.
 *
 * - Chunks are decoded as UTF-8 with a StringDecoder, so a character split across two
 *   chunks is never garbled.
 * - "\r\n" (Python on Windows) ends a line like "\n". A bare "\r" inside a line means the
 *   line was redrawn (progress output), so only its last version is kept.
 * - A line without a newline is held briefly; if nothing follows within `idleMs`, it is
 *   flushed as a *partial* line. That is how prompts such as "(Pdb) " or "Continue? [y/N] "
 *   show up. If more text for that line arrives later, it comes out marked as a
 *   *continuation*, so it can be printed right after the partial text.
 */
import { StringDecoder } from 'node:string_decoder';

const lastVersion = (line) => line.replace(/\r+$/, '').split('\r').pop();

export class LineBuffer {
    /**
     * @param {(text: string, info: { cont: boolean, open: boolean }) => void} onLine
     */
    constructor(onLine, { idleMs = 150 } = {}) {
        this.onLine = onLine;
        this.idleMs = idleMs;
        this.decoder = new StringDecoder('utf8');
        this.pending = '';
        this.continuing = false; // the next text continues a partial line already flushed
        this.timer = null;
    }

    push(chunk) {
        const text = typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
        if (!text) return;
        this.#cancel();
        const parts = (this.pending + text).split('\n');
        this.pending = parts.pop();
        for (const part of parts) this.#emit(lastVersion(part), false);
        if (this.pending) this.timer = setTimeout(() => this.#flushPartial(), this.idleMs);
    }

    /** Emits whatever is left (call when the process closes). */
    flush() {
        this.#cancel();
        this.pending += this.decoder.end();
        if (this.pending) this.#flushPartial(true);
    }

    dispose() {
        this.#cancel();
    }

    /** `cont`: the text continues a line already shown. `open`: no newline yet (a prompt). */
    #emit(text, open) {
        const cont = this.continuing;
        this.continuing = open;
        this.onLine(text, { cont, open });
    }

    #flushPartial(final = false) {
        this.timer = null;
        const text = lastVersion(this.pending);
        this.pending = '';
        // At the very end there is nothing left to continue, so it is a whole line.
        this.#emit(text, !final);
        if (final) this.continuing = false;
    }

    #cancel() {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }
}
