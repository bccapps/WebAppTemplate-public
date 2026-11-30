/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The `kitContract` this kit implements (kits/CONTRACT.md header): never « the latest » by default. */
export declare const KIT_CONTRACT = 2;
/** `coreSchemaMin` of the contract: the lowest core `SCHEMA_VERSION` the kit emits inputs for. */
export declare const CORE_SCHEMA_MIN = "1.3.0";
/** `coreSchemaAccepted` of the kit: `>= coreSchemaMin`, same major. */
export declare const CORE_SCHEMA_RANGE = ">=1.3.0 <2.0.0";
/** A countdown under this many seconds is `urgent` (the constant of `InteractionQuestionModal`, vx-public). */
export declare const URGENT_SECONDS = 60;
/** Whether a core schema version is inside `CORE_SCHEMA_RANGE`; an unreadable version is outside. */
export declare function schemaAccepted(found: string): boolean;
/** Thrown by `assertSchemaAccepted`: names the accepted range and the version found (`conv.kit.schemaRefused`). */
export declare class KitSchemaRefused extends Error {
    readonly range: string;
    readonly found: string;
    constructor(found: string);
}
/** Refuses a core schema version outside the accepted range, before anything is rendered or sent (contract §1). */
export declare function assertSchemaAccepted(found: string): void;
