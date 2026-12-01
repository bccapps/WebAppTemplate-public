/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Provider } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConversationConfig } from '../ConversationConfig';
import { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { PressBindings } from '../host/pressBindings';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { ConversationNoticeInbox } from './ConversationNoticeInbox';
import { ConversationNotifier } from './ConversationNotifier';
import { ConversationNotifyChannels } from './ConversationNotifyChannels';
import { ConversationNotifyController } from './ConversationNotifyController';
import { ConversationNotifyErasure } from './ConversationNotifyErasure';
import { ConversationNotifyMaintenance } from './ConversationNotifyMaintenance';
import { ConversationNotifyMigration } from './ConversationNotifyMigration';
import { ConversationNotifyPrefs } from './ConversationNotifyPrefs';
import { ConversationNotifyPrefsView } from './ConversationNotifyPrefsView';
import { ConversationNotifyTargets } from './ConversationNotifyTargets';
import { ConversationWebPush } from './ConversationWebPush';
import { NotifyConnectors } from './NotifyConnectors';
import { NotifyEmailSender } from './NotifyEmailSender';
import { NotifyKeys } from './NotifyKeys';
import { NotifySecretReader } from './NotifySecretReader';
import { NotifyTargetResolver } from './notifyContext';
import { CONVERSATION_NOTIFY_EMAIL_SENDER, CONVERSATION_NOTIFY_OPTIONS, CONVERSATION_VAPID_KEYS, StaticVapidKeys, resolveNotifyOptions, type ConversationNotifyOptions } from './notifyOptions';
import { corePlanner } from './notifyPlanner';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { NOTIFY_DELIVERY_HOST, NOTIFY_PLANNER } from './notifyTokens';
import type { Repository } from 'typeorm';

/** The e-mail port: the app's class when it gave one, else `NotifyEmailSender` (`common`'s `EmailService`); null when e-mail is not configured. */
function emailSenderProviders(options: ConversationNotifyOptions): Provider[] {
  if (options.email === undefined) return [{ provide: CONVERSATION_NOTIFY_EMAIL_SENDER, useValue: null }];
  const custom = options.email.sender;
  return custom === undefined ? [NotifyEmailSender, { provide: CONVERSATION_NOTIFY_EMAIL_SENDER, useExisting: NotifyEmailSender }] : [custom, { provide: CONVERSATION_NOTIFY_EMAIL_SENDER, useExisting: custom }];
}

/** The VAPID key source: the app's class (`notify.webpush.keys`), else the static pair of the options (none without Web Push). */
function vapidKeyProviders(options: ConversationNotifyOptions): Provider[] {
  const source = options.webpush?.keys;
  return source === undefined ? [{ provide: CONVERSATION_VAPID_KEYS, useValue: new StaticVapidKeys(options.webpush ?? null) }] : [source, { provide: CONVERSATION_VAPID_KEYS, useExisting: source }];
}

/**
 * Every provider of the notification lot, to spread into `ConversationModule.forRoot`'s `providers`: the box, the preferences, the subscriptions, the targets, the
 * notifier, its connector registry (and a `ConversationDeliveryHost` of its own on the SAME `conv_delivery` table), the migration, the erasure and the retention. Needs from the
 * module: `ConversationUserChannels`, `ConversationSecrets`, `ConversationKeyService`, `PressBindings`, `ConversationConfig`, `CONVERSATION_CORE`, `CONVERSATION_LOG`,
 * `CONVERSATION_OPTIONS`, `CONVERSATION_DIRECTORY`, the secret store port, `CronLockService` and `InstanceRoleService` (common). The entities
 * (`CONVERSATION_NOTIFY_ENTITIES`) go to `TypeOrmModule.forFeature`. With no `notify` options the box and the preferences work and no external channel has a connector.
 */
export function conversationNotifyProviders(options: ConversationNotifyOptions = {}): Provider[] {
  return [
    { provide: CONVERSATION_NOTIFY_OPTIONS, useValue: resolveNotifyOptions(options) },
    ...emailSenderProviders(options),
    ...vapidKeyProviders(options),
    { provide: NOTIFY_PLANNER, useValue: corePlanner },
    NotifyTargetResolver,
    {
      provide: NOTIFY_DELIVERY_HOST,
      // Lot C9.1: the sent references too (a reply by e-mail to a notice that names a conversation finds it again: `NotifyCallOptions.replyTo`).
      useFactory: (deliveries: Repository<ConvDeliveryEntity>, handles: Repository<ConvCardHandleEntity>, keys: ConversationKeyService, bindings: PressBindings, config: ConversationConfig, log: ConversationLog, resolver: NotifyTargetResolver, refs: ConversationMessageRefs | undefined) =>
        new ConversationDeliveryHost(deliveries, handles, keys, bindings, config, log, resolver, refs ?? null),
      inject: [getRepositoryToken(ConvDeliveryEntity), getRepositoryToken(ConvCardHandleEntity), ConversationKeyService, PressBindings, ConversationConfig, CONVERSATION_LOG, NotifyTargetResolver, { token: ConversationMessageRefs, optional: true }],
    },
    NotifyKeys,
    NotifySecretReader,
    NotifyConnectors,
    ConversationNoticeInbox,
    ConversationNotifyPrefs,
    ConversationWebPush,
    ConversationNotifyTargets,
    ConversationNotifyChannels,
    ConversationNotifyPrefsView,
    ConversationNotifier,
    ConversationNotifyMigration,
    ConversationNotifyErasure,
    ConversationNotifyMaintenance,
  ];
}

/** What the module exports for the app's code (its rules that produce notices, its verification flows, its migration): inject these, never import the module. */
export const CONVERSATION_NOTIFY_EXPORTS = [ConversationNotifier, ConversationNotifyPrefs, ConversationWebPush, ConversationNotifyTargets, ConversationNoticeInbox, ConversationNotifyChannels, ConversationNotifyMigration, NotifyConnectors];

/** The controllers of the `notify` route family (opt-in: `routes.notify`). */
export function conversationNotifyControllers(options: { routes?: { notify?: boolean | object } }): Array<typeof ConversationNotifyController> {
  return options.routes?.notify ? [ConversationNotifyController] : [];
}
