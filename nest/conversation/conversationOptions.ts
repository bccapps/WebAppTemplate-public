/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ModuleMetadata, Type } from '@nestjs/common';
import type { HostHandlers, TicketStore } from './core/kits/nest';
import type { HandlerName } from './host/lazyHandlers';
import type {
  ConversationDirectory,
  ConversationLog,
  ConversationPrefs,
  ConversationSecretStore,
  ConversationStepUp,
  ConversationTargetResolver,
} from './ports';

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
   * They are resolved lazily at the first call, so a handler may inject `ConversationHost` (which needs the handlers to be built).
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
   * An app with its OWN ticket tables passes its `TicketStore` (it must pass `describeTicketStoreConformance` of the vendored kit): the
   * module then does not register `vcc_ticket`. Default: the kit's `TypeOrmTicketStore` on `vcc_ticket`.
   */
  ticketStore?: Type<TicketStore>;
  /** The kit's tick poller and the maintenance loops on worker processes. Default true; tests turn it off and drive the services. */
  background?: boolean;
}

/** The options once defaults are applied (injected as `CONVERSATION_OPTIONS`). */
export interface ConversationRuntimeOptions {
  background: boolean;
  /** True when the module registers `vcc_ticket` (the app gave no ticket store of its own). */
  kitTickets: boolean;
}

export function resolveConversationOptions(options: ConversationModuleOptions): ConversationRuntimeOptions {
  return { background: options.background !== false, kitTickets: options.ticketStore === undefined };
}
