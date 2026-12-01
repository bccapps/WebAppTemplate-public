/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ChannelTarget, DeliveryCards } from './core/connectors/core/cjs';
import type { DeliverRequest } from './core/kits/nest';
import type { DeliveryPrefs, TicketOutcome } from './core/types';

// Ports of the module: the module never imports the private `user` module nor an app's services; the app plugs these in through
// `ConversationModule.forRoot({ directory, ports, targets })`. Each port is a class provided by the app (Nest injects its own dependencies).

/** Mandatory, provided by the app (about 15 lines): who exists, who administers, which language, which verified address. */
export interface ConversationDirectory {
  isActive(userId: number): Promise<boolean>;
  isAdmin(userId: number): Promise<boolean>;
  /** The user's language (`fr`, `en`…), or null. */
  localeOf?(userId: number): Promise<string | null>;
  /** The user's verified e-mail address, or null. Personal data: never traced. */
  verifiedEmailOf?(userId: number): Promise<string | null>;
  /** The ids of the active administrators, read now (`ConversationApi.notifyAdmins`; each id is checked again with `isAdmin` and `isActive`). */
  adminUserIds?(): Promise<number[]>;
  /** Display names for the administrators' views (`GET /api/v1/admin/conversation/channels`): a personal datum, never traced; absent = ids only. */
  displayNames?(userIds: number[]): Promise<Map<number, string>>;
}

/** Codes of a secret that cannot be read. `SECRET_STORE_MISSING`: the app gave no store (every read fails closed). */
export type ConversationSecretErrorCode = 'SECRET_STORE_MISSING' | 'NOT_FOUND' | 'SECRET_UNREADABLE';

/** What `ConversationSecrets.reveal` throws: a code, never the reference nor the cause. */
export class ConversationSecretError extends Error {
  constructor(readonly code: ConversationSecretErrorCode) {
    super(code);
    this.name = 'ConversationSecretError';
  }
}

/**
 * What a secret is FOR (its purpose), named by the module that reads it and checked by the adapter against the kind it stored. A lot that
 * needs a new purpose adds its kind here: a secret saved for one purpose is never handed to another (a bot token is not a push key).
 */
export const CONVERSATION_SECRET_KINDS = {
  /** The token of a Telegram bot. */
  telegramBotToken: 'telegram.botToken',
  /** The VAPID key pair of Web Push. */
  webPushVapid: 'webpush.vapid',
  /** The signing key of a person's webhook (the owner is that person, never `null`). */
  webhookSigningKey: 'webhook.signingKey',
  /** The bot token (`xoxb-…`) of a Slack app installed in one workspace (lot C9.2). */
  slackBotToken: 'slack.botToken',
  /** The signing secret of a Slack app: verifies every webhook of the workspace before anything is read (lot C9.2). */
  slackSigningSecret: 'slack.signingSecret',
  /** The HMAC key shared with an inbound e-mail relay: verifies every mail it posts before anything is read (lot C9.1). */
  emailInboundKey: 'email.inboundKey',
  /** The bot token of a Discord application (lot C9.3): sent in the `Authorization: Bot …` header of the bot's calls only. */
  discordBotToken: 'discord.botToken',
  /**
   * The public key of a Discord application (lot C9.3, 64 hex characters): verifies the Ed25519 signature of every interaction before anything is read.
   * Not a secret, but kept in the same store as the token (one place for the application's credentials, read by reference the same way).
   */
  discordPublicKey: 'discord.publicKey',
  /**
   * The access token of the bot account of a Matrix homeserver (lot C9.4): sent in the `Authorization: Bearer …` header of the account's calls only, never in
   * a URL, a body or a trace. It belongs to ONE account on ONE homeserver (the instance).
   */
  matrixAccessToken: 'matrix.accessToken',
  /**
   * The system-user access token of a WhatsApp business number (lot C9.5, Cloud API): sent in the `Authorization: Bearer …` header of the number's calls
   * only (`graph.facebook.com`), never in a URL, a body or a trace. It belongs to ONE business number (the instance).
   */
  whatsappAccessToken: 'whatsapp.accessToken',
  /** The app secret of the Meta app (lot C9.5): verifies the `X-Hub-Signature-256` of every notification before anything is read. */
  whatsappAppSecret: 'whatsapp.appSecret',
  /** The verify token typed in the webhook configuration (lot C9.5): the only value that makes the `GET` handshake answer (constant time). */
  whatsappVerifyToken: 'whatsapp.verifyToken',
  /**
   * The number (E.164) of the dedicated Signal account the `signal-cli` daemon speaks as (lot C9.6, EXPERIMENTAL): sent to the daemon as `account` and used to
   * recognise the account's own messages, NEVER shown, traced, logged or put in an error. It identifies the hub's account: kept in the secret store like a credential.
   */
  signalAccount: 'signal.account',
  /** The ACI (UUID) of the dedicated Signal account (lot C9.6): recognises the account's own messages, refuses an envoi to itself and names the messages the hub sent. */
  signalSelfUuid: 'signal.selfUuid',
} as const;

export type ConversationSecretKind = (typeof CONVERSATION_SECRET_KINDS)[keyof typeof CONVERSATION_SECRET_KINDS];

/**
 * Reads a secret BY REFERENCE (a bot token, a signing key): the module never stores nor copies one, it reads it where the app keeps it
 * (AgentHub: `SecretService`). The adapter MUST fail closed (throw, never return a value) unless ALL THREE hold:
 *  1. the reference exists;
 *  2. the OWNER matches EXACTLY: `ownerUserId === null` matches only a secret whose owner IS NULL (the operator's), and a number matches only
 *     the secret of THAT user. `null` is never a wildcard, and a number never reaches an operator's secret or another user's;
 *  3. `kind` is the purpose the secret was stored for (`CONVERSATION_SECRET_KINDS`).
 * Any failure (another owner, another kind, an unknown reference, an unreadable value) is thrown without the reference or the value in the
 * error (`ConversationSecrets` reports it as `NOT_FOUND` / `SECRET_UNREADABLE`). AgentHub's adapter MUST read through `SecretService.decryptFor`
 * (it checks the owner, `null` included), NEVER through `decrypt`, which opens any secret. Every adapter must pass
 * `describeSecretStoreConformance` (`testing/secretStore.testkit.ts`).
 */
export interface ConversationSecretStore {
  reveal(ref: string, ownerUserId: number | null, kind: ConversationSecretKind): Promise<string>;
}

/** A way a person proves to be present now (`wallet`, `totp`…): the names are the app's. */
export type ConversationStepUpMethod = string;

/** What a `freshProof` answer binds its proof to: the methods it accepts and the request of the answering session. */
export interface ConversationStepUpContext {
  methods: readonly ConversationStepUpMethod[];
  request: unknown;
}

/**
 * The step-up of the app (AgentHub: `UserStepUpService`). `consume` is true ONCE for an unexpired proof of `userId` issued for exactly
 * `purpose` (`stepUpPurposeOf(conversationId, ticketId)`), false otherwise; it never throws for a bad proof. With `context`, only a proof of one of its methods
 * obtained in the session that sends `context.request`; an implementation that cannot tell that session refuses (fail closed).
 */
export interface ConversationStepUp {
  methods(userId: number): Promise<ConversationStepUpMethod[]>;
  consume(proofId: string, purpose: string, userId: number, context?: ConversationStepUpContext): Promise<boolean>;
}

export type ConversationTraceOutcome = 'ok' | 'violation' | 'info';

/** Where the traces go. Default: `vtrace` (dev and preprod only). Ids and codes only, never a content, a token, an address. */
export interface ConversationLog {
  trace(check: string, outcome: ConversationTraceOutcome, fields?: Record<string, string | number | boolean>): void;
}

/**
 * Optional: the app's delivery preferences of a user (quiet hours, critical bypass, routing). Read by the notifier (`ConversationNotifyPrefs.deliveryPrefsOf`): when it answers, its quiet hours,
 * its bypass and its routing replace those of `conv_user_pref` (the time zone stays the table's).
 */
export interface ConversationPrefs {
  deliveryPrefsOf(userId: number): Promise<DeliveryPrefs | null>;
}

/** Where a delivery goes, as the host knows it (what the core, which names only a participant, cannot say). */
export interface ResolvedDelivery {
  target: ChannelTarget;
  /** The conversation the delivery belongs to: a correlation id, no personal data. */
  conversationId: string;
  /** The ticket behind `question` buttons, the message behind `part` buttons. */
  cards: DeliveryCards;
  /** Host ms after which the signed buttons stop verifying (a ticket's `expiresAt`; a message card: the app's choice). */
  buttonsExpireAt: number;
  /**
   * The connector instance (a bot id, a mailbox) the delivery goes through, handed to the registry as `DeliveryTarget.instance`: a reply leaves
   * through the instance that received the message, so the app keeps it with the conversation. Absent or '' = the channel's default instance
   * (the one registered with `default: true`, or the only one). Part of the reservation key `(channel, instance, recipient, key)`.
   */
  instance?: string;
  /** The account the recipient is, or null: personal rows (`conv_delivery`, `conv_card_handle`) are erased with it. */
  userId: number | null;
  /** The recipient's own id on the channel (a press must come from it): compared with the press, stored keyed. */
  account: string;
  /**
   * Remember the sent messages for the replies (`ConversationMessageRefs`): after `sent` only, one keyed reference per message (the press rule's
   * `sentRawId`) tied to `conversationId` and `subject` (an OPAQUE id of the app, `isOpaqueSubject`), so that an inbound `replyToRef` finds this
   * conversation again. Needs `userId` (a reference row is erased with its account): without one nothing is recorded. Absent = nothing recorded.
   */
  replyRefs?: { subject?: string };
}

/**
 * Extension point (not one of the five ports): resolves the address of a `DeliverRequest`. The core names only a participant and a key;
 * the lot that owns the addresses provides this (the link tables of the Telegram lot, the in-process connector of an app). Without it
 * no delivery has a target (`failed/permanent/NO_TARGET`). May throw: the registry turns it into a transient failure.
 */
export interface ConversationTargetResolver {
  resolve(request: DeliverRequest): Promise<ResolvedDelivery | undefined>;
}

/**
 * Optional app hook: called once for each SHARED conversation a person is erased from (the conversation stays for the other accounts, the core keeps
 * ONE state that cannot be edited per participant), after the person was revoked from the open tickets. A later lot (messaging) redacts the person's
 * parts of the shared state here. It runs BEFORE the person's link is removed, so a throw leaves the erasure retryable (the sweep tries again): it must
 * be idempotent.
 */
export interface ConversationParticipantErasure {
  onParticipantErased(conversationId: string, participantId: string): Promise<void> | void;
}

/**
 * Optional method of the kit's handlers class (the app's `handlers`, else the module's `ConversationApiHandlers`, which implements it): the erasure of an
 * account deleted a question's conversation (`q:<source>:…`) whose only account it was. `outcomes` are what its tickets still owed the app: a `cancelled`
 * outcome (reason `user_deleted`) for each ticket that was open, and the outcome of a closed ticket not yet handed over (`dispatch.state` `pending`). Called
 * once, AFTER the deletion is committed (never inside the erasure's transaction); a throw is traced, never retried (the tickets are gone): idempotent by
 * ticket. A class that does not define it is never called (nothing changes for it).
 */
export interface ConversationQuestionErasureHook {
  onQuestionErased(conversationId: string, outcomes: readonly TicketOutcome[]): Promise<void> | void;
}

export const CONVERSATION_DIRECTORY = Symbol('CONVERSATION_DIRECTORY');
export const CONVERSATION_PARTICIPANT_ERASURE = Symbol('CONVERSATION_PARTICIPANT_ERASURE');
export const CONVERSATION_SECRET_STORE = Symbol('CONVERSATION_SECRET_STORE');
export const CONVERSATION_STEP_UP = Symbol('CONVERSATION_STEP_UP');
export const CONVERSATION_LOG = Symbol('CONVERSATION_LOG');
export const CONVERSATION_PREFS = Symbol('CONVERSATION_PREFS');
export const CONVERSATION_TARGET_RESOLVER = Symbol('CONVERSATION_TARGET_RESOLVER');
/** The resolved options of `forRoot` (`ConversationRuntimeOptions`). */
export const CONVERSATION_OPTIONS = Symbol('CONVERSATION_OPTIONS');
/** The loaded core: the facade's `ConversationCore` and `coreVersions` (`LoadedCore`). */
export const CONVERSATION_CORE = Symbol('CONVERSATION_CORE');
/** The app's `HostHandlers` (the kit's gate handlers), when it gave some. */
export const CONVERSATION_HANDLERS = Symbol('CONVERSATION_HANDLERS');
/** The kit's handlers CLASS the module installed (the app's `handlers`, else `ConversationApiHandlers`): resolved lazily, never at construction. */
export const CONVERSATION_HANDLERS_CLASS = Symbol('CONVERSATION_HANDLERS_CLASS');

/**
 * The purpose a step-up proof must carry to answer a ticket: `conversation.ticket:<length of the conversation id>:<conversation id>:<ticket id>`.
 * A ticket id is only unique per conversation (the kit keys `vcc_ticket` by both), so the purpose names both; the length prefix keeps it
 * unambiguous even though both ids may contain `:` (`q:a` + `b:c` and `q:a:b` + `c` never share a purpose).
 */
export function stepUpPurposeOf(conversationId: string, ticketId: string): string {
  return `conversation.ticket:${conversationId.length}:${conversationId}:${ticketId}`;
}
