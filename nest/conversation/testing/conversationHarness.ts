/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Test helpers: a real database (SQLite in memory, or a schema of a THROWAWAY Postgres the caller names), the host's services built by hand
// on it, a fake connector, an in-memory log. Never imported by production code (`testing/` is out of the build).

import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import type { Connector, ConnectorRegistry, ExecuteOutcome, ExecuteRequest } from '../core/connectors/core/cjs';
import type { DeliverRequest } from '../core/kits/nest';
import type { ConversationConfig } from '../ConversationConfig';
import { CONVERSATION_ENTITIES } from '../conversationEntities';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConversationCardResolver } from '../host/ConversationCardResolver';
import { ConversationConnectors } from '../host/ConversationConnectors';
import { ConversationDeliveryHost } from '../host/ConversationDeliveryHost';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { ConversationKeyService } from '../host/ConversationKeyService';
import { PressBindings, type PressBindingRule } from '../host/pressBindings';
import type { ConversationLog, ConversationTargetResolver, ConversationTraceOutcome, ResolvedDelivery } from '../ports';

/** A 32-byte test master key (hex). Never a real one. */
export const TEST_MASTER_KEY = '0f'.repeat(32);
/** Deployment salt of the specs (`CRYPT_DB_DERIVATION_SALT` is required: `ConversationKeyService` refuses to start without it). */
export const TEST_DERIVATION_SALT = 'conversation-test-deployment';

/** Sets the two secrets `ConversationKeyService` reads, to the specs' values. Call it before the module or the service is built. */
export function useTestKeyEnv(): void {
  process.env.CRYPT_DB_MASTER_KEY = TEST_MASTER_KEY;
  process.env.CRYPT_DB_DERIVATION_SALT = TEST_DERIVATION_SALT;
}

export type HarnessDatabase = { type: 'sqlite' } | { type: 'postgres'; url: string; schema: string };

export interface OpenDatabase {
  dataSource: DataSource;
  close(): Promise<void>;
}

/** The URL of a throwaway Postgres (`postgres://user@127.0.0.1:port/db`), or undefined: the Postgres specs are skipped. */
export const POSTGRES_URL = process.env.CONVERSATION_TEST_PG_URL;

export function newSchemaName(): string {
  return `conv_${randomBytes(6).toString('hex')}`;
}

/** A DataSource on the module's tables (every spec gets its own database or schema); synchronized from the entities. */
export async function openDatabase(database: HarnessDatabase, entities: Function[] = CONVERSATION_ENTITIES): Promise<OpenDatabase> {
  if (database.type === 'sqlite') {
    const dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities, synchronize: true });
    await dataSource.initialize();
    return { dataSource, close: () => dataSource.destroy() };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Client } = require('pg') as typeof import('pg');
  const admin = new Client({ connectionString: database.url });
  await admin.connect();
  await admin.query(`CREATE SCHEMA "${database.schema}"`);
  await admin.end();
  const dataSource = new DataSource({ type: 'postgres', url: database.url, schema: database.schema, entities, synchronize: true, extra: { max: 10 } });
  await dataSource.initialize();
  return {
    dataSource,
    close: async () => {
      await dataSource.destroy();
      const cleanup = new Client({ connectionString: database.url });
      await cleanup.connect();
      await cleanup.query(`DROP SCHEMA IF EXISTS "${database.schema}" CASCADE`);
      await cleanup.end();
    },
  };
}

export interface LoggedTrace {
  check: string;
  outcome: ConversationTraceOutcome;
  fields: Record<string, string | number | boolean>;
}

export class MemoryLog implements ConversationLog {
  readonly records: LoggedTrace[] = [];

  trace(check: string, outcome: ConversationTraceOutcome, fields: Record<string, string | number | boolean> = {}): void {
    this.records.push({ check, outcome, fields });
  }

  of(check: string): LoggedTrace[] {
    return this.records.filter((record) => record.check === check);
  }
}

/** The values of `ConversationConfig` the services read, fixed. */
export function fixedConfig(values: { leaseMs?: number; ticketRetentionMs?: number; deliveryRetentionMs?: number; idleRetentionMs?: number; maxRetentionMs?: number } = {}): ConversationConfig {
  return {
    deliveryLeaseMs: () => values.leaseMs ?? 60_000,
    ticketRetentionMs: () => values.ticketRetentionMs ?? 90 * 86_400_000,
    deliveryRetentionMs: () => values.deliveryRetentionMs ?? 30 * 86_400_000,
    idleRetentionMs: () => values.idleRetentionMs ?? 365 * 86_400_000,
    maxRetentionMs: () => values.maxRetentionMs ?? 730 * 86_400_000,
  } as unknown as ConversationConfig;
}

/** The press rule of the `test` channel: origin facts `from`, `chat`, `message`; raw ids `<instance>/<chat>/<message>`. */
export const TEST_RULE: PressBindingRule = {
  accountFact: 'from',
  chatFact: 'chat',
  messageFact: 'message',
  messageRawId: (instance, chat, message) => `${instance}/${chat}/${message}`,
  sentRawId: (instance, chat, sent) => `${instance}/${chat}/${sent}`,
};

/** A fixed address book: `recipient` → delivery, for the channel `test`. */
export class FakeTargets implements ConversationTargetResolver {
  readonly books = new Map<string, ResolvedDelivery>();

  async resolve(request: DeliverRequest): Promise<ResolvedDelivery | undefined> {
    return this.books.get(`${request.channel}|${request.recipient}`);
  }

  set(channel: string, recipient: string, delivery: Partial<ResolvedDelivery> & { account: string }): void {
    this.books.set(`${channel}|${recipient}`, {
      target: { address: delivery.account },
      conversationId: 'q:test:1',
      cards: { conversationId: 'q:test:1', ticketId: 'ticket-1' },
      buttonsExpireAt: Date.now() + 3_600_000,
      instance: 'bot1',
      userId: null,
      ...delivery,
    });
  }
}

export interface FakeConnectorOptions {
  channel?: string;
  instance?: string;
  /** Called by `execute`; default: sends one message `m<n>`. */
  onExecute?: (request: ExecuteRequest) => Promise<ExecuteOutcome>;
}

/** A connector that sends nothing anywhere: it counts what `execute` receives. */
export class FakeConnector implements Connector {
  readonly channel: string;
  readonly instance: string;
  readonly profile = 'test';
  readonly executed: ExecuteRequest[] = [];
  private counter = 0;

  constructor(private readonly options: FakeConnectorOptions = {}) {
    this.channel = options.channel ?? 'test';
    this.instance = options.instance ?? 'bot1';
  }

  verifyWebhook(): never {
    throw new Error('not used');
  }

  parseUpdate(): never {
    throw new Error('not used');
  }

  async execute(request: ExecuteRequest): Promise<ExecuteOutcome> {
    this.executed.push(request);
    if (this.options.onExecute) return this.options.onExecute(request);
    this.counter += 1;
    return { result: { status: 'sent' }, sent: [`m${this.counter}`] };
  }
}

export interface DeliveryRig {
  database: OpenDatabase;
  keys: ConversationKeyService;
  bindings: PressBindings;
  targets: FakeTargets;
  log: MemoryLog;
  host: ConversationDeliveryHost;
  connectors: ConversationConnectors;
  registry: ConnectorRegistry;
  resolver: ConversationCardResolver;
  connector: FakeConnector;
}

/** The delivery stack on `database`: host, registry with a fake connector, card resolver. A second rig on the same database is another worker. */
export function buildDeliveryRig(database: OpenDatabase, options: { leaseMs?: number; connector?: FakeConnector; log?: MemoryLog } = {}): DeliveryRig {
  useTestKeyEnv();
  const keys = new ConversationKeyService();
  const bindings = new PressBindings().register('test', TEST_RULE);
  const targets = new FakeTargets();
  const log = options.log ?? new MemoryLog();
  const host = new ConversationDeliveryHost(
    database.dataSource.getRepository(ConvDeliveryEntity),
    database.dataSource.getRepository(ConvCardHandleEntity),
    keys,
    bindings,
    fixedConfig({ leaseMs: options.leaseMs }),
    log,
    targets,
    new ConversationMessageRefs(database.dataSource.getRepository(ConvMessageRefEntity), keys),
  );
  const connectors = new ConversationConnectors(host, keys, log);
  const connector = options.connector ?? new FakeConnector();
  connectors.register(connector);
  const resolver = new ConversationCardResolver(database.dataSource.getRepository(ConvCardHandleEntity), keys, bindings);
  return { database, keys, bindings, targets, log, host, connectors, registry: connectors.registry, resolver, connector };
}

let requestCounter = 0;

/** A `DeliverRequest` to `recipient` on `channel` with a plain plan (no button unless `buttons`). */
export function deliverRequest(overrides: Partial<DeliverRequest> & { buttons?: boolean } = {}): DeliverRequest {
  const { buttons, ...rest } = overrides;
  requestCounter += 1;
  return {
    requestId: requestCounter,
    channel: 'test',
    recipient: 'u1',
    key: 't:ticket-1',
    edit: false,
    plan: {
      markup: 'plain',
      chunks: ['hello'],
      buttons: buttons ? [{ id: 'approve', label: 'Approve', style: 'primary', row: 0, source: { type: 'question' }, index: 0 }] : [],
      fallbackReplies: [],
      attachments: [],
    },
    ...rest,
  } as DeliverRequest;
}
