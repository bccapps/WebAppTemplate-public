/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * The conversation core is OPT-IN: without the `core` option the module is exactly what the seven apps that link it had before
 * (same entities, same providers in the same order, same exports, the vendored core never required); with it, one provider and
 * one export are added, and nothing else.
 */
import { describe, expect, it, jest } from '@jest/globals';
import type { DynamicModule, Provider } from '@nestjs/common';
import { INTERACTION_ENTITIES } from '../interactionEntities';
import { interactionProviders, InteractionModule, INTERACTION_EXPORTS } from '../InteractionModule';
import { resolveInteractionOptions } from '../interactionOptions';
import { INTERACTION_CORE } from '../types/ports';

class Directory {
  async isActive(): Promise<boolean> {
    return true;
  }
  async isAdmin(): Promise<boolean> {
    return false;
  }
  async adminUserIds(): Promise<number[]> {
    return [];
  }
  async displayNames(): Promise<Map<number, string>> {
    return new Map();
  }
}

/** The identity of a provider for a frozen comparison: the class name, or the injection token (and how it is provided). */
function identity(provider: Provider): string {
  if (typeof provider === 'function') return provider.name;
  const { provide } = provider as { provide: unknown };
  const token = typeof provide === 'function' ? (provide as { name: string }).name : String(provide);
  const how = 'useExisting' in provider ? 'existing' : 'useValue' in provider ? 'value' : 'factory' in provider || 'useFactory' in provider ? 'factory' : 'other';
  return `${token}:${how}`;
}

/** Frozen on 2026-11-30, before the conversation core was wired: what `forRoot({ directory })` provided. */
const BASELINE_ENTITIES = [
  'InteractionUserChannelEntity', 'InteractionUserPrefEntity', 'InteractionWebPushSubscriptionEntity', 'InteractionNoticeEntity', 'InteractionDeliveryEntity',
  'InteractionTicketEntity', 'InteractionTicketRecipientEntity', 'InteractionTicketCardEntity', 'InteractionTelegramLinkEntity', 'InteractionLinkCodeEntity',
  'InteractionTelegramBotEntity', 'InteractionSendCounterEntity', 'InteractionSecretEntity', 'InteractionTelegramUpdateEntity',
];

const BASELINE_PROVIDERS = [
  'Symbol(INTERACTION_OPTIONS):value', 'Directory', 'Symbol(INTERACTION_DIRECTORY):existing',
  'CryptInteractionSecretStore', 'Symbol(INTERACTION_SECRET_STORE):existing',
  'EventStreamRealtime', 'Symbol(INTERACTION_REALTIME):existing',
  'LoggerAuditSink', 'Symbol(INTERACTION_AUDIT):existing',
  'ConfigVapidKeySource', 'Symbol(INTERACTION_VAPID_KEYS):existing',
  'Symbol(INTERACTION_STEP_UP):value',
  'Symbol(INTERACTION_EXTRA_PROVIDERS):factory', 'Symbol(INTERACTION_BUILT_IN_PROVIDERS):factory',
  'InteractionConfig', 'InteractionKeyService', 'InteractionBackground', 'InteractionSignals', 'InteractionHooks', 'InteractionRenderer',
  'InteractionSendQuotaService', 'InteractionPrefService', 'InteractionProviderRegistry', 'InteractionChannelService', 'InteractionInboxService',
  'InteractionDeliveryService', 'InteractionTicketCardStore', 'InteractionTicketService', 'UserInteractionService', 'InteractionAccountErasure',
  'InteractionMaintenanceService', 'InteractionErrorInterceptor', 'RequireHumanSessionInterceptor', 'WebPushSender', 'BrowserChannelProvider',
  'TelegramBotClient', 'TelegramBotStateStore', 'TelegramLinkService', 'TelegramSender', 'TelegramInboundRegistry', 'TelegramUpdateHandler',
  'TelegramBotFleet', 'TelegramChannelProvider',
];

describe('without the `core` option (the seven apps that link the module, six of them untouched)', () => {
  it('INTERACTION_ENTITIES is unchanged: 14 tables, and the core snapshot entity is not among them', () => {
    expect(INTERACTION_ENTITIES.map((entity) => entity.name)).toEqual(BASELINE_ENTITIES);
  });

  it('provides exactly the providers it provided before, in the same order', () => {
    expect(interactionProviders({ directory: Directory }).map(identity)).toEqual(BASELINE_PROVIDERS);
    expect(interactionProviders({ directory: Directory, core: false }).map(identity)).toEqual(BASELINE_PROVIDERS);
  });

  it('exports exactly INTERACTION_EXPORTS and imports exactly CommonModule and the 14 entities', () => {
    const module = InteractionModule.forRoot({ directory: Directory });
    expect(module.exports).toBe(INTERACTION_EXPORTS);
    expect(module.exports).not.toContain(INTERACTION_CORE);
    expect(module.imports).toHaveLength(2);
    expect(resolveInteractionOptions({ directory: Directory }).core).toBeNull();
  });

  it('never requires the vendored core: importing the module and building it touch no file of core/', () => {
    const forbidden = ['facade/cjs/index', 'facade/cjs/node', 'kits/nest/index', 'kits/nest/entities/index', 'kits/nest/core/schema', 'node/vx_conversation_core'];
    for (const file of forbidden) jest.doMock(`../core/${file}`, () => { throw new Error(`the vendored core was required: ${file}`); });
    try {
      jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { InteractionModule: Isolated, interactionProviders: providers } = require('../index') as typeof import('../index');
        expect(() => Isolated.forRoot({ directory: Directory })).not.toThrow();
        expect(() => providers({ directory: Directory })).not.toThrow();
      });
    } finally {
      jest.dontMock('../core/facade/cjs/index');
      for (const file of forbidden) jest.dontMock(`../core/${file}`);
    }
  });
});

describe('the pure rules without the `core` option, whatever `interaction_coreRules` says', () => {
  it('every wrapped rule answers on its own code, no error, and nothing of core/ is required (not even with the setting at `on`)', () => {
    const forbidden = ['facade/cjs/index', 'facade/cjs/node', 'kits/nest/index', 'kits/nest/entities/index', 'kits/nest/core/schema', 'node/vx_conversation_core'];
    for (const file of forbidden) jest.doMock(`../core/${file}`, () => { throw new Error(`the vendored core was required: ${file}`); });
    try {
      jest.isolateModules(() => {
        /* eslint-disable @typescript-eslint/no-require-imports */
        const { currentCoreRulesMode } = require('./coreRules') as typeof import('./coreRules');
        const { planDelivery } = require('../pure/deliveryPlan') as typeof import('../pure/deliveryPlan');
        const { answerableKinds, validateNotice, validateQuestion } = require('../pure/validation') as typeof import('../pure/validation');
        const { safeText } = require('../pure/text') as typeof import('../pure/text');
        const { backoffMs, chunkForTelegram } = require('../pure/telegramUpdate') as typeof import('../pure/telegramUpdate');
        /* eslint-enable @typescript-eslint/no-require-imports */
        expect(currentCoreRulesMode()).toBe('off');
        const channel = { kind: 'telegram', enabled: true, adminDisabled: false, position: 0, ready: true, notReadyCode: null };
        const prefs = { quietHoursStart: null, quietHoursEnd: null, timezone: 'UTC', criticalBypass: true, routing: null };
        expect(planDelivery({ category: 'info', priority: 'normal', enabledKinds: ['telegram'], channels: [channel], prefs, now: new Date() })).toEqual([{ kind: 'telegram', send: true, code: null }]);
        expect(answerableKinds(null, [{ kind: 'inapp', reply: true, proof: 'in_app' }], false)).toEqual(['inapp']);
        expect(validateNotice({ type: 'a.b', source: 's', category: 'info', title: { raw: 'T' } }).title).toEqual({ raw: 'T' });
        const now = new Date('2026-11-10T10:00:00Z');
        const question = { kind: 'a.b', source: 's', correlationId: 'c', category: 'approval' as const, summary: { title: { raw: 'T' } }, actions: [{ id: 'a', label: { raw: 'A' }, style: 'primary' as const }, { id: 'b', label: { raw: 'B' }, style: 'danger' as const }], expiresAt: new Date(now.getTime() + 1000) };
        expect(validateQuestion(question, { now, maxTtlSeconds: 60 }).kind).toBe('a.b');
        expect(safeText('token sk-FAKEabcdefghijklmnopqrstuvwxyz0123', 100)).toBe('token [secret hidden]');
        expect(backoffMs(2)).toBe(10_000);
        expect(chunkForTelegram('x'.repeat(5000), 4000, 3)).toEqual(['x'.repeat(4000), 'x'.repeat(1000)]);
      });
    } finally {
      for (const file of forbidden) jest.dontMock(`../core/${file}`);
    }
  });
});

describe('with the `core` option', () => {
  it('adds two providers (INTERACTION_CORE and InteractionCoreRules) after the unchanged ones, and one export', () => {
    const providers = interactionProviders({ directory: Directory, core: {} });
    expect(providers.slice(0, BASELINE_PROVIDERS.length).map(identity)).toEqual(BASELINE_PROVIDERS);
    expect(providers.slice(BASELINE_PROVIDERS.length).map(identity)).toEqual(['Symbol(INTERACTION_CORE):factory', 'InteractionCoreRules']);
    const module: DynamicModule = InteractionModule.forRoot({ directory: Directory, core: { dir: '/x' } });
    expect(module.exports).toEqual([...INTERACTION_EXPORTS, INTERACTION_CORE]);
    expect(module.imports).toHaveLength(2);
    expect(resolveInteractionOptions({ directory: Directory, core: { dir: '/x' } }).core).toEqual({ dir: '/x' });
  });
});
