/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { EngineAction, EngineEvent, PortErrorCode, PortName } from '../core/types';
import type { HostPorts } from './ports';
type Action<T extends EngineAction['type']> = Extract<EngineAction, {
    type: T;
}>;
/** A port that fails answers `portFailed` (kits/CONTRACT.md S5), never an exception. */
export declare function portFailed(t: number, requestId: number, port: PortName, code: PortErrorCode): EngineEvent;
/** `deliver`: the connector of the request's channel; unknown channel = `unavailable`; a throwing connector = `failed`. */
export declare function runDeliver(action: Action<'deliver'>, ports: HostPorts, t: () => number): Promise<EngineEvent[]>;
export declare function runRender(action: Action<'render'>, ports: HostPorts, t: () => number): Promise<EngineEvent[]>;
export declare function runEmbed(action: Action<'embed'>, ports: HostPorts, t: () => number): Promise<EngineEvent[]>;
/** `storeSave` / `storeLoad`: only with an app `StorePort`; the kit saves its own snapshots after every cycle. */
export declare function runStore(action: Action<'storeSave'> | Action<'storeLoad'>, ports: HostPorts, t: () => number): Promise<EngineEvent[]>;
export {};
