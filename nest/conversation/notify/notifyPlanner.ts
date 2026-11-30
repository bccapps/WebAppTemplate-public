/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { util } from '../core/facade/cjs';
import type { DeliveryChannel, DeliveryPlanEntry, DeliveryPrefs, DeliveryQuota, Notice, NoticeCategory, NoticePriority, RenderPlan } from '../core/types';
import { NEVER_MUTED_CATEGORIES } from './notifyConstants';

/** What the core's `planDelivery` decides from (the host gathers the facts: the person's channels and preferences, the clock in their zone, the hourly counts). */
export interface PlanInput {
  category: NoticeCategory;
  priority: NoticePriority;
  /** The channel kinds the app has a connector for. */
  enabledKinds: string[];
  channels: DeliveryChannel[];
  prefs: DeliveryPrefs;
  /** Minute of the day in the person's zone; absent = quiet hours never apply. */
  localMinute?: number;
  excludeKinds?: string[];
  quota?: DeliveryQuota;
}

/** The decision per channel: `send`, or `skip` with a code of the core (`QUIET_HOURS`, `CAPPED`, `DISABLED`, `ADMIN_DISABLED`, `ROUTED_OFF`, `KIND_DISABLED`, or the host's own `notReadyCode`). */
export type NoticePlanner = (input: PlanInput) => DeliveryPlanEntry[];

/** The planner of the module: the core's own `planDelivery` (`util`), the one rule set every app shares. The WASM must be loaded (`loadConversationCore`). */
export const corePlanner: NoticePlanner = (input) => {
  const result = util({ fn: 'planDelivery', ...input });
  if (result.fn !== 'planDelivery') throw new Error('planDelivery answered another function');
  return result.entries;
};

/** The categories counted together by the hourly caps: approvals on one side, info and security on the other (`DeliveryQuota`). */
export function groupCategories(category: NoticeCategory): NoticeCategory[] {
  return category === 'approval' ? ['approval'] : ['info', 'security'];
}

export interface RenderContext {
  /** The connector's surface profile (`webpush`, `email`, `webhook`). */
  profile: string;
  lang: string;
  channel: string;
  baseUrl?: string;
  translations?: Record<string, string>;
}

/** The core's projection of a notice on a channel's profile: the plan the connector sends (words, link made absolute by `baseUrl`). */
export function renderNotice(notice: Notice, context: RenderContext): RenderPlan {
  const result = util({
    fn: 'project',
    input: { type: 'notice', notice },
    profile: { type: 'shipped', id: context.profile },
    lang: context.lang,
    channel: context.channel,
    ...(context.baseUrl === undefined ? {} : { baseUrl: context.baseUrl }),
    ...(context.translations === undefined ? {} : { translations: context.translations }),
  });
  if (result.fn !== 'project') throw new Error('project answered another function');
  return result.plan;
}

const PATH_BASE = 'https://app.invalid';

/**
 * True when `url` resolves, as a browser would (dot segments, `%2e`, a tab, `\`), to another origin or to a path that starts with `//`: `/.//host`, `/%2e//host`, `/a/..//host`
 * look like paths of the app but become a protocol-relative link once normalised (an open redirect from a click). The core checks the written form only.
 */
export function isProtocolRelativeAfterNormalising(url: string): boolean {
  try {
    const target = new URL(url, PATH_BASE);
    return target.origin !== PATH_BASE || target.pathname.startsWith('//');
  } catch {
    return true;
  }
}

/**
 * The checked form of a notice (the core refuses a malformed one: an absolute or query-carrying `url`, an oversized text, an unknown category; the module also refuses a `url`
 * that NORMALISES to a protocol-relative link, see `isProtocolRelativeAfterNormalising`). Throws `ConversationCoreError`, or an `Error` for such a link.
 */
export function validateNotice(notice: Notice): Notice {
  const result = util({ fn: 'validateNotice', notice });
  if (result.fn !== 'validateNotice') throw new Error('validateNotice answered another function');
  if (typeof result.notice.url === 'string' && isProtocolRelativeAfterNormalising(result.notice.url)) throw new Error('notice url normalises to a protocol-relative link');
  return result.notice;
}

/** What `enforceNeverMuted` changed: the kinds whose quiet-hours skip became a send (`overridden`, a violation of the core's rule) and those whose cap skip did (`capOverridden`, by design). */
export interface NeverMutedResult {
  entries: DeliveryPlanEntry[];
  overridden: string[];
  capOverridden: string[];
}

/**
 * The rule « `approval` and `security` are never muted », module side, in two parts:
 * - quiet hours (defence in depth): the core's plan never silences them, but a planner that did (another core version, a custom planner) must not be able to. A `skip` of such a
 *   notice for `QUIET_HOURS` becomes a `send` and is reported (`overridden`, a violation).
 * - hourly caps: the core's `planDelivery` caps `security` like `info` (the shared group: `userPerHour`, and `appPerHour`), which would let a burst of ordinary notices silence a
 *   security alert. A `security` notice whose cap skip (`CAPPED`) is decided becomes a `send` while the person's external deliveries of the hour, every category counted
 *   (`quota.userAllCount`, this notice included), stay within the absolute ceiling `quota.criticalLimit` (the core's own rule for a `critical` notice); past it, it stays capped.
 *   `approval` keeps its per-group cap (a person's approvals are their own group, so ordinary notices never use it up; a flood of approvals is the cap's purpose).
 */
export function enforceNeverMuted(category: NoticeCategory, entries: DeliveryPlanEntry[], quota?: DeliveryQuota): NeverMutedResult {
  if (!NEVER_MUTED_CATEGORIES.includes(category)) return { entries, overridden: [], capOverridden: [] };
  const overridden: string[] = [];
  const capOverridden: string[] = [];
  const underCeiling = category === 'security' && quota !== undefined && quota.userAllCount <= quota.criticalLimit;
  const fixed = entries.map((entry): DeliveryPlanEntry => {
    if (entry.type !== 'skip') return entry;
    if (entry.code === 'QUIET_HOURS') {
      overridden.push(entry.kind);
      return { type: 'send', kind: entry.kind };
    }
    if (entry.code === 'CAPPED' && underCeiling) {
      capOverridden.push(entry.kind);
      return { type: 'send', kind: entry.kind };
    }
    return entry;
  });
  return { entries: fixed, overridden, capOverridden };
}
