/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { i18n } from '../../../common/core/i18n/I18n';
import { useSortableTable, type ColumnAccessor } from '../../../common/hooks/useSortableTable';
import { CqLabel } from '../../components/ConversationText';
import { formatWhen, notifyErrorLabelKey } from '../../notify/pure/notifyView';
import type { NotifyApiError } from '../../notify/types/notifyTypes';
import { conversationAdminApi } from '../services/adminApi';
import type { ConversationChannelAdminDto } from '../types/adminTypes';
import '../../styles/tokens.css';
import '../../styles/conversation.css';
import '../../host/styles/tokens.css';
import '../../host/styles/host.css';

type Column = 'person' | 'channel' | 'state' | 'updatedAt';

const COLUMNS: ColumnAccessor<ConversationChannelAdminDto, Column>[] = [
  { key: 'person', accessor: (row) => row.displayName ?? String(row.userId) },
  { key: 'channel', accessor: (row) => row.channel },
  { key: 'state', accessor: (row) => (row.adminDisabled ? 0 : row.enabled ? 2 : 1) },
  { key: 'updatedAt', accessor: (row) => row.updatedAt },
];

/** The label of a row's state: switched off by an administrator, on, or off by the person. */
export function adminStateKey(row: Pick<ConversationChannelAdminDto, 'enabled' | 'adminDisabled'>): string {
  return row.adminDisabled ? 'conversation.admin.state.adminDisabled' : row.enabled ? 'conversation.admin.state.on' : 'conversation.admin.state.off';
}

function useAdminChannels() {
  const [rows, setRows] = useState<ConversationChannelAdminDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await conversationAdminApi.channels());
      setError(null);
    } catch (failure) {
      setError((failure as NotifyApiError).code ?? 'UNKNOWN');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const toggle = useCallback(
    async (row: ConversationChannelAdminDto) => {
      setBusy(`${row.userId}:${row.channel}`);
      try {
        await conversationAdminApi.setAdminDisabled(row.userId, row.channel, !row.adminDisabled);
        await load();
      } catch (failure) {
        setError((failure as NotifyApiError).code ?? 'UNKNOWN');
      } finally {
        setBusy(null);
      }
    },
    [load],
  );
  return { rows, loading, busy, error, toggle };
}

/** Administrators: every person's channel switches (metadata only, never an address), sortable, with the administrator's switch-off. */
export function ConversationChannelsAdminPanel() {
  const { rows, loading, busy, error, toggle } = useAdminChannels();
  const table = useSortableTable<ConversationChannelAdminDto, Column>(rows, COLUMNS, { field: 'person', direction: 'asc' });
  return (
    <section className="cq-admin" aria-busy={loading} aria-labelledby="cq-admin-title">
      <h3 id="cq-admin-title">
        <CqLabel id="conversation.admin.title" />
      </h3>
      {error ? (
        <p className="cq-modal-error" role="alert">
          <CqLabel id={notifyErrorLabelKey(error)} />
        </p>
      ) : null}
      <Table size="small" className="cq-admin-table">
        <TableHead>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableCell key={column.key}>
                <TableSortLabel active={table.sortConfig.field === column.key} direction={table.sortConfig.field === column.key ? table.sortConfig.direction : 'asc'} onClick={() => table.handleSort(column.key)}>
                  <CqLabel id={`conversation.admin.columns.${column.key}`} />
                </TableSortLabel>
              </TableCell>
            ))}
            <TableCell>
              <CqLabel id="conversation.admin.columns.actions" />
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {table.sortedItems.map((row) => (
            <TableRow key={`${row.userId}:${row.channel}`}>
              <TableCell>{row.displayName ?? `#${row.userId}`}</TableCell>
              <TableCell>{row.channel}</TableCell>
              <TableCell className={row.adminDisabled ? 'cq-admin-off' : row.enabled ? 'cq-admin-on' : 'cq-admin-muted'}>
                <CqLabel id={adminStateKey(row)} />
              </TableCell>
              <TableCell className="cq-admin-muted">{formatWhen(row.updatedAt, i18n.getLang())}</TableCell>
              <TableCell>
                <button type="button" className="cq-action cq-action--neutral" disabled={busy !== null} onClick={() => void toggle(row)}>
                  <CqLabel id={row.adminDisabled ? 'conversation.admin.enable' : 'conversation.admin.disable'} />
                </button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!loading && rows.length === 0 ? (
        <p className="cq-muted" role="status">
          <CqLabel id="conversation.admin.empty" />
        </p>
      ) : null}
    </section>
  );
}
