/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers of the Discord channel (lot C9.3): the connector's fixtures (`connectors/ts/discord/test/fixtures/` of vx-conversation-core, synthetic
// ids `100000000000000001`…, interaction tokens `FAKE…`), an Ed25519 key pair generated AT RUN TIME (never a literal key) and Discord's request signing
// (`X-Signature-Ed25519` = hex Ed25519 of `X-Signature-Timestamp` + the raw body). Never imported by production code.

import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

/** The application of the fixtures. */
export const DISCORD_APP = '100000000000000001';
/** The person of the fixtures, and the direct message channel the interactions come from. */
export const DISCORD_USER = '100000000000000002';
export const DISCORD_DM = '100000000000000003';

const TOKEN = 'FAKEinteraction-token-0123456789abcdefghijklmnopqrstuvwxyz';
const ANA = { id: DISCORD_USER, username: 'ana_example', global_name: 'Ana', discriminator: '0' };

/** The connector's fixtures, as JSON objects (each call gets a fresh copy). */
export const DISCORD_FIXTURES = {
  ping: () => ({ id: '100000000000000010', application_id: DISCORD_APP, type: 1, version: 1 }),
  commandDm: () => ({
    id: '100000000000000011', application_id: DISCORD_APP, type: 2, version: 1, token: TOKEN, locale: 'fr', context: 1, app_permissions: '0',
    channel_id: DISCORD_DM, channel: { id: DISCORD_DM, type: 1 }, user: { ...ANA },
    data: { id: '100000000000000030', name: 'vx', type: 1, options: [{ type: 1, name: 'link', options: [{ type: 3, name: 'code', value: 'ABC-123' }] }] },
  }),
  commandGuild: () => ({
    id: '100000000000000012', application_id: DISCORD_APP, type: 2, version: 1, token: TOKEN, locale: 'en-US', context: 0, guild_id: '100000000000000020',
    channel_id: '100000000000000021', channel: { id: '100000000000000021', type: 0 }, member: { user: { ...ANA }, roles: [] },
    data: { id: '100000000000000030', name: 'vx', type: 1, options: [{ type: 3, name: 'text', value: 'hello' }] },
  }),
  press: () => ({
    id: '100000000000000013', application_id: DISCORD_APP, type: 3, version: 1, token: TOKEN, locale: 'en-US', context: 1,
    channel_id: DISCORD_DM, channel: { id: DISCORD_DM, type: 1 }, user: { ...ANA },
    message: { id: '100000000000000004', channel_id: DISCORD_DM, author: { id: DISCORD_APP, bot: true }, content: 'Deploy build 42?' },
    data: { custom_id: 'x1:a:AAAAAAAAAAAA:0:zzzzzz:BBBBBBBBBBBBBBBB', component_type: 2 },
  }),
  autocomplete: () => ({
    id: '100000000000000014', application_id: DISCORD_APP, type: 4, version: 1, token: TOKEN, locale: 'en-US', channel_id: DISCORD_DM, user: { ...ANA },
    data: { id: '100000000000000030', name: 'vx', type: 1, options: [{ type: 3, name: 'text', value: 'he', focused: true }] },
  }),
};

/**
 * A slash command typed in a direct message with the bot (`/vx <sub> <option>:<value>`), as Discord sends it: `id` must be a fresh snowflake per
 * interaction (the core dedupes on it), `user` / `channel` the person and her direct message.
 */
export function discordCommand(fields: { id: string; sub: string; option: string; value: string; user?: string; channel?: string; app?: string; locale?: string }): Record<string, unknown> {
  const user = fields.user ?? DISCORD_USER;
  const channel = fields.channel ?? DISCORD_DM;
  return {
    id: fields.id, application_id: fields.app ?? DISCORD_APP, type: 2, version: 1, token: TOKEN, locale: fields.locale ?? 'fr', context: 1,
    channel_id: channel, channel: { id: channel, type: 1 }, user: { ...ANA, id: user },
    data: { id: '100000000000000030', name: 'vx', type: 1, options: [{ type: 1, name: fields.sub, options: [{ type: 3, name: fields.option, value: fields.value }] }] },
  };
}

/** An Ed25519 key pair made now, and the application's public key as Discord shows it (64 hex characters: the raw 32 bytes). */
export interface DiscordKeys {
  privateKey: KeyObject;
  publicKeyHex: string;
}

export function discordKeys(): DiscordKeys {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const der = publicKey.export({ format: 'der', type: 'spki' });
  return { privateKey, publicKeyHex: der.subarray(der.length - 32).toString('hex') };
}

/** Discord's signature headers of `body` at `timestamp` (seconds), signed with `keys`. */
export function discordHeaders(keys: DiscordKeys, body: string, timestamp: number = Math.floor(Date.now() / 1000)): Record<string, string> {
  const stamp = String(timestamp);
  const signature = sign(null, Buffer.concat([Buffer.from(stamp, 'utf8'), Buffer.from(body, 'utf8')]), keys.privateKey).toString('hex');
  return { 'content-type': 'application/json', 'x-signature-ed25519': signature, 'x-signature-timestamp': stamp };
}

/** A fake bot token of Discord's shape (`<base64url>.<6>.<27+>`), built at run time with FAKE in it (secret scanning). */
export function fakeDiscordToken(): string {
  return ['MTAwMDAwMDAwMDAwMDAwMDAx', 'FAKEab', `EXAMPLE${'x'.repeat(24)}`].join('.');
}
