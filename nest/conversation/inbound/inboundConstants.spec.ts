/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { messageRawId as discordMessageRawId } from '../core/connectors/discord/cjs';
import { mailRawId } from '../core/connectors/email/cjs';
import { messageRawId } from '../core/connectors/slack/cjs';
import { messageRawId as signalMessageRawId } from '../core/connectors/signal/cjs';
import { DISCORD_PRESS_RULE, EMAIL_PRESS_RULE, INBOUND_CHANNELS, INBOUND_ROUTES, REDELIVERY_DEDUPED_CHANNELS, SLACK_PRESS_RULE, acceptsMethod, isInstanceOf, linkCodeOf, routeOf, signalPressRule } from './inboundConstants';

const CODE = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCde';

describe('webhook channel constants', () => {
  it('reads a link code only when the text IS the code (alone, or after « link »), never out of a sentence', () => {
    expect(linkCodeOf(CODE)).toBe(CODE);
    expect(linkCodeOf(`  link ${CODE}  `)).toBe(CODE);
    expect(linkCodeOf(`/start ${CODE}`)).toBe(CODE);
    expect(linkCodeOf(`${CODE}\n\n-- \nAlice`)).toBe(CODE);
    expect(linkCodeOf(`\n\n${CODE}`)).toBe(CODE);
    expect(linkCodeOf(`voici mon code ${CODE}`)).toBeNull();
    expect(linkCodeOf(`link ${CODE} merci`)).toBeNull();
    expect(linkCodeOf(`hello ${CODE}`)).toBeNull();
    expect(linkCodeOf(CODE.slice(1))).toBeNull();
    expect(linkCodeOf('')).toBeNull();
  });

  it('knows each channel\'s routes (the host declares them) and the shape of its instances', () => {
    expect(routeOf('email', undefined)).toBe('mail');
    expect(routeOf('email', 'events')).toBeNull();
    expect(routeOf('slack', undefined)).toBeNull();
    expect(['events', 'interactivity', 'commands'].map((route) => routeOf('slack', route))).toEqual(['events', 'interactivity', 'commands']);
    expect(routeOf('slack', 'payload')).toBeNull();
    expect(isInstanceOf('slack', 'T0123ABC')).toBe(true);
    expect(isInstanceOf('slack', 't0123abc')).toBe(false);
    expect(isInstanceOf('email', 'mail')).toBe(true);
    expect(isInstanceOf('email', '../mail')).toBe(false);
    // Discord is polled (its Gateway): no route; its application id is a snowflake.
    expect(INBOUND_ROUTES.discord).toEqual([]);
    expect(routeOf('discord', undefined)).toBeNull();
    expect(routeOf('discord', 'interactions')).toBeNull();
    expect(REDELIVERY_DEDUPED_CHANNELS.has('discord')).toBe(true);
    expect(isInstanceOf('discord', '100000000000000001')).toBe(true);
    expect(isInstanceOf('discord', '1234')).toBe(false);
    expect(isInstanceOf('discord', '100000000000000001/x')).toBe(false);
    expect(isInstanceOf('slack', '100000000000000001')).toBe(false);
    expect(isInstanceOf('matrix' as never, 'x')).toBe(false);
  });

  it('names a sent message the way an inbound reply hashes it (Slack `<conversation>:<ts>`, e-mail the Message-ID, Discord `<channel>:<message>`)', () => {
    expect(SLACK_PRESS_RULE.sentRawId('T01', 'U01', 'D0123:1700000000.000100')).toBe(messageRawId('D0123', '1700000000.000100'));
    expect(EMAIL_PRESS_RULE.sentRawId('mail', 'a@b.example', 'vcc.ab@hub.example')).toBe(mailRawId('VCC.AB@hub.example'));
    // Discord: the delivery names `user:<id>`, the sent ref carries the real direct message; a press names the channel and the message.
    expect(DISCORD_PRESS_RULE.sentRawId('100000000000000001', 'user:100000000000000002', '100000000000000003:100000000000000004')).toBe(discordMessageRawId('100000000000000003', '100000000000000004'));
    expect(DISCORD_PRESS_RULE.messageRawId('100000000000000001', '100000000000000003', '100000000000000004')).toBe(discordMessageRawId('100000000000000003', '100000000000000004'));
    expect(DISCORD_PRESS_RULE).toMatchObject({ accountFact: 'user', chatFact: 'channel', messageFact: 'message' });
    // Where a press on a sent card comes from: the bare user id, the channel of the sent ref; with no readable ref, the delivery's own address.
    expect(DISCORD_PRESS_RULE.sentPlace?.('user:100000000000000002', 'user:100000000000000002', ['odd', '100000000000000003:100000000000000004'])).toEqual({ account: '100000000000000002', chat: '100000000000000003' });
    expect(DISCORD_PRESS_RULE.sentPlace?.('channel:100000000000000003', 'channel:100000000000000003', [])).toEqual({ account: 'channel:100000000000000003', chat: 'channel:100000000000000003' });
  });

  it('Signal (lot C9.6): polled (no route, no HTTP method accepted), a label for an instance never a phone number, replays deduped by the host', () => {
    expect(INBOUND_CHANNELS).toContain('signal');
    expect(INBOUND_ROUTES.signal).toEqual([]);
    expect(routeOf('signal', undefined)).toBeNull();
    expect(routeOf('signal', 'webhook')).toBeNull();
    expect(acceptsMethod('signal', 'POST')).toBe(true);
    expect(acceptsMethod('signal', 'GET')).toBe(false);
    expect(REDELIVERY_DEDUPED_CHANNELS.has('signal')).toBe(true);
    expect(['hub1', 'a.b-c_d:e', 'x'.repeat(64)].map((label) => isInstanceOf('signal', label))).toEqual([true, true, true]);
    expect(['', 'x'.repeat(65), '15550000900', '+15550000900', '1555.000.0900', 'a b', 'hub/1'].map((label) => isInstanceOf('signal', label))).toEqual([false, false, false, false, false, false, false]);
  });

  it('Signal names a sent message by (the account\'s own ACI, its send time), keeps no sent id in a delivery row, and refuses when the account does not run', () => {
    const rule = signalPressRule((instance) => (instance === 'hub1' ? '00000000-0000-4000-8000-000000000900' : null));
    expect(rule.sentRawId('hub1', '00000000-0000-4000-8000-000000000101', '1800100000000')).toBe(signalMessageRawId('00000000-0000-4000-8000-000000000900', '1800100000000'));
    expect(() => rule.sentRawId('hub2', 'x', '1')).toThrow('SIGNAL_INSTANCE_NOT_RUNNING');
    expect(rule.keepsSentIds).toBe(false);
  });
});
