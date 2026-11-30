/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParseContext, ParsedUpdate } from '../../core/cjs/index.js';
/** The kind of the batch `poll()` returns and `parseUpdate` reads. */
export declare const BATCH_KIND = "vcc.signal.batch/1";
/** Notifications read from one batch (the poller never hands on more). */
export declare const MAX_NOTIFICATIONS = 500;
/** Who and where a connector speaks for. `account` (the daemon's number) is used only to recognise our own messages, never written out. */
export interface UpdateSite {
    readonly channel: string;
    readonly profile: string;
    readonly instance: string;
    readonly account: string;
    readonly selfUuid?: string;
    /** A daemon with several accounts: every notification must say which one it is for (`params.account`), else it is ignored `NO_ACCOUNT`. */
    readonly multiAccount?: boolean;
}
/** One `receive` notification: another account's (multi-account daemon) is `OTHER_ACCOUNT`, one that names none in `multiAccount` mode `NO_ACCOUNT`; anything that is not a notification with an envelope is ignored. */
export declare function parseNotification(notification: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate;
/**
 * A verified body: the batch `poll()` built (`{ kind, notifications, skipped, dropped }`). Any other shape is one `ignored` (never a
 * throw). Lines the poller could not read (`skipped`) and lines the transport dropped (`dropped`) are each reported once.
 */
export declare function parseSignalBody(body: unknown, site: UpdateSite, context: ParseContext): ParsedUpdate[];
