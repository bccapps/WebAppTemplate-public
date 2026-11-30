/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The step-up UI of the app (a wallet signature, a TOTP code), registered once and used by every surface that answers a question.
import { useSyncExternalStore } from 'react';
import type { ConversationStepUpHandler } from '../pure/stepUp';

let handler: ConversationStepUpHandler | null = null;
const listeners = new Set<() => void>();

/** Registers the UI that obtains a recent proof of identity; the last registration wins, `null` removes it. */
export function registerConversationStepUp(next: ConversationStepUpHandler | null): void {
  handler = next;
  for (const listener of listeners) listener();
}

/** The registered step-up UI, `null` without one (for an app surface that answers through `answerWithStepUp` itself). */
export function conversationStepUpHandler(): ConversationStepUpHandler | null {
  return handler;
}

/** Whether a step-up UI is registered (the modal cannot offer a `freshProof` answer without one). */
export function useHasConversationStepUp(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => handler !== null,
    () => false,
  );
}
