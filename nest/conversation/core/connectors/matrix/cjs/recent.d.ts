/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export declare class RecentSet {
    #private;
    constructor(cap: number);
    has(value: string): boolean;
    delete(value: string): void;
    /** Remembers `value` as the newest (an old one is forgotten beyond the cap). */
    add(value: string): void;
}
