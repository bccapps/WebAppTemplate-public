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
import { ConversationLinkError } from '../links/ConversationLinkService';

/** The error codes of the channel routes: i18n keys of the front (`conversation_error_<CODE>`), never a sentence of the request. */
export type ChannelErrorCode = 'INVALID_INPUT' | 'NOT_FOUND' | 'CHANNEL_UNAVAILABLE' | 'INTERNAL';

const SPECS: Record<ChannelErrorCode, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: 'Invalid input' },
  NOT_FOUND: { status: 404, message: 'Not found' },
  CHANNEL_UNAVAILABLE: { status: 409, message: 'This channel is not available' },
  INTERNAL: { status: 500, message: 'Internal error' },
};

/** A refusal of a channel route: a fixed message per code, the details (`field`) never a value. */
export class ConversationChannelError extends Error {
  constructor(
    readonly code: ChannelErrorCode,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'ConversationChannelError';
  }
}

class ChannelHttpException extends AppException {
  constructor(
    code: ChannelErrorCode,
    private readonly field?: string,
  ) {
    super(code, SPECS[code].message, SPECS[code].status);
  }

  override getResponse(): string | object {
    return this.field === undefined ? this.message : { field: this.field, message: this.message };
  }
}

/**
 * Routes of the module: a `ConversationChannelError` or a link error becomes its HTTP form (`{ code, message, statusCode, details? }` by the common filter).
 * Anything else that is not already an HTTP error (a TypeORM error carrying SQL and parameters, a driver error) is the module's boundary: logged by its class
 * only and answered `500 INTERNAL`, so no database message, parameter or chat id reaches the client or the exception filter's log.
 */
@Injectable()
export class ConversationChannelErrorInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ConversationChannels');

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpException) return throwError(() => error);
        if (error instanceof ConversationChannelError) return throwError(() => new ChannelHttpException(error.code, error.field));
        if (error instanceof ConversationLinkError) return throwError(() => new ChannelHttpException('NOT_FOUND'));
        this.logger.warn(`route failed (${error instanceof Error ? error.name : 'error'})`);
        return throwError(() => new ChannelHttpException('INTERNAL'));
      }),
    );
  }
}
