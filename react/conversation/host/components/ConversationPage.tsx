/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConversationQuestionList } from '../../components/ConversationQuestionList';
import { CqLabel } from '../../components/ConversationText';
import { ConversationNotices } from '../../notify/components/ConversationNotices';
import { ConversationNotifyPrefs } from '../../notify/components/ConversationNotifyPrefs';
import { ConversationWebPush } from '../../notify/components/ConversationWebPush';
import { ConversationBrowserPrompt } from './ConversationBrowserPrompt';

/** The person's page of the plugin (option `routes`): open questions, the box, this browser's Web Push and the preferences — the module's components, composed. */
export default function ConversationPage() {
  return (
    <main className="cq-notify">
      <h2 className="cq-notify-heading">
        <CqLabel id="conversation.host.page.title" />
      </h2>
      <ConversationBrowserPrompt />
      <ConversationQuestionList />
      <ConversationNotices />
      <ConversationWebPush />
      <ConversationNotifyPrefs displayChoice />
    </main>
  );
}
