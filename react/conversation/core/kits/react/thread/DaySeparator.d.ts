/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { Translate } from '../i18n.js';
/** « Today », « Yesterday », else the full date in the person's language and time zone. */
export declare function dayLabel(day: string, at: number, now: number, lang: string, timeZone: string | undefined, t: Translate): string;
export interface DaySeparatorProps {
    day: string;
    at: number;
    now: number;
    timeZone?: string | undefined;
}
/** The line that opens a day of the thread. */
export declare function DaySeparator({ day, at, now, timeZone }: DaySeparatorProps): ReactElement;
