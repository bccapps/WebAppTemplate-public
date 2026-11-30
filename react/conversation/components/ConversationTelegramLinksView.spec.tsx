/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Telegram links panel as static markup: unavailable, bots and links, a code (deep link or not, urgent, used, expired), an error, Quest.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationChannelDto } from '../types/conversationTypes';
import type { ConversationTelegramLinksViewProps } from './ConversationTelegramLinksView';

vi.mock('../../common/core/i18n/I18n', () => ({ i18n: { getLang: () => 'en', get: (key: string) => `[${key}]` } }));
vi.mock('../../common/hooks/useI18nVersion', () => ({ useI18nVersion: () => 0 }));
const { ConversationTelegramLinksView } = await import('./ConversationTelegramLinksView');

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';
const NOW = 1_000_000;
const channel = (extra: Partial<ConversationChannelDto> = {}): ConversationChannelDto => ({
  channel: 'telegram',
  available: true,
  bots: [{ instance: '4242', scope: 'operator', username: 'hub_bot' }],
  links: [{ id: 'l1', instance: '4242', label: '@me', createdAt: 1000 }],
  ...extra,
});
const render = (props: Partial<ConversationTelegramLinksViewProps> = {}) =>
  renderToStaticMarkup(<ConversationTelegramLinksView channel={channel()} loading={false} code={null} now={NOW} busy={false} error={null} onLink={() => undefined} onUnlink={() => undefined} {...props} />);

describe('ConversationTelegramLinksView', () => {
  it('says Telegram is unavailable without a channel or a running bot', () => {
    expect(render({ channel: null })).toContain('[conversation.channels.unavailable]');
    expect(render({ channel: channel({ available: false }) })).toContain('[conversation.channels.unavailable]');
    expect(render({ channel: null, loading: true })).toContain('[conversation.channels.loading]');
  });

  it('lists the bots (scope) and the linked accounts (label, bot, unlink), never an account id', () => {
    const html = render();
    expect(html).toContain('@hub_bot');
    expect(html).toContain('[conversation.channels.bot.operator]');
    expect(html).toContain('@me');
    expect(html).toContain('[conversation.channels.unlink]');
    expect(html).toContain('cq-channels--web');
    expect(render({ channel: channel({ links: [] }) })).toContain('[conversation.channels.noLink]');
    expect(render({ surface: 'quest' })).toContain('cq-channels--quest');
  });

  it('a code: the deep link, the command, the countdown (urgent under a minute), the QR the app draws', () => {
    const html = render({ code: { value: { code: CODE, expiresAt: NOW + 300_000, instance: '4242', username: 'hub_bot' }, linksAtRequest: 1 }, renderQr: (href) => <i data-qr={href} />, onCopy: () => undefined });
    expect(html).toContain(`href="https://t.me/hub_bot?start=${CODE}"`);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(`data-qr="https://t.me/hub_bot?start=${CODE}"`);
    expect(html).toContain(`/start ${CODE}`);
    expect(html).toContain('[conversation.channels.code.copy]');
    expect(html).toContain('cq-countdown"');
    const urgent = render({ code: { value: { code: CODE, expiresAt: NOW + 30_000, instance: '4242', username: null }, linksAtRequest: 1 } });
    expect(urgent).toContain('cq-countdown--urgent');
    expect(urgent).not.toContain('https://t.me');
    expect(urgent).toContain('[conversation.channels.code.helpNoLink]');
  });

  it('a used code says the account is linked, an expired one offers a new code', () => {
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: '4242', username: 'hub_bot' };
    expect(render({ code: { value, linksAtRequest: 0 } })).toContain('[conversation.channels.code.used]');
    const expired = render({ code: { value: { ...value, expiresAt: NOW - 1 }, linksAtRequest: 1 } });
    expect(expired).toContain('[conversation.channels.code.expired]');
    expect(expired).toContain('[conversation.channels.code.new]');
  });

  it('disables the buttons while busy, the link buttons when the app turned linking off, and shows an error', () => {
    expect(render({ busy: true }).match(/<button[^>]*disabled/g)?.length).toBe(2);
    expect(render({ linkDisabled: true }).match(/<button[^>]*disabled/g)?.length).toBe(1);
    expect(render({ error: 'NOT_FOUND' })).toContain('[conversation.channels.error.NOT_FOUND]');
  });
});
