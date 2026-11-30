/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DeleteRequest, DeliveryResult, EditRequest, ExecuteOutcome, ExecuteRequest } from '../../core/cjs/index.js';
import type { MatrixApi } from './api.js';
import type { RecentSet } from './recent.js';
import type { RoomDirectory } from './rooms.js';
export declare class MatrixSender {
    #private;
    constructor(api: MatrixApi, rooms: RoomDirectory, now: () => number, own: RecentSet);
    send(request: ExecuteRequest): Promise<ExecuteOutcome>;
    edit(request: EditRequest): Promise<ExecuteOutcome>;
    remove(request: DeleteRequest): Promise<DeliveryResult>;
}
