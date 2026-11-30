/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Provider } from '@nestjs/common';
import { vtrace } from '../../common/validation';
import type { InteractionCoreOptions } from '../interactionOptions';
import { INTERACTION_CORE } from '../types/ports';
import { InteractionCoreRules } from './InteractionCoreRules';
import { ConversationCoreLoadError, loadConversationCore, type LoadedConversationCore } from './loadConversationCore';

/**
 * Loads the core for the module's start-up and traces the outcome (`interaction.core.loaded`: `ok` with the versions, or
 * `violation` with the `code`). A failure is rethrown: the module refuses to start on a core it cannot use.
 */
export async function startInteractionCore(options: InteractionCoreOptions, load: typeof loadConversationCore = loadConversationCore): Promise<LoadedConversationCore> {
  try {
    const loaded = await load({ dir: options.dir });
    const { stamp, coreApi, schema } = loaded.versions;
    vtrace('interaction.core.loaded', 'ok', { stamp: stamp ?? 'unknown', coreApi, schema });
    return loaded;
  } catch (thrown) {
    vtrace('interaction.core.loaded', 'violation', { code: thrown instanceof ConversationCoreLoadError ? thrown.code : 'WASM_LOAD_FAILED' });
    throw thrown;
  }
}

/**
 * The providers the `core` option adds: none without it (nothing is loaded), with it the loaded core as `INTERACTION_CORE` and
 * `InteractionCoreRules`, which puts it behind the pure rules (`interaction_coreRules`, default `off`).
 */
export function interactionCoreProviders(core: InteractionCoreOptions | null): Provider[] {
  if (!core) return [];
  return [{ provide: INTERACTION_CORE, useFactory: (): Promise<LoadedConversationCore> => startInteractionCore(core) }, InteractionCoreRules];
}
