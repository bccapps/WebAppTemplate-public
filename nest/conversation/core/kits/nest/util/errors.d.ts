/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The kit refuses to start: the core's `SCHEMA_VERSION` is outside the accepted range (catalog id `conv.kit.schemaRefused`). */
export declare class SchemaRefusedError extends Error {
    readonly range: string;
    readonly found: string;
    readonly id = "conv.kit.schemaRefused";
    constructor(range: string, found: string);
}
/** The conversation does not exist in the snapshot store (`open` it first). */
export declare class UnknownConversationError extends Error {
    readonly conversationId: string;
    constructor(conversationId: string);
}
/** Another worker holds the conversation's lease and kept it for longer than the wait: the input is not acknowledged, retry. */
export declare class ConversationBusyError extends Error {
    readonly conversationId: string;
    constructor(conversationId: string);
}
/** The lease was lost during a cycle (expired and taken over): nothing was saved, the input is not acknowledged. */
export declare class LeaseLostError extends Error {
    readonly conversationId: string;
    constructor(conversationId: string);
}
/** The core threw again after being rebuilt from the last snapshot: the input is not acknowledged. */
export declare class CorePoisonedError extends Error {
    readonly conversationId: string;
    constructor(conversationId: string, cause: unknown);
}
/** The stored snapshot cannot be restored (other `CORE_API`, damaged text). */
export declare class SnapshotUnusableError extends Error {
    readonly conversationId: string;
    constructor(conversationId: string, cause: unknown);
}
