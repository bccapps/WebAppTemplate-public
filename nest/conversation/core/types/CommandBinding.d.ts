/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * One row of the command table of message cards: the action `actionId` of a card of type `cardType` (absent: an
 * option of a `choices` part, a chip) invokes `command`.
 */
export type CommandBinding = {
    cardType?: string;
    actionId: string;
    /**
     * Id of a command of the catalogue.
     */
    command: string;
};
