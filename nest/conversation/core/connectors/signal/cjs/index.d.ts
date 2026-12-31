/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { SignalAccountGuard } from './accountGuard.js';
export { DEFAULT_SEND_SPACING_MS, MAX_QUEUED, MIN_SEND_SPACING_MS, SignalConnector } from './connector.js';
export type { ConnectorDiagnostics, PendingChallenge, SignalConnectorOptions } from './connector.js';
export { MAX_SOCKET_PATH_BYTES, isLoopbackLiteral, parseSignalEndpoint } from './endpoint.js';
export type { EndpointOptions, SignalEndpoint } from './endpoint.js';
export { SEND_UNCONFIRMED, PROOF_REQUIRED, UNTRUSTED_IDENTITY, backoffMs, interpretSendReply, pollCodeOf } from './failures.js';
export type { SendInterpretation } from './failures.js';
export { INBOUND_MAX_CHARS, boundText, commandOf, dropControls } from './format.js';
export { isInstanceLabel, isPhoneNumber, isSignalTimestamp, looksLikePhoneNumber, messageRawId, updateRawId, userRawId, uuidOf } from './ids.js';
export { MAX_DOWNLOAD_BYTES, attachmentRefOf, parseAttachmentRef, replyBytesOf } from './files.js';
export { LineReader } from './lineReader.js';
export { ACCOUNT_MISMATCH, MAX_LINE_CHARS, MIN_SPACING_MS, POLL_WAIT_MS, SignalPollError, decodeLines } from './poller.js';
export type { PollHealth, SignalBatch } from './poller.js';
export { MAX_CHUNKS, MAX_TEXT_UNITS, SEND_TIMEOUT_MS, recipientOf } from './sender.js';
export { SignalSocketTransport, connectSignalTransport } from './socket.js';
export type { ReceiveMode, SocketOptions } from './socket.js';
export { isSafeAncestor, isSafeUnixSocket, isTrustedEntry } from './socketSafety.js';
export type { EntryStat, SocketTrust } from './socketSafety.js';
export { isSignalTransport } from './transport.js';
export type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport, TransportCode } from './transport.js';
export { BATCH_KIND, MAX_NOTIFICATIONS, daemonAccountOf, parseNotification, parseSignalBody, readNotification } from './updates.js';
export type { SignalParsedUpdate } from './updates.js';
