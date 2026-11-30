/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { ingestPolled, type HttpClient } from '../core/connectors/core/cjs';
import { messageRawId, TelegramConnector } from '../core/connectors/telegram/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { FakeBotApi, fakeToken, textUpdate, TELEGRAM_TEST_ENTITIES } from '../testing/telegramRig.testkit';
import { TEST_MASTER_KEY } from '../testing/conversationHarness';
import { TELEGRAM_CHANNEL, TELEGRAM_PRESS_RULE, updateIdOf } from './telegramConstants';

describe('updateIdOf', () => {
  it('reads the Bot API update id of a connector update reference', () => {
    expect(updateIdOf('telegram:424242:15')).toBe(15);
    expect(updateIdOf('telegram:1:0')).toBe(0);
  });

  it.each([undefined, '', 'telegram:424242', 'telegram:abc:1', 'telegram:424242:-1', 'telegram:424242:1x', 'email:424242:1', 'telegram:424242:1234567890123456', 'telegram:424242:1:2'])('refuses %j', (ref) => {
    expect(updateIdOf(ref)).toBeNull();
  });
});

describe('the Telegram press rule', () => {
  it('names the origin facts the connector writes and hashes message ids as the connector does', async () => {
    process.env.CRYPT_DB_MASTER_KEY = TEST_MASTER_KEY;
    const refOf = new ConversationKeyService().refHasher().forChannel(TELEGRAM_CHANNEL);
    const api = new FakeBotApi();
    const connector = new TelegramConnector({ token: fakeToken('424242'), http: api as HttpClient });
    api.push('424242', textUpdate(5, 1001, 'hi'), { update_id: 6, callback_query: { id: 'cb6', from: { id: 1001, is_bot: false }, message: { message_id: 77, chat: { id: 1001, type: 'private' } }, data: 'x1:abc' } });
    const result = await ingestPolled(connector, { context: { t: 1, refOf } });
    if (result.ok === false) throw new Error('poll failed');
    const [text, press] = result.updates;
    expect(text.type === 'inbound' && text.messageRef).toBe(refOf(TELEGRAM_PRESS_RULE.sentRawId('424242', '1001', '1005')));
    expect(press.type === 'press' && [press.origin[TELEGRAM_PRESS_RULE.accountFact], press.origin[TELEGRAM_PRESS_RULE.chatFact], press.origin[TELEGRAM_PRESS_RULE.messageFact]]).toEqual(['1001', '1001', '77']);
    expect(TELEGRAM_PRESS_RULE.messageRawId('424242', '1001', '77')).toBe(messageRawId('424242', '1001', '77'));
    // In a private chat the chat id IS the person's id, so the VALUES of two facts coincide: the NAMES are pinned (they are what the connector writes).
    expect(TELEGRAM_PRESS_RULE).toMatchObject({ accountFact: 'from', chatFact: 'chat', messageFact: 'message' });
    expect(Object.keys(press.type === 'press' ? press.origin : {}).sort()).toEqual(['callbackQueryId', 'chat', 'from', 'message']);
    // The bot is part of the raw id: the same chat and message on another bot is another reference.
    expect(refOf(TELEGRAM_PRESS_RULE.messageRawId('424242', '1001', '77'))).not.toBe(refOf(TELEGRAM_PRESS_RULE.messageRawId('515151', '1001', '77')));
    expect(TELEGRAM_TEST_ENTITIES.length).toBeGreaterThan(4);
  });
});
