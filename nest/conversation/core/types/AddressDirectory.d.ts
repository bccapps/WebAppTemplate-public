/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressGroup } from "./AddressGroup";
/**
 * What addressing knows beyond the participants of the conversation (`CoreConfig.directory`, replaced by the
 * `directory` event).
 */
export type AddressDirectory = {
    groups: Array<AddressGroup>;
    /**
     * Participant ids that cannot answer now (offline, asleep): a mention or a vocative still names them, they are
     * never a probable addressee by sticky, focus, invitation or a call to everyone.
     */
    unavailable: Array<string>;
    /**
     * Proper names of the app (places, projects) the correction of a spoken line may restore; they address nobody.
     * Content of the app, at most 400 names of at most 80 characters.
     */
    lexicon: Array<string>;
};
