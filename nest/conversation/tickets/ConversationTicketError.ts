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

// Error taxonomy of the `tickets` routes. The code is the contract (the front maps it to `conversation.errors.<code>`); the message is a fixed
// English sentence per code, never a value of the request.

export type ConversationTicketErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'CHANNEL_NOT_ALLOWED'
  | 'STEP_UP_REQUIRED'
  | 'ALREADY_ANSWERED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'ANSWER_REFUSED'
  | 'IN_PROGRESS'
  | 'INTERNAL';

/** Extra facts a code carries (never a secret, a proof or a personal value). */
export interface ConversationTicketErrorDetails {
  methods?: string[];
  purpose?: string;
  reason?: string;
  via?: string;
  at?: string;
  required?: string[];
  field?: string;
}

const SPECS: Record<ConversationTicketErrorCode, { status: number; message: string }> = {
  INVALID_INPUT: { status: 400, message: 'Invalid input' },
  NOT_FOUND: { status: 404, message: 'Not found' },
  CHANNEL_NOT_ALLOWED: { status: 403, message: 'This question cannot be answered from this channel' },
  STEP_UP_REQUIRED: { status: 403, message: 'A recent proof of identity is required' },
  ALREADY_ANSWERED: { status: 409, message: 'This question was already answered' },
  CANCELLED: { status: 409, message: 'This question was cancelled' },
  EXPIRED: { status: 410, message: 'This question has expired' },
  ANSWER_REFUSED: { status: 409, message: 'The answer was refused' },
  IN_PROGRESS: { status: 409, message: 'An answer to this question is being applied' },
  INTERNAL: { status: 500, message: 'Internal error' },
};

/** What the service throws; the error interceptor turns it into its HTTP form. */
export class ConversationTicketError extends Error {
  constructor(
    readonly code: ConversationTicketErrorCode,
    readonly details: ConversationTicketErrorDetails = {},
  ) {
    super(code);
    this.name = 'ConversationTicketError';
  }
}

/** The HTTP form: the common `AppExceptionFilter` writes `{ code, message, statusCode, details? }`. */
export class ConversationTicketHttpException extends AppException {
  constructor(
    code: ConversationTicketErrorCode,
    private readonly detailsBody: ConversationTicketErrorDetails,
  ) {
    super(code, SPECS[code].message, SPECS[code].status);
  }

  override getResponse(): string | object {
    return Object.keys(this.detailsBody).length === 0 ? this.message : { ...this.detailsBody, message: this.message };
  }
}

/** The class name of an error, with its short driver code when it has one: never a message (it may carry SQL and parameters). */
export function safeErrorCode(error: unknown): string {
  const name = error instanceof Error ? error.name : 'error';
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? `${name}:${code}` : name;
}

/**
 * The boundary of the routes: a `ConversationTicketError` becomes its HTTP form, an HTTP error (the auth layer's 401, a throttle's 429) passes
 * as it is, anything else (a driver error carrying SQL, a core failure) is logged by class only and answered `500 INTERNAL`.
 */
@Injectable()
export class ConversationTicketErrorInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ConversationTickets');

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpException) return throwError(() => error);
        if (error instanceof ConversationTicketError) return throwError(() => new ConversationTicketHttpException(error.code, error.details));
        this.logger.warn(`route failed (${safeErrorCode(error)})`);
        return throwError(() => new ConversationTicketHttpException('INTERNAL', {}));
      }),
    );
  }
}
