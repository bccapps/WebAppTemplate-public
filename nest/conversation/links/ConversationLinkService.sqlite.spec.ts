/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describeLinks } from '../testing/links.testkit';
import { describeOnSqlite } from '../testing/sqliteDriver';

describeOnSqlite('describeLinks', () => describeLinks('SQLite', () => ({ type: 'sqlite' })));
