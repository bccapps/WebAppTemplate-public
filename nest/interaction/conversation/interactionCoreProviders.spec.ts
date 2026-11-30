/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** Start-up of the core: the `interaction.core.loaded` trace, the refusal that stops the module, and the providers of the opt-in. */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { configureValidationTrace } from '../../common/validation';
import { INTERACTION_CORE } from '../types/ports';
import { InteractionCoreRules } from './InteractionCoreRules';
import { interactionCoreProviders, startInteractionCore } from './interactionCoreProviders';
import { ConversationCoreLoadError, type LoadedConversationCore } from './loadConversationCore';

const lines: string[] = [];

beforeEach(() => {
  lines.length = 0;
  configureValidationTrace({
    env: { APP_ENV: 'dev', VALIDATION_TRACE: 'on', PROJECT_NAME: 'interaction-test' },
    sink: { write: () => true },
    log: (line) => lines.push(line),
    checkRoots: [__dirname + '/../..'],
  });
});
afterEach(() => configureValidationTrace({ env: {}, sink: { write: () => false } }));

const traces = (): Array<Record<string, unknown>> => lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((line) => line.check === 'interaction.core.loaded');

const fakeLoaded = { facade: {}, versions: { stamp: '0.1.0+abc', coreApi: 1, schema: '1.5.0', core: '0.1.0' }, dir: '/core' } as unknown as LoadedConversationCore;

describe('startInteractionCore', () => {
  it('traces ok with the versions and returns the loaded core', async () => {
    const seen: Array<{ dir?: string }> = [];
    const loaded = await startInteractionCore({ dir: '/custom' }, async (options) => {
      seen.push(options ?? {});
      return fakeLoaded;
    });
    expect(loaded).toBe(fakeLoaded);
    expect(seen).toEqual([{ dir: '/custom' }]);
    const [trace] = traces();
    expect(trace).toMatchObject({ check: 'interaction.core.loaded', outcome: 'ok', fields: { stamp: '0.1.0+abc', coreApi: 1, schema: '1.5.0' } });
  });

  it('traces a violation with the code and rethrows: the module refuses to start', async () => {
    const failure = new ConversationCoreLoadError('INCOMPATIBLE_CORE_API', 'core speaks 2');
    await expect(startInteractionCore({}, async () => Promise.reject(failure))).rejects.toBe(failure);
    const [trace] = traces();
    expect(trace).toMatchObject({ outcome: 'violation', fields: { code: 'INCOMPATIBLE_CORE_API' } });
    expect(JSON.stringify(trace)).not.toContain('core speaks 2');
  });

  it('an unexpected failure is traced as WASM_LOAD_FAILED', async () => {
    await expect(startInteractionCore({}, async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    expect(traces()[0]).toMatchObject({ outcome: 'violation', fields: { code: 'WASM_LOAD_FAILED' } });
  });
});

describe('interactionCoreProviders', () => {
  it('adds nothing without the opt-in', () => {
    expect(interactionCoreProviders(null)).toEqual([]);
  });

  it('adds an asynchronous provider for INTERACTION_CORE and InteractionCoreRules with it, and does not load before it is resolved', () => {
    const providers = interactionCoreProviders({ dir: '/not-loaded-yet' });
    expect(providers).toHaveLength(2);
    expect(providers[1]).toBe(InteractionCoreRules);
    expect(providers[0]).toMatchObject({ provide: INTERACTION_CORE });
    expect(typeof (providers[0] as { useFactory: unknown }).useFactory).toBe('function');
    expect(traces()).toHaveLength(0);
  });
});
