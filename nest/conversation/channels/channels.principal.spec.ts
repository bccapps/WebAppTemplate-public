/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Guard drift of the channel controller (common `controllerInterceptors.testkit.ts`): every route, reads included, is a human session's, written down.
import { describe, expect, it } from '@jest/globals';
import { findRouteMismatches, findShadowedRoutes, findUnclassifiedWriteRoutes, routesOf, type CriticalRoute } from '../../common/testing/controllerInterceptors.testkit';
import { ConversationHumanSessionInterceptor } from '../tickets/humanSession';
import { ConversationChannelErrorInterceptor } from './channelErrors';
import { ConversationChannelsController } from './ConversationChannelsController';

describe('channel controller — every route is a human session\'s', () => {
  const critical: CriticalRoute[] = routesOf(ConversationChannelsController).map((route) => ({
    method: route.method as CriticalRoute['method'],
    path: route.path,
    interceptors: [ConversationHumanSessionInterceptor, ConversationChannelErrorInterceptor],
  }));

  it('lists the five routes of the family and nothing else (lots C9.1, C9.2: a channel linked by code, by name)', () => {
    expect(routesOf(ConversationChannelsController).map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'DELETE /api/v1/conversation/me/channels/:channel/links/:linkId',
      'DELETE /api/v1/conversation/me/channels/telegram/links/:linkId',
      'GET /api/v1/conversation/me/channels',
      'POST /api/v1/conversation/me/channels/:channel/link-code',
      'POST /api/v1/conversation/me/channels/telegram/link-code',
    ]);
  });

  it('carries the human-session and error interceptors on every route, with no unclassified write and no shadowed route', () => {
    expect(findRouteMismatches(ConversationChannelsController, critical)).toEqual([]);
    expect(findUnclassifiedWriteRoutes(ConversationChannelsController, critical, [])).toEqual([]);
    expect(findShadowedRoutes(ConversationChannelsController)).toEqual([]);
  });
});
