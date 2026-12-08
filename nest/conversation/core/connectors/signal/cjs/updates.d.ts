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
type Raw = Record<string, unknown>;
/** What the connector hands the host for a notification: a parsed update, plus the account the daemon named (`daemonAccount`) when it did. */
export type SignalParsedUpdate = ParsedUpdate & {
    readonly daemonAccount?: string;
};
/** What a known notification shape holds: the envelope and, when the daemon named it, the account. */
interface ReadNotification {
    readonly envelope: Raw;
    readonly account?: string;
}
/**
 * Reads the two shapes of a `receive` notification, or null for any other. Automatic (`on-start`, `on-connection`):
 * `params: { envelope, account? }`. Manual (after `subscribeReceive`): `params: { subscription: <integer>, result: { envelope, account? } }`,
 * and nothing else beside them: a mix of both, a non-integer subscription or a non-text account is an unknown shape.
 */
export declare function readNotification(notification: unknown): ReadNotification | null;
/** The account a notification names (`account`, either shape), or undefined: none named, or an unknown shape. For the poller's account check. */
export declare const daemonAccountOf: (notification: unknown) => string | undefined;
/**
 * One `receive` notification, either shape. Anything that is not a `receive` notification is `UNSUPPORTED_NOTIFICATION`, a `receive` of an
 * unknown shape `UNKNOWN_SHAPE`, another account's `OTHER_ACCOUNT`, one that names no account in `multiAccount` mode `NO_ACCOUNT`. The account
 * the notification named, when it did, is on the update as `daemonAccount`.
 */
export declare function parseNotification(notification: unknown, site: UpdateSite, context: ParseContext): SignalParsedUpdate;
/**
 * A verified body: the batch `poll()` built (`{ kind, notifications, skipped, dropped }`). Any other shape is one `ignored` (never a
 * throw). Lines the poller could not read (`skipped`) and lines the transport dropped (`dropped`) are each reported once.
 */
export declare function parseSignalBody(body: unknown, site: UpdateSite, context: ParseContext): SignalParsedUpdate[];
export {};
