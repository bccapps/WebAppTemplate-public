/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PushHealth } from '../core/connectors/webpush/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { DeliveryPlanEntry, DeliveryQuota, DeliveryResult, Notice, RenderPlan } from '../core/types';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import {
  CONVERSATION_CORE,
  CONVERSATION_DIRECTORY,
  CONVERSATION_LOG,
  CONVERSATION_OPTIONS,
  type ConversationDirectory,
  type ConversationLog,
  type ResolvedDelivery,
} from '../ports';
import { isOpaqueSubject } from '../links/ConversationMessageRefs';
import { ConversationNoticeInbox } from './ConversationNoticeInbox';
import { ConversationNotifyError } from './notifyErrors';
import { ConversationNotifyPrefs } from './ConversationNotifyPrefs';
import { ConversationNotifyChannels, type ChannelState } from './ConversationNotifyChannels';
import { ConversationWebPush } from './ConversationWebPush';
import { HOUR_MS, NOTIFY_EMAIL_INSTANCE, NOTIFY_WEBPUSH_INSTANCE, WEBHOOK_INSTANCES, localMinuteOf, type NotifyChannel } from './notifyConstants';
import { withNotifyDelivery } from './notifyContext';
import { CONVERSATION_NOTIFY_OPTIONS, type ResolvedNotifyOptions } from './notifyOptions';
import { enforceNeverMuted, groupCategories, renderNotice, validateNotice, type NoticePlanner } from './notifyPlanner';
import { NOTIFY_PLANNER } from './notifyTokens';
import { NotifyConnectors } from './NotifyConnectors';

/** Most recipients of one `notify` call (a broadcast to more people is several calls). */
export const NOTIFY_MAX_RECIPIENTS = 1000;

export interface NotifyCallOptions {
  /** Channel kinds left out on purpose (a notice about a new link goes to the OTHER channels). */
  excludeKinds?: readonly string[];
  /** The clock of the call (specs). */
  now?: number;
  /**
   * Templates of the keys this notice uses, by base language (`en`, `fr`), for its external channels: under the app's own (`notify.translations`, which win).
   * The module's default question entry passes its words this way (lot CX0).
   */
  translations?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /**
   * Lot C9.1: the app's conversation this notice is about (`msg:<id>`, an OPAQUE id, and an opaque `subject`: a message id). The mail sent for it is then
   * remembered under that conversation for its recipient (`conv_message_ref`, after `sent` only): a REPLY by e-mail finds the conversation again
   * (`InboundUpdateRouter.replyTargetOf`). Only the channels with reply references (e-mail) use it.
   */
  replyTo?: { conversationId: string; subject?: string };
}

/** What happened on one external channel. `reason` is a code (the planner's or the connector's): never an address, a key or a message. */
export interface ExternalOutcome {
  kind: string;
  status: 'sent' | 'skipped' | 'failed' | 'duplicate' | 'queued';
  reason?: string;
}

export interface NotifyRecipientResult {
  userId: number;
  /**
   * `stored`: a new box entry; `duplicate`: the person already had one for this `dedupKey`; `skipped`: an inactive account (nothing written);
   * `failed`: an error (directory, box, a channel's bookkeeping) stopped this person's notice, traced as a violation (`conversation.notify.plan`,
   * `NOTIFY_FAILED`): never an inactive account, the caller counts it. `noticeId` is then set when the box entry was written before the error.
   */
  inbox: 'stored' | 'duplicate' | 'skipped' | 'failed';
  noticeId: string | null;
  external: ExternalOutcome[];
}

interface Gathered extends ChannelState {
  prefs: Awaited<ReturnType<ConversationNotifyPrefs['deliveryPrefsOf']>>;
  lang: string;
  admin: boolean;
}

interface Attempt {
  kind: NotifyChannel;
  instance: string;
  address: string;
  key: string;
  recipient: string;
  userId: number;
  noticeId: string;
  subscriptionId?: string;
  secret?: { ref: string; ownerUserId: number | null };
  /** E-mail only: the app's conversation the sent mail is remembered under (`NotifyCallOptions.replyTo`). */
  replyTo?: NotifyCallOptions['replyTo'];
}

/**
 * The delivery key of a notice: `n:` and 32 hex characters of the SHA-256 of its `dedupKey` (else of the box entry's id). A hash keeps every key within the shortest bound of the
 * connectors (Web Push: 128 characters with the subscription's id appended) whatever the length of a `dedupKey`, and the same `dedupKey` always gives the same key (one
 * delivery per channel).
 */
export function deliveryKeyOf(source: string): string {
  return `n:${createHash('sha256').update(source).digest('hex').slice(0, 32)}`;
}

/** A reply conversation an app may name: an opaque id (`msg:<uuid>`) and an opaque subject, never free text (they are stored). */
function isReplyConversation(value: { conversationId: string; subject?: string }): boolean {
  return /^[A-Za-z0-9._:~-]{1,128}$/.test(value.conversationId) && (value.subject === undefined || isOpaqueSubject(value.subject));
}

const validUser = (userId: unknown): userId is number => typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0;
const langOf = (locale: string | null | undefined): string => (typeof locale === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(locale) ? locale : 'en');

/**
 * The notifier (`Notice` → channels): for each active recipient it writes the in-app box entry, gathers the person's channels (`conv_user_channel`, addresses,
 * subscriptions) and preferences (`conv_user_pref`: quiet hours in their zone, critical bypass), counts the hourly external deliveries, asks the core's `planDelivery`
 * (the one rule set: `approval` and `security` are never silenced by quiet hours, a `critical` info notice passes them when the person allows it, caps hold), then delivers
 * each `send` through the connector registry, whose delivery host RESERVES `(channel, instance, recipient, key)` atomically before anything is sent (a replayed notice with
 * the same `dedupKey` is one delivery per channel). The delivery rows carry `user_id`. Web Push goes to each of the person's browsers; a gone subscription is removed.
 * The module writes no text: the core projects the notice's `Text` (translations are the app's). Never throws for one recipient's failure (traced, the others go on).
 */
@Injectable()
export class ConversationNotifier {
  private requestId = 0;
  private readonly health = new PushHealth();

  constructor(
    private readonly inbox: ConversationNoticeInbox,
    private readonly prefs: ConversationNotifyPrefs,
    private readonly webpush: ConversationWebPush,
    private readonly channelState: ConversationNotifyChannels,
    private readonly connectors: NotifyConnectors,
    @Inject(CONVERSATION_DIRECTORY) private readonly directory: ConversationDirectory,
    @Inject(CONVERSATION_OPTIONS) private readonly runtime: ConversationRuntimeOptions,
    @Inject(CONVERSATION_NOTIFY_OPTIONS) private readonly options: ResolvedNotifyOptions,
    @Inject(NOTIFY_PLANNER) private readonly planner: NoticePlanner,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
    // Injected so the WASM core is loaded before the first call (`util` needs it).
    @Inject(CONVERSATION_CORE) _core: unknown,
  ) {}

  /** Notifies `userIds` of `notice`. A malformed notice, or more than `NOTIFY_MAX_RECIPIENTS` people, is refused before anything is written. */
  async notify(notice: Notice, userIds: readonly number[], options: NotifyCallOptions = {}): Promise<NotifyRecipientResult[]> {
    const checked = this.checkedNotice(notice);
    const people = [...new Set(userIds.filter(validUser))];
    if (people.length > NOTIFY_MAX_RECIPIENTS) {
      this.log.trace('conversation.notify.refused', 'info', { reason: 'TOO_MANY_RECIPIENTS' });
      throw new ConversationNotifyError('INVALID_INPUT', 'recipients');
    }
    const now = options.now ?? Date.now();
    const results: NotifyRecipientResult[] = [];
    for (const userId of people) results.push(await this.notifyOne(userId, checked, now, options));
    return results;
  }

  private checkedNotice(notice: Notice): Notice {
    try {
      return validateNotice(notice);
    } catch {
      this.log.trace('conversation.notify.refused', 'info', { reason: 'INVALID_NOTICE' });
      throw new ConversationNotifyError('INVALID_INPUT', 'notice');
    }
  }

  private async notifyOne(userId: number, notice: Notice, now: number, options: NotifyCallOptions): Promise<NotifyRecipientResult> {
    let noticeId: string | null = null;
    try {
      if (!(await this.directory.isActive(userId))) {
        this.log.trace('conversation.notify.refused', 'info', { reason: 'INACTIVE_RECIPIENT' });
        return { userId, inbox: 'skipped', noticeId: null, external: [] };
      }
      const stored = await this.inbox.store(userId, notice, now);
      noticeId = stored.id;
      const external = await this.deliverExternal(userId, notice, stored.id, now, options);
      const sent = external.filter((outcome) => outcome.status === 'sent').length;
      this.log.trace('conversation.notify.plan', 'ok', { noticeId: stored.id, category: notice.category, priority: notice.priority ?? 'normal', inbox: stored.stored ? 'stored' : 'duplicate', sent, skipped: external.length - sent });
      return { userId, inbox: stored.stored ? 'stored' : 'duplicate', noticeId: stored.id, external };
    } catch {
      this.log.trace('conversation.notify.plan', 'violation', { reason: 'NOTIFY_FAILED', category: notice.category, ...(noticeId === null ? {} : { noticeId }) });
      return { userId, inbox: 'failed', noticeId, external: [] };
    }
  }

  private async deliverExternal(userId: number, notice: Notice, noticeId: string, now: number, options: NotifyCallOptions): Promise<ExternalOutcome[]> {
    const gathered = await this.gather(userId);
    const quota = await this.quotaOf(userId, notice, now);
    const planned = this.planFor(notice, gathered, quota, now, options.excludeKinds ?? []);
    const outcomes: ExternalOutcome[] = [];
    for (const entry of planned) {
      if (entry.type === 'skip') {
        outcomes.push({ kind: entry.kind, status: 'skipped', reason: entry.code });
        this.traceDelivery(noticeId, notice, { kind: entry.kind, status: 'skipped', reason: entry.code });
        continue;
      }
      outcomes.push(...(await this.deliverKind(entry.kind, notice, { noticeId, userId, now, extra: options.translations?.[gathered.lang.slice(0, 2)], replyTo: options.replyTo }, gathered)));
    }
    return outcomes;
  }

  private planFor(notice: Notice, gathered: Gathered, quota: DeliveryQuota, now: number, excludeKinds: readonly string[]): DeliveryPlanEntry[] {
    const localMinute = localMinuteOf(now, gathered.prefs.timezone);
    const decided = this.planner({
      category: notice.category,
      priority: notice.priority ?? 'normal',
      enabledKinds: [...this.connectors.kinds],
      channels: gathered.channels,
      prefs: gathered.prefs.prefs,
      ...(localMinute === undefined ? {} : { localMinute }),
      ...(excludeKinds.length === 0 ? {} : { excludeKinds: [...excludeKinds] }),
      quota,
    });
    const { entries, overridden, capOverridden } = enforceNeverMuted(notice.category, decided, quota);
    for (const kind of overridden) this.log.trace('conversation.notify.muted', 'violation', { kind, category: notice.category });
    for (const kind of capOverridden) this.log.trace('conversation.notify.cap-overridden', 'info', { kind, category: notice.category });
    return entries;
  }

  /** The hourly counts the caps are decided on: the notice being decided is included (`+ 1`). */
  private async quotaOf(userId: number, notice: Notice, now: number): Promise<DeliveryQuota> {
    const counts = await this.inbox.externalCounts(userId, groupCategories(notice.category), now - HOUR_MS);
    const { quota } = this.options;
    return { userCount: counts.group + 1, userLimit: quota.userPerHour, appCount: counts.app + 1, appLimit: quota.appPerHour, userAllCount: counts.all + 1, criticalLimit: quota.criticalPerHour };
  }

  private async gather(userId: number): Promise<Gathered> {
    const state = await this.channelState.stateOf(userId);
    const [prefs, admin, locale] = await Promise.all([this.prefs.deliveryPrefsOf(userId), this.directory.isAdmin(userId).catch(() => false), this.directory.localeOf?.(userId) ?? Promise.resolve(null)]);
    return { ...state, prefs, lang: langOf(locale), admin };
  }

  private async deliverKind(kind: string, notice: Notice, call: { noticeId: string; userId: number; now: number; extra?: Readonly<Record<string, string>>; replyTo?: NotifyCallOptions['replyTo'] }, gathered: Gathered): Promise<ExternalOutcome[]> {
    const { noticeId, userId, now } = call;
    const base = deliveryKeyOf(notice.dedupKey ?? noticeId);
    const recipient = this.runtime.participants.idOf(userId);
    const plan = this.projected(kind as NotifyChannel, notice, gathered.lang, call.extra);
    if (plan === null) return [this.failed(kind, noticeId, notice, 'RENDER_FAILED')];
    const common = { userId, noticeId, recipient, ...(kind === 'email' && call.replyTo !== undefined ? { replyTo: call.replyTo } : {}) };
    const attempts = this.attemptsOf(kind as NotifyChannel, base, common, gathered);
    const outcomes: ExternalOutcome[] = [];
    for (const attempt of attempts) outcomes.push(await this.deliverOne(attempt, plan, notice, now));
    return outcomes.length > 0 ? outcomes : [this.failed(kind, noticeId, notice, 'NO_TARGET')];
  }

  private attemptsOf(kind: NotifyChannel, base: string, common: { userId: number; noticeId: string; recipient: string; replyTo?: NotifyCallOptions['replyTo'] }, gathered: Gathered): Attempt[] {
    if (kind === 'webpush') return gathered.subscriptions.map((sub) => ({ ...common, kind, instance: NOTIFY_WEBPUSH_INSTANCE, address: sub.address, key: `${base}:s:${sub.id}`, subscriptionId: sub.id }));
    if (kind === 'email' && gathered.email !== null) return [{ ...common, kind, instance: this.options.email?.instance ?? NOTIFY_EMAIL_INSTANCE, address: gathered.email, key: base }];
    if (kind === 'webhook' && gathered.webhook !== null) {
      const { address, secretRef } = gathered.webhook;
      return [{ ...common, kind, instance: gathered.admin ? WEBHOOK_INSTANCES.admin : WEBHOOK_INSTANCES.user, address, key: base, ...(secretRef === null ? {} : { secret: { ref: secretRef, ownerUserId: common.userId } }) }];
    }
    return [];
  }

  private projected(kind: NotifyChannel, notice: Notice, lang: string, extra?: Readonly<Record<string, string>>): RenderPlan | null {
    try {
      const app = this.options.translations?.(lang);
      const translations = extra === undefined ? app : { ...extra, ...app };
      return renderNotice(notice, { profile: kind, lang, channel: kind, ...(this.options.baseUrl === undefined ? {} : { baseUrl: this.options.baseUrl }), ...(translations === undefined ? {} : { translations }) });
    } catch {
      return null;
    }
  }

  private async deliverOne(attempt: Attempt, plan: RenderPlan, notice: Notice, now: number): Promise<ExternalOutcome> {
    const replyTo = attempt.replyTo !== undefined && isReplyConversation(attempt.replyTo) ? attempt.replyTo : undefined;
    const conversationId = replyTo?.conversationId ?? `n.${attempt.noticeId}`;
    const delivery: ResolvedDelivery = {
      target: { address: attempt.address },
      conversationId,
      cards: { conversationId },
      buttonsExpireAt: now + HOUR_MS,
      instance: attempt.instance,
      userId: attempt.userId,
      account: attempt.recipient,
      ...(replyTo === undefined ? {} : { replyRefs: replyTo.subject === undefined ? {} : { subject: replyTo.subject } }),
    };
    const request: DeliverRequest = { requestId: ++this.requestId, channel: attempt.kind, recipient: attempt.recipient, key: attempt.key, edit: false, plan };
    const context = { channel: attempt.kind, recipient: attempt.recipient, key: attempt.key, delivery, ...(attempt.secret === undefined ? {} : { secret: attempt.secret }) };
    const result = await withNotifyDelivery(context, () => this.connectors.registry.deliver(request));
    await this.afterDelivery(attempt, result, now);
    const outcome: ExternalOutcome = { kind: attempt.kind, status: result.status, ...(result.code === undefined ? {} : { reason: result.code }) };
    this.traceDelivery(attempt.noticeId, notice, outcome);
    return outcome;
  }

  /** Counts a `sent` for the caps, and follows the health of a browser's subscription (a gone one is removed). */
  private async afterDelivery(attempt: Attempt, result: DeliveryResult, now: number): Promise<void> {
    if (result.status === 'sent') await this.inbox.recordExternalSent(attempt.noticeId);
    if (attempt.subscriptionId === undefined) return;
    if (result.status === 'sent') await this.webpush.touch(attempt.subscriptionId, now);
    const advice = this.health.record(attempt.subscriptionId, result, now);
    if (advice === 'delete' || advice === 'disable') {
      this.health.forget(attempt.subscriptionId);
      await this.webpush.remove(attempt.subscriptionId, advice === 'delete' ? 'gone' : 'refused');
    } else if (advice === 'check-key') {
      this.log.trace('conversation.notify.webpush', 'violation', { action: 'key-suspect' });
    }
  }

  private failed(kind: string, noticeId: string, notice: Notice, reason: string): ExternalOutcome {
    const outcome: ExternalOutcome = { kind, status: 'failed', reason };
    this.traceDelivery(noticeId, notice, outcome);
    return outcome;
  }

  private traceDelivery(noticeId: string, notice: Notice, outcome: ExternalOutcome): void {
    this.log.trace('conversation.notify.delivery', outcome.status === 'sent' ? 'ok' : 'info', {
      noticeId,
      kind: outcome.kind,
      category: notice.category,
      priority: notice.priority ?? 'normal',
      status: outcome.status,
      ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    });
  }
}
