/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { ConversationApiError, type ConversationAnswerGate, type ConversationAnswerHandler, type ConversationAnswerOptions } from './apiTypes';
import { isQuestionSource } from './questionKeys';

/** A question kind of the app (`mcp.approval`). */
export const QUESTION_KIND_PATTERN = /^[a-z][a-z0-9_.-]{0,63}$/;
const DEFAULT_GATE_TIMEOUT_MS = 30_000;
const MIN_GATE_TIMEOUT_MS = 1_000;
const MAX_GATE_TIMEOUT_MS = 120_000;

/** What one kind is bound to: its source, its outcome handler, its gate and its notice. */
export interface AnswerBinding {
  kind: string;
  source: string;
  handler: ConversationAnswerHandler;
  gate: ConversationAnswerGate | null;
  /** The bound of the gate's `apply` handed to the core (`AnswerGate.timeoutMs`). */
  gateTimeoutMs: number;
  notice: ConversationAnswerOptions['notice'] | null;
}

function gateTimeoutOf(gate: ConversationAnswerGate | undefined): number {
  const value = gate?.timeoutMs;
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_GATE_TIMEOUT_MS && value <= MAX_GATE_TIMEOUT_MS ? value : DEFAULT_GATE_TIMEOUT_MS;
}

/**
 * The kinds the app answers (`ConversationApi.onAnswer`), one binding per kind, each bound to ONE source. A process-wide registry of the module (one instance:
 * the module is global). Binding a kind twice is a setup error (`KIND_TAKEN`): two modules answering the same kind would each think they own the answers.
 * The source binding protects from a confusion between modules, not from hostile code of the same process (a source is a string any module may write).
 */
@Injectable()
export class ConversationAnswerBindings {
  private readonly bindings = new Map<string, AnswerBinding>();

  /** Binds `kind` (see `ConversationApi.onAnswer`); returns the unbinding (which never removes a later binding of the same kind). */
  bind(kind: string, handler: ConversationAnswerHandler, options: ConversationAnswerOptions): () => void {
    if (typeof kind !== 'string' || !QUESTION_KIND_PATTERN.test(kind)) throw new ConversationApiError('INVALID_INPUT', 'kind');
    if (typeof handler !== 'function') throw new ConversationApiError('INVALID_INPUT', 'handler');
    if (!isQuestionSource(options?.source)) throw new ConversationApiError('INVALID_INPUT', 'source');
    if (options.gate !== undefined && typeof options.gate?.apply !== 'function') throw new ConversationApiError('INVALID_INPUT', 'gate');
    if (this.bindings.has(kind)) throw new ConversationApiError('KIND_TAKEN', 'kind');
    const binding: AnswerBinding = { kind, source: options.source, handler, gate: options.gate ?? null, gateTimeoutMs: gateTimeoutOf(options.gate), notice: options.notice ?? null };
    this.bindings.set(kind, binding);
    return () => {
      if (this.bindings.get(kind) === binding) this.bindings.delete(kind);
    };
  }

  /** The binding of `kind` when it is bound to `source`; `null` otherwise (unknown kind, or another source: never a confusion between modules). */
  of(kind: string, source: string): AnswerBinding | null {
    const binding = this.bindings.get(kind);
    return binding !== undefined && binding.source === source ? binding : null;
  }
}
