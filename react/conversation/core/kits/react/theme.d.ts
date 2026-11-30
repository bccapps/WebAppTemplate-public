/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CSSProperties } from 'react';
import type { KitPorts } from './types.js';
/** Only `--vcc-*` custom properties from the app's `theme` port reach a kit root (a theme never sets anything else). */
export declare function themeStyle(ports: KitPorts): CSSProperties | undefined;
