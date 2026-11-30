/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Guard drift of the notify controller (common `controllerInterceptors.testkit.ts`): every route, reads included, is a person's, written down; the throttles of the
// write routes; the lot's providers and what the module exports; the erasure participant the account closure finds without importing the module.

import { THROTTLER_LIMIT, THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants';
import { describe, expect, it } from '@jest/globals';
import { findRouteMismatches, findShadowedRoutes, findUnclassifiedWriteRoutes, routesOf, type CriticalRoute } from '../../common/testing/controllerInterceptors.testkit';
import { ACCOUNT_ERASURE_PARTICIPANT, ACCOUNT_PURGE_PARTICIPANT } from '../../common/types/ExtensionPoints';
import { ConversationHumanSessionInterceptor } from '../tickets/humanSession';
import { ConversationNotifyController } from './ConversationNotifyController';
import { ConversationNotifyErasure } from './ConversationNotifyErasure';
import { ConversationNotifyErrorInterceptor } from './notifyErrors';
import { CONVERSATION_NOTIFY_EXPORTS, conversationNotifyProviders } from './notifyProviders';
import { CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_NOTIFY_EMAIL_SENDER } from './notifyOptions';
import { NOTIFY_DELIVERY_HOST, NOTIFY_PLANNER } from './notifyTokens';
import { NotifyEmailSender } from './NotifyEmailSender';

describe('notify controller — every route is a person\'s', () => {
  const critical: CriticalRoute[] = routesOf(ConversationNotifyController).map((route) => ({
    method: route.method as CriticalRoute['method'],
    path: route.path,
    interceptors: [ConversationHumanSessionInterceptor, ConversationNotifyErrorInterceptor],
  }));

  it('lists the ten routes of the family and nothing else (CX0: the box, one notice, the bulk read)', () => {
    expect(routesOf(ConversationNotifyController).map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'GET /api/v1/conversation/me/inbox',
      'GET /api/v1/conversation/me/notices',
      'GET /api/v1/conversation/me/notices/:id',
      'GET /api/v1/conversation/me/prefs',
      'GET /api/v1/conversation/me/webpush',
      'POST /api/v1/conversation/me/notices/:id/read',
      'POST /api/v1/conversation/me/notices/read',
      'POST /api/v1/conversation/me/webpush',
      'POST /api/v1/conversation/me/webpush/unsubscribe',
      'PUT /api/v1/conversation/me/prefs',
    ]);
  });

  it('carries the human-session and error interceptors on every route, with no unclassified write and no shadowed route', () => {
    expect(findRouteMismatches(ConversationNotifyController, critical)).toEqual([]);
    expect(findUnclassifiedWriteRoutes(ConversationNotifyController, critical, [])).toEqual([]);
    expect(findShadowedRoutes(ConversationNotifyController)).toEqual([]);
  });

  it('throttles every write route', () => {
    const proto = ConversationNotifyController.prototype as unknown as Record<string, (...args: never[]) => unknown>;
    for (const handler of ['updatePrefs', 'subscribe', 'unsubscribe', 'read', 'readMany']) {
      expect([handler, Reflect.getMetadata(`${THROTTLER_LIMIT}default`, proto[handler])]).toEqual([handler, expect.any(Number)]);
      expect(Reflect.getMetadata(`${THROTTLER_TTL}default`, proto[handler])).toBeGreaterThan(0);
    }
  });
});

describe('the lot\'s providers', () => {
  const providers = conversationNotifyProviders({});
  const tokens = providers.map((provider) => (typeof provider === 'function' ? provider : (provider as { provide: unknown }).provide));

  it('provides the services, the notifier\'s tokens, the delivery host of its own registry and the planner', () => {
    for (const name of ['ConversationNotifier', 'ConversationNoticeInbox', 'ConversationNotifyPrefs', 'ConversationWebPush', 'ConversationNotifyTargets', 'ConversationNotifyChannels', 'ConversationNotifyMigration', 'ConversationNotifyErasure', 'ConversationNotifyMaintenance', 'NotifyConnectors', 'NotifyKeys', 'NotifySecretReader', 'NotifyTargetResolver']) {
      expect(tokens.map((token) => (typeof token === 'function' ? token.name : ''))).toContain(name);
    }
    expect(tokens).toEqual(expect.arrayContaining([CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_NOTIFY_EMAIL_SENDER, NOTIFY_DELIVERY_HOST, NOTIFY_PLANNER]));
  });

  it('binds the e-mail port to common\'s EmailService adapter only when e-mail is configured (null otherwise), or to the app\'s own sender', () => {
    const sender = (list: ReturnType<typeof conversationNotifyProviders>) => list.find((provider) => typeof provider !== 'function' && (provider as { provide: unknown }).provide === CONVERSATION_NOTIFY_EMAIL_SENDER) as { useValue?: unknown; useExisting?: unknown };
    expect(sender(providers)).toEqual({ provide: CONVERSATION_NOTIFY_EMAIL_SENDER, useValue: null });
    expect(sender(conversationNotifyProviders({ email: { messageIdDomain: 'example.org', fallbackSubject: 's' } })).useExisting).toBe(NotifyEmailSender);
    class Mine { async sendEmail(): Promise<{ success: boolean }> { return { success: true }; } }
    expect(sender(conversationNotifyProviders({ email: { messageIdDomain: 'example.org', fallbackSubject: 's', sender: Mine } })).useExisting).toBe(Mine);
  });

  it('exports what an app\'s code injects (the notifier above all), never the connectors\' secret reader or the target resolver', () => {
    const names = CONVERSATION_NOTIFY_EXPORTS.map((entry) => entry.name);
    expect(names).toEqual(expect.arrayContaining(['ConversationNotifier', 'ConversationNotifyPrefs', 'ConversationWebPush', 'ConversationNotifyTargets', 'ConversationNoticeInbox', 'ConversationNotifyMigration']));
    expect(names).not.toContain('NotifySecretReader');
    expect(names).not.toContain('NotifyTargetResolver');
    expect(names).not.toContain('NotifyKeys');
  });
});

describe('ConversationNotifyErasure (discovery by `user`)', () => {
  it('is marked as an erasure participant and an account purge participant, so `user` finds it without importing the module', () => {
    expect(Reflect.getMetadata(ACCOUNT_ERASURE_PARTICIPANT, ConversationNotifyErasure)).toBe(true);
    expect(Reflect.getMetadata(ACCOUNT_PURGE_PARTICIPANT, ConversationNotifyErasure)).toBe(true);
    const erasure = new ConversationNotifyErasure(null as never, null as never, null as never, null as never);
    expect([erasure.erasureKey, erasure.purgeKey]).toEqual(['conversation.notify', 'conversation.notify']);
  });
});
