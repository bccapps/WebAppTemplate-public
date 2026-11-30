/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { VccConversationSnapshotEntity } from './VccConversationSnapshotEntity';
import { VccTicketEntity } from './VccTicketEntity';
export { VccConversationSnapshotEntity, VccTicketEntity };
/** The snapshot table alone (an app that implements its own `TicketStore`). */
export declare const VCC_SNAPSHOT_ENTITIES: (typeof VccConversationSnapshotEntity)[];
/** Both tables: the snapshots and the reference ticket line. */
export declare const VCC_ENTITIES: (typeof VccConversationSnapshotEntity | typeof VccTicketEntity)[];
