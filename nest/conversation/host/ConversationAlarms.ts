/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';

/** What is wrong, in counts (never an id): the health contributor reports it, the validation traces and the log carry the same facts. */
export interface ConversationAlarmCounts {
  /** Snapshots no registration covers (the last purge pass). */
  unindexed: number;
  /** Open-ticket recipients that are accounts of the app but not registered for their conversation (the last purge pass). */
  unregisteredRecipients: number;
  /** Accounts whose erasure failed or stopped short and has not succeeded since. */
  erasureFailures: number;
}

/**
 * The alarms of the module, in the memory of the process that detected them: the purge pass (a worker, once a day for the fleet) sets the index
 * counts, an erasure sets and clears its own. `ConversationHealthContributor` reads them, so the state shows on `GET /api/v1/health` of THAT process
 * (a web process that detected nothing reports nothing: the log line and the validation trace are what cover the fleet).
 */
@Injectable()
export class ConversationAlarms {
  private unindexedCount = 0;
  private unregisteredCount = 0;
  private readonly erasures = new Set<number>();

  setUnindexed(count: number): void {
    this.unindexedCount = count;
  }

  setUnregisteredRecipients(count: number): void {
    this.unregisteredCount = count;
  }

  /** An erasure of this account failed or left links behind: it stays an alarm until `erasureSucceeded`. The id is kept in memory only, never reported. */
  erasureFailed(userId: number): void {
    this.erasures.add(userId);
  }

  erasureSucceeded(userId: number): void {
    this.erasures.delete(userId);
  }

  counts(): ConversationAlarmCounts {
    return { unindexed: this.unindexedCount, unregisteredRecipients: this.unregisteredCount, erasureFailures: this.erasures.size };
  }

  get degraded(): boolean {
    const { unindexed, unregisteredRecipients, erasureFailures } = this.counts();
    return unindexed > 0 || unregisteredRecipients > 0 || erasureFailures > 0;
  }
}
