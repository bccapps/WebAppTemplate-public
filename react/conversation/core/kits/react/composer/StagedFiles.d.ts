/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { PickedAttachment } from '../types.js';
export interface StagedFilesProps {
    files: PickedAttachment[];
    disabled: boolean;
    onRemove: (file: PickedAttachment) => void;
}
/** The files staged for the next send: name, type, size, and a button that removes each (named with the file). */
export declare function StagedFiles({ files, disabled, onRemove }: StagedFilesProps): ReactElement | null;
