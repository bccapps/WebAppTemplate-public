/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, jest } from '@jest/globals';
import * as nodemailer from 'nodemailer';
import { EmailService, isInternalMailHost, MAX_REFERENCES, SMTP_TIMEOUTS, cappedReferences, isValidMessageId, maskEmailAddresses, maskRecipients, threadingOptionsError } from './EmailService';

const serviceWith = (config: Record<string, string>): EmailService =>
  new EmailService({} as never, { getDecryptedValue: (key: string) => config[key] ?? '' } as never);

describe('EmailService SMTP timeouts', () => {
  const configs: Record<string, Record<string, string>> = {
    smtp: { common_email_provider: 'smtp', common_email_smtpHost: 'relay.example.com', common_email_smtpPort: '465', common_email_smtpSecure: 'true' },
    brevo: { common_email_provider: 'brevo', common_email_brevoUser: 'u', common_email_brevoApiKey: 'k' },
    mailjet: { common_email_provider: 'mailjet', common_email_mailjetApiKey: 'a', common_email_mailjetSecretKey: 's' },
  };

  it.each(Object.keys(configs))('%s: a relay that does not answer fails fast instead of holding the request for minutes', async (provider) => {
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async () => ({}), close: () => undefined } as never);
    await serviceWith(configs[provider]).sendEmail('a@b.c', 's', '<p>x</p>');
    expect(create).toHaveBeenCalledWith(expect.objectContaining(SMTP_TIMEOUTS));
    create.mockRestore();
  });

  it('the bounds are far below a proxy timeout (100 s on Cloudflare)', () => {
    expect(SMTP_TIMEOUTS.connectionTimeout + SMTP_TIMEOUTS.greetingTimeout + SMTP_TIMEOUTS.socketTimeout).toBeLessThan(100_000);
  });

  it('reports the failure of an unreachable relay as an unsuccessful result', async () => {
    const send = jest.fn(async () => { throw new Error('Connection timeout'); });
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    const result = await serviceWith(configs.smtp).sendEmail('a@b.c', 's', '<p>x</p>');
    expect(result).toEqual({ success: false, error: 'Connection timeout' });
    create.mockRestore();
  });
});

describe('EmailService encryption towards the relay', () => {
  const optionsOf = async (config: Record<string, string>): Promise<unknown> => {
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async () => ({}), close: () => undefined } as never);
    await serviceWith(config).sendEmail('a@b.c', 's', '<p>x</p>');
    const [options] = create.mock.calls[0];
    create.mockRestore();
    return options;
  };
  const smtp = (host: string, secure: string) => ({ common_email_provider: 'smtp', common_email_smtpHost: host, common_email_smtpPort: '587', common_email_smtpSecure: secure });

  it('is required by the public relays: a hidden STARTTLS fails instead of sending in clear', async () => {
    await expect(optionsOf({ common_email_provider: 'brevo', common_email_brevoUser: 'u', common_email_brevoApiKey: 'k' })).resolves.toMatchObject({ requireTLS: true });
    await expect(optionsOf({ common_email_provider: 'mailjet', common_email_mailjetApiKey: 'a', common_email_mailjetSecretKey: 's' })).resolves.toMatchObject({ requireTLS: true });
    await expect(optionsOf(smtp('relay.example.com', 'false'))).resolves.toMatchObject({ secure: false, requireTLS: true });
    await expect(optionsOf(smtp('relay.example.com', 'true'))).resolves.toMatchObject({ secure: true, requireTLS: false });
    await expect(optionsOf(smtp('mailpit', 'false'))).resolves.toMatchObject({ secure: false, requireTLS: false });
  });

  it('knows an internal relay from a public one', () => {
    for (const host of ['localhost', 'mailpit', '127.0.0.1', '10.8.0.3', '172.16.0.1', '192.168.1.4', '::1', '[::1]', 'fd12:3456::1']) expect(isInternalMailHost(host)).toBe(true);
    for (const host of ['relay.example.com', '8.8.8.8', '172.32.0.1', '192.169.0.1', '2001:db8::1', '10.example.com']) expect(isInternalMailHost(host)).toBe(false);
  });
});

describe('EmailService credentials in logs', () => {
  it('never logs any part of the Brevo key nor the SMTP login when the transport is created', async () => {
    const apiKey = 'xkeysib-0123456789abcdef0123456789abcdef-SECRETTAIL';
    const user = 'smtp-login@example.test';
    const service = serviceWith({ common_email_provider: 'brevo', common_email_brevoUser: user, common_email_brevoApiKey: apiKey });
    const logger = (service as unknown as { logger: { log: (m: string) => void; warn: (m: string) => void; error: (m: string) => void } }).logger;
    const spies = (['log', 'warn', 'error'] as const).map((level) => jest.spyOn(logger, level).mockImplementation(() => undefined));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: async () => ({ messageId: 'id-1', response: '250 OK' }), close: () => undefined } as never);
    await service.sendEmail('jean.dupont@example.fr', 's', '<p>x</p>');
    const lines = spies.flatMap((spy) => spy.mock.calls.map((call) => String(call[0]))).join('\n');
    expect(lines).toContain('Brevo transport configured');
    expect(lines).not.toContain('xkeysib');
    expect(lines).not.toContain(apiKey.slice(0, 10));
    expect(lines).not.toContain('SECRETTAIL');
    expect(lines).not.toContain(user);
    create.mockRestore();
    spies.forEach((spy) => spy.mockRestore());
  });
});

describe('EmailService log masking', () => {
  it('keeps the first character and the domain of every address in a text', () => {
    expect(maskEmailAddresses('550 5.1.1 <jean.dupont@example.fr>: Recipient address rejected')).toBe(
      '550 5.1.1 <j***@example.fr>: Recipient address rejected',
    );
    expect(maskEmailAddresses('no address here')).toBe('no address here');
  });

  it('lists the masked addresses of a recipient field, without the display names', () => {
    expect(maskRecipients('Jean Dupont <jean.dupont@example.fr>, marie@test.io')).toBe('j***@example.fr, m***@test.io');
    expect(maskRecipients('not an address')).toBe('***');
  });

  it('never logs a full recipient address', async () => {
    const service = serviceWith({ common_email_provider: 'smtp', common_email_smtpHost: 'relay.example.com', common_email_smtpPort: '465', common_email_smtpSecure: 'true' });
    const log = jest.spyOn((service as unknown as { logger: { log: (m: string) => void } }).logger, 'log').mockImplementation(() => undefined);
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: async () => ({ messageId: 'id-1', response: '250 OK' }),
      close: () => undefined,
    } as never);
    await service.sendEmail('jean.dupont@example.fr', 's', '<p>x</p>');
    const lines = log.mock.calls.map((call) => String(call[0])).join('\n');
    expect(lines).toContain('j***@example.fr');
    expect(lines).not.toContain('jean.dupont@example.fr');
    create.mockRestore();
    log.mockRestore();
  });
});

describe('EmailService per-message sender name', () => {
  const smtp = {
    common_email_provider: 'smtp', common_email_smtpHost: 'relay.example.com', common_email_smtpPort: '465', common_email_smtpSecure: 'true',
    common_email_fromAddress: 'noreply@example.com', common_email_fromName: 'Global',
  };

  const sentFrom = async (options?: { fromName?: string }): Promise<unknown> => {
    const send = jest.fn(async (_message: unknown) => ({ messageId: 'id', response: '250 OK' }));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', options);
    create.mockRestore();
    return (send.mock.calls[0][0] as { from: string }).from;
  };

  it('keeps the global sender name without an override', async () => {
    expect(await sentFrom()).toBe('"Global" <noreply@example.com>');
  });

  it('replaces the name but keeps the configured address', async () => {
    expect(await sentFrom({ fromName: 'Papang Labs' })).toBe('"Papang Labs" <noreply@example.com>');
  });

  it('strips quotes and line breaks from the override (header injection)', async () => {
    expect(await sentFrom({ fromName: 'Evil"\r\nBcc: x@y.z' })).toBe('"EvilBcc: x@y.z" <noreply@example.com>');
  });

  it('falls back to the global name when the override is blank', async () => {
    expect(await sentFrom({ fromName: '  ' })).toBe('"Global" <noreply@example.com>');
  });
});

describe('EmailService threading headers (messageId, inReplyTo, references)', () => {
  const smtp = { common_email_provider: 'smtp', common_email_smtpHost: 'relay.example.com', common_email_smtpPort: '465', common_email_smtpSecure: 'true', common_email_fromAddress: 'noreply@example.com' };

  it('accepts <local@domain> and refuses everything else, CR/LF included', () => {
    for (const ok of ['<a@b.c>', '<thread.1+x@mail.example.org>', '<0123456789abcdef@host>']) expect(isValidMessageId(ok)).toBe(true);
    const bad = ['', 'a@b.c', '<a@b.c', 'a@b.c>', '<@b.c>', '<a@>', '<a@b@c>', '<a b@c>', '<a@b.c>\r\nBcc: x@y.z', '<a\n@b.c>', '<<a@b.c>>', `<${'a'.repeat(260)}@b.c>`];
    const unicodeAndPunctuation = ['<a\u0085b@c.d>', '<a@b\u0085c.d>', '<é@b.c>', '<a@bé.c>', '<a\u2028b@c.d>', '<a\u00a0b@c.d>', '<"a"@b.c>', '<a(b)@c.d>', '<a@b(c).d>', '<a,b@c.d>', '<a:b@c.d>', '<a;b@c.d>', '<a[b]@c.d>', '<a\\b@c.d>', '<a\tb@c.d>', '<a\u007fb@c.d>', '<a\u0000b@c.d>'];
    for (const value of unicodeAndPunctuation) expect(isValidMessageId(value)).toBe(false);
    for (const value of bad) expect(isValidMessageId(value)).toBe(false);
    expect(isValidMessageId(undefined)).toBe(false);
    expect(isValidMessageId(42)).toBe(false);
  });

  it('caps references at the newest 50 (a 2,000-entry thread is not sent whole) and keeps a short list as it is', () => {
    const thread = Array.from({ length: 2000 }, (_, index) => `<m${index}@x.test>`);
    expect(MAX_REFERENCES).toBe(50);
    expect(threadingOptionsError({ references: thread })).toBeNull();
    const capped = cappedReferences(thread) as string[];
    expect(capped).toHaveLength(50);
    expect(capped[0]).toBe('<m1950@x.test>');
    expect(capped[49]).toBe('<m1999@x.test>');
    expect(cappedReferences(['<a@b.c>'])).toEqual(['<a@b.c>']);
    expect(cappedReferences(undefined)).toBeUndefined();
  });

  it('sends at most 50 references to the transport, the newest', async () => {
    const send = jest.fn(async (_message: unknown) => ({ messageId: 'id' }));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    const thread = Array.from({ length: 2000 }, (_, index) => `<m${index}@x.test>`);
    await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', { references: thread });
    create.mockRestore();
    const sent = (send.mock.calls[0][0] as { references: string[] }).references;
    expect(sent).toHaveLength(50);
    expect(sent.at(-1)).toBe('<m1999@x.test>');
  });

  it('threadingOptionsError names the first invalid option and is null for none or valid ones', () => {
    expect(threadingOptionsError()).toBeNull();
    expect(threadingOptionsError({ text: 'x' })).toBeNull();
    expect(threadingOptionsError({ messageId: '<a@b.c>', inReplyTo: '<p@b.c>', references: ['<r@b.c>', '<p@b.c>'] })).toBeNull();
    expect(threadingOptionsError({ messageId: 'nope' })).toBe('Invalid messageId');
    expect(threadingOptionsError({ inReplyTo: '<a@b.c>\r\nX: y' })).toBe('Invalid inReplyTo');
    expect(threadingOptionsError({ references: ['<r@b.c>', 'bad'] })).toBe('Invalid references');
  });

  it('hands the three ids to the transport', async () => {
    const send = jest.fn(async (_message: unknown) => ({ messageId: '<m@x.test>', response: '250 OK' }));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    const result = await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', { messageId: '<m@x.test>', inReplyTo: '<p@x.test>', references: ['<r@x.test>', '<p@x.test>'] });
    create.mockRestore();
    expect(result).toMatchObject({ success: true, messageId: '<m@x.test>' });
    expect(send.mock.calls[0][0]).toMatchObject({ messageId: '<m@x.test>', inReplyTo: '<p@x.test>', references: ['<r@x.test>', '<p@x.test>'] });
  });

  it('the real nodemailer writes them as headers and keeps the given Message-ID', async () => {
    const real = nodemailer.createTransport({ streamTransport: true, buffer: true });
    let raw = '';
    const capture = { sendMail: async (message: never) => { const info = await real.sendMail(message); raw = String(info.message); return info; }, close: () => undefined };
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue(capture as never);
    const result = await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', { messageId: '<m@x.test>', inReplyTo: '<p@x.test>', references: ['<r@x.test>', '<p@x.test>'] });
    create.mockRestore();
    expect(result.messageId).toBe('<m@x.test>');
    expect(raw).toContain('Message-ID: <m@x.test>');
    expect(raw).toContain('In-Reply-To: <p@x.test>');
    expect(raw).toMatch(/References: <r@x\.test>\s+<p@x\.test>/);
  });

  it('an invalid id fails the send before any transport is touched (success false, nothing sent)', async () => {
    const send = jest.fn(async (_message: unknown) => ({ messageId: 'id' }));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    const result = await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', { messageId: '<a@b.c>\r\nBcc: x@y.z' });
    expect(result).toEqual({ success: false, error: 'Invalid messageId' });
    expect(create).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    create.mockRestore();
  });

  it('leaves the ids undefined when the caller gives none (existing callers are unchanged)', async () => {
    const send = jest.fn(async (_message: unknown) => ({ messageId: 'id' }));
    const create = jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: send, close: () => undefined } as never);
    await serviceWith(smtp).sendEmail('a@b.c', 's', '<p>x</p>', { text: 'plain' });
    create.mockRestore();
    expect(send.mock.calls[0][0]).toMatchObject({ messageId: undefined, inReplyTo: undefined, references: undefined, text: 'plain' });
  });
});
