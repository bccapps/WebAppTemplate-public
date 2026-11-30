/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The inline nodes the kit draws: nothing outside this list ever reaches the DOM (contract §8, L1). */
export type Inline = {
    t: 'text';
    v: string;
} | {
    t: 'strong';
    c: Inline[];
} | {
    t: 'em';
    c: Inline[];
} | {
    t: 'del';
    c: Inline[];
} | {
    t: 'code';
    v: string;
} | {
    t: 'link';
    href: string;
    c: Inline[];
};
/** Parses the inline markdown of the core's `md` markup into the allow-listed nodes: never HTML, never an automatic link. */
export declare function parseInline(src: string): Inline[];
