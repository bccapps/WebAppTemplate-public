/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConversationTargetResolver, ResolvedDelivery } from '../ports';

/** The one delivery being made on this call chain: where it goes, and the signing key of a webhook (a reference, never the key). */
export interface NotifyDeliveryContext {
  channel: string;
  recipient: string;
  key: string;
  delivery: ResolvedDelivery;
  secret?: { ref: string; ownerUserId: number | null };
}

const store = new AsyncLocalStorage<NotifyDeliveryContext>();

/** Runs `work` (one `registry.deliver`) with `context` visible to the resolver and the webhook secret store of THAT call chain only (concurrent deliveries never see each other's). */
export function withNotifyDelivery<T>(context: NotifyDeliveryContext, work: () => Promise<T>): Promise<T> {
  return store.run(context, work);
}

export const currentNotifyDelivery = (): NotifyDeliveryContext | undefined => store.getStore();

/**
 * The `ConversationTargetResolver` of the notification registry's delivery host: the notifier decided where a delivery goes (it holds the person's address),
 * so the resolver only hands that decision back, and ONLY when the request is exactly the one in the context (same channel, recipient and key). Anything else, or no
 * context, has no target (`NO_TARGET`): a request that was not made by the notifier reaches nothing.
 */
@Injectable()
export class NotifyTargetResolver implements ConversationTargetResolver {
  async resolve(request: DeliverRequest): Promise<ResolvedDelivery | undefined> {
    const context = store.getStore();
    if (context === undefined || context.channel !== request.channel || context.recipient !== request.recipient || context.key !== request.key) return undefined;
    return context.delivery;
  }
}
