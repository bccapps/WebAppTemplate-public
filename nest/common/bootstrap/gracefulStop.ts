/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import type { Socket } from 'net';

/** The signals of an orderly stop: `docker stop`, a watcher's restart, Ctrl+C. Not SIGHUP: a handler would undo `nohup`. */
export const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
/** The whole stop, at most: under the 10 s after which Docker kills the process. */
export const STOP_BUDGET_MS = 8_000;
/** What the requests and streams still open get before their connections are cut: an endless stream would hold the server for ever. */
export const CONNECTION_GRACE_MS = 3_000;

export interface GracefulStopOptions {
  budgetMs?: number;
  connectionGraceMs?: number;
}

/** The connections open now, upgraded ones (WebSocket) included: `closeAllConnections` does not see those. */
function trackConnections(server: Server): ReadonlySet<Socket> {
  const open = new Set<Socket>();
  server.on('connection', (socket: Socket) => {
    open.add(socket);
    socket.once('close', () => open.delete(socket));
  });
  return open;
}

/**
 * On a stop signal: no new connection, then Nest's shutdown (`onModuleDestroy` … `onApplicationShutdown`: leases freed, buffers written, database closed), then the exit.
 * Without it the process dies on the spot, or, first process of a container, ignores the signal until Docker kills it 10 s later. A hook that hangs never holds the
 * process past `budgetMs`. A signal repeated meanwhile (a watcher passes on the terminal's own Ctrl+C) changes nothing.
 */
export function installGracefulStop(app: INestApplication, options: GracefulStopOptions = {}): void {
  const { budgetMs = STOP_BUDGET_MS, connectionGraceMs = CONNECTION_GRACE_MS } = options;
  const server = app.getHttpServer() as Server;
  const connections = trackConnections(server);
  const begin = (signal: NodeJS.Signals): void => {
    // Once: Nest's own listeners stay, which ignore a repeated signal. Ours left there would also keep alive an app whose hooks end by sending the signal again.
    for (const each of STOP_SIGNALS) process.off(each, begin);
    const startedAt = Date.now();
    console.log(`[Stop] ${signal} received`);
    process.once('exit', () => console.log(`[Stop] stopped in ${Date.now() - startedAt} ms`));
    if (server.listening) server.close();
    setTimeout(() => connections.forEach((socket) => socket.destroy()), connectionGraceMs).unref();
    setTimeout(() => {
      console.error(`[Stop] not finished after ${budgetMs} ms: exiting anyway`);
      process.exit(1);
    }, budgetMs).unref();
  };
  // Before Nest's own listeners: the server no longer accepts anyone when the first hook runs (a client told to come back would come back here).
  for (const signal of STOP_SIGNALS) process.on(signal, begin);
  // `useProcessExit`: Nest's default sends the signal again, which the first process of a container ignores.
  app.enableShutdownHooks([...STOP_SIGNALS], { useProcessExit: true });
}
