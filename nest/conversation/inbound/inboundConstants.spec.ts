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
import { DISCORD_PRESS_RULE, EMAIL_PRESS_RULE, SLACK_PRESS_RULE, isInstanceOf, linkCodeOf, routeOf } from './inboundConstants';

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
    // Lot C9.3: Discord's one route (its Interactions Endpoint URL), its application id a snowflake.
    expect(routeOf('discord', undefined)).toBe('interactions');
    expect(routeOf('discord', 'events')).toBeNull();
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
  });
});
