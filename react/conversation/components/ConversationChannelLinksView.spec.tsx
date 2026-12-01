/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Lots C9.1, C9.2, C9.3 — the links panel of a channel linked by code, as static markup: Slack, Discord and e-mail words, the message to send, the countdown, used and
// expired codes, unavailable, links and unlink, Quest.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationChannelDto } from '../types/conversationTypes';
import type { ConversationChannelLinksViewProps } from './ConversationChannelLinksView';

vi.mock('../../common/core/i18n/I18n', () => ({ i18n: { getLang: () => 'en', get: (key: string) => `[${key}]` } }));
vi.mock('../../common/hooks/useI18nVersion', () => ({ useI18nVersion: () => 0 }));
const { ConversationChannelLinksView } = await import('./ConversationChannelLinksView');
const { linkMessageOf, channelLabelKey, channelOf } = await import('../pure/channelsView');

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';
const NOW = 1_000_000;
const slack = (extra: Partial<ConversationChannelDto> = {}): ConversationChannelDto => ({
  channel: 'slack',
  available: true,
  bots: [{ instance: 'T0WORK', scope: 'operator', username: 'Work' }],
  links: [{ id: 'l1', instance: 'T0WORK', label: null, createdAt: 1000 }],
  ...extra,
});
const email = (): ConversationChannelDto => ({ channel: 'email', available: true, bots: [{ instance: 'mail', scope: 'operator', username: null, address: 'reply@hub.example' }], links: [] });
const render = (props: Partial<ConversationChannelLinksViewProps> = {}) =>
  renderToStaticMarkup(<ConversationChannelLinksView name="slack" channel={slack()} loading={false} code={null} now={NOW} busy={false} error={null} onLink={() => undefined} onUnlink={() => undefined} {...props} />);

describe('ConversationChannelLinksView', () => {
  it('the message to send and the words follow the channel', () => {
    expect(linkMessageOf('slack', CODE)).toBe(`link ${CODE}`);
    expect(linkMessageOf('email', CODE)).toBe(CODE);
    expect(channelLabelKey('email', 'links')).toBe('conversation.channels.email.links');
    expect(channelLabelKey('xmpp', 'links')).toBe('conversation.channels.slack.links');
    // Lot C9.3: Discord has its words and its slash command (HTTP interactions: a plain direct message never reaches the hub).
    expect(channelLabelKey('discord', 'links')).toBe('conversation.channels.discord.links');
    expect(linkMessageOf('discord', CODE)).toBe(`/vx link code:${CODE}`);
    // Lot C9.4: Matrix has its words and the connector's `!start <code>` command (Element keeps `/…` for itself).
    expect(channelLabelKey('matrix', 'links')).toBe('conversation.channels.matrix.links');
    expect(linkMessageOf('matrix', CODE)).toBe(`!start ${CODE}`);
    expect(channelOf([slack(), email()], 'email')?.channel).toBe('email');
    expect(channelOf(null, 'email')).toBeNull();
  });

  it('says the channel is unavailable without one or without a running instance', () => {
    expect(render({ channel: null })).toContain('[conversation.channels.slack.unavailable]');
    expect(render({ channel: slack({ available: false }) })).toContain('[conversation.channels.slack.unavailable]');
    expect(render({ channel: null, loading: true })).toContain('[conversation.channels.slack.loading]');
    expect(render({ name: 'email', channel: null })).toContain('[conversation.channels.email.unavailable]');
  });

  it('lists the workspaces or the mailbox and the links (label or the channel\'s word, unlink)', () => {
    const html = render();
    expect(html).toContain('Work');
    expect(html).toContain('[conversation.channels.slack.link]');
    expect(html).toContain('[conversation.channels.slack.noLabel]');
    expect(html).toContain('[conversation.channels.unlink]');
    expect(render({ channel: slack({ links: [] }) })).toContain('[conversation.channels.slack.noLink]');
    expect(render({ surface: 'quest' })).toContain('cq-channels--quest');
    const mail = render({ name: 'email', channel: email() });
    expect(mail).toContain('reply@hub.example');
    expect(mail).toContain('[conversation.channels.email.noLink]');
  });

  it('a code: the message to send, copied on demand, the countdown; then used or expired', () => {
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: 'T0WORK', username: 'Work' };
    const html = render({ code: { value, linksAtRequest: 1 }, onCopy: () => undefined });
    expect(html).toContain(`link ${CODE}`);
    expect(html).toContain('[conversation.channels.slack.codeHelp]');
    expect(html).toContain('[conversation.channels.slack.copy]');
    expect(html).toContain('cq-countdown"');
    expect(render({ code: { value: { ...value, expiresAt: NOW + 10_000 }, linksAtRequest: 1 } })).toContain('cq-countdown--urgent');
    expect(render({ code: { value, linksAtRequest: 0 } })).toContain('[conversation.channels.code.used]');
    expect(render({ code: { value: { ...value, expiresAt: NOW - 1 }, linksAtRequest: 1 } })).toContain('[conversation.channels.code.new]');
    const mail = render({ name: 'email', channel: email(), code: { value: { code: CODE, expiresAt: NOW + 300_000, instance: 'mail', username: null, address: 'reply@hub.example' }, linksAtRequest: 0 } });
    expect(mail).toContain(`>${CODE}<`);
    expect(mail).toContain('[conversation.channels.email.codeHelp]');
  });

  it('Discord (lot C9.3): its own words, the bot\'s name, the slash command to type in a direct message with it', () => {
    const discord: ConversationChannelDto = { channel: 'discord', available: true, bots: [{ instance: '100000000000000001', scope: 'operator', username: 'Hub bot' }], links: [] };
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: '100000000000000001', username: 'Hub bot' };
    const html = render({ name: 'discord', channel: discord, code: { value, linksAtRequest: 0 }, onCopy: () => undefined });
    expect(html).toContain('Hub bot');
    expect(html).toContain('[conversation.channels.discord.link]');
    expect(html).toContain(`/vx link code:${CODE}`);
    expect(html).toContain('[conversation.channels.discord.codeHelp]');
    expect(html).toContain('[conversation.channels.discord.copy]');
    expect(render({ name: 'discord', channel: null })).toContain('[conversation.channels.discord.unavailable]');
  });

  it('Matrix (lot C9.4): the bot account to invite, the !start command, the words that say the room must not be encrypted', () => {
    const matrix: ConversationChannelDto = { channel: 'matrix', available: true, bots: [{ instance: 'vxbot:example.org', scope: 'operator', username: 'Hub bot', address: '@vxbot:example.org' }], links: [] };
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: 'vxbot:example.org', username: 'Hub bot', address: '@vxbot:example.org' };
    const html = render({ name: 'matrix', channel: matrix, code: { value, linksAtRequest: 0 }, onCopy: () => undefined });
    expect(html).toContain('@vxbot:example.org');
    expect(html).toContain('[conversation.channels.matrix.link]');
    expect(html).toContain(`!start ${CODE}`);
    expect(html).toContain('[conversation.channels.matrix.codeHelp]');
    expect(html).toContain('[conversation.channels.matrix.copy]');
    expect(render({ name: 'matrix', channel: null })).toContain('[conversation.channels.matrix.unavailable]');
  });

  it('WhatsApp (lot C9.5): the business number to write to, the plain `link <code>` message, its own words (the number is kept to answer, never shown again)', () => {
    expect(channelLabelKey('whatsapp', 'links')).toBe('conversation.channels.whatsapp.links');
    expect(linkMessageOf('whatsapp', CODE)).toBe(`link ${CODE}`);
    const whatsapp: ConversationChannelDto = { channel: 'whatsapp', available: true, bots: [{ instance: '100000000000001', scope: 'operator', username: 'Hub', address: '+15550000099' }], links: [] };
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: '100000000000001', username: 'Hub', address: '+15550000099' };
    const html = render({ name: 'whatsapp', channel: whatsapp, code: { value, linksAtRequest: 0 }, onCopy: () => undefined });
    expect(html).toContain('+15550000099');
    expect(html).toContain('[conversation.channels.whatsapp.link]');
    expect(html).toContain(`link ${CODE}`);
    expect(html).toContain('[conversation.channels.whatsapp.codeHelp]');
    expect(html).toContain('[conversation.channels.whatsapp.copy]');
    expect(render({ name: 'whatsapp', channel: null })).toContain('[conversation.channels.whatsapp.unavailable]');
  });

  it('Signal (lot C9.6, experimental): its own words, the plain `link <code>` message, no number shown (the person asks the administrator for it)', () => {
    expect(channelLabelKey('signal', 'links')).toBe('conversation.channels.signal.links');
    expect(linkMessageOf('signal', CODE)).toBe(`link ${CODE}`);
    const signal: ConversationChannelDto = { channel: 'signal', available: true, bots: [{ instance: 'hub1', scope: 'operator', username: 'Signal du hub' }], links: [] };
    const value = { code: CODE, expiresAt: NOW + 300_000, instance: 'hub1', username: 'Signal du hub', address: null };
    const html = render({ name: 'signal', channel: signal, code: { value, linksAtRequest: 0 }, onCopy: () => undefined });
    expect(html).toContain('[conversation.channels.signal.link]');
    expect(html).toContain(`link ${CODE}`);
    expect(html).toContain('[conversation.channels.signal.codeHelp]');
    expect(html).toContain('[conversation.channels.signal.copy]');
    expect(render({ name: 'signal', channel: null })).toContain('[conversation.channels.signal.unavailable]');
  });

  it('a channel turned off for everyone still shows its links to the person who holds one, removable only: the unavailable line, her link and unlink, no link button (RB3 L4)', () => {
    const off: ConversationChannelDto = { channel: 'signal', available: false, bots: [], links: [{ id: 'l9', instance: 'hub1', label: null, createdAt: 1000 }] };
    const html = render({ name: 'signal', channel: off });
    expect(html).toContain('[conversation.channels.signal.unavailable]');
    expect(html).toContain('[conversation.channels.unlink]');
    expect(html).not.toContain('[conversation.channels.signal.link]');
    expect(render({ name: 'signal', channel: { ...off, links: [] } })).not.toContain('[conversation.channels.unlink]');
  });

  it('shows an error by its code only', () => {
    expect(render({ error: 'NOT_FOUND' })).toContain('[conversation.channels.error.NOT_FOUND]');
    expect(render({ error: 'weird' })).toContain('[conversation.channels.error.UNKNOWN]');
  });
});
