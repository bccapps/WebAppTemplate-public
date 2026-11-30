/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Inject, Injectable } from '@nestjs/common';
import { ButtonCodec, ConnectorRegistry, ConnectorTracer, HmacMac, maskKnownSecrets } from '../core/connectors/core/cjs';
import type { Connector } from '../core/connectors/core/cjs';
import { CONVERSATION_LOG, type ConversationLog } from '../ports';
import { traceOfConnectorRecord } from './conversationTrace';
import { ConversationDeliveryHost } from './ConversationDeliveryHost';
import { ConversationKeyService } from './ConversationKeyService';

/**
 * The connector registry of the process: the framework's `ConnectorRegistry` on this module's `DeliveryHost`, its button codec (a MAC
 * keyring and a handle key derived from the master secret), the framework's `maskKnownSecrets` as redactor, and a tracer on the log port.
 * The kit gets `registry` as its `connectors` option; the lot that vendors a channel connector calls `register(connector)`.
 */
@Injectable()
export class ConversationConnectors {
  readonly registry: ConnectorRegistry;
  readonly codec: ButtonCodec;

  constructor(delivery: ConversationDeliveryHost, keys: ConversationKeyService, @Inject(CONVERSATION_LOG) log: ConversationLog) {
    this.codec = new ButtonCodec(new HmacMac(keys.buttonKeyring()), keys.handleKey());
    const tracer = new ConnectorTracer({
      write: (record) => {
        const { check, outcome, fields } = traceOfConnectorRecord(record);
        log.trace(check, outcome, fields);
      },
    });
    this.registry = new ConnectorRegistry({ host: delivery, buttons: this.codec, redactor: maskKnownSecrets, tracer });
  }

  /** Adds a connector under its `channel` (a setup error throws: a second one for the channel, an experimental one not allowed). */
  register(connector: Connector): this {
    this.registry.register(connector);
    return this;
  }
}
