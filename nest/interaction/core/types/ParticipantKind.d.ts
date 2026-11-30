/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What a participant is. `external` is an agent of another system (A2A, MCP, federation, decision D4): always
 * untrusted, never the source of an approval.
 */
export type ParticipantKind = "human" | "agent" | "character" | "system" | "external";
