/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A reference a message carries (a task, a commit, a document of the app): both strings of the app.
 */
export type MessageRef = {
    kind: string;
    value: string;
};
