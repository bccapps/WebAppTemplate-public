/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Controller, Get, INestApplication, Injectable, Module, OnApplicationShutdown, OnModuleDestroy } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AddressInfo, connect, Socket } from 'net';
import { installGracefulStop, STOP_SIGNALS } from './gracefulStop';

const steps: string[] = [];
let onDestroy: () => Promise<void>;

@Injectable()
class Holder implements OnModuleDestroy, OnApplicationShutdown {
  async onModuleDestroy(): Promise<void> {
    steps.push('destroy');
    await onDestroy();
    steps.push('destroyed');
  }
  onApplicationShutdown(signal?: string): void {
    steps.push(`shutdown ${signal}`);
  }
}

@Controller()
class EndlessController {
  /** A stream nobody ends. */
  @Get('endless')
  endless(): Promise<string> {
    return new Promise(() => undefined);
  }
}

@Module({ providers: [Holder], controllers: [EndlessController] })
class StopModule {}

/** Resolves true when a connection to `port` is accepted, false when it is refused. */
const accepts = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });

describe('installGracefulStop', () => {
  let app: INestApplication;
  let port: number;
  let exited: Promise<number>;
  let timers: ReturnType<typeof setTimeout>[];
  const clients: Socket[] = [];

  /** The signal as the system would send it. */
  const signal = (name: NodeJS.Signals = 'SIGTERM'): void => void process.emit(name, name);

  /** A client whose request never ends (`closed`: once its connection is cut). */
  const hang = async (): Promise<{ closed: Promise<void> }> => {
    const socket = connect(port, '127.0.0.1');
    clients.push(socket);
    socket.on('error', () => undefined);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()));
    socket.write('GET /endless HTTP/1.1\r\nHost: x\r\n\r\n');
    await new Promise((resolve) => setTimeout(resolve, 30));
    return { closed };
  };

  const start = async (options: { budgetMs: number; connectionGraceMs: number }, before?: (created: INestApplication) => void): Promise<void> => {
    app = await NestFactory.create(StopModule, { logger: false });
    before?.(app);
    await app.init();
    installGracefulStop(app, options);
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as AddressInfo).port;
  };

  beforeEach(() => {
    steps.length = 0;
    onDestroy = async () => undefined;
    timers = [];
    const realSetTimeout = globalThis.setTimeout;
    jest.spyOn(globalThis, 'setTimeout').mockImplementation(((...args: Parameters<typeof setTimeout>) => {
      const timer = realSetTimeout(...args);
      timers.push(timer);
      return timer;
    }) as typeof setTimeout);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    exited = new Promise((resolve) => {
      jest.spyOn(process, 'exit').mockImplementation(((code?: number) => resolve(code ?? 0)) as never);
    });
  });
  afterEach(async () => {
    for (const client of clients.splice(0)) client.destroy();
    for (const name of STOP_SIGNALS) process.removeAllListeners(name);
    process.removeAllListeners('exit');
    await app.close().catch(() => undefined);
    // The process does not really exit here: left running, the budget's timer would end the Jest worker in the middle of a later file.
    for (const timer of timers) clearTimeout(timer);
    jest.restoreAllMocks();
  });

  it('refuses new connections before the first hook runs, runs every hook to its end, then exits with 0', async () => {
    let accepted: boolean | null = null;
    onDestroy = async () => void (accepted = await accepts(port));
    await start({ budgetMs: 3_000, connectionGraceMs: 50 });
    expect(await accepts(port)).toBe(true);
    signal();
    expect(await exited).toBe(0);
    expect(accepted).toBe(false);
    expect(steps).toEqual(['destroy', 'destroyed', 'shutdown SIGTERM']);
  });

  it('a request that never ends is cut after its grace: it does not hold the stop until the budget', async () => {
    await start({ budgetMs: 3_000, connectionGraceMs: 80 });
    const { closed } = await hang();
    const at = Date.now();
    signal('SIGINT');
    expect(await exited).toBe(0);
    await closed;
    expect(Date.now() - at).toBeLessThan(1_500);
    expect(steps.at(-1)).toBe('shutdown SIGINT');
  });

  it('a hook that hangs: the process exits with 1 once the budget is spent', async () => {
    let release = (): void => undefined;
    onDestroy = () => new Promise((resolve) => (release = resolve));
    await start({ budgetMs: 120, connectionGraceMs: 20 });
    signal();
    expect(await exited).toBe(1);
    expect(steps).toEqual(['destroy']);
    release();
  });

  it('the signal sent twice (the terminal and the watcher): one stop, not cut short', async () => {
    onDestroy = () => new Promise((resolve) => setTimeout(resolve, 80));
    await start({ budgetMs: 3_000, connectionGraceMs: 20 });
    signal('SIGINT');
    signal('SIGINT');
    signal();
    expect(await exited).toBe(0);
    expect(steps).toEqual(['destroy', 'destroyed', 'shutdown SIGINT']);
  });

  it("an app that had already enabled Nest's hooks: one stop, ended by the signal Nest sends again, which no listener of ours holds back", async () => {
    let sentAgain: { signal: unknown; listeners: number } | null = null;
    const killed = new Promise<void>((resolve) => {
      jest.spyOn(process, 'kill').mockImplementation(((_pid: number, name: string) => {
        sentAgain = { signal: name, listeners: process.listenerCount(name) };
        resolve();
        return true;
      }) as never);
    });
    await start({ budgetMs: 3_000, connectionGraceMs: 20 }, (created) => void created.enableShutdownHooks([...STOP_SIGNALS]));
    signal();
    await killed;
    expect(sentAgain).toEqual({ signal: 'SIGTERM', listeners: 0 });
    expect(steps).toEqual(['destroy', 'destroyed', 'shutdown SIGTERM']);
  });
});
