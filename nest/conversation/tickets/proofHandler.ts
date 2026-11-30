/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { HostHandlers } from '../core/kits/nest';
import type { ConversationAnswerProofs } from './ConversationAnswerProofs';

/**
 * The app's handlers with the module's `consumeProof` when the app defines none: with the tickets routes on, a `freshProof` answer needs a
 * handler that spends the step-up proof, and a kit with no `consumeProof` handler never answers the core (the ticket would stay claimed until its
 * lease lapses). An app that defines its own `consumeProof` keeps it (it can call `ConversationAnswerProofs.consume`).
 */
export function withProofHandler(base: HostHandlers | undefined, proofs: () => ConversationAnswerProofs): HostHandlers {
  if (base?.consumeProof !== undefined) return base;
  return { ...base, consumeProof: (request, context) => proofs().consume(request, context) };
}
