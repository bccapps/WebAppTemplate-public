/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  CONVERSATION_LOG,
  CONVERSATION_SECRET_KINDS,
  CONVERSATION_SECRET_STORE,
  ConversationSecretError,
  type ConversationLog,
  type ConversationSecretErrorCode,
  type ConversationSecretKind,
  type ConversationSecretStore,
} from '../ports';

const KINDS: readonly string[] = Object.values(CONVERSATION_SECRET_KINDS);
const CODES: readonly ConversationSecretErrorCode[] = ['SECRET_STORE_MISSING', 'NOT_FOUND', 'SECRET_UNREADABLE'];

function codeOf(error: unknown): ConversationSecretErrorCode {
  const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code: unknown }).code : undefined;
  return CODES.find((known) => known === code) ?? 'SECRET_UNREADABLE';
}

/**
 * The only way the module reads a secret: BY REFERENCE through the app's `ConversationSecretStore`, at the moment it is used, and never
 * kept (no cache, no copy, nothing in a log). It fails closed: no store, another owner, an unknown reference, an unreadable or empty value, a
 * store that throws anything, all end in a `ConversationSecretError` carrying a code only (neither the reference nor the cause). The caller
 * names the PURPOSE (`kind`) and the OWNER (`null` = the operator's, a number = that user's only): the store must match both exactly (see
 * `ConversationSecretStore`); a kind this module does not know is refused before the store is asked. Each refusal is traced
 * (`conversation.secret.refused`, `info`: an expected refusal, with scope, kind and code, never the reference).
 */
@Injectable()
export class ConversationSecrets {
  constructor(
    @Optional() @Inject(CONVERSATION_SECRET_STORE) private readonly store: ConversationSecretStore | null,
    @Inject(CONVERSATION_LOG) private readonly log: ConversationLog,
  ) {}

  async reveal(ref: string, ownerUserId: number | null, kind: ConversationSecretKind): Promise<string> {
    if (this.store === null) throw this.refuse('SECRET_STORE_MISSING', ownerUserId, kind);
    if (!KINDS.includes(kind)) throw this.refuse('NOT_FOUND', ownerUserId, kind);
    let value: unknown;
    try {
      value = await this.store.reveal(ref, ownerUserId, kind);
    } catch (error) {
      throw this.refuse(codeOf(error), ownerUserId, kind);
    }
    if (typeof value !== 'string' || value === '') throw this.refuse('SECRET_UNREADABLE', ownerUserId, kind);
    return value;
  }

  private refuse(code: ConversationSecretErrorCode, ownerUserId: number | null, kind: string): ConversationSecretError {
    this.log.trace('conversation.secret.refused', 'info', { code, scope: ownerUserId === null ? 'operator' : 'user', kind: KINDS.includes(kind) ? kind : 'unknown' });
    return new ConversationSecretError(code);
  }
}
