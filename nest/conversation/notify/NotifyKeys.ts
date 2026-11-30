/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Injectable } from '@nestjs/common';
import { emailKeys } from '../core/connectors/email/cjs';
import { webPushTopicKey } from '../core/connectors/webpush/cjs';
import { readDerivationSalt, readMasterKey, scopeMaster } from '../host/ConversationKeyService';

/**
 * The purpose keys of the Web Push and e-mail connectors: derived by the connectors' own HKDF (`webPushTopicKey`, `emailKeys`, labels exported by them) from
 * the SAME deployment-scoped master secret as `ConversationKeyService` (`scopeMaster(readMasterKey(), readDerivationSalt())`: the master salted by
 * `CRYPT_DB_DERIVATION_SALT`, legacy-empty-salt exception included). Distinct from the button, handle and reference keys (another HKDF label each). Kept in memory,
 * never stored nor traced. A rotation of the master key or the salt changes them (a pending push is no longer replaced by a re-send; a minted Message-ID differs).
 */
@Injectable()
export class NotifyKeys {
  private readonly master: Uint8Array;

  constructor() {
    this.master = scopeMaster(readMasterKey(), readDerivationSalt());
  }

  /** The key of the `Topic` header and notification `tag` of Web Push. */
  webPushTopicKey(): Uint8Array {
    return webPushTopicKey(this.master);
  }

  /** The key of the Message-IDs the e-mail connector mints (`emailKeys(master).messageIds`). */
  emailMessageIdKey(): Uint8Array {
    return emailKeys(this.master).messageIds;
  }
}
