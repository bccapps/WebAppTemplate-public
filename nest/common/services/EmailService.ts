/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { ConfigurationService } from './ConfigurationService';
import { ModuleConfigService } from './ModuleConfigService';

export type SendEmailOptions = {
  cc?: string;
  bcc?: string;
  replyTo?: string;
  from?: string;
  /**
   * Display name for this message only, replacing the configured sender name
   * (`common_email_fromName`) while keeping the configured sender address.
   * Ignored when `from` is set.
   */
  fromName?: string;
  /**
   * Extra SMTP headers. Bulk senders use these to attach a provider correlation
   * id (`X-MJ-CustomID`, `X-Mailin-custom`) so opens, clicks and bounces can be
   * traced back to a recipient later.
   */
  headers?: Record<string, string>;
  /** Plain-text alternative. Improves deliverability on bulk sends. */
  text?: string;
  /**
   * `Message-ID` of this message, `<local@domain>` (printable ASCII, no blank, no CR/LF): lets a caller that threads conversations
   * know the id before the relay answers. Absent: nodemailer generates one. An invalid value fails the send
   * (`success: false`), nothing is sent.
   */
  messageId?: string;
  /** `In-Reply-To`: the `Message-ID` (`<local@domain>`) of the message this one answers. */
  inReplyTo?: string;
  /** `References`: the `Message-ID`s (`<local@domain>`, oldest first) of the thread this message belongs to; the newest 50 are sent. */
  references?: string[];
  attachments?: Array<{
    filename: string;
    content: string | Buffer;
    contentType?: string;
  }>;
};

export type SendEmailResult = {
  success: boolean;
  messageId?: string;
  /** Raw SMTP acceptance line. Kept for diagnostics only — no provider documents its shape. */
  response?: string;
  error?: string;
};

/**
 * nodemailer waits 2 minutes to connect and 10 minutes on an idle socket: an unreachable relay (firewall dropping the packets) kept the
 * calling request open until the proxy cut it with a 504, which the browser reports as a CORS error. Short bounds make the send fail
 * with a real, logged error while the request is still answerable.
 */
export const SMTP_TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 } as const;

// The look-behind starts a match only at the beginning of a run (start of text or after a separator): without it a long
// run without `@` was rescanned from each of its characters (quadratic time on hostile text).
const EMAIL_IN_TEXT = /(?<![^\s<>,;:"'()@])([^\s<>,;:"'()@]+)@([^\s<>,;:"'()@]+)/g;

/**
 * Personal data stays out of the logs: every e-mail address in `text` keeps its first character and its domain only
 * (`jean.dupont@example.fr` -> `j***@example.fr`). Used for the recipients and for transport error messages, which
 * often quote the rejected address.
 */
export function maskEmailAddresses(text: string): string {
  return text.replace(EMAIL_IN_TEXT, (_match, local: string, domain: string) => `${local.charAt(0)}***@${domain}`);
}

/** RFC 5322 `atext` and `.` (the dot-atom of `id-left` / `id-right`): printable ASCII, no `<`, `>`, `@`, quote, parenthesis, comma, colon, semicolon, bracket, backslash or blank. */
const MESSAGE_ID_SHAPE = /^<[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+>$/;

/** The most `References` entries sent: the newest ones (the end of the list), as RFC 5322 §3.6.4 advises for a long thread. */
export const MAX_REFERENCES = 50;

/** True for a `Message-ID` of the shape `<local@domain>`: printable ASCII (RFC 5322 dot-atoms), one `@`, no blank (CR/LF, U+0085 and the other Unicode separators included), no angle bracket inside, 255 characters at most. */
export function isValidMessageId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && MESSAGE_ID_SHAPE.test(value);
}

/** The last `MAX_REFERENCES` entries of `references` (the newest); `undefined` stays `undefined`. */
export function cappedReferences(references?: string[]): string[] | undefined {
  return references === undefined ? undefined : references.slice(-MAX_REFERENCES);
}

/** The first threading option that is not a valid `<local@domain>` id, as an error text, or `null` when all are valid. */
export function threadingOptionsError(options?: SendEmailOptions): string | null {
  if (options?.messageId !== undefined && !isValidMessageId(options.messageId)) return 'Invalid messageId';
  if (options?.inReplyTo !== undefined && !isValidMessageId(options.inReplyTo)) return 'Invalid inReplyTo';
  if (options?.references !== undefined && !(Array.isArray(options.references) && options.references.every(isValidMessageId))) return 'Invalid references';
  return null;
}

/** Masked recipient list for a log line: the addresses only (display names dropped), or `***` when none is found. */
export function maskRecipients(to: string): string {
  const addresses = to.match(EMAIL_IN_TEXT);
  return addresses ? addresses.map(maskEmailAddresses).join(', ') : '***';
}

/** A relay of the machine or of its private network (loopback, single-label service name, private address): the only ones allowed to talk in clear. */
export function isInternalMailHost(host: string): boolean {
  const name = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!name.includes(':') && !name.includes('.')) return true;
  if (name.includes(':')) return name === '::1' || /^f[cd][0-9a-f]{2}:/.test(name);
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return false;
  const [a, b] = name.split('.').map(Number);
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: Transporter | null = null;
  private configHash: string = '';

  constructor(
    private readonly configurationService: ConfigurationService,
    private readonly moduleConfigService: ModuleConfigService,
  ) {}

  private getConfigValue(key: string): string {
    return String(this.moduleConfigService.getDecryptedValue(key) ?? '');
  }

  private buildConfigHash(): string {
    const keys = [
      'common_email_provider',
      'common_email_brevoApiKey',
      'common_email_brevoUser',
      'common_email_mailjetApiKey',
      'common_email_mailjetSecretKey',
      'common_email_smtpHost',
      'common_email_smtpPort',
      'common_email_smtpSecure',
      'common_email_smtpUser',
      'common_email_smtpPassword',
      'common_email_maxConnections',
      'common_email_ratePerSecond',
    ];
    return keys.map((k) => this.getConfigValue(k)).join('|');
  }

  /** Currently selected provider id: `none` | `brevo` | `mailjet` | `smtp`. */
  getProvider(): string {
    return this.getConfigValue('common_email_provider') || 'none';
  }

  /**
   * Connection pooling and client-side throttling for bulk sends.
   *
   * Neither Mailjet nor Brevo publishes an SMTP throughput figure you can design
   * against, so we cap ourselves conservatively and treat the relay's own 4xx
   * responses as the real back-pressure signal.
   */
  private getPoolOptions(): typeof SMTP_TIMEOUTS & { pool: true; maxConnections: number; maxMessages: number; rateDelta: number; rateLimit: number } {
    const maxConnections = parseInt(this.getConfigValue('common_email_maxConnections'), 10) || 5;
    const ratePerSecond = parseInt(this.getConfigValue('common_email_ratePerSecond'), 10) || 10;
    return {
      pool: true,
      maxConnections,
      maxMessages: Infinity,
      rateDelta: 1000,
      rateLimit: ratePerSecond,
      ...SMTP_TIMEOUTS,
    };
  }

  private createTransport(): Transporter | null {
    const provider = this.getConfigValue('common_email_provider');

    if (provider === 'brevo') {
      const apiKey = this.getConfigValue('common_email_brevoApiKey');
      const user = this.getConfigValue('common_email_brevoUser');
      if (!apiKey || !user) {
        this.logger.warn('Brevo provider selected but credentials are missing');
        return null;
      }
      // Never log any part of the credentials (key fragments, SMTP login): the configuration state is enough to diagnose.
      this.logger.log('Brevo transport configured');
      return nodemailer.createTransport({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user, pass: apiKey },
        ...this.getPoolOptions(),
      });
    }

    if (provider === 'mailjet') {
      const apiKey = this.getConfigValue('common_email_mailjetApiKey');
      const secretKey = this.getConfigValue('common_email_mailjetSecretKey');
      if (!apiKey || !secretKey) {
        this.logger.warn('Mailjet provider selected but credentials are missing');
        return null;
      }
      return nodemailer.createTransport({
        host: 'in-v3.mailjet.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: apiKey, pass: secretKey },
        ...this.getPoolOptions(),
      });
    }

    if (provider === 'smtp') {
      const host = this.getConfigValue('common_email_smtpHost');
      const port = parseInt(this.getConfigValue('common_email_smtpPort'), 10) || 465;
      const secure = this.getConfigValue('common_email_smtpSecure') === 'true';
      const user = this.getConfigValue('common_email_smtpUser');
      const pass = this.getConfigValue('common_email_smtpPassword');
      if (!host) {
        this.logger.warn('SMTP provider selected but host is missing');
        return null;
      }
      return nodemailer.createTransport({
        host,
        port,
        secure,
        // Without it, someone on the path only has to hide STARTTLS to read the credentials and the sign-in codes.
        requireTLS: !secure && !isInternalMailHost(host),
        auth: user ? { user, pass } : undefined,
        ...this.getPoolOptions(),
      });
    }

    return null;
  }

  private getTransport(): Transporter | null {
    const hash = this.buildConfigHash();
    if (this.transporter && this.configHash === hash) {
      return this.transporter;
    }
    // Transports are pooled now, so a superseded one holds open SMTP sockets
    // until it is told to let go.
    this.transporter?.close?.();
    this.transporter = this.createTransport();
    this.configHash = hash;
    return this.transporter;
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    options?: SendEmailOptions,
  ): Promise<SendEmailResult> {
    const threadingError = threadingOptionsError(options);
    if (threadingError) {
      this.logger.warn(threadingError);
      return { success: false, error: threadingError };
    }
    const transport = this.getTransport();
    if (!transport) {
      const provider = this.getConfigValue('common_email_provider');
      const msg = provider === 'none'
        ? 'Email provider is disabled'
        : 'Email transport not configured properly';
      this.logger.warn(msg);
      return { success: false, error: msg };
    }

    const fromAddress = options?.from
      || this.buildFromAddress(options?.fromName);

    try {
      const info = await transport.sendMail({
        from: fromAddress,
        to,
        subject,
        html,
        text: options?.text,
        cc: options?.cc,
        bcc: options?.bcc,
        replyTo: options?.replyTo,
        headers: options?.headers,
        messageId: options?.messageId,
        inReplyTo: options?.inReplyTo,
        references: cappedReferences(options?.references),
        attachments: options?.attachments,
      });
      this.logger.log(`Email sent to ${maskRecipients(to)}, messageId: ${info.messageId}`);
      return { success: true, messageId: info.messageId, response: info.response };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Failed to send email to ${maskRecipients(to)}: ${maskEmailAddresses(errorMsg)}`);
      return { success: false, error: errorMsg };
    }
  }

  async sendTestEmail(to: string): Promise<SendEmailResult> {
    const subject = 'Test Email';
    const html = `
      <div style="font-family: sans-serif; padding: 20px;">
        <h2>Test Email</h2>
        <p>This is a test email to verify your email configuration is working correctly.</p>
        <p style="color: #666; font-size: 12px;">Sent at: ${new Date().toISOString()}</p>
      </div>
    `;
    return this.sendEmail(to, subject, html);
  }

  private buildFromAddress(nameOverride?: string): string {
    const address = this.getConfigValue('common_email_fromAddress');
    // Control characters would allow header injection; quotes/backslashes would break the quoted name.
    const override = nameOverride?.replace(/[\u0000-\u001f\u007f"\\]/g, '').trim();
    const name = override || this.getConfigValue('common_email_fromName');
    if (!address) return '';
    return name ? `"${name}" <${address}>` : address;
  }
}
