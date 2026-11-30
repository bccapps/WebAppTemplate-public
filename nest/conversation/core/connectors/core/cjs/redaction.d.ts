/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** What replaces a masked secret (core: `SECRET_MASK`). */
export declare const SECRET_MASK = "[secret hidden]";
/** A text in, the same text with known secret shapes masked out. Pure, idempotent. */
export type Redactor = (text: string) => string;
/** `text` with every well-known key / token shape replaced by `SECRET_MASK` (the default `Redactor`). Linear. */
export declare function maskKnownSecrets(text: string): string;
/**
 * A copy of a contract value (a `RenderPlan`) with every string masked: chunks, labels, block texts, attachment names,
 * ids. Masking is idempotent and only touches secret shapes, so an already masked plan comes back equal.
 */
export declare function redactDeep<T>(value: T, redact: Redactor): T;
/**
 * What an anonymised fixture must not contain (docs/connectors.md §6): known secret shapes, e-mail addresses (other
 * than `@example.org` / `@example.com` / `.invalid`) and international phone numbers. Returns the kinds found.
 */
export declare function fixtureLeaks(text: string): string[];
