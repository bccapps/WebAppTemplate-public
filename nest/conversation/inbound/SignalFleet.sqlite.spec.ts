/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describeSignalFleet } from '../testing/signalFleet.testkit';
import { describeOnSqlite } from '../testing/sqliteDriver';

describeOnSqlite('describeSignalFleet', () => describeSignalFleet('SQLite', () => ({ type: 'sqlite' })));
