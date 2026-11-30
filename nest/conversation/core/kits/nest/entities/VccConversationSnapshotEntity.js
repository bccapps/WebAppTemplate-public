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
exports.VccConversationSnapshotEntity = void 0;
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
 * One row per conversation (kits/CONTRACT.md §10.4): the core's snapshot and what the kit needs to host it. Portable types
 * only (`varchar`, `text`, `integer`, `bigint`), so the same entity runs on Postgres and SQLite with no adaptation.
 *
 * - `snapshot`: the opaque JSON text of `ConversationCore.snapshot()`;
 * - `last_t`: the greatest `t` the kit ever sent the core (S3: the core's own state is opaque);
 * - `wake_at`: the core's next wake (`StepResult.wakeAt`), null when there is none (S4);
 * - `lease_owner` / `lease_until`: the writer lease (S1) and the scheduler's reservation (S4), one pair of columns;
 * - `revision`: bumped by every save; a save is `UPDATE … WHERE lease_owner = :me AND revision = :rev`.
 *
 * Nothing secret and no raw channel reference is stored besides what the core itself keeps in its snapshot (S8).
 */
let VccConversationSnapshotEntity = class VccConversationSnapshotEntity {
    conversationId;
    coreApi;
    coreVersion;
    snapshot;
    lastT;
    wakeAt;
    leaseOwner;
    leaseUntil;
    revision;
    updatedAt;
};
exports.VccConversationSnapshotEntity = VccConversationSnapshotEntity;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'conversation_id', type: 'varchar', length: 256 }),
    __metadata("design:type", String)
], VccConversationSnapshotEntity.prototype, "conversationId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'core_api', type: 'integer' }),
    __metadata("design:type", Number)
], VccConversationSnapshotEntity.prototype, "coreApi", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'core_version', type: 'varchar', length: 64 }),
    __metadata("design:type", String)
], VccConversationSnapshotEntity.prototype, "coreVersion", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text' }),
    __metadata("design:type", String)
], VccConversationSnapshotEntity.prototype, "snapshot", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_t', type: 'bigint', transformer: columns_1.epochMillis }),
    __metadata("design:type", Number)
], VccConversationSnapshotEntity.prototype, "lastT", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'wake_at', type: 'bigint', nullable: true, transformer: columns_1.epochMillis }),
    __metadata("design:type", Object)
], VccConversationSnapshotEntity.prototype, "wakeAt", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lease_owner', type: 'varchar', length: 64, nullable: true }),
    __metadata("design:type", Object)
], VccConversationSnapshotEntity.prototype, "leaseOwner", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'lease_until', type: 'bigint', nullable: true, transformer: columns_1.epochMillis }),
    __metadata("design:type", Object)
], VccConversationSnapshotEntity.prototype, "leaseUntil", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'integer' }),
    __metadata("design:type", Number)
], VccConversationSnapshotEntity.prototype, "revision", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'updated_at', type: 'bigint', transformer: columns_1.epochMillis }),
    __metadata("design:type", Number)
], VccConversationSnapshotEntity.prototype, "updatedAt", void 0);
exports.VccConversationSnapshotEntity = VccConversationSnapshotEntity = __decorate([
    (0, typeorm_1.Entity)({ name: 'vcc_conversation_snapshot' }),
    (0, typeorm_1.Index)('IDX_vcc_snapshot_wake', ['wakeAt'])
], VccConversationSnapshotEntity);
