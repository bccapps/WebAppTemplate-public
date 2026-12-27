/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useEffect, useRef } from 'react'
import { i18n } from '../../core/i18n/I18n'
import { useThemeTrial } from '../hooks/useThemeTrial'
import type { ThemeDefinition, ThemeScheme } from '../types'
import { ThemeThumbnail } from './ThemeThumbnail'
import './themeGallery.css'

export type ThemeGalleryProps = {
  themes: readonly ThemeDefinition[]
  activeId: string
  scheme: ThemeScheme
  /** The theme whose files are being fetched: its tile says so and the others wait. */
  loadingId?: string | null
  onChoose: (id: string) => void
  labelOf: (theme: ThemeDefinition) => string
  descriptionOf?: (theme: ThemeDefinition) => string | undefined
  ariaLabel: string
}

/**
 * The theme picker: one tile per theme, with a sketch of its layout in its own colours (`ThemeDefinition.preview`). Pair it with
 * `visualThemeService.tryTheme` and `ThemeTrialBar` to let the person walk around in a theme before keeping it.
 */
export function ThemeGallery({ themes, activeId, scheme, loadingId = null, onChoose, labelOf, descriptionOf, ariaLabel }: ThemeGalleryProps) {
  const trial = useThemeTrial()
  const activeRef = useRef<HTMLButtonElement | null>(null)

  // A theme that lays the app out its own way remounts the page: the tile that was pressed is gone, and the keyboard with it. The new page gives
  // it back, in view, to the theme just put on.
  useEffect(() => {
    if (trial && document.activeElement === document.body) activeRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- at mount only: later, the focus is the person's
  }, [])

  return (
    <div className="vx-theme-gallery" role="group" aria-label={ariaLabel}>
      {themes.map((theme) => {
        const active = theme.id === activeId
        const description = descriptionOf?.(theme)
        return (
          <button
            key={theme.id}
            ref={active ? activeRef : undefined}
            type="button"
            className="vx-theme-tile"
            data-theme-id={theme.id}
            data-loading={theme.id === loadingId || undefined}
            aria-pressed={active}
            aria-busy={theme.id === loadingId || undefined}
            disabled={loadingId !== null && theme.id !== loadingId}
            onClick={() => onChoose(theme.id)}
          >
            <span className="vx-theme-tile-picture">
              {theme.preview && <ThemeThumbnail preview={theme.preview} scheme={scheme} />}
              {trial?.theme.id === theme.id && <span className="vx-theme-tile-tag">{i18n.get('common.theme.trial.tag')}</span>}
            </span>
            <span className="vx-theme-tile-name">{labelOf(theme)}</span>
            {description && <span className="vx-theme-tile-text">{description}</span>}
          </button>
        )
      })}
    </div>
  )
}
