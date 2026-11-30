/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The `kitContract` this kit implements (kits/CONTRACT.md header): never « the latest » by default. */
export const KIT_CONTRACT = 2;
/** `coreSchemaMin` of the contract: the lowest core `SCHEMA_VERSION` the kit emits inputs for. */
export const CORE_SCHEMA_MIN = '1.3.0';
/** `coreSchemaAccepted` of the kit: `>= coreSchemaMin`, same major. */
export const CORE_SCHEMA_RANGE = '>=1.3.0 <2.0.0';
/** A countdown under this many seconds is `urgent` (the constant of `InteractionQuestionModal`, vx-public). */
export const URGENT_SECONDS = 60;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
function parse(version) {
    const match = SEMVER.exec(version);
    if (!match)
        return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}
/** Whether a core schema version is inside `CORE_SCHEMA_RANGE`; an unreadable version is outside. */
export function schemaAccepted(found) {
    const parsed = parse(found);
    const min = parse(CORE_SCHEMA_MIN);
    if (!parsed || !min)
        return false;
    const [major, minor, patch] = parsed;
    if (major !== min[0])
        return false;
    return minor > min[1] || (minor === min[1] && patch >= min[2]);
}
/** Thrown by `assertSchemaAccepted`: names the accepted range and the version found (`conv.kit.schemaRefused`). */
export class KitSchemaRefused extends Error {
    range = CORE_SCHEMA_RANGE;
    found;
    constructor(found) {
        super(`core schema ${found} is outside ${CORE_SCHEMA_RANGE}`);
        this.name = 'KitSchemaRefused';
        this.found = found;
    }
}
/** Refuses a core schema version outside the accepted range, before anything is rendered or sent (contract §1). */
export function assertSchemaAccepted(found) {
    if (!schemaAccepted(found))
        throw new KitSchemaRefused(found);
}
