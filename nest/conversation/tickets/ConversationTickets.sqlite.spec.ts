/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describeTicketRoutes, describeTicketRoutesOff } from '../testing/ticketRoutes.testkit';
import { describeOnSqlite } from '../testing/sqliteDriver';

describeOnSqlite('describeTicketRoutes', () => describeTicketRoutes('SQLite', () => ({ type: 'sqlite' })));
describeOnSqlite('describeTicketRoutesOff', () => describeTicketRoutesOff('SQLite', () => ({ type: 'sqlite' })));
