/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The action of a message card the host resolved for a `press` (after checking the button's signature): what the
 * command table is looked up with. Never set for a question's button (its ticket resolves it).
 */
export type PressedAction = {
    /**
     * Card type of the app; absent for an option of a `choices` part.
     */
    cardType?: string;
    /**
     * Id of the action (`ActionButton.id`) or of the option (`ChoiceOption.id`).
     */
    actionId: string;
};
