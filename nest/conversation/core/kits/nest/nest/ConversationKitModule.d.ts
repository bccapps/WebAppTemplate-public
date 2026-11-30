/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { type DynamicModule, type InjectionToken, type ModuleMetadata, type OptionalFactoryDependency } from '@nestjs/common';
import type { ConversationKitOptions } from './options';
export interface ConversationKitAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
    inject?: Array<InjectionToken | OptionalFactoryDependency>;
    useFactory: (...args: never[]) => ConversationKitOptions | Promise<ConversationKitOptions>;
    /** Name of the TypeORM data source (default: the default one). */
    dataSource?: string;
}
/**
 * The server kit as a Nest module: `ConversationHost` (submit inputs), `TickScheduler`, `ConversationStore`. Import it once,
 * at the root, after the TypeORM connection that lists `VCC_ENTITIES` (or `VCC_SNAPSHOT_ENTITIES` with your own
 * `TicketStore`). Booting fails (`SchemaRefusedError`) when the core's schema is outside the accepted range.
 */
export declare class ConversationKitModule {
    static forRoot(options: ConversationKitOptions): DynamicModule;
    static forRootAsync(options: ConversationKitAsyncOptions): DynamicModule;
}
