/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import type { HealthContribution, HealthContributor } from '../../common/types/ExtensionPoints';
import { CONVERSATION_CORE } from '../ports';
import { ConversationAlarms } from './ConversationAlarms';
import type { LoadedCore } from './loadConversationCore';

/**
 * The « core loaded » contribution of `GET /api/v1/health`, registered in `HealthContributorRegistry` (`common`) when the module starts, whatever other
 * module provides `HEALTH_CONTRIBUTORS`: `checks.conversation = { status, core, coreApi, schema }`. The core is loaded at start-up and the app refuses
 * to start without it (`ConversationCoreLoadError`), so the report is `down` only if the loaded core stops answering. It is `degraded` (the route
 * stays 200) while an alarm is up in this process (`ConversationAlarms`: unindexed snapshots, ticket recipients not registered, an erasure that
 * failed), with the COUNTS of what is wrong. Version strings and counts only: no path, no cause, no id.
 */
@Injectable()
export class ConversationHealthContributor implements HealthContributor, OnModuleInit {
  readonly key = 'conversation';

  constructor(
    @Inject(CONVERSATION_CORE) private readonly loaded: LoadedCore,
    private readonly registry: HealthContributorRegistry,
    private readonly alarms: ConversationAlarms,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  check(): HealthContribution {
    try {
      const { core, coreApi, schema } = this.loaded.coreVersions();
      return this.alarms.degraded ? { status: 'degraded', core, coreApi, schema, ...this.alarms.counts() } : { status: 'ok', core, coreApi, schema };
    } catch {
      return { status: 'down', error: 'CORE_UNAVAILABLE' };
    }
  }
}
