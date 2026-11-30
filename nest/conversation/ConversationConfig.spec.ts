/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { conversationConfigSchema, conversationDefault, DELIVERY_LEASE_MIN_SECONDS } from './conversationConfigSchema';
import { ConversationConfig } from './ConversationConfig';

const locale = (lang: string): Record<string, string> => JSON.parse(readFileSync(join(__dirname, 'locales', `conversation.${lang}.json`), 'utf8')) as Record<string, string>;

describe('locales and configuration schema', () => {
  it('has the same keys in both languages, none empty', () => {
    const en = locale('en');
    const fr = locale('fr');
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const value of [...Object.values(en), ...Object.values(fr)]) expect(value.trim()).not.toBe('');
  });

  it('translates the module and every field (label and description), and every key is prefixed by the module', () => {
    const en = locale('en');
    expect(en[conversationConfigSchema.moduleName]).toBeDefined();
    expect(en[conversationConfigSchema.description ?? '']).toBeDefined();
    for (const field of conversationConfigSchema.fields) {
      expect(field.key.startsWith('conversation_')).toBe(true);
      expect(en[field.label]).toBeDefined();
      expect(en[field.description ?? '']).toBeDefined();
    }
    for (const key of Object.keys(en)) expect(key.startsWith('conversation_')).toBe(true);
  });

  it('reads values in range, falls back to the default for a missing, mistyped or out-of-range value', () => {
    const config = (value: unknown) => new ConversationConfig({ getResolvedValue: () => value, register: () => undefined } as never);
    expect(config(30).number('conversation_ticketRetentionDays', 1, 3650)).toBe(30);
    for (const bad of [undefined, null, '', 'abc', 0, 99999]) expect(config(bad).number('conversation_ticketRetentionDays', 1, 3650)).toBe(conversationDefault('conversation_ticketRetentionDays'));
    expect(config(undefined).ticketRetentionMs()).toBe(90 * 86_400_000);
    expect(config(undefined).deliveryRetentionMs()).toBe(30 * 86_400_000);
    expect(config(undefined).deliveryLeaseMs()).toBe(180_000);
    expect(config(120).deliveryLeaseMs()).toBe(120_000);
    expect(config(600).deliveryLeaseMs()).toBe(600_000);
  });

  it('never lets the delivery lease go below the slowest send of a connector (120 s: 3 × 15 s of text + one 60 s upload + 15 s of margin)', () => {
    const config = (value: unknown) => new ConversationConfig({ getResolvedValue: () => value, register: () => undefined } as never);
    const field = conversationConfigSchema.fields.find((candidate) => candidate.key === 'conversation_deliveryLeaseSeconds');
    expect(field).toMatchObject({ defaultValue: 180, validation: { min: 120, max: 3600 } });
    expect(DELIVERY_LEASE_MIN_SECONDS).toBe(3 * 15 + 60 + 15);
    for (const tooShort of [5, 30, 60, 119]) expect(config(tooShort).deliveryLeaseMs()).toBe(180_000);
    expect(config(3601).deliveryLeaseMs()).toBe(180_000);
    const en = locale('en')['conversation_deliveryLeaseSeconds_description'];
    expect(en).toContain('120 s');
    expect(en).toContain('NTP');
  });

  it('registers its schema at bootstrap', () => {
    const registered: unknown[] = [];
    new ConversationConfig({ register: (schema: unknown) => registered.push(schema), getResolvedValue: () => undefined } as never).onApplicationBootstrap();
    expect(registered).toEqual([conversationConfigSchema]);
  });
});
