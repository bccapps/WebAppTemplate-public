/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { WebhookConnector } from './connector.js';
export type { WebhookConnectorOptions, WebhookGuardOptions, WebhookSecretStore } from './connector.js';
export { ENVELOPE_SCHEMA, buildEnvelope } from './envelope.js';
export type { EnvelopeAnswerOn, EnvelopeAttachment, EnvelopeOutcome, WebhookEnvelope } from './envelope.js';
export { HEADER_IDEMPOTENCY, HEADER_SIGNATURE, HEADER_TIMESTAMP, MIN_SECRET_CHARS, SIGNATURE_VERSION, WEBHOOK_SECRET_PREFIX, generateWebhookSecret, signWebhook, verifyWebhookSignature, } from './signature.js';
export type { SignatureRefusal, SignatureVerdict } from './signature.js';
