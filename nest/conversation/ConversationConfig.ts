/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ModuleConfigService } from '../common/services/ModuleConfigService';
import { conversationConfigSchema, conversationDefault, DELIVERY_LEASE_MIN_SECONDS } from './conversationConfigSchema';

/**
 * Typed reader of `conversation_*` (read at every use: a change in the admin screen applies without a restart). A value out of its range or
 * of the wrong type falls back to the schema's default. Registers the schema at bootstrap.
 */
@Injectable()
export class ConversationConfig implements OnApplicationBootstrap {
  constructor(private readonly moduleConfig: ModuleConfigService) {}

  onApplicationBootstrap(): void {
    this.moduleConfig.register(conversationConfigSchema);
  }

  number(key: string, min: number, max: number): number {
    const raw = this.moduleConfig.getResolvedValue(key);
    const value = raw === undefined || raw === null || raw === '' ? Number.NaN : Number(raw);
    return Number.isFinite(value) && value >= min && value <= max ? value : Number(conversationDefault(key));
  }

  ticketRetentionMs(): number {
    return this.number('conversation_ticketRetentionDays', 1, 3650) * 86_400_000;
  }

  /** Idle time after which a registered conversation with no ticket is purged (a hard `retainUntil` wins). */
  idleRetentionMs(): number {
    return this.number('conversation_idleRetentionDays', 1, 3650) * 86_400_000;
  }

  /** Hard cap: a registered conversation with no ticket is deleted this long after its registration, however active it is. */
  maxRetentionMs(): number {
    return this.number('conversation_maxRetentionDays', 1, 3650) * 86_400_000;
  }

  deliveryRetentionMs(): number {
    return this.number('conversation_deliveryRetentionDays', 1, 3650) * 86_400_000;
  }

  deliveryLeaseMs(): number {
    return this.number('conversation_deliveryLeaseSeconds', DELIVERY_LEASE_MIN_SECONDS, 3600) * 1000;
  }
}
