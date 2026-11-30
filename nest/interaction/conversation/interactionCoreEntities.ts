/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { VCC_SNAPSHOT_ENTITIES } from '../core/kits/nest/entities/index';

/**
 * The tables the conversation core adds, OPT-IN: `vcc_conversation_snapshot` (one row per conversation: snapshot, writer lease,
 * next wake). Kept apart from `INTERACTION_ENTITIES` on purpose (apps whose migrations compare their tables to that list must
 * not see a new table) and NOT exported by `index.ts` (importing it loads the vendored kit, which only an app that vendors and
 * builds `core/` can do). An app that opts in (`forRoot({ core: {} })`) exports the list from one of its own `entities/` files
 * (the entity globs read those, and skip `core/`):
 *
 *   export { INTERACTION_CORE_ENTITIES } from 'src/modules_shared/interaction/conversation/interactionCoreEntities';
 *
 * The ticket line (`vcc_ticket`) is not here: the module keeps its own `interaction_ticket` and stores tickets in it (lot H2b).
 */
export const INTERACTION_CORE_ENTITIES = VCC_SNAPSHOT_ENTITIES;
