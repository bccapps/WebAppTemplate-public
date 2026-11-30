/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Why a participant is a probable addressee, strongest cue first (the order of evidence of docs/contract.md §3.8:
 * what was written or said to designate someone comes before any inference, then the implicit cues, `direct` last).
 */
export type AddressReason = "mention" | "replyTo" | "vocative" | "allCall" | "sticky" | "focus" | "invited" | "direct";
