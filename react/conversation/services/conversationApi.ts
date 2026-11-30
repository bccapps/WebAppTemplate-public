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
import { CONVERSATION_ERROR_CODES, type ConversationApiError, type ConversationErrorCode, type ConversationTicketDto, type ConversationTicketHandle } from '../types/conversationTypes';

function me(path: string): string {
  return `${configurationService.getApiUrl('conversation')}/conversation/me/tickets${path}`;
}

/** An HTTP failure as `{ code, status, details }` (a code of the module, `UNKNOWN` otherwise). */
export function toApiError(payload: unknown): ConversationApiError {
  const body = (payload ?? {}) as { code?: unknown; statusCode?: unknown; raw?: { details?: unknown } };
  const code = (CONVERSATION_ERROR_CODES as readonly string[]).includes(String(body.code)) ? (body.code as ConversationErrorCode) : 'UNKNOWN';
  const details = body.raw && typeof body.raw.details === 'object' && body.raw.details !== null ? (body.raw.details as Record<string, unknown>) : null;
  return { code, status: typeof body.statusCode === 'number' ? body.statusCode : 0, details };
}

function promiseOf<T>(result: HttpResult): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fail = (payload: unknown) => reject(toApiError(payload));
    result.then(resolve).fail(fail).error(fail).notAuthorized(fail);
  });
}

/** Every call of the `tickets` routes of `nest/conversation`. URLs: `getApiUrl('conversation')` + the resource path. */
export const conversationApi = {
  /** `GET /conversation/me/tickets?open=1`: the person's open questions, soonest expiry first. */
  tickets: (): Promise<ConversationTicketDto[]> => promiseOf(httpService.get(me('?open=1'))),
  /** `GET /conversation/me/tickets/:handle`: one question by its handle (a stranger's, an unknown one and a bare ticket id are `NOT_FOUND`). */
  ticket: (handle: ConversationTicketHandle): Promise<ConversationTicketDto> => promiseOf(httpService.get(me(`/${encodeURIComponent(handle)}`))),
  /** `POST /conversation/me/tickets/:handle/answer`: first answer wins; `STEP_UP_REQUIRED { methods, purpose }` when a proof is needed. */
  answer: (handle: ConversationTicketHandle, actionId: string, stepUpProof?: string, surface?: string): Promise<ConversationTicketDto> =>
    promiseOf(httpService.post(me(`/${encodeURIComponent(handle)}/answer`), { actionId, ...(stepUpProof ? { stepUpProof } : {}), ...(surface ? { surface } : {}) })),
};
