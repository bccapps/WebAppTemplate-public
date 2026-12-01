/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { CallReply, CallRequest, DrainOptions, DrainResult, SignalTransport } from '../core/connectors/signal/cjs';

/** A line to the daemon the host can end: the reference transport's own shape. */
export type SignalLine = SignalTransport & { close?(): void };

/**
 * A line to the daemon whose `close()` is FINAL. The reference transport's own `close()` only destroys the CURRENT socket: the next `call` / `drain` silently reconnects,
 * and a `close()` that lands while the socket is still being opened does nothing (the socket attaches afterwards). Closing a line must mean « no more contact with the
 * daemon » (a sender still queued, a poll cycle in flight), so this wrapper:
 *  - answers every `call` / `drain` after the close `UNREACHABLE` WITHOUT touching the inner line (nothing is sent, nothing reconnects);
 *  - closes the inner line AGAIN when an operation that started before the close settles (the socket it opened or reopened in between is destroyed with it).
 */
export class ClosableSignalTransport implements SignalTransport {
  private closed = false;

  constructor(private readonly inner: SignalLine) {}

  close(): void {
    this.closed = true;
    this.inner.close?.();
  }

  async call(request: CallRequest): Promise<CallReply> {
    if (this.closed) return { ok: false, code: 'UNREACHABLE' };
    try {
      return await this.inner.call(request);
    } finally {
      if (this.closed) this.inner.close?.();
    }
  }

  async drain(options: DrainOptions): Promise<DrainResult> {
    if (this.closed) return { ok: false, code: 'UNREACHABLE' };
    try {
      return await this.inner.drain(options);
    } finally {
      if (this.closed) this.inner.close?.();
    }
  }
}
