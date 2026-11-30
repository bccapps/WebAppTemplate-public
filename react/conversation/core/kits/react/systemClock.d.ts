/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ClockPort } from './types.js';
/**
 * The `clock` port on the system clock, for an app whose core events are stamped with epoch milliseconds. This file is the
 * only place of the kit that reads the system time; a component only ever reads the port (a fake one in the tests).
 */
export declare const systemClock: ClockPort;
