/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A set of participants a call to everyone (« tout le monde », « everyone ») made from inside it addresses: a room,
 * a team (vx-voice-engine `AddresseeEntry.group`).
 */
export type AddressGroup = {
    /**
     * Opaque id of the host.
     */
    id: string;
    /**
     * Participant ids of the group.
     */
    members: Array<string>;
};
