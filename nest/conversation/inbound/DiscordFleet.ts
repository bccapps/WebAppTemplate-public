/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { InstanceRoleService } from '../../common/services/InstanceRoleService';
import type { DiscordConnector, VoicePresence } from '../core/connectors/discord/cjs';
import type { ConversationRuntimeOptions } from '../conversationOptions';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { CONVERSATION_LOG, CONVERSATION_OPTIONS, type ConversationLog } from '../ports';
import { ConnectorStateStore } from '../telegram/ConnectorStateStore';
import { DiscordSalons, isSalonAddress } from './DiscordSalons';
import { InboundInstances } from './InboundInstances';
import { CONVERSATION_INBOUND_OPTIONS, type InboundRuntimeOptions } from './inboundOptions';
import { InboundUpdateRouter } from './InboundUpdateRouter';
import { LineFleet, type IgnoredUpdate, type LineBuilt, type LineHealth, type LineSlot } from './LineFleet';

const DISCORD = 'discord';

/** The hub's own messages come back to it over the Gateway: counted, never traced one by one. */
export const DISCORD_QUIET_CODES: ReadonlySet<string> = new Set(['BOT_SENDER']);

/** The failure words the fleet reports; any other word is `OTHER` (what a settings page shows next to the application: fixed words, never a value). */
export const DISCORD_POLL_CODES = [
  'LEASE_LOST',
  'GATEWAY_UNREACHABLE',
  'GATEWAY_REFUSED',
  'TOKEN_INVALID',
  'INTENT_REFUSED',
  'CONTENT_REFUSED',
  'OTHER_APP',
  'SESSION_INVALID',
  'IDENTIFY_BUDGET',
  'RECONNECT_WAIT',
  'POLL_FAILED',
  'POLL_BUSY',
  'CYCLE_FAILED',
  'NOT_RUNNING',
  'BAD_CONFIG',
  'SETUP_FAILED',
  'NOT_FOUND',
  'SECRET_UNREADABLE',
  'OTHER',
] as const;

/** The failures after which the connector's line never opens again (Discord says not to come back; not `CONTENT_REFUSED`: the next connection does without the text of the salons): another line is tried after `FATAL_RETRY_MS`, or at once when the settings change. */
const FATAL_CODES: ReadonlySet<string> = new Set(['TOKEN_INVALID', 'GATEWAY_REFUSED', 'INTENT_REFUSED', 'OTHER_APP']);
export const FATAL_RETRY_MS = 15 * 60_000;
/** The longest wait the lease is held for, on top of its own length: past it, attempts are far enough apart to be anyone's. */
export const HELD_WAIT_MAX_MS = 5 * 60_000;

/**
 * The poll loop of the Discord applications the app lists (`InboundInstances`): the shared line fleet (`LineFleet`: the lease, the polling connector's own line, the health) and
 * what is Discord's own. The line is ONE Gateway connection (`DiscordConnector`, `gateway`): what people type to the bot and the buttons they press come through it.
 *  - the lease is what keeps ONE connection per bot across processes: two would each receive every message;
 *  - the POSITION of the session (`gatewayPosition`, opaque) is stored in `conv_connector_state.poll_token` after EACH update handled, by the lease owner only: the next process
 *    resumes there and Discord replays what this one had not handled (for the few minutes it keeps the session), so a lease lost in the middle of a batch loses nothing;
 *  - stopping, or replacing an instance, closes the line FIRST: a waiting poll comes back at once, and two connections never overlap;
 *  - a failure Discord says is final (bad token, refused intents, another application's token) closes the line: another is tried 15 minutes later, never in a loop;
 *  - the lease covers the WAIT after a failure, up to `HELD_WAIT_MAX_MS`: another worker would start the backoff again from nothing, and each start is an Identify out of the
 *    day's thousand; bounded, so that a hub restarted during a long wait, or a worker beside one without a network, takes the line within minutes;
 *  - a session the line gave up (its host gone, refused by Discord) is forgotten in the row too, else every new line would try to resume it for ever;
 *  - SALONS (`DiscordInstanceSpec.salons`): the app is told what changes in the servers the bot is in, whether what is written there arrives with its text, and which of its salons
 *    was written in without it (`DiscordSalons`); a message of a channel that is not the app's is counted, never traced one by one;
 *  - `sendRefusal`: a delivery through an application whose token is ANOTHER application's is refused (the shared health, no network call) until a good poll, whatever fails meanwhile
 *    (but a token Discord refuses says so: nothing leaves with it).
 * Never a text, a name, an id of a person or the token in a trace: codes and the application id only.
 */
@Injectable()
export class DiscordFleet extends LineFleet<DiscordConnector> {
  /** The position each polling connector last stored: a poll that brought nothing new writes nothing. */
  private readonly stored = new WeakMap<DiscordConnector, string>();
  /** Whether the salons are read with their text, as last told to the app for each polling connector. */
  private readonly told = new WeakMap<DiscordConnector, boolean>();

  constructor(
    instances: InboundInstances,
    states: ConnectorStateStore,
    router: InboundUpdateRouter,
    keys: ConversationKeyService,
    @Inject(CONVERSATION_INBOUND_OPTIONS) options: InboundRuntimeOptions,
    @Inject(CONVERSATION_OPTIONS) runtime: Pick<ConversationRuntimeOptions, 'background'>,
    @Inject(CONVERSATION_LOG) log: ConversationLog,
    role: InstanceRoleService,
    private readonly salons: DiscordSalons,
  ) {
    super(
      {
        channel: DISCORD,
        check: 'conversation.discord.poll',
        leaseMs: options.discordLeaseMs,
        idleMs: options.discordIdleMs,
        codes: DISCORD_POLL_CODES,
        violations: new Set(['OTHER_APP', 'IDENTIFY_BUDGET']),
        quiet: DISCORD_QUIET_CODES,
        closeFirst: true,
      },
      { instances, states, router, keys, runtime, log, role },
    );
  }

  protected async build(instance: string): Promise<LineBuilt<DiscordConnector>> {
    const position = await this.deps.states.tokenOf(DISCORD, instance);
    const onVoice = this.salons.hearsVoice() ? (presence: VoicePresence) => this.salons.voice(instance, presence) : undefined;
    return this.deps.instances.discordPollConnector(instance, position, (change) => this.salons.changed(instance, change), onVoice);
  }

  protected override afterPoll(instance: string, poll: DiscordConnector): void {
    const content = poll.readsContent();
    if (content === null || this.told.get(poll) === content) return;
    this.told.set(poll, content);
    this.salons.reading(instance, { content });
  }

  /** Nothing to read in a channel of a server: one of the app's salons is told to it when the text is what is missing; any other channel is not worth a line each time. */
  protected override async isQuiet(slot: LineSlot<DiscordConnector>, poll: DiscordConnector, update: IgnoredUpdate): Promise<boolean> {
    const salon = update.reply?.address;
    if (update.code !== 'EMPTY' || salon === undefined || !isSalonAddress(salon)) return false;
    if ((await this.salons.ownerOf(slot.instance, salon)) === null) return true;
    if (poll.readsContent() === false) this.salons.unread(slot.instance, salon);
    return false;
  }

  /** Stores where the next process resumes (which renews the lease too); nothing to write when it did not move or no session is open. */
  protected override async handledUpTo(slot: LineSlot<DiscordConnector>, poll: DiscordConnector, count: number): Promise<boolean> {
    const position = poll.gatewayPosition(count);
    if (position === null || this.stored.get(poll) === position) return true;
    const kept = await this.deps.states.advanceToken(DISCORD, slot.instance, slot.owner, position, this.clock(), this.settings.leaseMs);
    if (kept) this.stored.set(poll, position);
    return kept;
  }

  protected override delayAfter(slot: LineSlot<DiscordConnector>, code: string, health: LineHealth): number {
    if (!FATAL_CODES.has(code)) return health.nextDelayMs;
    this.closePoll(slot);
    return FATAL_RETRY_MS;
  }

  protected override async standingCode(slot: LineSlot<DiscordConnector>, code: string): Promise<string> {
    return code === 'TOKEN_INVALID' ? code : ((await this.sendRefusal(slot.instance)) ?? code);
  }

  protected override async afterFailure(slot: LineSlot<DiscordConnector>, poll: DiscordConnector, delayMs: number): Promise<void> {
    if (poll.gatewayPosition() === null) await this.deps.states.clearToken(DISCORD, slot.instance, slot.owner, this.clock());
    await this.renewed(slot, Math.min(delayMs, HELD_WAIT_MAX_MS) + this.settings.leaseMs);
  }

  /** The code of a send that must not leave (a poll found the token of ANOTHER application: a message would go out under its name), or null. */
  async sendRefusal(instance: string): Promise<string | null> {
    const state = await this.deps.states.stateOf(DISCORD, instance);
    return state?.lastCode === 'OTHER_APP' ? 'OTHER_APP' : null;
  }
}
