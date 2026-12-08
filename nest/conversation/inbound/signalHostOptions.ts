/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The two SERVER settings that say how the `signal-cli` daemon was started (lot C9.6, EXPERIMENTAL): its `--receive-mode` and whether it serves ONE account (`-a`) or
// several. Both come from the server's environment (`SignalHostConfig.receiveMode` / `accountMode`), are validated here by exact value and, when unknown, make Signal
// unable to run with a FIXED code that never echoes what was written (`BAD_RECEIVE_MODE`, `BAD_ACCOUNT_MODE`, the style of `BAD_ENDPOINT`). Pure.

import type { SocketOptions } from '../core/connectors/signal/cjs';

/**
 * How the daemon delivers received messages: `manual` (only to a client that subscribed: the mode the daemon SHOULD be started in, `--receive-mode manual`, and the hub's default) or
 * `on-connection` (pushes to every client that connects). signal-cli's OWN default is `on-start` (it pushes to every connection from its start): a daemon left in it, or in
 * `on-connection`, still works against `manual` (the subscription is accepted in every mode), at worst each message reaches the poll line twice (both notification shapes,
 * one `updateRef`, absorbed by the router's replay de-duplication), the send lines dropping and counting what is pushed to them.
 */
export type SignalReceiveMode = 'on-connection' | 'manual';
/** How many accounts the daemon serves: `multi` (started WITHOUT `-a`: every request names its account; verified on signal-cli 0.14.11) or `single` (started with `-a <number>`: NOT TRIED). */
export type SignalAccountMode = 'multi' | 'single';
/** Which line of the connector a transport is for: the one poll line that reads, or a send line that never reads in `manual` mode. */
export type SignalLineRole = 'poll' | 'send';

/** The fixed codes of an invalid setting (never the value). */
export const BAD_RECEIVE_MODE = 'BAD_RECEIVE_MODE';
export const BAD_ACCOUNT_MODE = 'BAD_ACCOUNT_MODE';

/** The receive mode of the host's setting: absent = `manual` (no send line ever buffers message plaintext, no takeover gap); anything but the two exact words is `undefined` (refused by the caller). */
export function signalReceiveModeOf(value: unknown): SignalReceiveMode | undefined {
  if (value === undefined || value === null || value === '') return 'manual';
  return value === 'manual' || value === 'on-connection' ? value : undefined;
}

/** The account mode of the host's setting: absent = `multi`; anything but the two exact words is `undefined` (refused by the caller). */
export function signalAccountModeOf(value: unknown): SignalAccountMode | undefined {
  if (value === undefined || value === null || value === '') return 'multi';
  return value === 'multi' || value === 'single' ? value : undefined;
}

/**
 * What a line of the daemon is opened with, beyond the trust rules: in `manual` mode ONLY the poll line receives (it subscribes once after every connection); every send
 * line is `receives: false` (never subscribed, never buffers), so a message the daemon pushes is never read by a line nobody drains — and while no poll line is
 * connected the daemon keeps the messages at Signal. On a MULTI-account daemon the poll line subscribes to the configured account ONLY (`subscribeAccount`): without it the
 * daemon would subscribe the line to every account and the hub would read other tenants' messages; a `single`-account daemon is given none (it ignores it). In
 * `on-connection` mode every line receives (the daemon pushes to all of them).
 */
export function signalLineOptionsOf(mode: SignalReceiveMode, role: SignalLineRole, account?: { mode: SignalAccountMode; number: string }): Pick<SocketOptions, 'receiveMode' | 'receives' | 'subscribeAccount'> {
  if (mode !== 'manual') return { receiveMode: 'on-connection' };
  const subscribes = role === 'poll' && account?.mode === 'multi';
  return { receiveMode: 'manual', receives: role === 'poll', ...(subscribes ? { subscribeAccount: account.number } : {}) };
}
