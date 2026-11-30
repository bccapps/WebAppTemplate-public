/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConnectorTracer } from '../core/connectors/core/cjs';
import { traceOfConnectorRecord } from '../host/conversationTrace';
import type { ConversationLog } from '../ports';

/** The connector framework's tracer on the log port (the same mapping as the registry's: `conversation.connector`, codes and ids only). */
export function connectorTracerOf(log: ConversationLog): ConnectorTracer {
  return new ConnectorTracer({
    write: (record) => {
      const { check, outcome, fields } = traceOfConnectorRecord(record);
      log.trace(check, outcome, fields);
    },
  });
}
