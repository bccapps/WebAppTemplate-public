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
import {
  NOTIFY_ERROR_CODES,
  type ConversationInboxDto,
  type ConversationNoticeDto,
  type ConversationNoticeListDto,
  type ConversationNotifyPrefsDto,
  type ConversationWebPushDto,
  type NotifyApiError,
  type NotifyErrorCode,
  type NotifyPrefsPatch,
  type WebPushSubscribeBody,
} from '../types/notifyTypes';

function me(path: string): string {
  return `${configurationService.getApiUrl('conversation')}/conversation/me${path}`;
}

/** An HTTP failure as `{ code, status, field }` (a code of the module, `UNKNOWN` otherwise). */
export function toNotifyError(payload: unknown): NotifyApiError {
  const body = (payload ?? {}) as { code?: unknown; statusCode?: unknown; raw?: { details?: { field?: unknown } } };
  const code = (NOTIFY_ERROR_CODES as readonly string[]).includes(String(body.code)) ? (body.code as NotifyErrorCode) : 'UNKNOWN';
  const field = typeof body.raw?.details?.field === 'string' ? body.raw.details.field : null;
  return { code, status: typeof body.statusCode === 'number' ? body.statusCode : 0, field };
}

function promiseOf<T>(result: HttpResult): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (payload: unknown) => reject(toNotifyError(payload));
    result.then(resolve).fail(fail).error(fail).notAuthorized(fail);
  });
}

/** Every call of the `notify` routes of `nest/conversation`. URLs: `getApiUrl('conversation')` + the resource path. */
export const conversationNotifyApi = {
  /** `GET /conversation/me/prefs`: quiet hours, zone, critical bypass and the channels the app serves (switch, administrator's switch-off, ready). */
  prefs: (): Promise<ConversationNotifyPrefsDto> => promiseOf(httpService.get(me('/prefs'))),
  /** `PUT /conversation/me/prefs`: the fields given change, the answer is the state in force. */
  updatePrefs: (patch: NotifyPrefsPatch): Promise<ConversationNotifyPrefsDto> => promiseOf(httpService.put(me('/prefs'), patch)),
  /** `GET /conversation/me/webpush`: is the channel available, the VAPID public key, how many browsers of the person are subscribed. */
  webpush: (): Promise<ConversationWebPushDto> => promiseOf(httpService.get(me('/webpush'))),
  /** `POST /conversation/me/webpush`: subscribes the browser. */
  subscribe: (body: WebPushSubscribeBody): Promise<ConversationWebPushDto> => promiseOf(httpService.post(me('/webpush'), body)),
  /** `POST /conversation/me/webpush/unsubscribe`: unsubscribes the browser's endpoint (in the body: an endpoint is a capability, it never goes in a URL an access log keeps; only the person's own is touched). */
  unsubscribe: (endpoint: string): Promise<ConversationWebPushDto> => promiseOf(httpService.post(me('/webpush/unsubscribe'), { endpoint })),
  /** `GET /conversation/me/notices`: the in-app box, newest first, with the unread count. */
  notices: (options: { unread?: boolean; limit?: number } = {}): Promise<ConversationNoticeListDto> => {
    const query = [options.unread ? 'unread=1' : '', options.limit ? `limit=${options.limit}` : ''].filter(Boolean).join('&');
    return promiseOf(httpService.get(me(query ? `/notices?${query}` : '/notices')));
  },
  /** `GET /conversation/me/inbox`: the open questions and the unread notices, with their count (a header badge, the host). */
  inbox: (): Promise<ConversationInboxDto> => promiseOf(httpService.get(me('/inbox'))),
  /** `GET /conversation/me/notices/:id`: one notice of the person (another person's is the same `NOT_FOUND` as an unknown one). */
  notice: (id: string): Promise<ConversationNoticeDto> => promiseOf(httpService.get(me(`/notices/${encodeURIComponent(id)}`))),
  /** `POST /conversation/me/notices/read`: reads several notices (`ids`, at most 100) or all of them (`'all'`). */
  readNotices: (ids: readonly string[] | 'all'): Promise<{ read: number; unread: number }> => promiseOf(httpService.post(me('/notices/read'), ids === 'all' ? { all: true } : { ids })),
  /** `POST /conversation/me/notices/:id/read`: reads (acknowledges) one notice. */
  readNotice: (id: string): Promise<ConversationNoticeDto> => promiseOf(httpService.post(me(`/notices/${encodeURIComponent(id)}/read`), {})),
};
