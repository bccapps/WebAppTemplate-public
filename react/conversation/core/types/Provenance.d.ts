/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { InputVia } from "./InputVia";
import type { Trust } from "./Trust";
/**
 * Where a message came from. Replaces AgentHub's `MessageSurface` and its surface note to the agent.
 */
export type Provenance = {
    /**
     * Surface profile id (`web`, `quest`, `telegram`…); absent when no surface carried it (a line an agent
     * posted through a tool, a federation message).
     */
    surface?: string;
    /**
     * Channel kind (`inapp`, `telegram`, `a2a`, `mcp`…).
     */
    channel: string;
    trust: Trust;
    via?: InputVia;
};
