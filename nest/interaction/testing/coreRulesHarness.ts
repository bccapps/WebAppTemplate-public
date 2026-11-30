/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test harness of the core behind the pure rules (P6, lot H2a): the real vendored WASM, installed the way
// `InteractionCoreRules` does it, in a fixed state or in one the test moves.

import { installCoreRules, type CoreRulesMode } from '../conversation/coreRules';
import { loadConversationCore } from '../conversation/loadConversationCore';

/** Loads the vendored core and installs it behind the pure rules in `mode`; returns the function that removes it. */
export async function installRealCoreRules(mode: CoreRulesMode | (() => CoreRulesMode)): Promise<() => void> {
  const { facade } = await loadConversationCore();
  return installCoreRules({ util: facade.util, mode: typeof mode === 'function' ? mode : () => mode });
}
