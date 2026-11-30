/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ModelThresholds } from "./ModelThresholds";
/**
 * The thresholds of classification: per model id, else the defaults (vx-voice-engine `IntentsConfig`).
 */
export type IntentThresholds = {
    minScore: number;
    minMargin: number;
    byModel: {
        [key in string]?: ModelThresholds;
    };
};
