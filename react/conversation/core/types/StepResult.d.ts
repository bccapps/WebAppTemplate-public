/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CoreError } from "./CoreError";
import type { EngineAction } from "./EngineAction";
/**
 * What `step` answers. `ok: false` comes with `error`: the events before the faulty one stay applied and their
 * actions are given (docs/engine.md §5).
 */
export type StepResult = {
    ok: boolean;
    actions: Array<EngineAction>;
    /**
     * The nearest deadline, host ms (burst end, ticket expiry, retry); absent when there is none.
     */
    wakeAt?: number;
    error?: CoreError;
};
