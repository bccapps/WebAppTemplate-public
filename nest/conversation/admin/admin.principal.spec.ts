/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Guard drift of the admin controller (lot CX0, common `controllerInterceptors.testkit.ts`): every route behind the administrator guard and the error
// boundary, written down; the throttle of the write route; the family exists only with `routes.admin`.
import { THROTTLER_LIMIT } from '@nestjs/throttler/dist/throttler.constants';
import { describe, expect, it } from '@jest/globals';
import { findRouteMismatches, findShadowedRoutes, findUnclassifiedWriteRoutes, routesOf, type CriticalRoute } from '../../common/testing/controllerInterceptors.testkit';
import { ConversationModule } from '../ConversationModule';
import { ConversationNotifyErrorInterceptor } from '../notify/notifyErrors';
import { ConversationAdminController } from './ConversationAdminController';
import { ConversationAdminInterceptor } from './ConversationAdminInterceptor';

class Directory {
  async isActive(): Promise<boolean> { return true; }
  async isAdmin(): Promise<boolean> { return false; }
}

describe('admin controller — every route is an active administrator\'s', () => {
  const critical: CriticalRoute[] = routesOf(ConversationAdminController).map((route) => ({ method: route.method as CriticalRoute['method'], path: route.path, interceptors: [ConversationAdminInterceptor, ConversationNotifyErrorInterceptor] }));

  it('lists the two routes of the family and nothing else', () => {
    expect(routesOf(ConversationAdminController).map((route) => `${route.method} ${route.path}`).sort()).toEqual(['GET /api/v1/admin/conversation/channels', 'PATCH /api/v1/admin/conversation/users/:userId/channels/:channel']);
  });

  it('carries the admin guard and the error boundary on every route, with no unclassified write and no shadowed route; the write is throttled', () => {
    expect(findRouteMismatches(ConversationAdminController, critical)).toEqual([]);
    expect(findUnclassifiedWriteRoutes(ConversationAdminController, critical, [])).toEqual([]);
    expect(findShadowedRoutes(ConversationAdminController)).toEqual([]);
    const proto = ConversationAdminController.prototype as unknown as Record<string, (...args: never[]) => unknown>;
    expect(Reflect.getMetadata(`${THROTTLER_LIMIT}default`, proto.setAdminDisabled)).toEqual(expect.any(Number));
  });

  it('exists only with routes.admin', () => {
    expect(ConversationModule.forRoot({ directory: Directory }).controllers).not.toContain(ConversationAdminController);
    expect(ConversationModule.forRoot({ directory: Directory, routes: { admin: true } }).controllers).toContain(ConversationAdminController);
  });
});
