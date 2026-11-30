/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';

/** The tables of the Telegram lot (all new): polling state, links, link codes, sent message references. Added to `CONVERSATION_HOST_ENTITIES`. */
export const CONVERSATION_TELEGRAM_ENTITIES = [ConvConnectorStateEntity, ConvChannelLinkEntity, ConvLinkCodeEntity, ConvMessageRefEntity];
