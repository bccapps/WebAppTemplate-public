/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { FileStatus, PickedAttachment } from '../types.js';
export interface StagedFilesProps {
    files: PickedAttachment[];
    disabled: boolean;
    onRemove: (file: PickedAttachment) => void;
    /** The app's state of each file (`files.status`): uploading shows a note, refused shows the app's reason and is not sent. Default: all ready. */
    statusOf?: (file: PickedAttachment) => FileStatus;
}
/**
 * The files staged for the next send: name, type, size, the state the app reports (uploading, refused with its reason) and a button
 * that removes each (named with the file).
 */
export declare function StagedFiles({ files, disabled, onRemove, statusOf }: StagedFilesProps): ReactElement | null;
