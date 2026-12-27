/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { i18n } from '../../core/i18n/I18n'
import { useThemeTrial } from '../hooks/useThemeTrial'
import type { ThemeDefinition } from '../types'
import { visualThemeService } from '../VisualThemeService'
import './themeGallery.css'

export type ThemeTrialBarProps = {
  labelOf: (theme: ThemeDefinition) => string
  /** Told once the trial is over, with the theme that stays (an app that saves the choice on the account does it here). */
  onEnd?: (kept: boolean, theme: ThemeDefinition) => void
}

/**
 * While a theme is tried (`visualThemeService.tryTheme`): keep it, or go back. Mount it once, outside of what a change of theme remounts, so that it
 * follows the person from page to page. Place it with `--vx-theme-trial-bottom` (a bar at the foot of the app) and `--vx-theme-trial-layer`.
 */
export function ThemeTrialBar({ labelOf, onEnd }: ThemeTrialBarProps) {
  const trial = useThemeTrial()
  if (!trial) return null
  const { theme, previous } = trial
  const end = (keep: boolean) => void visualThemeService.endTrial(keep).then(() => onEnd?.(keep, keep ? theme : previous))
  return (
    <div className="vx-theme-trial" role="region" aria-label={i18n.get('common.theme.trial.label')}>
      <span className="vx-theme-trial-text" role="status">
        {i18n.get('common.theme.trial.on', [labelOf(theme)])}
      </span>
      <button type="button" className="vx-theme-trial-button" onClick={() => end(false)}>
        {i18n.get('common.theme.trial.back', [labelOf(previous)])}
      </button>
      <button type="button" className="vx-theme-trial-button vx-theme-trial-button--keep" onClick={() => end(true)}>
        {i18n.get('common.theme.trial.keep')}
      </button>
    </div>
  )
}
