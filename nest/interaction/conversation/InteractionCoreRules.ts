/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InteractionConfig } from '../services/InteractionConfig';
import { INTERACTION_CORE } from '../types/ports';
import { installCoreRules } from './coreRules';
import type { LoadedConversationCore } from './loadConversationCore';

/**
 * Puts the loaded core behind the pure rules (`pure/*`, lot H2a): from the start-up of the module, `interaction_coreRules`
 * (`off` | `shadow` | `on`, read at every call) decides whether they answer themselves, compare with the core, or take its answer.
 * Provided ONLY with the app's `core` option: without it nothing is installed and the rules never leave their own code.
 */
@Injectable()
export class InteractionCoreRules implements OnModuleDestroy {
  private readonly uninstall: () => void;

  constructor(
    @Inject(INTERACTION_CORE) core: LoadedConversationCore,
    config: InteractionConfig,
  ) {
    this.uninstall = installCoreRules({ util: core.facade.util, mode: () => config.coreRulesMode() });
  }

  onModuleDestroy(): void {
    this.uninstall();
  }
}
