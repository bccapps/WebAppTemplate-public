/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { DeliverRequest } from '../core/kits/nest';
import type { ResolvedDelivery } from '../ports';

/** One delivery the MODULE is making on a webhook channel (`ConversationChannelDeliveries`): where it goes, decided from the person's link. */
export interface ChannelDeliveryContext {
  channel: string;
  recipient: string;
  key: string;
  delivery: ResolvedDelivery;
}

const store = new AsyncLocalStorage<ChannelDeliveryContext>();

/** Runs `work` (one `registry.deliver`) with `context` visible to the delivery host of THAT call chain only. */
export function withChannelDelivery<T>(context: ChannelDeliveryContext, work: () => Promise<T>): Promise<T> {
  return store.run(context, work);
}

/**
 * The target of `request` when it is exactly the delivery the module is making in this call chain (same channel, recipient and key), else undefined:
 * the delivery host asks this BEFORE the app's resolver, so a webhook channel needs nothing from the app to reach a linked person. Any other request
 * (another key, another person, no context) is the app's resolver's, as before.
 */
export function channelDeliveryFor(request: Pick<DeliverRequest, 'channel' | 'recipient' | 'key'>): ResolvedDelivery | undefined {
  const context = store.getStore();
  if (context === undefined || context.channel !== request.channel || context.recipient !== request.recipient || context.key !== request.key) return undefined;
  return context.delivery;
}
