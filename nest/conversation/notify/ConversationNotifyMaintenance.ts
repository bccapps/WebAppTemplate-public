/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { CronLockService } from '../../common/services/CronLockService';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { ConversationNoticeInbox } from './ConversationNoticeInbox';
import { DAY_MS } from './notifyConstants';
import { CONVERSATION_NOTIFY_OPTIONS, type ResolvedNotifyOptions } from './notifyOptions';

/**
 * The retention of the in-app box: every day, on a worker, once for the whole fleet (`CronLockService.runIfDue('conversation.notify.purge', 24 h)`), the entries older than
 * `noticeRetentionDays` are deleted. The same rhythm as `ConversationTicketMaintenance` (first pass a minute after the start, then hourly checks). `purge(now)` is public
 * (specs, an app that schedules itself).
 */
@Injectable()
export class ConversationNotifyMaintenance implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ConversationNotifyMaintenance.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly inbox: ConversationNoticeInbox,
    private readonly cronLock: CronLockService,
    private readonly role: InstanceRoleService,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: ConversationRuntimeOptions,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) private readonly options: ResolvedNotifyOptions,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.runtime.background || !this.role.isWorker()) return;
    this.timer = setTimeout(() => void this.tick().finally(() => this.schedule()), 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (this.timer === null) return;
    this.timer = setTimeout(() => void this.tick().finally(() => this.schedule()), 3_600_000);
    this.timer.unref?.();
  }

  /** One pass: the purge when it is due. Never throws. */
  async tick(): Promise<void> {
    await this.cronLock
      .runIfDue('conversation.notify.purge', DAY_MS, async () => {
        await this.purge().catch((error: unknown) => this.logger.warn(`purge failed (${error instanceof Error ? error.name : 'error'})`));
      })
      .catch(() => undefined);
  }

  /** Deletes the box entries older than the retention; returns the count. */
  async purge(now = Date.now()): Promise<{ notices: number }> {
    const notices = await this.inbox.purge(now - this.options.noticeRetentionDays * DAY_MS);
    this.log.trace('conversation.notify.purge', 'ok', { notices });
    return { notices };
  }
}
