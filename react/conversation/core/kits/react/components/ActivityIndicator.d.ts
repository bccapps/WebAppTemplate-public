/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { Participant } from '../../../facade/esm/index.js';
export interface ActivityIndicatorProps {
    /** Ids of the participants who are typing (the host aggregates the `typing` resolutions). */
    typing?: string[];
    /** Ids of the agents who are replying (the host's `replying` events). */
    replying?: string[];
    /** A resolved interruption (`interrupt { by, target }`): who cut the reply. */
    interrupted?: {
        by: string;
        target: string;
    };
    /** A stop command of the host's catalogue: only then a stop button is offered (`invoke { command }`). */
    stopCommand?: string;
    /** Names of the participants (host data); defaults to the enclosing thread's. */
    participants?: Participant[];
}
/**
 * Who is typing, which agent is replying (waiting dots of the skin), and an interruption that was resolved. The status region
 * is always present so a change is announced politely; `invoke { command }` is emitted only when the host gave a stop command.
 */
export declare function ActivityIndicator({ typing, replying, interrupted, stopCommand, participants }: ActivityIndicatorProps): ReactElement;
