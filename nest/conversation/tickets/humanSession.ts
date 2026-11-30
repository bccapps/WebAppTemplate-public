/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { SecurityException } from '../../common/exceptions/SecurityException';
import { CONVERSATION_HUMAN_SESSION, type ConversationHumanSession, type ConversationRequest } from './ticketPorts';

/** The person each admitted request belongs to, as the rule resolved it (never read back from `req.user` by a route: `local-trust` has its own id). */
const admitted = new WeakMap<object, number>();

/**
 * The guard of every `/me/tickets` route: the injected human-session rule must name a person (`userIdOf`), else the same `401` whatever the
 * reason (no session, the admin key, an API token, a service key, `local-trust` without the app's rule). It does not authenticate: it runs AFTER
 * the app's auth, which set `req.user`. A rule that throws refuses (fail closed).
 */
@Injectable()
export class ConversationHumanSessionInterceptor implements NestInterceptor {
  constructor(@Inject(CONVERSATION_HUMAN_SESSION) private readonly rule: ConversationHumanSession) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ConversationRequest>();
    const userId = safeUserId(this.rule, request);
    if (userId === null) throw new SecurityException('AUT', 'Unauthorized');
    admitted.set(request, userId);
    return next.handle();
  }
}

function safeUserId(rule: ConversationHumanSession, request: ConversationRequest): number | null {
  try {
    const id = rule.userIdOf(request);
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/** The person of an admitted request (a route behind the guard); a request the guard did not admit is a `401`. */
export function humanUserOf(request: object): number {
  const userId = admitted.get(request);
  if (userId === undefined) throw new SecurityException('AUT', 'Unauthorized');
  return userId;
}
