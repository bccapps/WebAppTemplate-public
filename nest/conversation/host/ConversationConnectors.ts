/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable, Optional } from '@nestjs/common';
import { ButtonCodec, ConnectorRegistry, ConnectorTracer, HmacMac, maskKnownSecrets } from '../core/connectors/core/cjs';
import type { Connector, RegisterOptions } from '../core/connectors/core/cjs';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { CONVERSATION_SIGNAL_HOST, type SignalHostSource } from '../inbound/inboundOptions';
import { traceOfConnectorRecord } from './conversationTrace';
import { ConversationDeliveryHost } from './ConversationDeliveryHost';
import { ConversationKeyService } from './ConversationKeyService';

/**
 * The connector registry of the process: the framework's `ConnectorRegistry` on this module's `DeliveryHost`, its button codec (a MAC
 * keyring and a handle key derived from the master secret), the framework's `maskKnownSecrets` as redactor, and a tracer on the log port.
 * The kit gets `registry` as its `connectors` option; the lot that vendors a channel connector calls `register(connector, { default? })`.
 */
@Injectable()
export class ConversationConnectors {
  readonly registry: ConnectorRegistry;
  readonly codec: ButtonCodec;

  constructor(
    delivery: ConversationDeliveryHost,
    keys: ConversationKeyService,
    @Inject(CONVERSATION_LOG) log: ConversationLog,
    /** Lot C9.6: the app's Signal host source, when it wired one. Absent = the registry is NOT told `allowExperimental: ['signal']` and refuses a Signal connector. */
    @Optional() @Inject(CONVERSATION_SIGNAL_HOST) signalHost?: SignalHostSource | null,
  ) {
    this.codec = new ButtonCodec(new HmacMac(keys.buttonKeyring()), keys.handleKey());
    const tracer = new ConnectorTracer({
      write: (record) => {
        const { check, outcome, fields } = traceOfConnectorRecord(record);
        log.trace(check, outcome, fields);
      },
    });
    // The experimental Signal connector (lot C9.6) is accepted only when the app wired a host source; `InboundInstances` then adds its own two keys (the source's
    // `allowExperimental` and the spec's acknowledgement) before it builds one.
    this.registry = new ConnectorRegistry({ host: delivery, buttons: this.codec, redactor: maskKnownSecrets, tracer, ...(signalHost ? { allowExperimental: ['signal'] } : {}) });
  }

  /**
   * Adds a connector under its `(channel, instance)`. A setup error throws: the same pair twice, an experimental one not allowed, a second default for
   * the channel, more instances than the registry allows. Register the operator's instance FIRST with `{ default: true }` when the channel will hold
   * several (personal bots): from then on only a live explicit default serves a delivery whose target names no instance.
   */
  register(connector: Connector, options?: RegisterOptions): this {
    this.registry.register(connector, options);
    return this;
  }

  /** Removes one instance (a personal bot deleted); true when it was there. The channel keeps needing an explicit default (no promotion). */
  unregister(channel: string, instance: string): boolean {
    return this.registry.unregister(channel, instance);
  }
}
