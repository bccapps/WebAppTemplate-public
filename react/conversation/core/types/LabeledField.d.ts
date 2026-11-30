/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Text } from "./Text";
/**
 * A labelled value of a card or of a question's summary.
 */
export type LabeledField = {
    label: Text;
    value: string;
};
