/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
export { ActionExecutor } from './actions/ActionExecutor';
export type { ExecutionContext } from './actions/ActionExecutor';
export { NestLogSink } from './actions/logSink';
export { InMemoryConnectorRegistry } from './actions/ports';
export type { ConnectorRegistry, DeliveryConnector, EmbedPort, HandlerContext, HostHandlers, HostPorts, LogSink, ProofRequest, RenderPort, StorePort, } from './actions/ports';
export { KitTracer } from './actions/tracer';
export type { ConversationCoreFactory, ConversationCoreHandle, CoreVersionInfo, CoreVersionSource } from './core/facade';
export { assertSchemaAccepted, CORE_SCHEMA_RANGE, isSchemaAccepted } from './core/schema';
export { VCC_ENTITIES, VCC_SNAPSHOT_ENTITIES, VccConversationSnapshotEntity, VccTicketEntity } from './entities';
export { ConversationHost } from './host/ConversationHost';
export type { CyclePhase, CycleResult, HostOptions, PhaseObserver } from './host/types';
export { InstanceRegistry } from './instances/InstanceRegistry';
export { ConversationKitLifecycle } from './nest/ConversationKitLifecycle';
export { ConversationKitModule } from './nest/ConversationKitModule';
export type { ConversationKitAsyncOptions } from './nest/ConversationKitModule';
export type { ConversationKitOptions, PollerOptions } from './nest/options';
export { CONVERSATION_KIT_OPTIONS, CONVERSATION_TICKET_STORE } from './nest/tokens';
export { TickScheduler } from './scheduler/TickScheduler';
export type { SchedulerOptions } from './scheduler/TickScheduler';
export { ConversationStore } from './store/ConversationStore';
export type { ConversationHeader, DueWake, NewConversation, SaveData } from './store/ConversationStore';
export type { TicketStore, TicketWrite, TicketWriteResult } from './tickets/TicketStore';
export { TypeOrmTicketStore } from './tickets/TypeOrmTicketStore';
export { realSleep, systemClock } from './util/clock';
export type { Clock, Sleep } from './util/clock';
export { ConversationBusyError, CorePoisonedError, LeaseLostError, SchemaRefusedError, SnapshotUnusableError, UnknownConversationError, } from './util/errors';
export * from './core/types';
