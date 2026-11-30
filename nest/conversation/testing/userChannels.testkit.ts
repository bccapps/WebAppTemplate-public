/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// `ConversationUserChannels` (`conv_user_channel`, lot C3) on a real database: the person's switch, the administrator's switch-off that the person
// can never lift (one conditional statement), the app's default for a person who never chose, the migration's import (never overwrites, counts).

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ConvUserChannelEntity } from '../entities/ConvUserChannelEntity';
import { ConversationUserChannelError, ConversationUserChannels } from '../host/ConversationUserChannels';
import { MemoryLog, openDatabase, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

export function describeUserChannels(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationUserChannels on ${name}`, () => {
    let db: OpenDatabase;
    let log: MemoryLog;
    let channels: ConversationUserChannels;
    const rows = () => db.dataSource.getRepository(ConvUserChannelEntity);

    beforeEach(async () => {
      db = await openDatabase(database());
      log = new MemoryLog();
      channels = new ConversationUserChannels(rows(), log);
    });
    afterEach(() => db.close());

    it('a person turns a channel on and off; unknown until then (null), the app\'s default applies', async () => {
      expect(await channels.get(7, 'messaging')).toBeNull();
      expect([...(await channels.enabledFor([7, 8], 'messaging', { defaultEnabled: false }))]).toEqual([]);
      expect([...(await channels.enabledFor([7, 8], 'messaging', { defaultEnabled: true }))].sort()).toEqual([7, 8]);
      expect(await channels.setEnabled(7, 'messaging', true, 1000)).toEqual({ channel: 'messaging', enabled: true, adminDisabled: false, position: 0 });
      expect([...(await channels.enabledFor([7, 8], 'messaging', { defaultEnabled: false }))]).toEqual([7]);
      expect(await channels.setEnabled(7, 'messaging', false, 2000)).toMatchObject({ enabled: false });
      expect([...(await channels.enabledFor([7], 'messaging', { defaultEnabled: true }))]).toEqual([]);
      // Another channel of the same person is another switch.
      expect(await channels.get(7, 'email')).toBeNull();
      expect(log.of('conversation.user-channel')).toMatchObject([{ outcome: 'ok', fields: { channel: 'messaging', enabled: true } }, { outcome: 'ok', fields: { enabled: false } }]);
    });

    it('an administrator\'s switch-off wins: never reached, and the person cannot turn it on (ADMIN_DISABLED, nothing written)', async () => {
      await rows().insert({ userId: 7, channel: 'messaging', enabled: true, adminDisabled: true, position: 0, createdAt: 1, updatedAt: 1 });
      expect([...(await channels.enabledFor([7], 'messaging', { defaultEnabled: true }))]).toEqual([]);
      await expect(channels.setEnabled(7, 'messaging', true)).rejects.toEqual(new ConversationUserChannelError('ADMIN_DISABLED'));
      expect(await rows().findOneByOrFail({ userId: 7, channel: 'messaging' })).toMatchObject({ enabled: true, adminDisabled: true, updatedAt: 1 });
      // Turning it OFF stays the person's right.
      expect(await channels.setEnabled(7, 'messaging', false)).toMatchObject({ enabled: false, adminDisabled: true });
      expect(log.of('conversation.user-channel')[0]).toMatchObject({ outcome: 'info', fields: { code: 'ADMIN_DISABLED' } });
    });

    it('an administrator turns a person\'s channel off and on again: only the administrator\'s flag changes (the person\'s own switch stays), a row created off when none', async () => {
      await channels.setEnabled(7, 'email', true, 1000);
      expect(await channels.setAdminDisabled(7, 'email', true, 2000)).toMatchObject({ enabled: true, adminDisabled: true });
      expect([...(await channels.enabledFor([7], 'email', { defaultEnabled: false }))]).toEqual([]);
      await expect(channels.setEnabled(7, 'email', true)).rejects.toEqual(new ConversationUserChannelError('ADMIN_DISABLED'));
      expect(await channels.setAdminDisabled(7, 'email', false, 3000)).toMatchObject({ enabled: true, adminDisabled: false });
      expect([...(await channels.enabledFor([7], 'email', { defaultEnabled: false }))]).toEqual([7]);
      // A person who never chose: a row, off, under the administrator's switch-off; lifting it leaves it off.
      expect(await channels.setAdminDisabled(8, 'webhook', true, 4000)).toEqual({ channel: 'webhook', enabled: false, adminDisabled: true, position: 0 });
      expect(await channels.setAdminDisabled(8, 'webhook', false, 5000)).toMatchObject({ enabled: false, adminDisabled: false });
      await expect(channels.setAdminDisabled(0, 'email', true)).rejects.toEqual(new ConversationUserChannelError('INVALID_INPUT'));
      expect(log.of('conversation.user-channel').map((record) => record.fields.adminDisabled).filter((value) => value !== undefined)).toEqual([true, false, true, false]);
    });

    it('lists every person\'s switches of the channels asked (metadata), oldest first, by pages, or one person\'s', async () => {
      await channels.setEnabled(7, 'email', true, 1000);
      await channels.setEnabled(8, 'webhook', false, 2000);
      await channels.setEnabled(9, 'messaging', true, 3000);
      expect(await channels.listAll(['email', 'webhook'])).toEqual([
        { userId: 7, channel: 'email', enabled: true, adminDisabled: false, position: 0, createdAt: 1000, updatedAt: 1000 },
        { userId: 8, channel: 'webhook', enabled: false, adminDisabled: false, position: 0, createdAt: 2000, updatedAt: 2000 },
      ]);
      expect(await channels.listAll(['email', 'webhook'], { limit: 1 })).toEqual([expect.objectContaining({ userId: 7 })]);
      // The next page, and one person's only: nothing is out of reach of a list past its page size.
      expect(await channels.listAll(['email', 'webhook'], { limit: 1, offset: 1 })).toEqual([expect.objectContaining({ userId: 8 })]);
      expect(await channels.listAll(['email', 'webhook'], { limit: 1, offset: 2 })).toEqual([]);
      expect(await channels.listAll(['email', 'webhook'], { userId: 8 })).toEqual([expect.objectContaining({ userId: 8, channel: 'webhook' })]);
      expect(await channels.listAll(['email', 'webhook'], { userId: 0 })).toEqual([]);
      expect(await channels.listAll(['Bad Channel'])).toEqual([]);
    });

    it('refuses malformed input before any write', async () => {
      for (const [userId, channel, enabled] of [[0, 'messaging', true], [7, 'Bad Channel', true], [7, 'messaging', 'yes']] as const) {
        await expect(channels.setEnabled(userId, channel, enabled as boolean)).rejects.toEqual(new ConversationUserChannelError('INVALID_INPUT'));
      }
      expect(await rows().count()).toBe(0);
    });

    it('imports the switches of a previous store once: copied, present (never overwritten), skipped (malformed); counts consistent', async () => {
      await channels.setEnabled(8, 'messaging', false);
      const counts = await channels.importRows([
        { userId: 7, channel: 'messaging', enabled: true, adminDisabled: false, position: 2 },
        { userId: 8, channel: 'messaging', enabled: true, adminDisabled: true },
        { userId: -1, channel: 'messaging', enabled: true, adminDisabled: false },
      ]);
      expect(counts).toEqual({ source: 3, copied: 1, present: 1, skipped: 1, adminApplied: 1, consistent: true });
      expect(await rows().findOneByOrFail({ userId: 7 })).toMatchObject({ enabled: true, adminDisabled: false, position: 2 });
      // The person's own switch is kept, but the source's administrator switch-off wins (applied to the row already here).
      expect(await rows().findOneByOrFail({ userId: 8 })).toMatchObject({ enabled: false, adminDisabled: true });
      expect(log.of('conversation.user-channel.import')[0]).toMatchObject({ outcome: 'ok', fields: { source: 3, copied: 1, present: 1, skipped: 1, adminApplied: 1 } });
    });

    it('an administrator\'s switch-off of the source wins over a switch the person turned ON here before the import (never reached, cannot relight)', async () => {
      await channels.setEnabled(7, 'messaging', true, 1000);
      await channels.setEnabled(9, 'messaging', true, 1000);
      const counts = await channels.importRows([
        { userId: 7, channel: 'messaging', enabled: true, adminDisabled: true, position: 4 },
        { userId: 9, channel: 'messaging', enabled: false, adminDisabled: false },
      ], 5000);
      expect(counts).toEqual({ source: 2, copied: 0, present: 2, skipped: 0, adminApplied: 1, consistent: true });
      expect(await rows().findOneByOrFail({ userId: 7 })).toMatchObject({ enabled: false, adminDisabled: true, position: 0, updatedAt: 5000 });
      // A row without an administrator's switch-off in the source is never overwritten.
      expect(await rows().findOneByOrFail({ userId: 9 })).toMatchObject({ enabled: true, adminDisabled: false, updatedAt: 1000 });
      expect([...(await channels.enabledFor([7, 9], 'messaging', { defaultEnabled: true }))]).toEqual([9]);
      await expect(channels.setEnabled(7, 'messaging', true)).rejects.toEqual(new ConversationUserChannelError('ADMIN_DISABLED'));
      // Imported again: nothing left to apply.
      expect(await channels.importRows([{ userId: 7, channel: 'messaging', enabled: true, adminDisabled: true }])).toMatchObject({ copied: 0, present: 1, adminApplied: 0 });
    });

    it('forgets the account\'s switches only', async () => {
      await channels.setEnabled(7, 'messaging', true);
      await channels.setEnabled(8, 'messaging', true);
      expect(await channels.forgetUser(7)).toBe(1);
      expect((await rows().find()).map((row) => row.userId)).toEqual([8]);
    });
  });
}
