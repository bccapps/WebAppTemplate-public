/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommonModule } from '../common/CommonModule';
import { ConversationKitModule, type ConversationKitOptions, type HostHandlers } from './core/kits/nest';
import { ConversationConfig } from './ConversationConfig';
import { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS } from './conversationEntities';
import { resolveConversationOptions, type ConversationModuleOptions } from './conversationOptions';
import { ConversationAccountErasure } from './host/ConversationAccountErasure';
import { ConversationAlarms } from './host/ConversationAlarms';
import { ConversationErasure } from './host/ConversationErasure';
import { ConversationIndexRetention } from './host/ConversationIndexRetention';
import { ConversationRegistry } from './host/ConversationRegistry';
import { ConversationCardResolver } from './host/ConversationCardResolver';
import { ConversationConnectors } from './host/ConversationConnectors';
import { ConversationDeliveryHost } from './host/ConversationDeliveryHost';
import { ConversationHealthContributor } from './host/ConversationHealthContributor';
import { ConversationKeyService } from './host/ConversationKeyService';
import { ConversationSecrets } from './host/ConversationSecrets';
import { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
import { ConversationUserChannels } from './host/ConversationUserChannels';
import { ConversationLogSink, VtraceConversationLog } from './host/conversationTrace';
import { lazyHandlers } from './host/lazyHandlers';
import { loadConversationCore, type LoadedCore } from './host/loadConversationCore';
import { PressBindings } from './host/pressBindings';
import { ConversationChannelsController } from './channels/ConversationChannelsController';
import { CONVERSATION_ADMIN_ROUTES, ConversationAdminController, resolveAdminRoutes } from './admin/ConversationAdminController';
import { ConversationAdminInterceptor } from './admin/ConversationAdminInterceptor';
import { ConversationApi } from './api/ConversationApi';
import { ConversationAnswerBindings } from './api/ConversationAnswerBindings';
import { ConversationApiHandlers } from './api/ConversationApiHandlers';
import { ConversationQuestionNotices } from './api/ConversationQuestionNotices';
import { CONVERSATION_NOTIFY_EXPORTS, conversationNotifyControllers, conversationNotifyProviders } from './notify/notifyProviders';
import { CONVERSATION_TELEGRAM_EXPORTS, conversationTelegramProviders } from './telegram/telegramProviders';
import { CONVERSATION_INBOUND_EXPORTS, conversationInboundControllers, conversationInboundProviders } from './inbound/inboundProviders';
import { ConversationAnswerProofs } from './tickets/ConversationAnswerProofs';
import { ConversationTicketService } from './tickets/ConversationTicketService';
import { ConversationTicketsController } from './tickets/ConversationTicketsController';
import { withProofHandler } from './tickets/proofHandler';
import { CONVERSATION_HUMAN_SESSION, StandardHumanSession } from './tickets/ticketPorts';
import {
  CONVERSATION_CORE,
  CONVERSATION_DIRECTORY,
  CONVERSATION_HANDLERS_CLASS,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  CONVERSATION_PARTICIPANT_ERASURE,
  CONVERSATION_PREFS,
  CONVERSATION_SECRET_STORE,
  CONVERSATION_STEP_UP,
  CONVERSATION_TARGET_RESOLVER,
  type ConversationLog,
} from './ports';

/** The services of the module. The only routes are the opt-in families (`routes`), added by `ticketProviders` and the `controllers` of `forRoot`. */
const SERVICES: Provider[] = [
  ConversationConfig,
  ConversationKeyService,
  PressBindings,
  ConversationSecrets,
  ConversationDeliveryHost,
  ConversationConnectors,
  ConversationCardResolver,
  ConversationTicketMaintenance,
  // The per-person channel switches (`conv_user_channel`), read by the app before it delivers.
  ConversationUserChannels,
  // The index that makes the kit's tables erasable and retainable (apps register their conversations through it), its retention and its erasure.
  ConversationRegistry,
  ConversationIndexRetention,
  ConversationErasure,
  // What is wrong in this process (unindexed snapshots, unregistered recipients, a failed erasure): read by the health contributor.
  ConversationAlarms,
  // Registers `checks.conversation` of `GET /api/v1/health` in `common`'s `HealthContributorRegistry` at start-up.
  ConversationHealthContributor,
  // Found by `user` at account closure (`@AccountErasureParticipant()`): no import between the two modules.
  ConversationAccountErasure,
  // The server API of an app's code (lot CX0): notices, questions and their answer bindings, account erasure.
  ConversationAnswerBindings,
  ConversationQuestionNotices,
  ConversationApi,
];

/** The kit's gate handlers class: the app's, else the module's own (`ConversationApiHandlers`, the questions of `ConversationApi`). */
function handlersClassOf(options: ConversationModuleOptions): Type<HostHandlers> {
  return options.handlers ?? (ConversationApiHandlers as Type<HostHandlers>);
}

/** The `admin` route family (opt-in): its resolved options and guard. */
function adminProviders(options: ConversationModuleOptions): Provider[] {
  const admin = resolveAdminRoutes(options.routes?.admin);
  return admin === null ? [] : [{ provide: CONVERSATION_ADMIN_ROUTES, useValue: admin }, ConversationAdminInterceptor];
}

function port<T>(token: symbol, custom: Type<T> | undefined, fallback?: Type<T>): Provider[] {
  const impl = custom ?? fallback;
  return impl === undefined ? [{ provide: token, useValue: null }] : [impl, { provide: token, useExisting: impl }];
}

/** The providers of the `tickets` route family (only when `routes.tickets` is on): the service and the proofs. */
function ticketProviders(options: ConversationModuleOptions): Provider[] {
  return options.routes?.tickets ? [ConversationAnswerProofs, ConversationTicketService] : [];
}

/**
 * The ONE human-session rule of the route families that are on (`tickets`, `channels`, `notify`): the class one of them names (the default `StandardHumanSession`
 * when none does). Families naming DIFFERENT classes is a configuration error: a route family that admits another kind of caller than its sibling
 * is never what an app means, and silently picking one would widen or narrow one of them.
 */
function humanSessionProviders(options: ConversationModuleOptions): Provider[] {
  const { tickets, channels, notify } = options.routes ?? {};
  if (!tickets && !channels && !notify) return [];
  const named = [tickets, channels, notify].flatMap((family) => (typeof family === 'object' && family.humanSession !== undefined ? [family.humanSession] : []));
  if (new Set(named).size > 1) {
    throw new Error('[conversation] the route families name different human-session classes (routes.tickets / routes.channels / routes.notify): they share one human-session rule (name the same class, or only one)');
  }
  return port(CONVERSATION_HUMAN_SESSION, named[0], StandardHumanSession);
}

/** The controllers of the route families that are on. */
function routeControllers(options: ConversationModuleOptions): Type<unknown>[] {
  return [
    ...(options.routes?.tickets ? [ConversationTicketsController] : []),
    ...(options.routes?.channels ? [ConversationChannelsController] : []),
    ...conversationNotifyControllers(options),
    ...conversationInboundControllers(options),
    ...(resolveAdminRoutes(options.routes?.admin) === null ? [] : [ConversationAdminController]),
  ];
}

/** Every provider of `forRoot(options)`: options, the five ports, the loaded core, the services. */
export function conversationProviders(options: ConversationModuleOptions): Provider[] {
  if (!options?.directory) throw new Error('[conversation] ConversationModule.forRoot needs a `directory` (ConversationDirectory of the app)');
  return [
    { provide: CONVERSATION_OPTIONS, useValue: resolveConversationOptions(options) },
    options.directory,
    { provide: CONVERSATION_DIRECTORY, useExisting: options.directory },
    ...port(CONVERSATION_SECRET_STORE, options.ports?.secretStore),
    ...port(CONVERSATION_STEP_UP, options.ports?.stepUp),
    ...port(CONVERSATION_LOG, options.ports?.log, VtraceConversationLog),
    ...port(CONVERSATION_PREFS, options.ports?.prefs),
    ...port(CONVERSATION_TARGET_RESOLVER, options.targets),
    ...port(CONVERSATION_PARTICIPANT_ERASURE, options.participantErasure),
    // The module's gate handlers (the questions of `ConversationApi`): the kit's handlers when the app has none, injectable by an app class that delegates to them.
    ConversationApiHandlers,
    ...(options.handlers ? [options.handlers] : []),
    // The class itself (never an instance): the erasure hands an erased question's outcomes to its `onQuestionErased`, `ConversationApi` checks delegation.
    { provide: CONVERSATION_HANDLERS_CLASS, useValue: handlersClassOf(options) },
    ...(options.ticketStore ? [options.ticketStore] : []),
    { provide: CONVERSATION_CORE, useFactory: (log: ConversationLog): Promise<LoadedCore> => loadConversationCore(log), inject: [CONVERSATION_LOG] },
    ...SERVICES,
    ...ticketProviders(options),
    ...humanSessionProviders(options),
    ...adminProviders(options),
    // The Telegram connector, the link tables' services and the channel registry: always registered (their routes are the opt-in `routes.channels`).
    ...conversationTelegramProviders(options.telegram),
    // The notifier, the in-app box, the preferences, the Web Push subscriptions and the connectors of its own registry: always registered (their routes are the opt-in `routes.notify`).
    ...conversationNotifyProviders(options.notify),
    // The webhook channels (lots C9.1, C9.2): instances, router, webhook entry, deliveries to a person; always registered (the public route is the opt-in `inbound`).
    ...conversationInboundProviders(options.inbound, options.notify),
  ];
}

/** The kit's `handlers`: the app's (lazily resolved), plus the module's `consumeProof` when the tickets routes are on and the app has none. */
function handlersOf(options: ConversationModuleOptions, moduleRef: ModuleRef): { handlers?: HostHandlers } {
  const type = handlersClassOf(options);
  const app = lazyHandlers(type, () => moduleRef.get<HostHandlers>(type, { strict: false }), options.handlers === undefined ? undefined : options.handlerFields);
  const handlers = options.routes?.tickets ? withProofHandler(app, () => moduleRef.get(ConversationAnswerProofs, { strict: false })) : app;
  return handlers === undefined ? {} : { handlers };
}

/** The kit's module, configured from the module's own providers (resolved from the global module: they are exported below). */
export function conversationKitModule(options: ConversationModuleOptions): DynamicModule {
  const inject = [CONVERSATION_CORE, ConversationConnectors, CONVERSATION_LOG, ModuleRef, CONVERSATION_OPTIONS, ...(options.ticketStore ? [options.ticketStore] : [])];
  const useFactory = (core: LoadedCore, connectors: ConversationConnectors, log: ConversationLog, moduleRef: ModuleRef, runtime: { background: boolean }, tickets?: ConversationKitOptions['tickets']): ConversationKitOptions => ({
    core: core.core,
    coreVersions: core.coreVersions,
    connectors: connectors.registry,
    log: new ConversationLogSink(log),
    poller: { enabled: runtime.background },
    ...(tickets === undefined ? {} : { tickets }),
    ...handlersOf(options, moduleRef),
  });
  return ConversationKitModule.forRootAsync({ inject, useFactory: useFactory as never });
}

/**
 * The shared conversation core as a module: the loaded WASM core, the kit (snapshots, lease, tick, action executor), the connector
 * registry with its signed buttons, the delivery host, the card resolver, the ports. ONE call at the root of the app (its plugin, or its
 * `AppModule`), global: consumers inject `ConversationHost`, `ConversationConnectors`… and never import this module. It imports
 * `ScheduleModule.forRoot()` NOWHERE: the app has it (the kit's poller registers its interval there).
 */
@Module({})
export class ConversationModule {
  static forRoot(options: ConversationModuleOptions): DynamicModule {
    const kit = conversationKitModule(options);
    const entities = options.ticketStore ? CONVERSATION_ENTITIES_WITHOUT_TICKETS : CONVERSATION_ENTITIES;
    return {
      module: ConversationModule,
      global: true,
      imports: [CommonModule, TypeOrmModule.forFeature(entities), kit, ...(options.imports ?? [])],
      providers: conversationProviders(options),
      controllers: routeControllers(options),
      exports: [
        kit,
        CONVERSATION_CORE,
        CONVERSATION_OPTIONS,
        CONVERSATION_LOG,
        CONVERSATION_DIRECTORY,
        CONVERSATION_STEP_UP,
        CONVERSATION_PREFS,
        ConversationConfig,
        ConversationKeyService,
        PressBindings,
        ConversationSecrets,
        ConversationConnectors,
        ConversationCardResolver,
        ConversationTicketMaintenance,
        ConversationUserChannels,
        ConversationRegistry,
        ConversationErasure,
        ConversationAlarms,
        ConversationApi,
        ConversationAnswerBindings,
        ConversationApiHandlers,
        ...CONVERSATION_TELEGRAM_EXPORTS,
        ...CONVERSATION_NOTIFY_EXPORTS,
        ...CONVERSATION_INBOUND_EXPORTS,
        ...(options.routes?.tickets ? [ConversationAnswerProofs] : []),
        ...(options.ticketStore ? [options.ticketStore] : []),
      ],
    };
  }
}
