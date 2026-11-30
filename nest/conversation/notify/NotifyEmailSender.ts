/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import type { EmailSendOptions, EmailSendResult, EmailSender } from '../core/connectors/email/cjs';
import { EmailService } from '../../common/services/EmailService';

/**
 * The module's default e-mail port: `common`'s `EmailService.sendEmail(to, subject, html, options)` (the template rule: never a transporter of one's own). `common` is a
 * requirement of the module and exports `EmailService`, so the module needs no port to bind: an app that wants another sender passes `notify.email.sender`. The connector's
 * `messageId` has no angle brackets (`vcc.<hex>@<domain>`), `EmailService` wants `<local@domain>`; headers (`Auto-Submitted`, `List-Unsubscribe`…) and the text part pass
 * through. The module sends no attachment (a notice has none): a request that names one is refused, nothing sent. The result carries no error text (it may quote an address).
 */
@Injectable()
export class NotifyEmailSender implements EmailSender {
  constructor(private readonly email: EmailService) {}

  async sendEmail(to: string, subject: string, html: string, options: EmailSendOptions): Promise<EmailSendResult> {
    if (options.attachments.length > 0) return { success: false };
    const result = await this.email.sendEmail(to, subject, html, { text: options.text, messageId: `<${options.messageId}>`, headers: { ...options.headers } });
    return { success: result.success, ...(result.messageId === undefined ? {} : { messageId: result.messageId }) };
  }
}
