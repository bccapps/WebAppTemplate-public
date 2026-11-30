/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { AppPlugin } from '../common/plugins/AppPlugin';

/**
 * Front plugin of the conversation module. It contributes NOTHING to the shell: no provider, no header action, no route, no menu, and no WASM is
 * fetched at start. The components (`ConversationQuestionModal`, `ConversationQuestionList`) are opened by the app where it wants them; the lots
 * that need more (settings cards) add what they need behind an option. Linking the module only makes `react/conversation` importable.
 */
export const plugin: AppPlugin = { id: 'conversation' };
