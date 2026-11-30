/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DispatchState } from "./DispatchState";
/**
 * Where the hand-over of an outcome stands.
 */
export type OutcomeDispatch = {
    state: DispatchState;
    attempts: number;
    nextAt?: number;
};
