/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ChannelTarget, DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest, SeenRequest } from '../../core/cjs/index.js';
import type { MatrixApi } from './api.js';
import type { RecentSet } from './recent.js';
import type { RoomDirectory } from './rooms.js';
/**
 * A send target that also names the person the host means (optional, additive: absent = the room alone decides). `peer` is the
 * Matrix user id of that person (the `senderLabel` the connector gave with their messages, or what the host stored when it linked
 * them): PERSONAL DATA, never traced. When given, nothing is sent to a room whose other member is somebody else.
 */
export interface MatrixTarget extends ChannelTarget {
    readonly peer?: string;
}
export declare class MatrixSender {
    #private;
    constructor(api: MatrixApi, rooms: RoomDirectory, now: () => number, own: RecentSet);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    /**
     * The bot's « seen » reaction on events it sent (`m.reaction`, an annotation: no text, no ping), in the same checked room as a message.
     * The transaction id comes from the event: marking twice within the homeserver's window is one reaction, later `M_DUPLICATE_ANNOTATION` (done).
     */
    markSeen(request: SeenRequest): Promise<DeliveryResult>;
    remove(request: DeleteRequest): Promise<DeliveryResult>;
}
