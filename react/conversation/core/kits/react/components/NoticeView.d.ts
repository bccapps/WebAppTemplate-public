/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { Notice, RenderPlan } from '../../../facade/esm/index.js';
export interface NoticeViewProps {
    notice: Notice;
    plan: RenderPlan;
}
/**
 * A notice with its plan. The category is named (not a colour alone) and a `critical` notice is announced at once; the
 * link of a notice opens through the `openLink` port. A notice has no action: the kit emits nothing for it.
 */
export declare function NoticeView({ notice, plan }: NoticeViewProps): ReactElement;
