/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AppPlugin, AppPluginFactory, HeaderActionsProps } from '../common/plugins/AppPlugin';
import { RequireAdmin, RequireAuth } from '../common/plugins/guards';
import { ConversationHost } from './host/components/ConversationHost';
import { ConversationInboxBadge } from './host/components/ConversationInboxBadge';
import { conversationPluginState } from './pluginState';

/** Who sees a part of the plugin: nobody (`false`), every signed-in person (`true`), or the administrators only (`'admins'`, `interaction`'s default). */
export type ConversationVisibility = boolean | 'admins';

/** Options of the front plugin (`config/pluginOptions.ts` of the app, key `conversation`); every part is OFF by default. */
export interface ConversationPluginOptions {
  /** Mounts `<ConversationHost />` (toasts / native notifications / question modal); needs the back's `routes.notify` and `routes.tickets`. */
  host?: boolean;
  /** The inbox badge in the header, leading to `path`: `true` = a signed-in person, `'admins'` = administrators only. */
  headerBadge?: ConversationVisibility;
  /** The person's page at `path` (questions, box, Web Push, preferences): `true` = a signed-in person, `'admins'` = administrators only (route guard). */
  routes?: ConversationVisibility;
  /** Path of the person's page; default `/conversation`. */
  path?: string;
  /** The « Channels » tab of the admin page (needs the back's `routes.admin`). */
  adminChannels?: boolean;
}

function booleanOption(name: string, value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw new Error(`Plugin "conversation": ${name} must be a boolean (got "${String(value)}")`);
  return value;
}

function visibilityOption(name: string, value: unknown): ConversationVisibility {
  if (value === undefined) return false;
  if (typeof value !== 'boolean' && value !== 'admins') throw new Error(`Plugin "conversation": ${name} must be a boolean or "admins" (got "${String(value)}")`);
  return value;
}

function pathOption(value: unknown): string {
  if (value === undefined) return '/conversation';
  if (typeof value !== 'string' || !/^\/[A-Za-z0-9/_-]*$/.test(value)) throw new Error(`Plugin "conversation": path must be an app path (got "${String(value)}")`);
  return value;
}

/** Provider of the plugin (inner placement): the app's tree, plus the host. */
function ConversationHostProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ConversationHost />
    </>
  );
}

function headerBadge(path: string, visibility: ConversationVisibility) {
  return function ConversationHeaderBadge({ isAuth, isAdmin }: HeaderActionsProps) {
    const navigate = useNavigate();
    const shown = visibility === 'admins' ? isAuth && isAdmin : isAuth;
    return shown ? <ConversationInboxBadge onOpen={() => navigate(path)} /> : null;
  };
}

/**
 * Front plugin of the conversation module. With no options it contributes NOTHING to the shell (no provider, header action, route, menu, preload; no WASM is
 * fetched): the components are opened by the app where it wants them. Lot CX0 adds, each behind its option (for the apps that leave `interaction`): the host,
 * the header badge, the person's page and the admin tab. A wrong option throws at start-up.
 */
export const createConversationPlugin: AppPluginFactory<ConversationPluginOptions> = (options) => {
  const host = booleanOption('host', options?.host);
  const badge = visibilityOption('headerBadge', options?.headerBadge);
  const routes = visibilityOption('routes', options?.routes);
  const path = pathOption(options?.path);
  conversationPluginState.adminChannels = booleanOption('adminChannels', options?.adminChannels);
  return {
    id: 'conversation',
    ...(host ? { Provider: ConversationHostProvider, providerPlacement: 'inner' as const } : {}),
    ...(badge ? { HeaderActions: headerBadge(path, badge) } : {}),
    ...(routes ? { routes: [{ path, lazy: () => import('./host/components/ConversationPage'), guard: routes === 'admins' ? RequireAdmin : RequireAuth }] } : {}),
  } satisfies AppPlugin;
};
createConversationPlugin.pluginId = 'conversation';

export const plugin = createConversationPlugin;
