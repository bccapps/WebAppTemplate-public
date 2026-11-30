/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import type { CoreVersions } from '../core/facade/cjs';
import { ConversationHealthContributor } from './ConversationHealthContributor';
import type { LoadedCore } from './loadConversationCore';

const loaded = (coreVersions: () => CoreVersions): LoadedCore => ({ core: undefined as never, coreVersions, versions: undefined as never });

describe('ConversationHealthContributor', () => {
  it('reports the version of the loaded core, and registers itself in the health registry at module init', () => {
    const registry = new HealthContributorRegistry();
    const contributor = new ConversationHealthContributor(loaded(() => ({ core: '0.1.0+x', coreApi: 3, schema: '2' })), registry);
    expect(registry.all()).toEqual([]);
    contributor.onModuleInit();
    expect(registry.all()).toEqual([contributor]);
    expect(contributor.key).toBe('conversation');
    expect(contributor.check()).toEqual({ status: 'ok', core: '0.1.0+x', coreApi: 3, schema: '2' });
  });

  it('is down, without any cause, when the loaded core stops answering', () => {
    const contributor = new ConversationHealthContributor(loaded(() => { throw new Error('/secret/path/node.wasm'); }), new HealthContributorRegistry());
    expect(contributor.check()).toEqual({ status: 'down', error: 'CORE_UNAVAILABLE' });
  });
});
