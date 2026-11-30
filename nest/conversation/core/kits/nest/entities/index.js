"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VCC_ENTITIES = exports.VCC_SNAPSHOT_ENTITIES = exports.VccTicketEntity = exports.VccConversationSnapshotEntity = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const VccConversationSnapshotEntity_1 = require("./VccConversationSnapshotEntity");
Object.defineProperty(exports, "VccConversationSnapshotEntity", { enumerable: true, get: function () { return VccConversationSnapshotEntity_1.VccConversationSnapshotEntity; } });
const VccTicketEntity_1 = require("./VccTicketEntity");
Object.defineProperty(exports, "VccTicketEntity", { enumerable: true, get: function () { return VccTicketEntity_1.VccTicketEntity; } });
/** The snapshot table alone (an app that implements its own `TicketStore`). */
exports.VCC_SNAPSHOT_ENTITIES = [VccConversationSnapshotEntity_1.VccConversationSnapshotEntity];
/** Both tables: the snapshots and the reference ticket line. */
exports.VCC_ENTITIES = [VccConversationSnapshotEntity_1.VccConversationSnapshotEntity, VccTicketEntity_1.VccTicketEntity];
