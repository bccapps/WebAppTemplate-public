/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useSyncExternalStore } from 'react'
import { visualThemeService, type ThemeTrial } from '../VisualThemeService'

const subscribe = (onChange: () => void): (() => void) => visualThemeService.subscribeTrial(onChange)
const getTrial = (): ThemeTrial | null => visualThemeService.getTrial()

/**
 * The theme being tried, `null` when the page wears the one that is kept. Start with `visualThemeService.tryTheme(id)`, end with
 * `visualThemeService.endTrial(keep)`; `ThemeTrialBar` is the ready-made control.
 */
export function useThemeTrial(): ThemeTrial | null {
  return useSyncExternalStore(subscribe, getTrial, getTrial)
}
