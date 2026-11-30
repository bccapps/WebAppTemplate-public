/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** `InteractionCoreRules` puts the loaded core behind the pure rules, and the setting `interaction_coreRules` drives it (lot H2a). */
import { afterEach, describe, expect, it } from '@jest/globals';
import type { ModuleConfigService } from '../../common/services/ModuleConfigService';
import { interactionConfigSchema } from '../interactionConfigSchema';
import { backoffMs } from '../pure/telegramUpdate';
import { InteractionConfig } from '../services/InteractionConfig';
import { InteractionCoreRules } from './InteractionCoreRules';
import { currentCoreRulesMode } from './coreRules';
import { loadConversationCore } from './loadConversationCore';

function config(values: Record<string, unknown>): InteractionConfig {
  return new InteractionConfig({ getResolvedValue: (key: string) => values[key] } as unknown as ModuleConfigService);
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('InteractionConfig.coreRulesMode', () => {
  it('is off unless the setting is exactly `shadow` or `on` (unset, empty, unknown, wrong type: off)', () => {
    expect(config({}).coreRulesMode()).toBe('off');
    expect(config({ interaction_coreRules: '' }).coreRulesMode()).toBe('off');
    expect(config({ interaction_coreRules: 'ON' }).coreRulesMode()).toBe('off');
    expect(config({ interaction_coreRules: true }).coreRulesMode()).toBe('off');
    expect(config({ interaction_coreRules: 'shadow' }).coreRulesMode()).toBe('shadow');
    expect(config({ interaction_coreRules: 'on' }).coreRulesMode()).toBe('on');
  });

  it('is declared in the module config schema: a select, default off, three options with their labels', () => {
    const field = interactionConfigSchema.fields.find((candidate) => candidate.key === 'interaction_coreRules');
    expect(field).toMatchObject({ type: 'select', defaultValue: 'off', group: 'general', label: 'interaction_coreRules', description: 'interaction_coreRules_description' });
    expect(field?.options?.map((option) => option.value)).toEqual(['off', 'shadow', 'on']);
  });
});

describe('InteractionCoreRules', () => {
  async function started(values: Record<string, unknown>): Promise<InteractionCoreRules> {
    const core = await loadConversationCore();
    const rules = new InteractionCoreRules(core, config(values));
    cleanups.push(() => rules.onModuleDestroy());
    return rules;
  }

  it('installs the core behind the pure rules when created: the setting is read at every call (no restart)', async () => {
    const values: Record<string, unknown> = {};
    await started(values);
    expect(currentCoreRulesMode()).toBe('off');
    values.interaction_coreRules = 'shadow';
    expect(currentCoreRulesMode()).toBe('shadow');
    values.interaction_coreRules = 'on';
    expect(currentCoreRulesMode()).toBe('on');
    expect(backoffMs(3)).toBe(20_000);
    values.interaction_coreRules = 'off';
    expect(currentCoreRulesMode()).toBe('off');
  });

  it('removes itself when the module is destroyed: the rules are back to their own code whatever the setting says', async () => {
    const values = { interaction_coreRules: 'on' };
    const rules = await started(values);
    expect(currentCoreRulesMode()).toBe('on');
    rules.onModuleDestroy();
    expect(currentCoreRulesMode()).toBe('off');
  });
});

describe('without the `core` option (the six other apps)', () => {
  it('nothing is installed: whatever the setting says (even `on`, set in the admin screen), the effective state is off and the rules stay their own', () => {
    expect(config({ interaction_coreRules: 'on' }).coreRulesMode()).toBe('on');
    expect(currentCoreRulesMode()).toBe('off');
    expect(backoffMs(3)).toBe(20_000);
  });
});
