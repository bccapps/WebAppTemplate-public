"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.raceConfig = exports.pressEvent = exports.openTicket = exports.openExpectation = exports.freshId = exports.askEvent = exports.answeredTicket = exports.describeTicketStoreConformance = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
// The conformance testkit of `TicketStore` (Jest). Import from `@vx/conversation-nest/testing` in a spec file.
var ticketStoreConformance_1 = require("./ticketStoreConformance");
Object.defineProperty(exports, "describeTicketStoreConformance", { enumerable: true, get: function () { return ticketStoreConformance_1.describeTicketStoreConformance; } });
var ticketFixtures_1 = require("./ticketFixtures");
Object.defineProperty(exports, "answeredTicket", { enumerable: true, get: function () { return ticketFixtures_1.answeredTicket; } });
Object.defineProperty(exports, "askEvent", { enumerable: true, get: function () { return ticketFixtures_1.askEvent; } });
Object.defineProperty(exports, "freshId", { enumerable: true, get: function () { return ticketFixtures_1.freshId; } });
Object.defineProperty(exports, "openExpectation", { enumerable: true, get: function () { return ticketFixtures_1.openExpectation; } });
Object.defineProperty(exports, "openTicket", { enumerable: true, get: function () { return ticketFixtures_1.openTicket; } });
Object.defineProperty(exports, "pressEvent", { enumerable: true, get: function () { return ticketFixtures_1.pressEvent; } });
Object.defineProperty(exports, "raceConfig", { enumerable: true, get: function () { return ticketFixtures_1.raceConfig; } });
