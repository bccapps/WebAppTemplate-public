/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { RenderButton } from '../../../facade/esm/index.js';
import type { BlockEnv } from './env.js';
/** The plan's buttons for a list, routed by the single `cardRef` rule; disabled while an answer is in flight (R4) or not answerable here (R3). */
export declare function PlanButtons({ env, list }: {
    env: BlockEnv;
    list: RenderButton[];
}): ReactElement | null;
export interface PlanViewProps {
    env: BlockEnv;
    /** Block kinds the caller draws itself (a question draws its own outcome and channel list). */
    skip?: ReadonlyArray<string>;
    /** Draw the plan's buttons (a question card places them itself, under its countdown). */
    withButtons?: boolean;
}
/**
 * A plan drawn for the person (contract §2.3): its `blocks` when the kit reads them all, its `chunks` otherwise (an unknown
 * block kind, a core older than 1.3, a surface without rich cards): the text of the plan is never lost (R7).
 */
export declare function PlanView({ env, skip, withButtons }: PlanViewProps): ReactElement;
