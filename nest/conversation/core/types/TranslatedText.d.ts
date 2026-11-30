/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Scalar } from "./Scalar";
/**
 * A translation key and its named `{param}` placeholders, rendered by the host in the recipient's language.
 */
export type TranslatedText = {
    key: string;
    params?: {
        [key in string]?: Scalar;
    };
};
