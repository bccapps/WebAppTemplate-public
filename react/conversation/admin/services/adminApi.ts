/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HttpResult } from '../../../common/core/http/HttpResult';
import { httpService } from '../../../common/core/http/HttpService';
import { configurationService } from '../../../common/services/ConfigurationService';
import { toNotifyError } from '../../notify/services/notifyApi';
import type { ConversationChannelAdminDto, ConversationChannelAdminFilter } from '../types/adminTypes';

function admin(path: string): string {
  return `${configurationService.getApiUrl('conversation')}/admin/conversation${path}`;
}

function promiseOf<T>(result: HttpResult): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (payload: unknown) => reject(toNotifyError(payload));
    result.then(resolve).fail(fail).error(fail).notAuthorized(fail);
  });
}

/** The query of a channel listing (`userId`, `channel`), empty when unfiltered. */
export function adminChannelsQuery(filter: ConversationChannelAdminFilter = {}): string {
  const parts = [filter.userId !== undefined ? `userId=${encodeURIComponent(String(filter.userId))}` : '', filter.channel ? `channel=${encodeURIComponent(filter.channel)}` : ''].filter(Boolean);
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
}

/** The calls of the `admin` routes of `nest/conversation` (an ACTIVE administrator only). URLs: `getApiUrl('conversation')` + the resource path. */
export const conversationAdminApi = {
  /** `GET /admin/conversation/channels`: every person's channel switches, metadata only. */
  channels: (filter: ConversationChannelAdminFilter = {}): Promise<ConversationChannelAdminDto[]> => promiseOf(httpService.get(admin(`/channels${adminChannelsQuery(filter)}`))),
  /** `PATCH /admin/conversation/users/:userId/channels/:channel`: turns a person's channel off (`true`) or back on (`false`); her own switch is untouched. */
  setAdminDisabled: (userId: number, channel: string, adminDisabled: boolean): Promise<ConversationChannelAdminDto> =>
    promiseOf(httpService.patch(admin(`/users/${encodeURIComponent(String(userId))}/channels/${encodeURIComponent(channel)}`), { adminDisabled })),
};
