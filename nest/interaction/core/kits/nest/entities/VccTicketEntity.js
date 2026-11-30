"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VccTicketEntity = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const typeorm_1 = require("typeorm");
const columns_1 = require("./columns");
/**
 * The reference ticket line (`TypeOrmTicketStore`). The columns the conditional write reads (`status`, `expires_at`,
 * `claim_*`, `dispatch_*`) are copies of the core's `Ticket`, which `body` holds entire (JSON text); every write sets all of
 * them in ONE `UPDATE … WHERE`. A ticket is scoped by its conversation (one core instance per conversation): the key is
 * `(conversation_id, id)` and `(conversation_id, source, correlation_id)` is unique: the same question asked twice in a
 * conversation is one line.
 *
 * An app with its own ticket tables (vx-public `interaction`) does not use this entity: it implements `TicketStore`.
 */
let VccTicketEntity = class VccTicketEntity {
    conversationId;
    id;
    source;
    correlationId;
    status;
    expiresAt;
    claimKind;
    claimUntil;
    dispatchState;
    dispatchAttempts;
    dispatchNextAt;
    body;
};
exports.VccTicketEntity = VccTicketEntity;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'conversation_id', type: 'varchar', length: 256 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "conversationId", void 0);
__decorate([
    (0, typeorm_1.PrimaryColumn)({ type: 'varchar', length: 256 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 256 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "source", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'correlation_id', type: 'varchar', length: 256 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "correlationId", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'varchar', length: 16 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "status", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'expires_at', type: 'bigint', transformer: columns_1.epochMillis }),
    __metadata("design:type", Number)
], VccTicketEntity.prototype, "expiresAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'claim_kind', type: 'varchar', length: 16, nullable: true }),
    __metadata("design:type", Object)
], VccTicketEntity.prototype, "claimKind", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'claim_until', type: 'bigint', nullable: true, transformer: columns_1.epochMillis }),
    __metadata("design:type", Object)
], VccTicketEntity.prototype, "claimUntil", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'dispatch_state', type: 'varchar', length: 16 }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "dispatchState", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'dispatch_attempts', type: 'integer' }),
    __metadata("design:type", Number)
], VccTicketEntity.prototype, "dispatchAttempts", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'dispatch_next_at', type: 'bigint', nullable: true, transformer: columns_1.epochMillis }),
    __metadata("design:type", Object)
], VccTicketEntity.prototype, "dispatchNextAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text' }),
    __metadata("design:type", String)
], VccTicketEntity.prototype, "body", void 0);
exports.VccTicketEntity = VccTicketEntity = __decorate([
    (0, typeorm_1.Entity)({ name: 'vcc_ticket' }),
    (0, typeorm_1.Index)('UQ_vcc_ticket_correlation', ['conversationId', 'source', 'correlationId'], { unique: true })
], VccTicketEntity);
