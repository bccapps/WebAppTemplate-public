"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SnapshotUnusableError = exports.CorePoisonedError = exports.LeaseLostError = exports.ConversationBusyError = exports.UnknownConversationError = exports.SchemaRefusedError = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The kit refuses to start: the core's `SCHEMA_VERSION` is outside the accepted range (catalog id `conv.kit.schemaRefused`). */
class SchemaRefusedError extends Error {
    range;
    found;
    id = 'conv.kit.schemaRefused';
    constructor(range, found) {
        super(`conv.kit.schemaRefused: the core schema ${found} is outside the accepted range ${range}`);
        this.range = range;
        this.found = found;
        this.name = 'SchemaRefusedError';
    }
}
exports.SchemaRefusedError = SchemaRefusedError;
/** The conversation does not exist in the snapshot store (`open` it first). */
class UnknownConversationError extends Error {
    conversationId;
    constructor(conversationId) {
        super(`unknown conversation ${conversationId}`);
        this.conversationId = conversationId;
        this.name = 'UnknownConversationError';
    }
}
exports.UnknownConversationError = UnknownConversationError;
/** Another worker holds the conversation's lease and kept it for longer than the wait: the input is not acknowledged, retry. */
class ConversationBusyError extends Error {
    conversationId;
    constructor(conversationId) {
        super(`conversation ${conversationId} is busy (lease held elsewhere)`);
        this.conversationId = conversationId;
        this.name = 'ConversationBusyError';
    }
}
exports.ConversationBusyError = ConversationBusyError;
/** The lease was lost during a cycle (expired and taken over): nothing was saved, the input is not acknowledged. */
class LeaseLostError extends Error {
    conversationId;
    constructor(conversationId) {
        super(`lease of conversation ${conversationId} lost`);
        this.conversationId = conversationId;
        this.name = 'LeaseLostError';
    }
}
exports.LeaseLostError = LeaseLostError;
/** The core threw again after being rebuilt from the last snapshot: the input is not acknowledged. */
class CorePoisonedError extends Error {
    conversationId;
    constructor(conversationId, cause) {
        super(`the core of conversation ${conversationId} is unusable after a rebuild`, { cause });
        this.conversationId = conversationId;
        this.name = 'CorePoisonedError';
    }
}
exports.CorePoisonedError = CorePoisonedError;
/** The stored snapshot cannot be restored (other `CORE_API`, damaged text). */
class SnapshotUnusableError extends Error {
    conversationId;
    constructor(conversationId, cause) {
        super(`the snapshot of conversation ${conversationId} cannot be restored`, { cause });
        this.conversationId = conversationId;
        this.name = 'SnapshotUnusableError';
    }
}
exports.SnapshotUnusableError = SnapshotUnusableError;
