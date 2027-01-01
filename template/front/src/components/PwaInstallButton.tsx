/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { PwaInstallButton as SharedPwaInstallButton } from '@/modules_shared/common/pwa/components/PwaInstallButton';

/** The shared install button (`common/pwa`), dressed for this header. */
export function PwaInstallButton() {
  return <SharedPwaInstallButton sx={{ background: 'var(--header-pill, rgba(255,255,255,0.12))', borderRadius: '14px' }} />;
}
