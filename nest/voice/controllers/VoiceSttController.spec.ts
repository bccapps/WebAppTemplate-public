/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, jest } from '@jest/globals';
import { PayloadTooLargeException } from '@nestjs/common';
import type { Request } from 'express';
import { Readable } from 'node:stream';
import { MAX_STT_BODY_BYTES, readCappedBody, VoiceSttController } from './VoiceSttController';
import type { VoiceSttService } from '../services/VoiceSttService';

/** A request-like readable: the chunks it streams and the headers it announces. */
function fakeRequest(chunks: Buffer[], headers: Record<string, string> = {}): Request & { destroyed: boolean } {
  const stream = Readable.from(chunks) as unknown as Request & { destroyed: boolean };
  (stream as { headers: Record<string, string> }).headers = headers;
  (stream as { res?: { setHeader: (name: string, value: string) => void } }).res = { setHeader: jest.fn() };
  return stream;
}

describe('readCappedBody', () => {
  it('concatenates a body within the cap', async () => {
    const body = await readCappedBody(fakeRequest([Buffer.from('ab'), Buffer.from('cd')]), 10);
    expect(body.toString()).toBe('abcd');
  });

  it('refuses with 413 as soon as the collected bytes pass the cap, and stops collecting', async () => {
    const req = fakeRequest([Buffer.alloc(6), Buffer.alloc(6), Buffer.alloc(6)]);
    await expect(readCappedBody(req, 10)).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(req.res?.setHeader).toHaveBeenCalledWith('Connection', 'close');
  });

  it('refuses an announced Content-Length over the cap without reading a byte', async () => {
    const req = fakeRequest([Buffer.alloc(1)], { 'content-length': String(11) });
    await expect(readCappedBody(req, 10)).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(req.listenerCount('data')).toBe(0);
  });

  it('accepts a body of exactly the cap', async () => {
    const body = await readCappedBody(fakeRequest([Buffer.alloc(10)]), 10);
    expect(body.length).toBe(10);
  });
});

describe('VoiceSttController', () => {
  it('caps the body at 10 MB and answers 413 before calling the provider', async () => {
    const transcribe = jest.fn(async (_id: number, _request: unknown) => ({ text: 'x' }));
    const controller = new VoiceSttController({ transcribe } as unknown as VoiceSttService);
    const req = fakeRequest([Buffer.alloc(1)], { 'content-length': String(MAX_STT_BODY_BYTES + 1) });
    await expect(controller.transcribe('1', undefined, undefined, req)).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('hands the audio, its type and the options to the service', async () => {
    const transcribe = jest.fn(async (_id: number, _request: unknown) => ({ text: 'x' }));
    const controller = new VoiceSttController({ transcribe } as unknown as VoiceSttService);
    const req = fakeRequest([Buffer.from('wav')], { 'content-type': 'audio/wav' });
    const result = await controller.transcribe('7', 'fr', 'm', req);
    expect(result).toEqual({ data: { text: 'x' } });
    expect(transcribe).toHaveBeenCalledWith(7, expect.objectContaining({ contentType: 'audio/wav', language: 'fr', model: 'm' }));
  });
});
