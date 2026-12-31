"use strict";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// Newline framing of the JSON-RPC stream, bounded: a line longer than `maxLineBytes` is discarded up to its newline (counted, never
// buffered whole), so a daemon (or whoever writes to the socket) that never sends a newline, or sends a huge one, cannot grow memory
// nor block the lines behind it. A bound given as a function is read at each piece (the socket raises it while a long answer is awaited). Empty lines are skipped, a trailing carriage return is removed.
Object.defineProperty(exports, "__esModule", { value: true });
exports.LineReader = void 0;
class LineReader {
    #max;
    #onLine;
    #onOversize;
    #parts = [];
    #size = 0;
    #discarding = false;
    constructor(maxLineBytes, onLine, onOversize) {
        this.#max = typeof maxLineBytes === 'number' ? () => maxLineBytes : maxLineBytes;
        this.#onLine = onLine;
        this.#onOversize = onOversize;
    }
    /** Feeds one chunk of the stream (it may hold several lines, or the middle of one). */
    push(chunk) {
        let start = 0;
        while (start <= chunk.length) {
            const newline = chunk.indexOf(0x0a, start);
            const end = newline === -1 ? chunk.length : newline;
            this.#take(chunk.subarray(start, end));
            if (newline === -1)
                return;
            this.#finish();
            start = newline + 1;
        }
    }
    #take(piece) {
        if (this.#discarding || piece.length === 0)
            return;
        this.#size += piece.length;
        if (this.#size > this.#max()) {
            this.#discarding = true;
            this.#parts = [];
            this.#size = 0;
            this.#onOversize();
            return;
        }
        this.#parts.push(Buffer.from(piece));
    }
    #finish() {
        const parts = this.#parts;
        const wasDiscarding = this.#discarding;
        this.#parts = [];
        this.#size = 0;
        this.#discarding = false;
        if (wasDiscarding || parts.length === 0)
            return;
        const line = Buffer.concat(parts).toString('utf8').replace(/\r$/, '');
        if (line !== '')
            this.#onLine(line);
    }
}
Object.defineProperty(exports, "LineReader", { enumerable: true, get: function () { return LineReader; } });
