/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { FunctionalException } from '../exceptions/FunctionalException';
import { buildConfigStack } from '../testing/ConfigAdminWrites.testkit';
import { ModuleConfigSchema } from '../types/ModuleConfigSchema';
import { ConfigurationService } from './ConfigurationService';

type Row = { name: string; value: string };

const build = (initial: Row[]) => {
  let rows = initial;
  let release: (() => void) | null = null;
  const find = jest.fn(async (): Promise<Row[]> => {
    if (release === null && gate) await new Promise<void>((resolve) => { release = resolve; });
    return rows;
  });
  let gate = false;
  const mapper = { mapFromEntities: (entities: Row[]) => entities };
  const service = new ConfigurationService({ find } as never, mapper as never, { getAllSchemas: () => [] } as never);
  return {
    service, find,
    /** Makes the next database read wait until `releaseQuery()`. */
    holdNextQuery: (next: Row[]): void => { gate = true; release = null; rows = next; },
    releaseQuery: (): void => { gate = false; release?.(); },
  };
};

describe('ConfigurationService cache reload', () => {
  it('keeps serving the previous values while a reload is in flight, instead of reading as empty', async () => {
    const { service, holdNextQuery, releaseQuery } = build([{ name: 'switch', value: 'true' }]);
    await service.getConfiguration();
    expect(service.get('switch')).toBe('true');
    holdNextQuery([{ name: 'switch', value: 'false' }]);
    (service as unknown as { cacheLoadedAt: number }).cacheLoadedAt = 0; // stale: next read reloads
    const reload = service.getConfiguration();
    await Promise.resolve();
    expect(service.get('switch')).toBe('true'); // used to be undefined here
    releaseQuery();
    await reload;
    expect(service.get('switch')).toBe('false');
  });

  it('shares one database query between concurrent reloads', async () => {
    const { service, find, holdNextQuery, releaseQuery } = build([{ name: 'a', value: '1' }]);
    holdNextQuery([{ name: 'a', value: '2' }]);
    const reads = [service.getConfiguration(), service.getConfiguration(), service.getConfiguration()];
    await Promise.resolve();
    releaseQuery();
    await Promise.all(reads);
    expect(find).toHaveBeenCalledTimes(1);
    expect(service.get('a')).toBe('2');
  });
});

describe('ConfigurationService: rows of a retired module (RETIRED_CONFIG_MODULES) once it is unlinked', () => {
  const OTHERS = [
    { name: 'app_title', value: 'My app', description: 'Title' },
    { name: 'interactions_banner', value: 'shown', description: 'not the retired module: no `interaction_` prefix' },
    { name: 'demo_count', value: '5', description: '' },
    { name: 'demo_secret', value: 'enc:demo', description: '' },
    { name: 'api_url_demo', value: '/api/v1', description: 'Demo API' },
  ];
  const RETIRED = [
    { name: 'interaction_telegramOperatorBotToken', value: 'enc:bot-token', description: '' },
    { name: 'interaction_allowUsers', value: 'true', description: '' },
  ];
  const DEMO: ModuleConfigSchema = {
    moduleId: 'demo',
    moduleName: 'Demo',
    fields: [
      { key: 'demo_count', label: 'Count', type: 'number', defaultValue: 5 },
      { key: 'demo_secret', label: 'Secret', type: 'secret', defaultValue: '' },
    ],
  };
  const INTERACTION: ModuleConfigSchema = {
    moduleId: 'interaction',
    moduleName: 'Interaction',
    fields: [
      { key: 'interaction_allowUsers', label: 'Allow', type: 'boolean', defaultValue: false },
      { key: 'interaction_telegramOperatorBotToken', label: 'Bot', type: 'secret' },
    ],
  };
  const names = (dtos: Array<{ name: string }>): string[] => dtos.map((dto) => dto.name);
  const refusal = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise;
    } catch (error) {
      expect(error).toBeInstanceOf(FunctionalException);
      return (error as FunctionalException).code;
    }
    throw new Error('expected a FunctionalException');
  };

  it('hides them from the public list and the admin « General » list, every other row unchanged', async () => {
    const { config } = buildConfigStack([DEMO], [...OTHERS, ...RETIRED]);
    const { config: without } = buildConfigStack([DEMO], OTHERS);
    expect(await config.getPublicConfiguration()).toEqual(await without.getPublicConfiguration());
    expect(names(await config.getPublicConfiguration())).toEqual(['app_title', 'interactions_banner', 'demo_count', 'api_url_demo']);
    expect(await config.getGlobalConfiguration()).toEqual(await without.getGlobalConfiguration());
    expect(names(await config.getGlobalConfiguration())).toEqual(['app_title', 'interactions_banner']);
    expect(JSON.stringify(await config.getPublicConfiguration())).not.toContain('bot-token');
    expect(config.get('interaction_allowUsers')).toBe('true'); // server-side reads unchanged: nothing is deleted
  });

  it('never changes them through PUT /configurations: an unchanged resend is skipped, any other value refused', async () => {
    const { config, repo, valueOf } = buildConfigStack([DEMO], [...OTHERS, ...RETIRED]);
    const before = repo.save.calls;
    await config.updateFromAdmin([{ name: 'interaction_telegramOperatorBotToken', value: 'enc:bot-token', description: '' }]);
    expect(repo.save.calls).toBe(before);
    expect(await refusal(config.updateFromAdmin([
      { name: 'app_title', value: 'Changed', description: 'Title' },
      { name: 'interaction_telegramOperatorBotToken', value: '', description: '' },
    ]))).toBe('CFG_UNKNOWN_KEY');
    expect(await refusal(config.updateFromAdmin([{ name: 'interaction_allowUsers', value: 'false', description: '' }]))).toBe('CFG_UNKNOWN_KEY');
    expect(await refusal(config.updateFromAdmin([{ name: 'interaction_newKey', value: 'x', description: '' }]))).toBe('CFG_UNKNOWN_KEY');
    expect(valueOf('interaction_telegramOperatorBotToken')).toBe('enc:bot-token');
    expect(valueOf('interaction_allowUsers')).toBe('true');
    expect(valueOf('app_title')).toBe('My app');
    expect(valueOf('interaction_newKey')).toBeUndefined();
  });

  it('keeps them exactly as before while the module is still linked (its schema registered)', async () => {
    const { config, valueOf } = buildConfigStack([DEMO, INTERACTION], [...OTHERS, ...RETIRED]);
    expect(names(await config.getPublicConfiguration())).toEqual(['app_title', 'interactions_banner', 'demo_count', 'api_url_demo', 'interaction_allowUsers']);
    expect(names(await config.getGlobalConfiguration())).toEqual(['app_title', 'interactions_banner']);
    await config.updateFromAdmin([{ name: 'interaction_allowUsers', value: 'false', description: '' }]);
    expect(valueOf('interaction_allowUsers')).toBe('false');
  });
});

describe('public configuration', () => {
  it('leaves out what only the server and the administrators use, keeps what the pages read', async () => {
    const hidden = [
      'walletIntelligence_alchemySigningKeys', 'common_email_provider', 'common_email_smtpHost', 'common_email_fromAddress', 'common_storage_r2_bucket', 'common_private_storage_provider',
      'infra_alert_email', 'user_techUserId', 'common_bugReport_recipientEmail', 'commerce.vat.sync.alertEmail', 'llmProxy_discoveryNotifyEmail',
    ];
    const shown = ['app_title', 'common_brand_siteName', 'user_authEmailEnabled', 'commerce.email.accountUrl', 'support_email'];
    const { config } = buildConfigStack([], [...hidden, ...shown].map((name) => ({ name, value: 'x', description: '' })));
    expect((await config.getPublicConfiguration()).map((dto) => dto.name)).toEqual(shown);
    expect(config.get('common_email_provider')).toBe('x');
  });
});
