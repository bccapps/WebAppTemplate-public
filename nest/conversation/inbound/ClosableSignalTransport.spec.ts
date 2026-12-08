/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Closing a line to the Signal daemon is FINAL (RB3 M1). Since vx-conversation-core 8533766 the reference transport's own `close()` is final too (no reconnect afterwards,
// a connection being opened is destroyed on completion): the real socket transport on a loopback server proves that premise. The wrapper STAYS, as the host's own seam:
// the module accepts any `SignalTransportFactory` (a host's own transport, a fake), and « a closed line stays closed » is the module's guarantee, not the transport's. It
// refuses every operation after the close and closes the inner line again when an operation that began earlier settles; it is idempotent with the transport's final close.
import { afterEach, describe, expect, it } from '@jest/globals';
import { createServer, type Server, type Socket } from 'node:net';
import { connectSignalTransport } from '../core/connectors/signal/cjs';
import { ClosableSignalTransport } from './ClosableSignalTransport';

const REQUEST = { method: 'send', params: {}, timeoutMs: 2_000 } as const;
const settle = (ms = 50): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Daemon {
  server: Server;
  endpoint: string;
  stats: { connections: number; open: number; requests: number };
}

const daemons: Server[] = [];
async function loopbackDaemon(): Promise<Daemon> {
  const stats = { connections: 0, open: 0, requests: 0 };
  const server = createServer((socket: Socket) => {
    stats.connections += 1;
    stats.open += 1;
    // A client-side destroy reaches this socket as ECONNRESET: without a handler it is an uncaught error (flaky under load).
    socket.on('error', () => undefined);
    socket.on('close', () => void (stats.open -= 1));
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const request = JSON.parse(buffer.slice(0, at)) as { id: number };
        buffer = buffer.slice(at + 1);
        stats.requests += 1;
        socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { timestamp: 1, results: [{ type: 'SUCCESS' }] } })}\n`);
      }
    });
  });
  daemons.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return { server, endpoint: `tcp:127.0.0.1:${address.port}`, stats };
}
const reference = (daemon: Daemon) => connectSignalTransport(daemon.endpoint, { allowTcpLoopback: true });

afterEach(async () => {
  for (const server of daemons.splice(0)) await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('ClosableSignalTransport', () => {
  it('premise: the reference transport\'s own close() is FINAL (core 8533766): no reconnect at the next use, and a close during the connect leaves no line open', async () => {
    const daemon = await loopbackDaemon();
    const bare = reference(daemon);
    expect((await bare.call(REQUEST)).ok).toBe(true);
    bare.close();
    await settle();
    expect(daemon.stats.open).toBe(0);
    expect(await bare.call(REQUEST)).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(await bare.drain({ maxLines: 1, waitMs: 0 })).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(daemon.stats).toMatchObject({ connections: 1, open: 0, requests: 1 });
    const during = reference(daemon);
    const pending = during.drain({ maxLines: 1, waitMs: 100 });
    during.close();
    await pending;
    await settle();
    expect(daemon.stats.open).toBe(0);
  });

  it('the guarantee does not depend on the transport: over an inner line whose close() is NOT final (a host\'s own, a fake), the wrapper still keeps the line closed', async () => {
    let connections = 0;
    let open = false;
    const reconnecting = {
      async call() {
        if (!open) (open = true, connections += 1);
        return { ok: true as const, line: '{}' };
      },
      async drain() {
        if (!open) (open = true, connections += 1);
        return { ok: true as const, lines: [], dropped: 0 };
      },
      close() {
        open = false;
      },
    };
    const line = new ClosableSignalTransport(reconnecting);
    expect((await line.call(REQUEST)).ok).toBe(true);
    line.close();
    line.close();
    expect(await line.call(REQUEST)).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(await line.drain({ maxLines: 1, waitMs: 0 })).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect({ connections, open }).toEqual({ connections: 1, open: false });
  });

  it('after close(): call and drain answer UNREACHABLE and never touch the daemon again (no reconnect, no request)', async () => {
    const daemon = await loopbackDaemon();
    const line = new ClosableSignalTransport(reference(daemon));
    expect((await line.call(REQUEST)).ok).toBe(true);
    line.close();
    await settle();
    expect(await line.call(REQUEST)).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(await line.drain({ maxLines: 1, waitMs: 0 })).toEqual({ ok: false, code: 'UNREACHABLE' });
    await settle();
    expect(daemon.stats).toEqual({ connections: 1, open: 0, requests: 1 });
  });

  it('a close() that lands during the connect leaves NO line open once the operation settles', async () => {
    const daemon = await loopbackDaemon();
    const line = new ClosableSignalTransport(reference(daemon));
    const pending = line.drain({ maxLines: 1, waitMs: 100 });
    line.close();
    await pending;
    await settle();
    expect(daemon.stats.open).toBe(0);
  });

  it('queued sends after the close are all refused: only the one already in flight reached the daemon, and its line is closed again', async () => {
    const daemon = await loopbackDaemon();
    const line = new ClosableSignalTransport(reference(daemon));
    const first = line.call(REQUEST);
    const second = line.call(REQUEST);
    line.close();
    const third = line.call(REQUEST);
    const results = await Promise.all([first, second, third]);
    await settle();
    expect(results[2]).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(daemon.stats.open).toBe(0);
    expect(daemon.stats.connections).toBeLessThanOrEqual(1);
  });

  it('an inner line without close() is tolerated, and close() is idempotent', async () => {
    let calls = 0;
    const line = new ClosableSignalTransport({
      call: async () => (calls++, { ok: true as const, line: '{}' }),
      drain: async () => ({ ok: true as const, lines: [], dropped: 0 }),
    });
    line.close();
    line.close();
    expect(await line.call(REQUEST)).toEqual({ ok: false, code: 'UNREACHABLE' });
    expect(calls).toBe(0);
  });
});
