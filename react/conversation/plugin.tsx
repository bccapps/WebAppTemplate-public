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
 * Front plugin of the conversation module. This lot (C1) contributes NOTHING to the shell: no provider, no header action, no route, no menu
 * (the module has no UI yet), and no WASM is fetched at start. The lots that need the kit add what they need behind an option: a route of the
 * app's own, the question modal, the settings cards. Linking the module only makes `react/conversation` importable.
 */
export const plugin: AppPlugin = { id: 'conversation' };
