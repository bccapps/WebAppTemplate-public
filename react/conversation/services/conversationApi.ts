/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HttpResult } from '../../common/core/http/HttpResult';
import { httpService } from '../../common/core/http/HttpService';
import { configurationService } from '../../common/services/ConfigurationService';
import {
  CONVERSATION_CHANNEL_ERROR_CODES,
  CONVERSATION_ERROR_CODES,
  type ConversationApiError,
  type ConversationChannelDto,
  type ConversationErrorCode,
  type ConversationLinkCodeDto,
  type ConversationTicketDto,
  type ConversationTicketHandle,
} from '../types/conversationTypes';

function me(path: string): string {
  return `${configurationService.getApiUrl('conversation')}/conversation/me/tickets${path}`;
}

function channels(path: string): string {
  return `${configurationService.getApiUrl('conversation')}/conversation/me/channels${path}`;
}

const KNOWN_CODES: readonly string[] = [...CONVERSATION_ERROR_CODES, ...CONVERSATION_CHANNEL_ERROR_CODES];

/** An HTTP failure as `{ code, status, details }` (a code of the module, `UNKNOWN` otherwise). */
export function toApiError(payload: unknown): ConversationApiError {
  const body = (payload ?? {}) as { code?: unknown; statusCode?: unknown; raw?: { details?: unknown } };
  const code = KNOWN_CODES.includes(String(body.code)) ? (body.code as ConversationErrorCode) : 'UNKNOWN';
  const details = body.raw && typeof body.raw.details === 'object' && body.raw.details !== null ? (body.raw.details as Record<string, unknown>) : null;
  return { code, status: typeof body.statusCode === 'number' ? body.statusCode : 0, details };
}

function promiseOf<T>(result: HttpResult): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (payload: unknown) => reject(toApiError(payload));
    result.then(resolve).fail(fail).error(fail).notAuthorized(fail);
  });
}

/** Every call of the `tickets` and `channels` routes of `nest/conversation`. URLs: `getApiUrl('conversation')` + the resource path. */
export const conversationApi = {
  /** `GET /conversation/me/tickets?open=1`: the person's open questions, soonest expiry first. */
  tickets: (): Promise<ConversationTicketDto[]> => promiseOf(httpService.get(me('?open=1'))),
  /** `GET /conversation/me/tickets/:handle`: one question by its handle (a stranger's, an unknown one and a bare ticket id are `NOT_FOUND`). */
  ticket: (handle: ConversationTicketHandle): Promise<ConversationTicketDto> => promiseOf(httpService.get(me(`/${encodeURIComponent(handle)}`))),
  /** `POST /conversation/me/tickets/:handle/answer`: first answer wins; `STEP_UP_REQUIRED { methods, purpose }` when a proof is needed. */
  answer: (handle: ConversationTicketHandle, actionId: string, stepUpProof?: string, surface?: string): Promise<ConversationTicketDto> =>
    promiseOf(httpService.post(me(`/${encodeURIComponent(handle)}/answer`), { actionId, ...(stepUpProof ? { stepUpProof } : {}), ...(surface ? { surface } : {}) })),
  /** `GET /conversation/me/channels`: the person's channels, the bots they may use and their linked accounts. */
  channels: (): Promise<ConversationChannelDto[]> => promiseOf(httpService.get(channels(''))),
  /** `POST /conversation/me/channels/telegram/link-code`: a one-time code for `instance` (absent: the operator's bot, else the person's own), shown once. */
  telegramLinkCode: (instance?: string): Promise<ConversationLinkCodeDto> => promiseOf(httpService.post(channels('/telegram/link-code'), instance ? { instance } : {})),
  /** `DELETE /conversation/me/channels/telegram/links/:linkId`: unlinks one of the person's accounts (a stranger's or an unknown link: `NOT_FOUND`). */
  unlinkTelegram: (linkId: string): Promise<ConversationChannelDto> => promiseOf(httpService.delete(channels(`/telegram/links/${encodeURIComponent(linkId)}`))),
  /** Lots C9.1, C9.2 — `POST /conversation/me/channels/:channel/link-code`: a one-time code for a channel linked by code (`slack`, `email`), shown once. */
  channelLinkCode: (channel: string, instance?: string): Promise<ConversationLinkCodeDto> => promiseOf(httpService.post(channels(`/${encodeURIComponent(channel)}/link-code`), instance ? { instance } : {})),
  /** Lots C9.1, C9.2 — `DELETE /conversation/me/channels/:channel/links/:linkId`: unlinks one of the person's accounts of that channel. */
  unlinkChannel: (channel: string, linkId: string): Promise<ConversationChannelDto> => promiseOf(httpService.delete(channels(`/${encodeURIComponent(channel)}/links/${encodeURIComponent(linkId)}`))),
};
