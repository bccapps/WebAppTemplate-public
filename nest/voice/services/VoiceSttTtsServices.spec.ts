/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { VOICE_ACCESS_NOT_FOUND } from './VoiceAccessService';
import { VoiceSttService } from './VoiceSttService';
import { VoiceTtsService } from './VoiceTtsService';

type Access = { id: number; label: string; provider: { name: string; type: string; capabilities: string[]; baseUrl: string } | null };

const SECRET_PROVIDER_NAME = 'Acme Provider';

/** The service under test with an access lookup answering `access` and one client answering for its provider type. */
function stt(access: Access | null) {
  const whisper = { transcribe: jest.fn(async () => ({ text: 'ok' })) };
  const none = {} as never;
  const accessService = { getAccessWithSecrets: jest.fn(async () => access) };
  return { service: new VoiceSttService(accessService as never, none, none, none, whisper as never), whisper, accessService };
}
function tts(access: Access | null) {
  const google = { synthesize: jest.fn(async () => ({ audio: Buffer.alloc(1), contentType: 'audio/mpeg' })) };
  const none = {} as never;
  const accessService = { getAccessWithSecrets: jest.fn(async () => access) };
  return { service: new VoiceTtsService(accessService as never, google as never, none, none, none), google, accessService };
}
const provider = (capabilities: string[]) => ({ name: SECRET_PROVIDER_NAME, type: capabilities.includes('tts') ? 'google-cloud' : 'openai', capabilities, baseUrl: '' });
const access = (p: Access['provider']): Access => ({ id: 1, label: 'l', provider: p });

describe.each([
  ['STT', 'stt', (a: Access | null, id = 1) => stt(a).service.transcribe(id, { audio: Buffer.alloc(1), contentType: 'audio/wav' })],
  ['TTS', 'tts', (a: Access | null, id = 1) => tts(a).service.synthesize(id, { text: 'x' } as never)],
] as const)('%s refusals', (_label, capability, call) => {
  const refusals: Array<[string, Access | null, number]> = [
    ['an unknown id', null, 1],
    ['a non-integer id', null, Number.NaN],
    ['an access without provider', access(null), 1],
    ['a provider lacking the capability', access(provider(capability === 'stt' ? ['tts'] : ['stt'])), 1],
  ];
  it.each(refusals)('answers the same 404, with no provider name, for %s', async (_name, a, id) => {
    const error = await call(a, id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as NotFoundException).getStatus()).toBe(404);
    expect((error as NotFoundException).message).toBe(VOICE_ACCESS_NOT_FOUND);
    expect(JSON.stringify((error as NotFoundException).getResponse())).not.toContain(SECRET_PROVIDER_NAME);
  });

  it('serves a capable access', async () => {
    await expect(call(access(provider([capability])))).resolves.toBeDefined();
  });
});
