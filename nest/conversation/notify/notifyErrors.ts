/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { CallHandler, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable, catchError, throwError } from 'rxjs';
import { AppException } from '../../common/exceptions/AppException';

/** The error codes of the notification routes: i18n keys of the front (`conversation.notify.error.<CODE>`), never a sentence of the request. */
export type NotifyErrorCode = 'INVALID_INPUT' | 'NOT_FOUND' | 'CHANNEL_UNAVAILABLE' | 'ADMIN_DISABLED' | 'LIMIT_REACHED' | 'INTERNAL';

export const NOTIFY_ERROR_CODES: readonly NotifyErrorCode[] = ['INVALID_INPUT', 'NOT_FOUND', 'CHANNEL_UNAVAILABLE', 'ADMIN_DISABLED', 'LIMIT_REACHED', 'INTERNAL'];

const SPECS: Record<NotifyErrorCode, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: 'Invalid input' },
  NOT_FOUND: { status: 404, message: 'Not found' },
  CHANNEL_UNAVAILABLE: { status: 409, message: 'This channel is not available' },
  ADMIN_DISABLED: { status: 403, message: 'This channel was turned off by an administrator' },
  LIMIT_REACHED: { status: 409, message: 'Limit reached' },
  INTERNAL: { status: 500, message: 'Internal error' },
};

/** A refusal of the notification services: a code, and for `INVALID_INPUT` the name of the field (never its value). */
export class ConversationNotifyError extends Error {
  constructor(
    readonly code: NotifyErrorCode,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'ConversationNotifyError';
  }
}

class NotifyHttpException extends AppException {
  constructor(
    code: NotifyErrorCode,
    private readonly field?: string,
  ) {
    super(code, SPECS[code].message, SPECS[code].status);
  }

  override getResponse(): string | object {
    return this.field === undefined ? this.message : { field: this.field, message: this.message };
  }
}

/**
 * Routes of the family: a `ConversationNotifyError` becomes its HTTP form (`{ code, message, statusCode, details? }` by the common filter). Anything else that is not
 * already an HTTP error (a TypeORM error carrying SQL and parameters, a driver error) is the module's boundary: logged by its class only and answered `500 INTERNAL`,
 * so no database message, parameter, endpoint or address reaches the client or the exception filter's log.
 */
@Injectable()
export class ConversationNotifyErrorInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ConversationNotify');

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpException) return throwError(() => error);
        if (error instanceof ConversationNotifyError) return throwError(() => new NotifyHttpException(error.code, error.field));
        this.logger.warn(`route failed (${error instanceof Error ? error.name : 'error'})`);
        return throwError(() => new NotifyHttpException('INTERNAL'));
      }),
    );
  }
}
