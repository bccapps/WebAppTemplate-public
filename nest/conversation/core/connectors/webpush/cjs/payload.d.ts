/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Redactor, RenderPlan } from '../../core/cjs/index.js';
/** What the service worker receives (JSON, UTF-8, then encrypted): `showNotification(title, { body, tag, data: { url } })`. */
export interface NotificationPayload {
    readonly title: string;
    readonly body: string;
    readonly url?: string;
    readonly tag: string;
}
export declare const TITLE_MAX_CHARS = 120;
export declare const BODY_MAX_CHARS = 1000;
export declare const URL_MAX_CHARS = 512;
/** At most `max` code points, the last one `…` when something was cut. */
export declare function cutChars(text: string, max: number): string;
/**
 * A click target the app can open, in its NORMALISED form (what the service worker will see is what was checked): a path of the app
 * (`/…`, not `//`), resolved as a browser would (dot segments, `%2e`) and kept as `pathname + search + hash` (a result that starts
 * with `//` is refused: `/..//host` would become a protocol-relative link); or an absolute `https` URL of the app's own origin when
 * it is declared (its path never starts with `//` either: `https://app//host` is refused; `url.href`: `HTTPS://APP:443/x` and `https:app/x` come back as `https://app/x`; a URL whose scheme is not http(s)
 * has the origin `null`, which no declared origin equals). Anything else is dropped.
 */
export declare function safeClickUrl(candidate: string | undefined, appOrigin: string | undefined): string | undefined;
export interface NotificationContext {
    readonly tag: string;
    readonly defaultTitle: string;
    readonly appOrigin: string | undefined;
}
/** The notification for a plan, or undefined when it has no words to show (buttons or files only). */
export declare function notificationOf(plan: RenderPlan, context: NotificationContext): NotificationPayload | undefined;
/**
 * The notification with its title, body and link masked by `redact`. The link is judged AGAIN afterwards (a host redactor may rewrite
 * it into a foreign or unsafe target) and dropped when it no longer passes. The tag is an opaque hash: never redacted.
 */
export declare function redactedNotification(payload: NotificationPayload, redact: Redactor, appOrigin: string | undefined): NotificationPayload;
/** The payload as UTF-8 JSON that fits `maxBytes`: the body is halved until it does (the title and the link are bounded well below any usable limit). Undefined when even an empty body does not fit. */
export declare function fitPayload(payload: NotificationPayload, maxBytes: number): Buffer | undefined;
