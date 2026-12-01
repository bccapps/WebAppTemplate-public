/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Participant } from '../../facade/esm/index.js';
/** How a bubble is drawn relative to the reader: their own, someone else's, an agent's (or character's), the system's. */
export type BubbleTone = 'mine' | 'theirs' | 'agent' | 'system';
/** The tone of a message from its author, the participants of the conversation and the participant who looks (`selfId`). */
export declare function toneOf(author: string, participants: Participant[], selfId: string | undefined): BubbleTone;
