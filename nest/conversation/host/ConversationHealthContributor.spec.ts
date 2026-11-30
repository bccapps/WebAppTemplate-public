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
import { ConversationAlarms } from './ConversationAlarms';
import { ConversationHealthContributor } from './ConversationHealthContributor';
import type { LoadedCore } from './loadConversationCore';

const loaded = (coreVersions: () => CoreVersions): LoadedCore => ({ core: undefined as never, coreVersions, versions: undefined as never });

describe('ConversationHealthContributor', () => {
  it('reports the version of the loaded core, and registers itself in the health registry at module init', () => {
    const registry = new HealthContributorRegistry();
    const contributor = new ConversationHealthContributor(loaded(() => ({ core: '0.1.0+x', coreApi: 3, schema: '2' })), registry, new ConversationAlarms());
    expect(registry.all()).toEqual([]);
    contributor.onModuleInit();
    expect(registry.all()).toEqual([contributor]);
    expect(contributor.key).toBe('conversation');
    expect(contributor.check()).toEqual({ status: 'ok', core: '0.1.0+x', coreApi: 3, schema: '2' });
  });

  it('is down, without any cause, when the loaded core stops answering', () => {
    const contributor = new ConversationHealthContributor(loaded(() => { throw new Error('/secret/path/node.wasm'); }), new HealthContributorRegistry(), new ConversationAlarms());
    expect(contributor.check()).toEqual({ status: 'down', error: 'CORE_UNAVAILABLE' });
  });

  it('is degraded, with the COUNTS of what is wrong (never an id), while an alarm is up, and ok again once it is cleared', () => {
    const alarms = new ConversationAlarms();
    const contributor = new ConversationHealthContributor(loaded(() => ({ core: '0.1.0+x', coreApi: 3, schema: '2' })), new HealthContributorRegistry(), alarms);
    alarms.setUnindexed(2);
    alarms.erasureFailed(7);
    alarms.erasureFailed(7);
    alarms.erasureFailed(8);
    expect(contributor.check()).toEqual({ status: 'degraded', core: '0.1.0+x', coreApi: 3, schema: '2', unindexed: 2, unregisteredRecipients: 0, erasureFailures: 2 });
    alarms.setUnindexed(0);
    alarms.erasureSucceeded(7);
    alarms.erasureSucceeded(8);
    alarms.setUnregisteredRecipients(1);
    expect(contributor.check()).toMatchObject({ status: 'degraded', unregisteredRecipients: 1 });
    alarms.setUnregisteredRecipients(0);
    expect(contributor.check()).toEqual({ status: 'ok', core: '0.1.0+x', coreApi: 3, schema: '2' });
  });
});
