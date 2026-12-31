/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { MAX_QUEUED_PER_ROOM, MatrixConnector, homeserverBase } from './connector.js';
export type { MatrixConnectorOptions } from './connector.js';
export { isAccessToken, outcomeOf } from './api.js';
export type { MatrixFailure, MatrixOutcome } from './api.js';
export { MAX_DOWNLOAD_BYTES, attachmentRefOf, mediaOf, parseAttachmentRef } from './files.js';
export type { Media } from './files.js';
export { backoffMs, failureResult, pollCodeOf } from './failures.js';
export { contentDigest, eventRawId, instanceOfUser, isEventId, isRoomId, isUserId, sameUser, serverOf, txnIdOf } from './ids.js';
export { decodeEntities, escapeHtml, htmlToPlain, isAllowedHref, neutraliseRoomPing, sanitizeMatrixHtml } from './html.js';
export { MAX_CONTENT_BYTES, editContent, fitted, textContent } from './content.js';
export type { MessageContent } from './content.js';
export { UNREADABLE_TTL_MS, activeMembers, directOf, inviteDecision, isClosedAccess } from './rooms.js';
export type { InviteDecision, InvitePolicy, RoomFacts } from './rooms.js';
export { BATCH_KIND, SYNC_FILTER, SYNC_TIMELINE_LIMITS, invitesOf, joinedRooms, nextBatchOf, syncFilter } from './syncBody.js';
export type { BatchEvent, MatrixBatch } from './syncBody.js';
export { MAX_JOINS_PER_POLL, MIN_SPACING_MS, MatrixPollError, SYNC_TIMEOUT_MS } from './syncer.js';
export type { MatrixNotices, PollHealth } from './syncer.js';
export type { MatrixTarget } from './sender.js';
export { parseMatrixBody, parseOneEvent } from './events.js';
export { INBOUND_MAX_CHARS, boundText, commandOf, stripReplyFallback } from './text.js';
