"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UnknownConversationError = exports.SnapshotUnusableError = exports.SchemaRefusedError = exports.LeaseLostError = exports.CorePoisonedError = exports.ConversationBusyError = exports.systemClock = exports.realSleep = exports.TypeOrmTicketStore = exports.ConversationStore = exports.TickScheduler = exports.CONVERSATION_TICKET_STORE = exports.CONVERSATION_KIT_OPTIONS = exports.ConversationKitModule = exports.ConversationKitLifecycle = exports.InstanceRegistry = exports.ConversationHost = exports.VccTicketEntity = exports.VccConversationSnapshotEntity = exports.VCC_SNAPSHOT_ENTITIES = exports.VCC_ENTITIES = exports.isSchemaAccepted = exports.CORE_SCHEMA_RANGE = exports.assertSchemaAccepted = exports.KitTracer = exports.InMemoryConnectorRegistry = exports.NestLogSink = exports.ActionExecutor = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
var ActionExecutor_1 = require("./actions/ActionExecutor");
Object.defineProperty(exports, "ActionExecutor", { enumerable: true, get: function () { return ActionExecutor_1.ActionExecutor; } });
var logSink_1 = require("./actions/logSink");
Object.defineProperty(exports, "NestLogSink", { enumerable: true, get: function () { return logSink_1.NestLogSink; } });
var ports_1 = require("./actions/ports");
Object.defineProperty(exports, "InMemoryConnectorRegistry", { enumerable: true, get: function () { return ports_1.InMemoryConnectorRegistry; } });
var tracer_1 = require("./actions/tracer");
Object.defineProperty(exports, "KitTracer", { enumerable: true, get: function () { return tracer_1.KitTracer; } });
var schema_1 = require("./core/schema");
Object.defineProperty(exports, "assertSchemaAccepted", { enumerable: true, get: function () { return schema_1.assertSchemaAccepted; } });
Object.defineProperty(exports, "CORE_SCHEMA_RANGE", { enumerable: true, get: function () { return schema_1.CORE_SCHEMA_RANGE; } });
Object.defineProperty(exports, "isSchemaAccepted", { enumerable: true, get: function () { return schema_1.isSchemaAccepted; } });
var entities_1 = require("./entities");
Object.defineProperty(exports, "VCC_ENTITIES", { enumerable: true, get: function () { return entities_1.VCC_ENTITIES; } });
Object.defineProperty(exports, "VCC_SNAPSHOT_ENTITIES", { enumerable: true, get: function () { return entities_1.VCC_SNAPSHOT_ENTITIES; } });
Object.defineProperty(exports, "VccConversationSnapshotEntity", { enumerable: true, get: function () { return entities_1.VccConversationSnapshotEntity; } });
Object.defineProperty(exports, "VccTicketEntity", { enumerable: true, get: function () { return entities_1.VccTicketEntity; } });
var ConversationHost_1 = require("./host/ConversationHost");
Object.defineProperty(exports, "ConversationHost", { enumerable: true, get: function () { return ConversationHost_1.ConversationHost; } });
var InstanceRegistry_1 = require("./instances/InstanceRegistry");
Object.defineProperty(exports, "InstanceRegistry", { enumerable: true, get: function () { return InstanceRegistry_1.InstanceRegistry; } });
var ConversationKitLifecycle_1 = require("./nest/ConversationKitLifecycle");
Object.defineProperty(exports, "ConversationKitLifecycle", { enumerable: true, get: function () { return ConversationKitLifecycle_1.ConversationKitLifecycle; } });
var ConversationKitModule_1 = require("./nest/ConversationKitModule");
Object.defineProperty(exports, "ConversationKitModule", { enumerable: true, get: function () { return ConversationKitModule_1.ConversationKitModule; } });
var tokens_1 = require("./nest/tokens");
Object.defineProperty(exports, "CONVERSATION_KIT_OPTIONS", { enumerable: true, get: function () { return tokens_1.CONVERSATION_KIT_OPTIONS; } });
Object.defineProperty(exports, "CONVERSATION_TICKET_STORE", { enumerable: true, get: function () { return tokens_1.CONVERSATION_TICKET_STORE; } });
var TickScheduler_1 = require("./scheduler/TickScheduler");
Object.defineProperty(exports, "TickScheduler", { enumerable: true, get: function () { return TickScheduler_1.TickScheduler; } });
var ConversationStore_1 = require("./store/ConversationStore");
Object.defineProperty(exports, "ConversationStore", { enumerable: true, get: function () { return ConversationStore_1.ConversationStore; } });
var TypeOrmTicketStore_1 = require("./tickets/TypeOrmTicketStore");
Object.defineProperty(exports, "TypeOrmTicketStore", { enumerable: true, get: function () { return TypeOrmTicketStore_1.TypeOrmTicketStore; } });
var clock_1 = require("./util/clock");
Object.defineProperty(exports, "realSleep", { enumerable: true, get: function () { return clock_1.realSleep; } });
Object.defineProperty(exports, "systemClock", { enumerable: true, get: function () { return clock_1.systemClock; } });
var errors_1 = require("./util/errors");
Object.defineProperty(exports, "ConversationBusyError", { enumerable: true, get: function () { return errors_1.ConversationBusyError; } });
Object.defineProperty(exports, "CorePoisonedError", { enumerable: true, get: function () { return errors_1.CorePoisonedError; } });
Object.defineProperty(exports, "LeaseLostError", { enumerable: true, get: function () { return errors_1.LeaseLostError; } });
Object.defineProperty(exports, "SchemaRefusedError", { enumerable: true, get: function () { return errors_1.SchemaRefusedError; } });
Object.defineProperty(exports, "SnapshotUnusableError", { enumerable: true, get: function () { return errors_1.SnapshotUnusableError; } });
Object.defineProperty(exports, "UnknownConversationError", { enumerable: true, get: function () { return errors_1.UnknownConversationError; } });
__exportStar(require("./core/types"), exports);
