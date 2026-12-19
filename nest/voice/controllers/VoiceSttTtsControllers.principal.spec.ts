/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { RequireAuthInterceptor } from '../../common/auth';
import { AdminOnlyInterceptor } from '../../common/interceptors/AdminOnlyInterceptor';
import { RejectApiTokenInterceptor } from '../../common/interceptors/RejectApiTokenInterceptor';
import { type CriticalRoute, findRouteMismatches, findUnclassifiedWriteRoutes } from '../../common/testing/controllerInterceptors.testkit';
import { VoiceSttController } from './VoiceSttController';
import { VoiceTtsController } from './VoiceTtsController';

/**
 * The paid-key routes (STT / TTS through an administrators' access) are administrators-only and refuse a static API token:
 * any signed-in user could otherwise spend the organisation's provider keys by picking an `accessId`.
 */
const GUARDS = [RequireAuthInterceptor, AdminOnlyInterceptor, RejectApiTokenInterceptor];
const STT_ROUTES: CriticalRoute[] = [{ method: 'POST', path: '/api/v1/voice/stt', interceptors: GUARDS }];
const TTS_ROUTES: CriticalRoute[] = [{ method: 'POST', path: '/api/v1/voice/tts', interceptors: GUARDS }];

describe('VoiceSttController / VoiceTtsController principal guards', () => {
  it('keeps the STT route behind authentication, then administrators only, then no API token', () => {
    expect(findRouteMismatches(VoiceSttController, STT_ROUTES)).toEqual([]);
    expect(findUnclassifiedWriteRoutes(VoiceSttController, STT_ROUTES, [])).toEqual([]);
  });

  it('keeps the TTS route behind authentication, then administrators only, then no API token', () => {
    expect(findRouteMismatches(VoiceTtsController, TTS_ROUTES)).toEqual([]);
    expect(findUnclassifiedWriteRoutes(VoiceTtsController, TTS_ROUTES, [])).toEqual([]);
  });
});
