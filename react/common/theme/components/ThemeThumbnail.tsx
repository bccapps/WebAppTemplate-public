/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ThemePreview, ThemePreviewShape, ThemeScheme, ThemeSwatch } from '../types'

function Shape({ shape, swatch }: { shape: ThemePreviewShape; swatch: ThemeSwatch }) {
  const { x, y, w, h, tone, radius = 0, opacity } = shape
  const color = swatch[tone]
  if (shape.shape === 'disc' || shape.shape === 'ring') {
    const ring = shape.shape === 'ring'
    return <circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) / 2} fill={ring ? 'none' : color} stroke={ring ? color : undefined} strokeWidth={ring ? 1.2 : undefined} opacity={opacity} />
  }
  return <rect x={x} y={y} width={w} height={h} rx={radius} fill={color} opacity={opacity} />
}

/** The sketch of a theme (`ThemeDefinition.preview`): its colours and how it lays the app out. Decorative: the theme's name is said beside it. */
export function ThemeThumbnail({ preview, scheme }: { preview: ThemePreview; scheme: ThemeScheme }) {
  const swatch = preview[scheme]
  return (
    <svg className="vx-theme-thumbnail" viewBox="0 0 160 100" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">
      <rect width={160} height={100} fill={swatch.page} />
      {preview.layout.map((shape, index) => (
        <Shape key={index} shape={shape} swatch={swatch} />
      ))}
    </svg>
  )
}
