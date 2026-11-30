/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Body, Controller, Get, Inject, Param, Patch, Query, UseInterceptors } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ConversationUserChannels, USER_CHANNEL_PATTERN } from '../host/ConversationUserChannels';
import { NotifyConnectors } from '../notify/NotifyConnectors';
import { ConversationNotifyError, ConversationNotifyErrorInterceptor } from '../notify/notifyErrors';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import type { ConversationChannelAdminDto } from './ConversationChannelAdminDto';
import { ConversationAdminInterceptor } from './ConversationAdminInterceptor';

/** The resolved `routes.admin` (injected): the app's own channel names listed beside the notifier's and Telegram. */
export const CONVERSATION_ADMIN_ROUTES = Symbol('CONVERSATION_ADMIN_ROUTES');

export interface ConversationAdminRoutesOptions {
  /** The app's own channels (`conv_user_channel.channel`, e.g. AgentHub's `messaging`) the panel lists beside `webpush`, `email`, `webhook` and `telegram`. */
  channels?: readonly string[];
}

export interface ResolvedAdminRoutes {
  channels: readonly string[];
}

/** `routes.admin` with its defaults; a channel name outside `USER_CHANNEL_PATTERN` is a configuration error. */
export function resolveAdminRoutes(option: boolean | ConversationAdminRoutesOptions | undefined): ResolvedAdminRoutes | null {
  if (option === undefined || option === false) return null;
  const channels = option === true ? [] : [...(option.channels ?? [])];
  if (!channels.every((channel) => typeof channel === 'string' && USER_CHANNEL_PATTERN.test(channel))) throw new Error('[conversation] routes.admin.channels: channel names match /^[a-z][a-z0-9_-]{0,31}$/');
  return { channels };
}

const PAGE_DEFAULT = 200;
const PAGE_MAX = 500;
const ID = /^[1-9][0-9]{0,14}$/;
const THIRTY_PER_MINUTE = { default: { limit: 30, ttl: 60_000 } };

function optionalInt(value: string | undefined, field: string, max: number): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (!/^[0-9]{1,15}$/.test(value) || Number(value) > max) throw new ConversationNotifyError('INVALID_INPUT', field);
  return Number(value);
}

/**
 * The administrators' view of the per-person channel switches (lot CX0, opt-in `routes.admin`): `GET /channels` lists metadata only (who, which channel,
 * the person's switch, the administrator's switch-off, dates — never an address, an endpoint, a chat id or a secret), `PATCH …/users/:userId/channels/:channel`
 * turns an ACTIVE account's channel off or back on (`ConversationUserChannels.setAdminDisabled`: the person's own switch is never written; an inactive or
 * unknown account is the same `400` as a malformed id, nothing written). Every route: an ACTIVE
 * administrator only (`ConversationAdminInterceptor`, the same `401` otherwise); errors `{ code, message, statusCode, details? }` (`INVALID_INPUT`, `INTERNAL`).
 */
@Controller('/api/v1/admin/conversation')
@UseInterceptors(ConversationAdminInterceptor, ConversationNotifyErrorInterceptor)
export class ConversationAdminController {
  constructor(
    private readonly userChannels: ConversationUserChannels,
    private readonly connectors: NotifyConnectors,
    @Inject(CONVERSATION_ADMIN_ROUTES) private readonly routes: ResolvedAdminRoutes,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  /** The channels the panel covers: the notifier's (those it has a connector for), Telegram, then the app's own. */
  private channels(): string[] {
    return [...new Set([...this.connectors.kinds, 'telegram', ...this.routes.channels])];
  }

  @Get('channels')
  async list(@Query('userId') userId?: string, @Query('channel') channel?: string, @Query('limit') limit?: string, @Query('offset') offset?: string): Promise<ConversationChannelAdminDto[]> {
    const known = this.channels();
    if (channel !== undefined && !known.includes(channel)) throw new ConversationNotifyError('INVALID_INPUT', 'channel');
    const user = optionalInt(userId, 'userId', Number.MAX_SAFE_INTEGER);
    const rows = await this.userChannels.listAll(channel === undefined ? known : [channel], {
      limit: optionalInt(limit, 'limit', PAGE_MAX) || PAGE_DEFAULT,
      offset: optionalInt(offset, 'offset', Number.MAX_SAFE_INTEGER) ?? 0,
      ...(user === undefined ? {} : { userId: user }),
    });
    const names = await this.namesOf(rows.map((row) => row.userId));
    this.log.trace('conversation.admin.channels', 'ok', { action: 'list', count: rows.length });
    return rows.map((row) => ({ userId: row.userId, displayName: names.get(row.userId) ?? null, channel: row.channel, enabled: row.enabled, adminDisabled: row.adminDisabled, createdAt: row.createdAt, updatedAt: row.updatedAt }));
  }

  @Patch('users/:userId/channels/:channel')
  @Throttle(THIRTY_PER_MINUTE)
  async setAdminDisabled(@Param('userId') userId: string, @Param('channel') channel: string, @Body() body: unknown): Promise<ConversationChannelAdminDto> {
    if (!ID.test(userId)) throw new ConversationNotifyError('INVALID_INPUT', 'userId');
    if (!this.channels().includes(channel)) throw new ConversationNotifyError('INVALID_INPUT', 'channel');
    const disabled = typeof body === 'object' && body !== null ? (body as { adminDisabled?: unknown }).adminDisabled : undefined;
    if (typeof disabled !== 'boolean') throw new ConversationNotifyError('INVALID_INPUT', 'adminDisabled');
    const id = Number(userId);
    // An account the app does not know as active gets the same 400 as a malformed id: no row is ever created for it (nobody would erase it).
    if (!(await this.directory.isActive(id).catch(() => false))) {
      this.log.trace('conversation.admin.channels', 'info', { action: disabled ? 'disable' : 'enable', channel, code: 'ACCOUNT_INACTIVE' });
      throw new ConversationNotifyError('INVALID_INPUT', 'userId');
    }
    await this.userChannels.setAdminDisabled(id, channel, disabled);
    const [row] = await this.userChannels.listAll([channel], { userId: id, limit: 1 });
    this.log.trace('conversation.admin.channels', 'ok', { action: disabled ? 'disable' : 'enable', channel });
    const names = await this.namesOf([id]);
    return { userId: id, displayName: names.get(id) ?? null, channel, enabled: row.enabled, adminDisabled: row.adminDisabled, createdAt: row.createdAt, updatedAt: row.updatedAt };
  }

  private async namesOf(userIds: number[]): Promise<Map<number, string>> {
    if (this.directory.displayNames === undefined || userIds.length === 0) return new Map();
    return this.directory.displayNames([...new Set(userIds)]).catch(() => new Map<number, string>());
  }
}
