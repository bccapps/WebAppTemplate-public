"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var ConversationKitModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationKitModule = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const logSink_1 = require("../actions/logSink");
const tracer_1 = require("../actions/tracer");
const ConversationHost_1 = require("../host/ConversationHost");
const TickScheduler_1 = require("../scheduler/TickScheduler");
const ConversationStore_1 = require("../store/ConversationStore");
const TypeOrmTicketStore_1 = require("../tickets/TypeOrmTicketStore");
const ConversationKitLifecycle_1 = require("./ConversationKitLifecycle");
const tokens_1 = require("./tokens");
function providers(optionsProvider, dataSource) {
    const source = (0, typeorm_1.getDataSourceToken)(dataSource);
    return [
        optionsProvider,
        { provide: ConversationStore_1.ConversationStore, useFactory: (data) => new ConversationStore_1.ConversationStore(data), inject: [source] },
        {
            provide: tokens_1.CONVERSATION_TICKET_STORE,
            useFactory: (data, options) => options.tickets ?? new TypeOrmTicketStore_1.TypeOrmTicketStore(data),
            inject: [source, tokens_1.CONVERSATION_KIT_OPTIONS],
        },
        {
            provide: ConversationHost_1.ConversationHost,
            useFactory: (store, tickets, options) => new ConversationHost_1.ConversationHost(store, options, { ...options, tickets }),
            inject: [ConversationStore_1.ConversationStore, tokens_1.CONVERSATION_TICKET_STORE, tokens_1.CONVERSATION_KIT_OPTIONS],
        },
        {
            provide: TickScheduler_1.TickScheduler,
            useFactory: (store, host, options) => new TickScheduler_1.TickScheduler(store, host, new tracer_1.KitTracer(options.log ?? new logSink_1.NestLogSink()), options),
            inject: [ConversationStore_1.ConversationStore, ConversationHost_1.ConversationHost, tokens_1.CONVERSATION_KIT_OPTIONS],
        },
        ConversationKitLifecycle_1.ConversationKitLifecycle,
    ];
}
/**
 * The server kit as a Nest module: `ConversationHost` (submit inputs), `TickScheduler`, `ConversationStore`. Import it once,
 * at the root, after the TypeORM connection that lists `VCC_ENTITIES` (or `VCC_SNAPSHOT_ENTITIES` with your own
 * `TicketStore`). Booting fails (`SchemaRefusedError`) when the core's schema is outside the accepted range.
 */
let ConversationKitModule = ConversationKitModule_1 = class ConversationKitModule {
    static forRoot(options) {
        return {
            module: ConversationKitModule_1,
            providers: providers({ provide: tokens_1.CONVERSATION_KIT_OPTIONS, useValue: options }, options.dataSource),
            exports: [ConversationHost_1.ConversationHost, TickScheduler_1.TickScheduler, ConversationStore_1.ConversationStore],
        };
    }
    static forRootAsync(options) {
        const optionsProvider = { provide: tokens_1.CONVERSATION_KIT_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] };
        return {
            module: ConversationKitModule_1,
            imports: options.imports ?? [],
            providers: providers(optionsProvider, options.dataSource),
            exports: [ConversationHost_1.ConversationHost, TickScheduler_1.TickScheduler, ConversationStore_1.ConversationStore],
        };
    }
};
exports.ConversationKitModule = ConversationKitModule;
exports.ConversationKitModule = ConversationKitModule = ConversationKitModule_1 = __decorate([
    (0, common_1.Module)({})
], ConversationKitModule);
