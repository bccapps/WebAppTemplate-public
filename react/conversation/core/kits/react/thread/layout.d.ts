/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MessageItem, ThreadItem } from '../types.js';
/** Options of the day separators (`daySeparators`). */
export interface DayOptions {
    /** IANA time zone the days are cut in (default: the reader's own). */
    timeZone?: string;
}
/** Options of the author grouping (`groupAuthors`). */
export interface GroupOptions {
    /** A message more than this long after the previous one starts a new group (default: no limit). */
    windowMs?: number;
    /**
     * The app's own break: `true` starts a new group at `next` even though it follows `previous` of the same author within the window
     * (a card, a deleted message, a message of another kind than text…). It only ever splits a group, never joins two. A predicate that
     * throws is ignored. Keep its identity stable (it is part of what the layout depends on).
     */
    groupBreak?(previous: MessageItem, next: MessageItem): boolean;
}
/** Folding of long messages (`fold`). */
export interface FoldOptions {
    /** Fold a message whose plan text is longer than this many characters (default: never by length). A message with buttons, a streaming one or a deleted one is never folded by length. */
    maxChars?: number;
    /** The app's own decision for one message: `true` folds it, `false` never, `undefined` leaves it to `maxChars`. */
    collapsed?: (item: MessageItem) => boolean | undefined;
}
export interface ThreadRow {
    key: string;
    item: ThreadItem;
    /** The day (`YYYY-MM-DD`) this message opens: a separator goes before it. `null` when none. */
    day: string | null;
    /** Follows a message of the same author (the header collapses). */
    grouped: boolean;
    /** For a host row: the rows of its own `items`, laid out in the same sweep (empty when it has none). */
    rows?: ThreadRow[];
}
export interface LayoutOptions {
    days: DayOptions | false;
    group: GroupOptions | false;
    unreadFromMessageId?: string | undefined;
}
export declare const isMessage: (item: ThreadItem) => item is MessageItem;
/** The stable key of an item of the thread. */
export declare function itemKey(item: ThreadItem): string;
/** `YYYY-MM-DD` of an instant in a time zone (the reader's when none); `null` for a value that is not a date or a zone Intl does not know. */
export declare function dayKey(at: number, timeZone?: string): string | null;
/** Whole days from `from` to `to` (two `YYYY-MM-DD` keys); `null` when either is unreadable. */
export declare function dayDistance(from: string, to: string): number | null;
/** Every item the kit draws itself, in order, the rows of the app (`HostItem`) opened up: what scrolling, reading and counting look at. */
export declare function flattenItems(items: ThreadItem[]): ThreadItem[];
/** Where the separators and the collapsed headers go: a pure function of the items and the options. */
export declare function layoutRows(items: ThreadItem[], options: LayoutOptions): ThreadRow[];
/** Whether a message is folded: the app's decision first, then the length of its plan's text. */
export declare function isFolded(item: MessageItem, options: FoldOptions | false): boolean;
