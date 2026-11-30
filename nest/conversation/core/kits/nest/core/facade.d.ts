/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CoreConfig, EngineEvent, StepResult } from './types';
/** One conversation of the core, as far as the kit uses it. `ConversationCore` of `@vx/conversation-core` fits as is. */
export interface ConversationCoreHandle {
    step(events: readonly EngineEvent[]): StepResult;
    snapshot(): string;
    close(): void;
}
/**
 * How the kit creates and restores instances: the façade's `ConversationCore` class (static `open` and `restore`), or any
 * object of that shape (the tests wrap it to simulate a poisoned core). A call that throws means the instance is lost.
 */
export interface ConversationCoreFactory {
    open(config: CoreConfig): ConversationCoreHandle;
    restore(snapshot: string): ConversationCoreHandle;
}
/** What the loaded core reports (`coreVersions()` of the façade). */
export interface CoreVersionInfo {
    coreApi: number;
    schema: string;
    core: string;
}
export type CoreVersionSource = () => CoreVersionInfo;
