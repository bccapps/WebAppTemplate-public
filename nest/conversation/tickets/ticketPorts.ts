/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { Type } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { isHumanSessionRequest } from '../../common/interceptors/RequireHumanSessionInterceptor';

// The ports of the `tickets` route family (`ConversationModule.forRoot({ routes: { tickets } })`). Nothing here is a rule of an app: the
// module decides nothing about who may answer (the core and the app's gate handlers do), it only turns an HTTP request into a core input.

/** The request as the human-session rule sees it (duck-typed: the module never imports `user`). */
export interface ConversationRequest {
  user?: { kind?: unknown; id?: unknown; isHumanSession?: unknown; isApiToken?: unknown } | null;
  servicePrincipal?: unknown;
  mcpPrincipal?: unknown;
  mcpCredential?: unknown;
  headers?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Which requests are a PERSON, and who. The `/me/tickets` routes answer for exactly that person. FAILS CLOSED: any doubt is `null`.
 * The default (`StandardHumanSession`) admits only a user session (`kind === 'user'`, `id > 0`, `isHumanSession === true`, not an API token,
 * no service or MCP credential on the request) and REFUSES `local-trust`, the admin key and every machine principal.
 *
 * An app with a desktop flavour that wants its local window to count provides its own class (`routes.tickets.humanSession`): a human session
 * there is `kind === 'local-trust'` with `id > 0` AND a live anchored interface session (`X-Local-Session`, `LOCAL_UI_BOOT_ANCHOR`). The rule
 * lives in the app (it owns the anchor); `LOCAL_TRUST` without an anchor must never count. It can call `standardHumanSessionUserId` for the
 * ordinary case.
 */
export interface ConversationHumanSession {
  /** The user id (> 0) of the person behind the request, or null. Synchronous: it only reads what the auth layer already set. */
  userIdOf(request: ConversationRequest): number | null;
}

export const CONVERSATION_HUMAN_SESSION = Symbol('CONVERSATION_HUMAN_SESSION');

/** The standard rule: a real user session and nothing machine-like on the request (the rule of `common`'s `RequireHumanSessionInterceptor`). */
export function standardHumanSessionUserId(request: ConversationRequest): number | null {
  if (!isHumanSessionRequest(request)) return null;
  const id = request.user?.id;
  return typeof id === 'number' ? id : null;
}

/** The default human-session rule: refuses everything but a standard user session. */
@Injectable()
export class StandardHumanSession implements ConversationHumanSession {
  userIdOf(request: ConversationRequest): number | null {
    return standardHumanSessionUserId(request);
  }
}

/** The ids a participant of a ticket conversation gets, by default: `u:<userId>` (opaque to the core, never shown). */
export function conversationParticipantId(userId: number): string {
  return `u:${userId}`;
}

/** The user behind a default participant id (`u:<userId>`), or null for any other shape (a participant that is not an account). */
export function conversationUserOfParticipant(participantId: string): number | null {
  const match = /^u:([1-9][0-9]{0,14})$/.exec(participantId);
  return match === null ? null : Number(match[1]);
}

/**
 * The ONE rule that names an account in the core and back (`ConversationModuleOptions.participants`): the tickets routes (who is a recipient), the
 * erasure (which participant to revoke) and `ConversationRegistry.ask` (which accounts a ticket involves) all use it. `userOf` must undo `idOf`.
 */
export interface ConversationParticipantRule {
  idOf(userId: number): string;
  /** The account a participant id names, or null when it names no account. */
  userOf(participantId: string): number | null;
}

/** The default rule: `u:<userId>`. */
export const DEFAULT_PARTICIPANT_RULE: ConversationParticipantRule = Object.freeze({ idOf: conversationParticipantId, userOf: conversationUserOfParticipant });

/** Refuses at setup a rule whose `userOf` does not undo `idOf` (an erasure that revokes the wrong participant is worse than a startup error). */
export function resolveParticipantRule(rule: ConversationParticipantRule | undefined): ConversationParticipantRule {
  if (rule === undefined) return DEFAULT_PARTICIPANT_RULE;
  const sound = [1, 7, 4242, 987_654_321].every((id) => {
    try {
      return rule.userOf(rule.idOf(id)) === id;
    } catch {
      return false;
    }
  });
  if (!sound) throw new Error('[conversation] `participants.userOf` must return the user id `participants.idOf` was given');
  return rule;
}

/** The methods a `freshProof` answer accepts by default: a wallet signature or a TOTP code, never an e-mailed code. */
export const CONVERSATION_FRESH_PROOF_METHODS: readonly string[] = Object.freeze(['wallet', 'totp']);

/** `routes.tickets` as an app gives it. */
export interface ConversationTicketRoutesOptions {
  /** The human-session rule (default `StandardHumanSession`: user sessions only, `local-trust` refused). */
  humanSession?: Type<ConversationHumanSession>;
  /** The surface profiles an answer may claim (default `web`, `quest`); each must have `proof: inApp` for a `freshProof` question. */
  surfaces?: readonly string[];
  /** The step-up methods a `freshProof` answer accepts (default `wallet`, `totp`). */
  freshProofMethods?: readonly string[];
}

/** `routes.tickets` with its defaults (what `CONVERSATION_OPTIONS` carries). */
export interface ResolvedTicketRoutes {
  surfaces: readonly string[];
  freshProofMethods: readonly string[];
}

const SURFACE = /^[a-z0-9-]{1,32}$/;
const METHOD = /^[a-z0-9_-]{1,32}$/;

/** Validates `routes.tickets` at setup (a mistake is a startup error, never a silent default). */
export function resolveTicketRoutes(routes: boolean | ConversationTicketRoutesOptions | undefined): ResolvedTicketRoutes | null {
  if (routes === undefined || routes === false) return null;
  const options = routes === true ? {} : routes;
  const surfaces = options.surfaces ?? ['web', 'quest'];
  const freshProofMethods = options.freshProofMethods ?? CONVERSATION_FRESH_PROOF_METHODS;
  if (surfaces.length === 0 || surfaces.some((surface) => !SURFACE.test(surface))) throw new Error('[conversation] routes.tickets.surfaces needs surface profile ids (lowercase letters, digits, "-")');
  if (freshProofMethods.length === 0 || freshProofMethods.some((method) => !METHOD.test(method))) throw new Error('[conversation] routes.tickets.freshProofMethods needs at least one method name');
  return { surfaces: [...surfaces], freshProofMethods: [...freshProofMethods] };
}
