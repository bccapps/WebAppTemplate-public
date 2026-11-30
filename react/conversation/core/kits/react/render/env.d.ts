/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Message, RenderBlock, RenderButton, RenderPlan } from '../../../facade/esm/index.js';
import type { PressState } from '../press.js';
import type { Answerable } from '../types.js';
/** Everything a block needs to draw itself and to route a press (one plan, one element at a time). */
export interface BlockEnv {
    plan: RenderPlan;
    message?: Message | undefined;
    ticketId?: string | undefined;
    answerable: Answerable;
    press: PressState;
    /** Every action of the plan is disabled (an answer in flight, a closed ticket, an expired countdown). */
    disabled: boolean;
    typed: boolean;
}
export declare const KNOWN_BLOCKS: ReadonlySet<string>;
/** The blocks of a plan when the kit can read all of them; `null` sends the plan to its chunks (R7: the text is never lost). */
export declare function readableBlocks(plan: RenderPlan): RenderBlock[] | null;
/** The buttons the plan attaches to one block, by `source` (contract 1.3.0): a part block takes its part's, a summary the question's. */
export declare function claimedBy(plan: RenderPlan, block: RenderBlock): RenderButton[];
/** Buttons no block claimed (a plan of a core older than 1.3, or a source this kit does not place): still shown, never lost. */
export declare function unclaimed(plan: RenderPlan, blocks: RenderBlock[]): RenderButton[];
export declare function cardRefFor(env: BlockEnv): (button: RenderButton) => string | null;
