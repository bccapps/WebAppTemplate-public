/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CoreConfig } from "./CoreConfig";
/**
 * What `snapshot` writes and `restore` reads. Bounded: the live state only (open tickets, current burst, seen
 * updates…), never the history. `state` is the core's own: opaque to hosts, which store the snapshot as written.
 * It holds user content (the lines of the current burst, question summaries, free-text answers), never a secret.
 * E1 parses it into a private `deny_unknown_fields` struct and refuses anything else with `INVALID_REQUEST`; like
 * every input of the JSON face it must be free of JSON `null` (`core/src/json_core.rs`, `refuse_nulls`).
 */
export type Snapshot = {
    /**
     * `restore` refuses another `CORE_API` (`SNAPSHOT_INCOMPATIBLE`).
     */
    coreApi: number;
    /**
     * Any version of the same `CORE_API` is accepted.
     */
    coreVersion: string;
    config: CoreConfig;
    state: Record<string, unknown>;
};
