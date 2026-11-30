/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A scalar value: the parameter of a translation key, a field of a notice's data or of a log record.
 *
 * Untagged on the wire (a plain JSON boolean, number or string). Numbers keep their exact JSON form (an integer
 * stays an integer).
 */
export type Scalar = boolean | number | string;
