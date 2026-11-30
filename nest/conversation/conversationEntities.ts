/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { VCC_ENTITIES, VCC_SNAPSHOT_ENTITIES } from './entities/vccEntities';
import { ConvCardHandleEntity } from './entities/ConvCardHandleEntity';
import { ConvConversationAccountEntity } from './entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from './entities/ConvConversationEntity';
import { ConvDeliveryEntity } from './entities/ConvDeliveryEntity';
import { ConvUserChannelEntity } from './entities/ConvUserChannelEntity';
import { CONVERSATION_NOTIFY_ENTITIES } from './notify/notifyEntities';
import { CONVERSATION_TELEGRAM_ENTITIES } from './telegram/telegramEntities';

/** The host's own tables (`conv_*`), flat in `entities/`: the routed mode of `database` does not read sub-folders. */
export const CONVERSATION_HOST_ENTITIES = [ConvDeliveryEntity, ConvCardHandleEntity, ConvConversationEntity, ConvConversationAccountEntity, ConvUserChannelEntity, ...CONVERSATION_TELEGRAM_ENTITIES, ...CONVERSATION_NOTIFY_ENTITIES];

/** The module's tables: the kit's two (`vcc_*`) and the host's. All additive; no existing table is touched. */
export const CONVERSATION_ENTITIES = [...VCC_ENTITIES, ...CONVERSATION_HOST_ENTITIES];

/** The same without `vcc_ticket`: for an app that passes its own `ticketStore`. */
export const CONVERSATION_ENTITIES_WITHOUT_TICKETS = [...VCC_SNAPSHOT_ENTITIES, ...CONVERSATION_HOST_ENTITIES];
