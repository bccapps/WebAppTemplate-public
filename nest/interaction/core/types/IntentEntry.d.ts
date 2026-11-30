/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Text } from "./Text";
/**
 * One intent of the app's registry.
 */
export type IntentEntry = {
    /**
     * A code of the app (`^[A-Za-z0-9_.:-]{1,64}$`): `capabilities`, `catch_up`…
     */
    id: string;
    /**
     * Short label of the chip.
     */
    label: Text;
    /**
     * The line the chip sends.
     */
    text: Text;
    /**
     * Conversation kinds it fits (`Conversation.kind`); absent = every kind.
     */
    kinds?: Array<string>;
};
