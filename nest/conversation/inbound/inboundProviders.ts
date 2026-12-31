/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional, type OnApplicationBootstrap, type Provider, type Type } from '@nestjs/common';
import { ChannelProviders } from '../channels/ChannelProviders';
import { PressBindings } from '../host/pressBindings';
import type { ConversationNotifyOptions } from '../notify/notifyOptions';
import { ConversationLinkRefusals } from '../links/ConversationLinkRefusals';
import { ConversationChannelDeliveries } from './ConversationChannelDeliveries';
import { ConversationReadReceipts } from './ConversationReadReceipts';
import { ConversationSeenMarks } from './ConversationSeenMarks';
import { inboundControllerOf, type ConversationInboundController } from './ConversationInboundController';
import { discordHttpClient } from './channelHttpClient';
import { whatsappHttpClient } from './whatsappHttpClient';
import { DiscordChannelProvider, EmailChannelProvider, MatrixChannelProvider, SignalChannelProvider, SlackChannelProvider, WhatsAppChannelProvider } from './InboundChannelProviders';
import { DISCORD_PRESS_RULE, EMAIL_PRESS_RULE, MATRIX_PRESS_RULE, signalPressRule, SLACK_PRESS_RULE, WHATSAPP_PRESS_RULE } from './inboundConstants';
import { DiscordFleet } from './DiscordFleet';
import { DiscordSalons } from './DiscordSalons';
import { InboundInstances } from './InboundInstances';
import {
  CONVERSATION_DISCORD_HTTP,
  CONVERSATION_DISCORD_SOCKET,
  CONVERSATION_INBOUND_FILES,
  CONVERSATION_INBOUND_OPTIONS,
  CONVERSATION_INBOUND_SOURCE,
  CONVERSATION_SIGNAL_HOST,
  CONVERSATION_SIGNAL_TRANSPORT,
  CONVERSATION_SLACK_HTTP,
  CONVERSATION_WHATSAPP_HTTP,
  inboundPerMinuteOf,
  resolveInboundOptions,
  type ConversationInboundOptions,
  type InboundInstanceSource,
  type InboundRuntimeOptions,
} from './inboundOptions';
import { InboundLinkCodeHandler, InboundUpdateRouter } from './InboundUpdateRouter';
import { InboundWebhooks } from './InboundWebhooks';
import { MatrixFleet } from './MatrixFleet';
import { SignalChallenges } from './SignalChallenges';
import { SignalFleet } from './SignalFleet';
import { slackHttpClient } from './slackHttpClient';
import { WhatsAppWindows } from './whatsappWindows';

/**
 * At start-up: the press and reply conventions of Slack, Discord, Matrix, WhatsApp, Signal (lot C9.6: over the running accounts' ACI) and e-mail (`PressBindings`: the sent references of the notifier's mails need the e-mail rule
 * even without inbound instances), the channels' entries of `GET /me/channels` (when the app lists instances), then the first reading of the list and the start
 * of the Matrix, Signal and Discord poll loops (`MatrixFleet.begin`, `SignalFleet.begin`, `DiscordFleet.begin`).
 */
@Injectable()
export class InboundRegistration implements OnApplicationBootstrap {
  constructor(
    private readonly bindings: PressBindings,
    private readonly channels: ChannelProviders,
    private readonly slack: SlackChannelProvider,
    private readonly email: EmailChannelProvider,
    private readonly discord: DiscordChannelProvider,
    private readonly matrix: MatrixChannelProvider,
    private readonly whatsapp: WhatsAppChannelProvider,
    private readonly signal: SignalChannelProvider,
    private readonly instances: InboundInstances,
    private readonly fleet: MatrixFleet,
    private readonly signalFleet: SignalFleet,
    private readonly discordFleet: DiscordFleet,
    @Optional() @Inject(CONVERSATION_INBOUND_SOURCE) private readonly source: InboundInstanceSource | null,
    @Inject(CONVERSATION_INBOUND_OPTIONS) private readonly options: Pick<InboundRuntimeOptions, 'discordCodes'>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.bindings.register('slack', SLACK_PRESS_RULE);
    this.bindings.register('email', EMAIL_PRESS_RULE);
    this.bindings.register('discord', DISCORD_PRESS_RULE);
    this.bindings.register('matrix', MATRIX_PRESS_RULE);
    this.bindings.register('whatsapp', WHATSAPP_PRESS_RULE);
    this.bindings.register('signal', signalPressRule((instance) => this.instances.selfUuidOf(instance)));
    if (this.source === null) return;
    this.channels.register(this.slack);
    this.channels.register(this.email);
    if (this.options.discordCodes) this.channels.register(this.discord);
    this.channels.register(this.matrix);
    this.channels.register(this.whatsapp);
    this.channels.register(this.signal);
    await this.instances.start();
    await this.fleet.begin();
    await this.signalFleet.begin();
    await this.discordFleet.begin();
  }
}

function optionalPort<T>(token: symbol, impl: Type<T> | undefined): Provider[] {
  return impl === undefined ? [{ provide: token, useValue: null }] : [impl, { provide: token, useExisting: impl }];
}

/**
 * Every provider of the generic inbound channels (lots C9.1, C9.2, C9.3, C9.4, C9.5), to spread into `ConversationModule.forRoot`'s `providers`: the instances, the router and its
 * link-code handler, the webhook entry, the deliveries to a person, the channel entries, the registration. Needs from the module: `ConversationConnectors`,
 * `ConversationSecrets`, `ConversationKeyService`, `ConversationCardResolver`, `PressBindings`, `NotifyKeys`, `ConversationNotifyTargets`, the link services,
 * `CONVERSATION_DIRECTORY`, `CONVERSATION_LOG`, `CONVERSATION_OPTIONS`.
 */
export function conversationInboundProviders(options: ConversationInboundOptions = {}, notify: ConversationNotifyOptions = {}): Provider[] {
  return [
    { provide: CONVERSATION_INBOUND_OPTIONS, useValue: resolveInboundOptions(options, notify.email?.messageIdDomain) },
    ...optionalPort(CONVERSATION_INBOUND_SOURCE, options.instances),
    ...optionalPort(CONVERSATION_SIGNAL_HOST, options.signal),
    ...optionalPort(CONVERSATION_SIGNAL_TRANSPORT, options.signalTransport),
    ...optionalPort(CONVERSATION_DISCORD_SOCKET, options.discordSocket),
    ...optionalPort(CONVERSATION_INBOUND_FILES, options.files),
    options.slackHttp === undefined ? { provide: CONVERSATION_SLACK_HTTP, useFactory: () => slackHttpClient() } : { provide: CONVERSATION_SLACK_HTTP, useClass: options.slackHttp },
    options.discordHttp === undefined ? { provide: CONVERSATION_DISCORD_HTTP, useFactory: () => discordHttpClient() } : { provide: CONVERSATION_DISCORD_HTTP, useClass: options.discordHttp },
    options.whatsappHttp === undefined ? { provide: CONVERSATION_WHATSAPP_HTTP, useFactory: () => whatsappHttpClient() } : { provide: CONVERSATION_WHATSAPP_HTTP, useClass: options.whatsappHttp },
    WhatsAppWindows,
    InboundInstances,
    DiscordSalons,
    InboundLinkCodeHandler,
    ConversationReadReceipts,
    InboundUpdateRouter,
    InboundWebhooks,
    ConversationLinkRefusals,
    ConversationChannelDeliveries,
    ConversationSeenMarks,
    SlackChannelProvider,
    EmailChannelProvider,
    DiscordChannelProvider,
    MatrixChannelProvider,
    WhatsAppChannelProvider,
    SignalChannelProvider,
    MatrixFleet,
    SignalChallenges,
    SignalFleet,
    DiscordFleet,
    InboundRegistration,
  ];
}

/**
 * What the module exports for the app's code (its handlers, its deliveries, its admin view): inject these, never import the module. `CONVERSATION_DISCORD_HTTP`: the guarded client
 * of Discord's API, for what an app asks about a bot before it runs (`readApplication`).
 */
export const CONVERSATION_INBOUND_EXPORTS = [CONVERSATION_DISCORD_HTTP, InboundInstances, InboundUpdateRouter, InboundWebhooks, ConversationChannelDeliveries, ConversationSeenMarks, ConversationReadReceipts, MatrixFleet, SignalFleet, SignalChallenges, DiscordFleet, DiscordSalons];

/**
 * The webhook controller, only when the app declares webhook channels (`inbound`): a module that receives nothing exposes no public route. Its budget is
 * `inbound.perMinute` (default 300 calls a minute per client address and route; not a positive integer: throws here, at `forRoot`).
 */
export function conversationInboundControllers(options: { inbound?: ConversationInboundOptions }): Array<Type<ConversationInboundController>> {
  return options.inbound === undefined ? [] : [inboundControllerOf(inboundPerMinuteOf(options.inbound))];
}
