/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export declare class LineReader {
    #private;
    constructor(maxLineBytes: number | (() => number), onLine: (line: string) => void, onOversize: () => void);
    /** Feeds one chunk of the stream (it may hold several lines, or the middle of one). */
    push(chunk: Buffer): void;
}
