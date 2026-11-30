/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { NestModulePlugin } from '../common/plugins/NestModulePlugin';
import { requirePluginOptions } from '../common/plugins/resolvePlugins';
import { ConversationModule } from './ConversationModule';
import type { ConversationModuleOptions } from './conversationOptions';

/** Options of the plugin: `pluginOptions.conversation` in `back/src/config/pluginOptions.ts` (`directory` required). */
export type ConversationPluginOptions = ConversationModuleOptions;

/**
 * Registered at the app root only (the module is imported by nobody else: consumers inject the services it exports). `forRoot` needs the
 * app's `ConversationDirectory`, hence a factory.
 */
export const plugin: NestModulePlugin<ConversationPluginOptions> = {
  id: 'conversation',
  module: (options) => ConversationModule.forRoot(requirePluginOptions('conversation', options, ['directory'])),
};
