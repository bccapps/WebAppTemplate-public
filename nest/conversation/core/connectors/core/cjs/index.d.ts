/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export type { ChannelTarget, Connector, DeleteRequest, EditRequest, ExecuteOutcome, ExecuteRequest, HttpAnswer, InboundEnvelope, SeenRequest, ParseContext, ParsedUpdate, SignedButton, } from './connector.js';
export { MAX_ANSWER_BODY, httpAnswerOf, isHttpAnswer } from './httpAnswer.js';
export { PRESS_SECRET, SecretRef, isSecretRef, pressOriginOf, pressSecretOf, revealSecret } from './secret.js';
export type { PressOrigin } from './secret.js';
export { PreAuthenticatedDoor, createPreAuthenticatedDoor } from './preauth.js';
export type { PreAuthenticatedDoorOptions, PreAuthenticatedOptions } from './preauth.js';
export { KeyedSerialQueue, QUEUE_FULL, SerialQueue } from './queue.js';
export { constantTimeEqual, decodeJsonBody, headerOf, hmacSignature, isVerified, verifyEd25519, verifyHmacSignature, withinReplayWindow } from './webhook.js';
export type { HmacSignatureCheck, SignatureEncoding, VerifiedUpdate, VerifiedVia, WebhookRefusal, WebhookRequest, WebhookVerdict } from './webhook.js';
export { DEFAULT_MAX_WEBHOOK_BYTES, MAX_RECEIPT_REFS, ingestPolled, ingestWebhook, withIdentity } from './ingest.js';
export type { IngestOptions, IngestRefusal, IngestResult, IngestedUpdate, SenderIdentity } from './ingest.js';
export { DEFAULT_ACK_TIMEOUT_MS, MAX_ACK_TIMEOUT_MS, acknowledgePress } from './acknowledge.js';
export type { AcknowledgeOptions } from './acknowledge.js';
export { SENDER_LABEL_MAX, cleanSenderLabel, isChannelRef, isLangTag, normalizeLang, withCheckedMeta } from './inboundMeta.js';
export type { InboundMeta } from './inboundMeta.js';
export { resolvePress } from './press.js';
export type { CardResolver, PressDeps, PressInput, PressRefusal, PressResult, ResolvedCard } from './press.js';
export { ButtonCodec, MAX_BUTTON_INDEX, MAX_BUTTON_PAYLOAD_BYTES, audienceOf, isAudience, signPlanButtons } from './buttons.js';
export type { ButtonRefusal, ButtonVerdict, CardAddress, CardHandle, DeliveryCards, SignedButtons, SignedButtonsRefusal } from './buttons.js';
export { HKDF_LABEL_HANDLES, HKDF_LABEL_REFS, HmacMac, MIN_MAC_CHARS, deriveKey, hkdfLabelButtonMac, hmacBase64url } from './mac.js';
export type { MacKey, MacPort, MacSignature } from './mac.js';
export { ChannelRefHasher, isChannelKind, namespacedUpdateRef } from './refs.js';
export { SECRET_MASK, fixtureLeaks, maskKnownSecrets, redactDeep } from './redaction.js';
export type { Redactor } from './redaction.js';
export { ConnectorTracer, looksRandom, sanitizeFields } from './trace.js';
export type { TraceFields, TraceInput, TraceLevel, TraceRecord, TraceSink } from './trace.js';
export { checkReachable, checkResolved, embeddedIpv4, isAddressRefused, isAlwaysBlockedAddress, isBlockedAddress, isLocalName, validateTargetUrl } from './netGuard.js';
export type { AddressGuard, NetGuardCode, UrlVerdict } from './netGuard.js';
export { HTTP_ERROR_CODES, defaultAddressGuard, fetchHttpClient, guardedHttpClient, guardedLookup, httpFailure, isHttpErrorCode, isRetryableRequest, safeHttpClient } from './http.js';
export type { HttpClient, HttpErrorCode, HttpMethod, HttpRequest, HttpResponse } from './http.js';
export { classifyHttp, failedResult, isDeliveryCode, isSafeCode, retryAfterMsOf, sanitizeResult, sentResult } from './delivery.js';
export { SEEN_EMOJI, SEEN_TIMEOUT_MS, markEach } from './seen.js';
export { fileNameOf, mimeOf, multipartBody, readPlanFiles } from './upload.js';
export type { FilePort, MultipartBody, MultipartFile, UploadFile } from './upload.js';
export { DEFAULT_DOWNLOAD_DEADLINE_MS, MAX_DOWNLOAD_DEADLINE_MS, boundedFetch, downloadFile, fileAddressOn, refusedFetch } from './download.js';
export type { AttachmentFetch, DownloadSource, DownloadSpan, FetchAttachmentOptions } from './download.js';
export { ConnectorRegistry, DEFAULT_MAX_INSTANCES_PER_CHANNEL } from './registry.js';
export type { DeliverPort, DeliveryHost, DeliveryRecord, DeliveryTarget, RegisterOptions, RegistryOptions } from './registry.js';
export type * from './types.js';
