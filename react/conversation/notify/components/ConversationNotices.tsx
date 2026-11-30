/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { i18n } from '../../../common/core/i18n/I18n';
import { useConversationNotices } from '../hooks/useConversationNotices';
import { ConversationNoticesView } from './ConversationNoticesView';

export interface ConversationNoticesProps {
  /** `web` (default) or `quest`. */
  surface?: string;
}

/** The person's in-app box on the `notices` routes of the module, live (see `ConversationNoticesView`). */
export function ConversationNotices({ surface }: ConversationNoticesProps) {
  const { notices, unread, loading, error, read } = useConversationNotices();
  return <ConversationNoticesView notices={notices} unread={unread} loading={loading} error={error} lang={i18n.getLang()} surface={surface} onRead={(id) => void read(id)} />;
}
