/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describeTelegramFleet } from '../testing/fleet.testkit';
import { describeOnSqlite } from '../testing/sqliteDriver';

describeOnSqlite('describeTelegramFleet', () => describeTelegramFleet('SQLite', () => ({ type: 'sqlite' })));
