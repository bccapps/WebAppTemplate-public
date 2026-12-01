/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The channels part of the module (Telegram links): the pure model, the calls of the `channels` routes, the labels.
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { CONVERSATION_CHANNEL_ERROR_CODES, type ConversationChannelDto } from './types/conversationTypes';
import { botNameOf, botScopeKey, channelErrorLabelKey, codeUsable, formatSeconds, linkRowsOf, secondsUntil, startCommandOf, telegramChannelOf, telegramDeepLink } from './pure/channelsView';

const calls: Array<{ method: string; url: string; body?: unknown }> = [];
type Settle = { then: (cb: (value: unknown) => void) => Settle; fail: (cb: (payload: unknown) => void) => Settle; error: (cb: (payload: unknown) => void) => Settle; notAuthorized: (cb: (payload: unknown) => void) => Settle };
let outcome: { ok?: unknown; fail?: unknown } = { ok: [] };
const settle = (): Settle => {
  const result: Settle = {
    then: (cb) => (outcome.fail === undefined && cb(outcome.ok), result),
    fail: (cb) => (outcome.fail !== undefined && cb(outcome.fail), result),
    error: () => result,
    notAuthorized: () => result,
  };
  return result;
};
vi.mock('../common/core/http/HttpService', () => ({
  httpService: {
    get: (url: string) => (calls.push({ method: 'GET', url }), settle()),
    post: (url: string, body: unknown) => (calls.push({ method: 'POST', url, body }), settle()),
    delete: (url: string) => (calls.push({ method: 'DELETE', url }), settle()),
  },
}));
vi.mock('../common/services/ConfigurationService', () => ({ configurationService: { getApiUrl: (module: string) => `https://hub.test/api/v1#${module}` } }));
const { conversationApi } = await import('./services/conversationApi');

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';
const channel = (extra: Partial<ConversationChannelDto> = {}): ConversationChannelDto => ({
  channel: 'telegram',
  available: true,
  bots: [
    { instance: '4242', scope: 'operator', username: 'hub_bot' },
    { instance: '5151', scope: 'personal', username: null },
  ],
  links: [
    { id: 'l2', instance: '5151', label: '@me', createdAt: 2000 },
    { id: 'l1', instance: '4242', label: null, createdAt: 1000 },
    { id: 'l3', instance: '9999', label: '@gone', createdAt: 3000 },
  ],
  ...extra,
});

describe('channels model', () => {
  it('finds the Telegram channel, orders the links and names their bot (a bot that no longer runs: none)', () => {
    expect(telegramChannelOf([{ ...channel(), channel: 'mail' }])).toBeNull();
    expect(telegramChannelOf(null)).toBeNull();
    const rows = linkRowsOf(channel());
    expect(rows.map((row) => row.link.id)).toEqual(['l1', 'l2', 'l3']);
    expect(rows.map((row) => row.bot?.instance ?? null)).toEqual(['4242', '5151', null]);
    expect(linkRowsOf(null)).toEqual([]);
    expect(botNameOf({ instance: '4242', username: 'hub_bot' })).toBe('@hub_bot');
    expect(botNameOf({ instance: '5151', username: null })).toBe('5151');
    expect(botScopeKey('operator')).toBe('conversation.channels.bot.operator');
    expect(botScopeKey('personal')).toBe('conversation.channels.bot.personal');
  });

  it('builds the t.me link only from a bot name and a code of the expected shapes', () => {
    expect(telegramDeepLink('hub_bot', CODE)).toBe(`https://t.me/hub_bot?start=${CODE}`);
    expect(telegramDeepLink(null, CODE)).toBeNull();
    expect(telegramDeepLink('evil.example/x?', CODE)).toBeNull();
    expect(telegramDeepLink('hub_bot', 'a b&c=d')).toBeNull();
    expect(startCommandOf(CODE)).toBe(`/start ${CODE}`);
  });

  it('a code is shown until it expires or an account was linked since it was asked for', () => {
    expect(secondsUntil(10_500, 1_000)).toBe(9);
    expect(secondsUntil(1_000, 5_000)).toBe(0);
    expect(formatSeconds(125)).toBe('2:05');
    expect(codeUsable({ expiresAt: 100_000 }, 1_000, 1, 1)).toBe(true);
    expect(codeUsable({ expiresAt: 100_000 }, 1_000, 1, 2)).toBe(false);
    expect(codeUsable({ expiresAt: 1_000 }, 1_000, 1, 1)).toBe(false);
  });

  it('an error code of the routes has its label, any other the generic one', () => {
    expect(channelErrorLabelKey('CHANNEL_UNAVAILABLE')).toBe('conversation.channels.error.CHANNEL_UNAVAILABLE');
    expect(channelErrorLabelKey('STEP_UP_REQUIRED')).toBe('conversation.channels.error.UNKNOWN');
  });
});

describe('channels calls', () => {
  it('reads the channels, asks a code (for a bot, or the default one) and unlinks (id encoded)', async () => {
    outcome = { ok: [] };
    await conversationApi.channels();
    await conversationApi.telegramLinkCode('5151');
    await conversationApi.telegramLinkCode();
    await conversationApi.unlinkTelegram('a/b');
    expect(calls).toEqual([
      { method: 'GET', url: 'https://hub.test/api/v1#conversation/conversation/me/channels' },
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/telegram/link-code', body: { instance: '5151' } },
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/telegram/link-code', body: {} },
      { method: 'DELETE', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/telegram/links/a%2Fb' },
    ]);
  });

  it('lots C9.1, C9.2: a code and an unlink of a channel linked by code (channel and ids encoded)', async () => {
    outcome = { ok: [] };
    calls.length = 0;
    await conversationApi.channelLinkCode('slack', 'T0WORK');
    await conversationApi.channelLinkCode('email');
    await conversationApi.unlinkChannel('slack', 'a/b');
    expect(calls).toEqual([
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/slack/link-code', body: { instance: 'T0WORK' } },
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/email/link-code', body: {} },
      { method: 'DELETE', url: 'https://hub.test/api/v1#conversation/conversation/me/channels/slack/links/a%2Fb' },
    ]);
  });

  it('keeps the channel error codes of the server (CHANNEL_UNAVAILABLE)', async () => {
    outcome = { fail: { code: 'CHANNEL_UNAVAILABLE', statusCode: 409 } };
    await expect(conversationApi.telegramLinkCode()).rejects.toEqual({ code: 'CHANNEL_UNAVAILABLE', status: 409, details: null });
    outcome = { ok: [] };
  });
});

describe('channels labels', () => {
  const read = (lang: string) => JSON.parse(readFileSync(join(__dirname, 'locales', `locales.${lang}.json`), 'utf8')) as Record<string, string>;

  it('every error code of the channels routes and the unknown one have a label in both languages', () => {
    for (const lang of ['en', 'fr']) {
      const labels = read(lang);
      for (const code of [...CONVERSATION_CHANNEL_ERROR_CODES, 'UNKNOWN']) expect(labels[`conversation.channels.error.${code}`], `${lang} ${code}`).toBeTruthy();
    }
  });
});
