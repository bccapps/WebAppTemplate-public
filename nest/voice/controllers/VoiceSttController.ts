/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import {
  BadRequestException,
  Controller,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  UnsupportedMediaTypeException,
  UseInterceptors,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireAuthInterceptor } from '../../common/auth';
import { AdminOnlyInterceptor } from '../../common/interceptors/AdminOnlyInterceptor';
import { RejectApiTokenInterceptor } from '../../common/interceptors/RejectApiTokenInterceptor';
import { VoiceSttService } from '../services/VoiceSttService';

/** Largest audio body the route accepts (the provider's own limits are lower or comparable); beyond it: 413. */
export const MAX_STT_BODY_BYTES = 10 * 1024 * 1024;

/** A raw audio upload: `audio/*` or `application/octet-stream` (a missing type is read as WAV, the route's default). */
export function isAudioContentType(header: string | undefined): boolean {
  if (!header) return true;
  const type = header.split(';')[0].trim().toLowerCase();
  return type.startsWith('audio/') || type === 'application/octet-stream';
}

/**
 * Reads the raw request body, at most `maxBytes`: past the cap it stops collecting, pauses the request and rejects with 413
 * (an honest `Content-Length` over the cap is refused before any byte is read). The connection is marked `close` so the
 * unread remainder is not drained.
 *
 * Only a raw audio upload is read (`isAudioContentType`, else 415): the app's body parsers consume `application/json` and
 * `x-www-form-urlencoded` bodies before the handler runs, and waiting for the end of a stream that already ended would hang the
 * request. A request whose stream already ended (`readableEnded`) is refused the same way. A client that disconnects before the
 * end of its body (`close` without `end`) rejects with 400 instead of leaving the promise pending.
 */
export function readCappedBody(req: Request, maxBytes: number): Promise<Buffer> {
  const refuse = (): PayloadTooLargeException => {
    req.res?.setHeader('Connection', 'close');
    return new PayloadTooLargeException('Audio body too large');
  };
  if (!isAudioContentType(req.headers['content-type'])) return Promise.reject(new UnsupportedMediaTypeException('Send the audio as the raw request body (audio/* or application/octet-stream)'));
  if (req.readableEnded || req.destroyed) return Promise.reject(new UnsupportedMediaTypeException('The request body is not available as raw audio'));
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) return Promise.reject(refuse());
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const detach = (): void => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('close', onClose);
    };
    const onData = (chunk: Buffer): void => {
      total += chunk.length;
      if (total > maxBytes) {
        detach();
        req.pause();
        reject(refuse());
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => {
      detach();
      resolve(Buffer.concat(chunks));
    };
    const onError = (error: Error): void => {
      detach();
      reject(error);
    };
    const onClose = (): void => {
      if (req.readableEnded) return;
      detach();
      reject(new BadRequestException('Request aborted'));
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
  });
}

/**
 * Administrators only (and never a static API token): the route spends the organisation's paid provider keys, picked by
 * `accessId` among the administrators' accesses.
 */
@Controller('/api/v1/voice/stt')
@UseInterceptors(RequireAuthInterceptor, AdminOnlyInterceptor, RejectApiTokenInterceptor)
export class VoiceSttController {
  constructor(private readonly sttService: VoiceSttService) {}

  @Post()
  async transcribe(
    @Query('accessId') accessId: string,
    @Query('language') language: string | undefined,
    @Query('model') model: string | undefined,
    @Req() req: Request,
  ) {
    const audioBuffer = await readCappedBody(req, MAX_STT_BODY_BYTES);
    const contentType = req.headers['content-type'] ?? 'audio/wav';

    const result = await this.sttService.transcribe(Number(accessId), {
      audio: audioBuffer,
      contentType,
      language,
      model,
    });

    return { data: result };
  }
}
