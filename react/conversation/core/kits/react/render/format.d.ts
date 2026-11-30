/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Translate } from '../i18n.js';
/** `m:ss` (or `h:mm:ss`): a number, not a sentence. */
export declare function formatDuration(totalSeconds: number): string;
/** A file size in the person's locale (`2 MB`, `1,5 Mo`); a bad language tag falls back to English. */
export declare function formatSize(bytes: number, lang: string): string;
/** The catalogue name of a channel kind; an unknown kind is shown by its identifier (contract §5). */
export declare function channelName(t: Translate, kind: string): string;
export declare function channelList(t: Translate, kinds: string[]): string;
/** An ISO instant for `<time dateTime>`; `undefined` for a value the host gave that is not a date (never throws). */
export declare function isoTime(at: number): string | undefined;
