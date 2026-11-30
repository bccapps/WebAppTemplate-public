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
import { ConversationCardResolver } from './host/ConversationCardResolver';
import { ConversationConnectors } from './host/ConversationConnectors';
import { ConversationDeliveryHost } from './host/ConversationDeliveryHost';
import { ConversationHealthContributor } from './host/ConversationHealthContributor';
import { ConversationKeyService } from './host/ConversationKeyService';
import { ConversationSecrets } from './host/ConversationSecrets';
import { ConversationTicketMaintenance } from './host/ConversationTicketMaintenance';
import { ConversationLogSink, VtraceConversationLog } from './host/conversationTrace';
import { lazyHandlers } from './host/lazyHandlers';
import { loadConversationCore, type LoadedCore } from './host/loadConversationCore';
import { PressBindings } from './host/pressBindings';
import {
  CONVERSATION_CORE,
  CONVERSATION_DIRECTORY,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  CONVERSATION_PREFS,
  CONVERSATION_SECRET_STORE,
  CONVERSATION_STEP_UP,
  CONVERSATION_TARGET_RESOLVER,
  type ConversationLog,
} from './ports';

/** The services of the module (no controller, no route in this lot). */
const SERVICES: Provider[] = [
  ConversationConfig,
  ConversationKeyService,
  PressBindings,
  ConversationSecrets,
  ConversationDeliveryHost,
  ConversationConnectors,
  ConversationCardResolver,
  ConversationTicketMaintenance,
  // Registers `checks.conversation` of `GET /api/v1/health` in `common`'s `HealthContributorRegistry` at start-up.
  ConversationHealthContributor,
  // Found by `user` at account closure (`@AccountErasureParticipant()`): no import between the two modules.
  ConversationAccountErasure,
];

function port<T>(token: symbol, custom: Type<T> | undefined, fallback?: Type<T>): Provider[] {
  const impl = custom ?? fallback;
  return impl === undefined ? [{ provide: token, useValue: null }] : [impl, { provide: token, useExisting: impl }];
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
    ...(options.handlers ? [options.handlers] : []),
    ...(options.ticketStore ? [options.ticketStore] : []),
    { provide: CONVERSATION_CORE, useFactory: (log: ConversationLog): Promise<LoadedCore> => loadConversationCore(log), inject: [CONVERSATION_LOG] },
    ...SERVICES,
  ];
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
    ...(options.handlers === undefined ? {} : { handlers: lazyHandlers(options.handlers, () => moduleRef.get<HostHandlers>(options.handlers as Type<HostHandlers>, { strict: false }), options.handlerFields) }),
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
        ...(options.ticketStore ? [options.ticketStore] : []),
      ],
    };
  }
}
