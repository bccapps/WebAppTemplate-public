/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { SurfaceProfile } from "./SurfaceProfile";
/**
 * The surface to project for: one of the shipped profiles by id, or a profile the host defines.
 */
export type ProfileRef = {
    "type": "shipped";
    id: string;
} | {
    "type": "inline";
    profile: SurfaceProfile;
};
