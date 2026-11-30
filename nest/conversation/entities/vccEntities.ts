/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The tables of the vendored kit (`@vx/conversation-nest`), re-exported here ON PURPOSE: the `entities/` glob of `database` never reads the
// vendored `core/` folder, so linking this module (and only that) is what creates `vcc_conversation_snapshot` and `vcc_ticket`.
// An app that keeps its own ticket tables passes `ticketStore` to `forRoot` and ignores `vcc_ticket`.
export { VCC_ENTITIES, VCC_SNAPSHOT_ENTITIES, VccConversationSnapshotEntity, VccTicketEntity } from '../core/kits/nest';
