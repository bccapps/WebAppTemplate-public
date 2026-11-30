/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** `&`, `<` and `>` written as Slack's entities, bare broadcast words defused: plain text made safe for a message or a mrkdwn field. */
export declare function escapePlain(text: string): string;
/**
 * The mrkdwn of a plan, with every angle token that is not a plain http(s) / mailto link written out as text. Text between
 * tokens passes as it is (the core escaped it). A link keeps its exact form, nothing else is ever a Slack control token.
 */
export declare function sanitizeMrkdwn(text: string): string;
/** The address when it is a plain http(s) URL a Slack link may carry (no blank, `<`, `>`, `|`, quote or backslash), else null. */
export declare function safeUrl(url: string | undefined): string | null;
/** `text` cut to `max` UTF-16 units, never inside a surrogate pair, an entity (`&amp;`) or an angle token; the last unit is `…`. */
export declare function cutSafe(text: string, max: number): string;
/**
 * What a person read in a Slack message: mentions, channels, broadcasts and links written out (`<@U1>` → `@U1`,
 * `<!here>` → `@here`, `<https://x|label>` → `label (https://x)`), then the three entities decoded, in that order (a literal
 * `&lt;@U1&gt;` stays the text `<@U1>`), control characters dropped, blank lines kept, trimmed.
 */
export declare function decodeInbound(text: string): string;
/** `text` cut to `max` code points (the last becomes `…`). */
export declare function boundCodePoints(text: string, max: number): string;
