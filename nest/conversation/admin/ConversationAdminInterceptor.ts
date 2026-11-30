/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import { from, type Observable, switchMap } from 'rxjs';
import { SecurityException } from '../../common/exceptions/SecurityException';
import { CONVERSATION_DIRECTORY, CONVERSATION_LOG, type ConversationDirectory, type ConversationLog } from '../ports';
import type { ConversationRequest } from '../tickets/ticketPorts';

type AdminRequest = ConversationRequest & { user?: (ConversationRequest['user'] & { admin?: unknown }) | null };

/**
 * Whether the request is an administrator's, fail closed: the auth layer's `admin === true`; never an API token, a service key or a machine (MCP) credential;
 * a person's session (`kind: 'user'`) must still be an ACTIVE administrator in the app's directory, read now (an administrator demoted since the session
 * began is refused). An app without accounts (`admin-token`, `local-trust`) has only its operator: its `admin` principal passes.
 */
export async function isAdminRequest(request: AdminRequest, directory: ConversationDirectory): Promise<boolean> {
  const user = request.user;
  if (user === undefined || user === null || user.admin !== true || user.isApiToken === true) return false;
  if (request.servicePrincipal || request.mcpPrincipal || request.mcpCredential) return false;
  if (user.kind === 'admin-token' || user.kind === 'local-trust') return true;
  if (user.kind !== 'user' || typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id <= 0) return false;
  const [admin, active] = await Promise.all([directory.isAdmin(user.id).catch(() => false), directory.isActive(user.id).catch(() => false)]);
  return admin === true && active === true;
}

/** The guard of every `/api/v1/admin/conversation` route: the same `401` for every refusal (no principal, a person, an API token, a demoted administrator). */
@Injectable()
export class ConversationAdminInterceptor implements NestInterceptor {
  constructor(
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    return from(isAdminRequest(request, this.directory)).pipe(
      switchMap((admitted) => {
        if (!admitted) {
          this.log.trace('conversation.admin.refused', 'info', { route: 'admin' });
          throw new SecurityException('AUT', 'Unauthorized');
        }
        return next.handle();
      }),
    );
  }
}
