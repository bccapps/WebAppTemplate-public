/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { RenderBlock, RenderButton } from '../../../facade/esm/index.js';
import type { BlockEnv } from '../render/env.js';
type CardBlock = Extract<RenderBlock, {
    type: 'card';
}>;
export interface ActionCardProps {
    block: CardBlock;
    env: BlockEnv;
    /** The buttons of the plan that belong to this card (`source: part`), in the plan's order. */
    buttons: RenderButton[];
}
/**
 * A `card` part: title, state (named, never a colour alone), fields, link and the plan's buttons. A rich rendering by
 * `cardType` is an app slot (contract §2.4) that gets the same inputs and emits the same `press`. A card this surface
 * cannot answer shows its buttons disabled and the channels that can (R3).
 */
export declare function ActionCard({ block, env, buttons }: ActionCardProps): ReactElement;
export {};
