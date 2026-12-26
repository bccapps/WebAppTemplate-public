/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The one Gateway address the line uses when Discord named none it may trust. */
export declare const DEFAULT_GATEWAY_URL = "wss://gateway.discord.gg";
/** A session of the Gateway: its id, the last event read of it, the address it resumes at. */
export interface GatewaySession {
    readonly id: string;
    readonly seq: number;
    readonly host: string;
}
/** The host of a Gateway address the token may go to, or null (another scheme or host, credentials, a port, not a URL). */
export declare function gatewayHostOf(url: unknown): string | null;
/** The address a connection is opened at: API v10, JSON, no compression. `host` was judged by `gatewayHostOf` or `parsePosition`. */
export declare const gatewayAddress: (host: string) => string;
export declare const isSessionId: (value: unknown) => value is string;
/** The position as one opaque visible-ASCII word (at most 512 characters: what a host's store keeps). */
export declare const formatPosition: (session: GatewaySession) => string;
/** The session a stored position names, or null for anything `formatPosition` did not write (the line then starts a new session). */
export declare function parsePosition(position: unknown): GatewaySession | null;
