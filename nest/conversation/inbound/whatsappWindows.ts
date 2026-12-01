/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { userRawId, WINDOW_MS, type WindowPort } from '../core/connectors/whatsapp/cjs';
import { ConversationKeyService } from '../host/ConversationKeyService';

/** Most people whose last message this process remembers (the oldest are dropped first: a person forgotten here is read again from her link). */
export const WINDOWS_REMEMBERED_MAX = 20_000;

/**
 * The time of each WhatsApp person's last message to a business number, as THIS process knows it (lot C9.5): the host's half of the 24-hour customer-service
 * window. The connector keeps no conversation state and its `window` option is required (`portFor`: a synchronous lookup, never a database read), so the host
 * notes every verified message as it is handed to the router (`note`) and primes the entry from the link's stored time before a delivery
 * (`ConversationChannelDeliveries`). A person is keyed by her KEYED reference (`sender_ref`, the connector's own hash of the number id and her `wa_id`), never by
 * the phone number: nothing here holds a number. Only ever moves FORWARD (a replayed older message never shortens a window). A person unknown here has an
 * unknown window: the connector then sends and Meta decides — which is why a delivery to a person also checks the link's stored time first.
 */
@Injectable()
export class WhatsAppWindows {
  private readonly lastAt = new Map<string, number>();

  constructor(private readonly keys: ConversationKeyService) {}

  private slot(instance: string, address: string): string {
    return `${instance}|${this.keys.refHasher().ref('whatsapp', userRawId(instance, address))}`;
  }

  /** Records that `address` wrote to `instance` at `atMs` (host ms), unless a later message is already known. */
  note(instance: string, address: string, atMs: number): void {
    if (!Number.isFinite(atMs)) return;
    const slot = this.slot(instance, address);
    const known = this.lastAt.get(slot);
    if (known !== undefined && known >= atMs) return;
    this.lastAt.delete(slot);
    this.lastAt.set(slot, atMs);
    if (this.lastAt.size > WINDOWS_REMEMBERED_MAX) this.lastAt.delete(this.lastAt.keys().next().value as string);
  }

  /** The host ms of the person's last known message, or undefined. */
  lastInboundAt(instance: string, address: string): number | undefined {
    return this.lastAt.get(this.slot(instance, address));
  }

  /** The `WindowPort` of one business number's connector (a person's `wa_id` in, her last known message out). */
  portFor(instance: string): WindowPort {
    return { lastInboundAt: (address) => this.lastInboundAt(instance, address) };
  }
}

/** Whether a message at `lastAt` leaves the window open at `nowMs`: strictly less than 24 hours (the connector refuses at 24 hours exactly: `isWindowClosed`). Pure. */
export const windowOpen = (lastAt: number | null | undefined, nowMs: number): boolean => typeof lastAt === 'number' && Number.isFinite(lastAt) && nowMs - lastAt < WINDOW_MS;
