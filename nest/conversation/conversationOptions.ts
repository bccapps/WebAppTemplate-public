/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ModuleMetadata, Type } from '@nestjs/common';
import type { ConversationAdminRoutesOptions } from './admin/ConversationAdminController';
import type { HostHandlers, TicketStore } from './core/kits/nest';
import type { HandlerName } from './host/lazyHandlers';
import type { ConversationInboundOptions } from './inbound/inboundOptions';
import type { ConversationNotifyOptions, ConversationNotifyRoutesOptions } from './notify/notifyOptions';
import type { ConversationTelegramOptions } from './telegram/telegramOptions';
import { resolveParticipantRule, resolveTicketRoutes, type ConversationHumanSession, type ConversationParticipantRule, type ConversationTicketRoutesOptions, type ResolvedTicketRoutes } from './tickets/ticketPorts';
import type {
  ConversationDirectory,
  ConversationLog,
  ConversationParticipantErasure,
  ConversationPrefs,
  ConversationSecretStore,
  ConversationStepUp,
  ConversationTargetResolver,
} from './ports';

/** `routes.channels` as an app gives it. */
export interface ConversationChannelRoutesOptions {
  /** The human-session rule (default `StandardHumanSession`); one rule for every route family: the same class as `routes.tickets.humanSession` when both are on. */
  humanSession?: Type<ConversationHumanSession>;
}

/** `ConversationModule.forRoot(options)`. */
export interface ConversationModuleOptions {
  /** Mandatory: the app's adapter (active, admin, language, verified e-mail). */
  directory: Type<ConversationDirectory>;
  /** Modules the directory and the app's ports depend on. */
  imports?: ModuleMetadata['imports'];
  ports?: {
    /** Default: none, every secret read fails closed (`SECRET_STORE_MISSING`). */
    secretStore?: Type<ConversationSecretStore>;
    /** Default: none; a lot that needs a proof refuses without it. */
    stepUp?: Type<ConversationStepUp>;
    /** Default: `vtrace`. */
    log?: Type<ConversationLog>;
    /** Default: none. */
    prefs?: Type<ConversationPrefs>;
  };
  /**
   * The app's gate handlers (`checkAnswer`, `consumeProof`, `applyAnswer`, `dispatchOutcome`, `notifyTicket`, `resolved`…), one class.
   * They are resolved lazily at the first call, so a handler may inject `ConversationHost` (which needs the handlers to be built). Default (lot CX0): the
   * module's `ConversationApiHandlers`, which serve the questions of `ConversationApi` (an app class of its own delegates its `q:` conversations to it).
   */
  handlers?: Type<HostHandlers>;
  /**
   * The handler names the class defines as CLASS FIELDS (`checkAnswer = async () => …`, an arrow function): they are own properties of an instance,
   * invisible before it exists, so they are forwarded only when listed here. Methods need nothing. A field handler that is not listed throws at the
   * first handler call (never silently « no handler »).
   */
  handlerFields?: readonly HandlerName[];
  /** Resolves the address of a delivery (see `ConversationTargetResolver`). */
  targets?: Type<ConversationTargetResolver>;
  /**
   * How an account is named in the core and back (default `u:<userId>`): used by the tickets routes, the erasure (the participant to revoke) and
   * `ConversationRegistry.ask`. `userOf` must undo `idOf` (checked at setup).
   */
  participants?: ConversationParticipantRule;
  /** Called for each SHARED conversation a person is erased from, so the app can redact that person's parts of the shared state (see `ConversationParticipantErasure`). */
  participantErasure?: Type<ConversationParticipantErasure>;
  /**
   * An app with its OWN ticket tables passes its `TicketStore` (it must pass `describeTicketStoreConformance` of the vendored kit): the
   * module then does not register `vcc_ticket`. Default: the kit's `TypeOrmTicketStore` on `vcc_ticket`.
   */
  ticketStore?: Type<TicketStore>;
  /**
   * HTTP route families, each OFF by default (a module that exposes nothing unasked). `tickets`: `GET /api/v1/conversation/me/tickets`, `GET …/:id`,
   * `POST …/:id/answer` for the signed-in person (`true`, or its options: human-session rule, surfaces, step-up methods). Needs the
   * kit's own ticket table: refused together with `ticketStore`. When several families are on they share ONE human-session rule.
   */
  routes?: {
    tickets?: boolean | ConversationTicketRoutesOptions;
    /**
     * `GET /api/v1/conversation/me/channels`, `POST …/telegram/link-code`, `DELETE …/telegram/links/:linkId` for the signed-in person (`true`, or its options:
     * human-session rule). Needs the Telegram services of the module (always registered).
     */
    channels?: boolean | ConversationChannelRoutesOptions;
    /**
     * `GET|PUT /api/v1/conversation/me/prefs`, `GET|POST …/me/webpush`, `POST …/me/webpush/unsubscribe`, `GET …/me/notices`, `POST …/me/notices/:id/read` for the signed-in
     * person (`true`, or its options: human-session rule). Needs the notification services of the module (always registered).
     */
    notify?: boolean | ConversationNotifyRoutesOptions;
    /**
     * `GET /api/v1/admin/conversation/channels`, `PATCH …/users/:userId/channels/:channel` for an ACTIVE administrator (`true`, or its options: the app's own
     * channel names listed beside the notifier's and Telegram). Lot CX0.
     */
    admin?: boolean | ConversationAdminRoutesOptions;
  };
  /** The Telegram connector and link services (bot list, files, HTTP client, lease and link limits); every key is optional. */
  telegram?: ConversationTelegramOptions;
  /** The notification lot (notifier, in-app box, Web Push, e-mail, webhook, caps, retention); every key is optional, a notifier without channels still fills the in-app box. */
  notify?: ConversationNotifyOptions;
  /**
   * The webhook channels (lots C9.1 e-mail inbound, C9.2 Slack): the app's instances (`instances`, a source read at start-up and every 30 s), Slack's HTTP
   * client, the e-mail options. Present = the public route `POST /api/v1/conversation/raw-webhooks/<channel>/<instance>[/<route>]` exists; absent = none.
   */
  inbound?: ConversationInboundOptions;
  /** The kit's tick poller and the maintenance loops on worker processes. Default true; tests turn it off and drive the services. */
  background?: boolean;
}

/** The options once defaults are applied (injected as `CONVERSATION_OPTIONS`). */
export interface ConversationRuntimeOptions {
  background: boolean;
  /** True when the module registers `vcc_ticket` (the app gave no ticket store of its own). */
  kitTickets: boolean;
  /** `routes.tickets` with its defaults, or null when the family is off. */
  tickets: ResolvedTicketRoutes | null;
  /** The account <-> participant id rule. */
  participants: ConversationParticipantRule;
}

export function resolveConversationOptions(options: ConversationModuleOptions): ConversationRuntimeOptions {
  const tickets = resolveTicketRoutes(options.routes?.tickets);
  if (tickets !== null && options.ticketStore !== undefined) throw new Error('[conversation] routes.tickets reads the kit\'s own ticket table (vcc_ticket): it cannot be combined with a ticketStore of the app');
  return { background: options.background !== false, kitTickets: options.ticketStore === undefined, tickets, participants: resolveParticipantRule(options.participants) };
}
