/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Component, Suspense, createElement, useContext, useEffect, type ComponentType, type ReactNode } from 'react'
import type { ThemeSlotMap, ThemeSlotName } from './types'
import { VisualThemeContext } from './useVisualThemeContext'

/** `theme`: the theme's own version is on screen; `failed`: it threw (or its chunk did not load) and the standard one took over. */
export type ThemeSlotOutcome = 'theme' | 'failed'

export type ThemeSlotProps<K extends ThemeSlotName> = {
  name: K
  /** The app's own version: what every theme without this slot shows. */
  standard: ComponentType<ThemeSlotMap[K]>
  slotProps: ThemeSlotMap[K]
  /** While the theme's version loads (a lazy component). Default: nothing. */
  loading?: ReactNode
  /** Told once per mount, only when the theme has its own version of the region. */
  onOutcome?: (outcome: ThemeSlotOutcome) => void
}

function Shown({ onShown, children }: { onShown?: () => void; children: ReactNode }) {
  // Once per mount: an effect of a suspended tree only runs when the theme's version is really on screen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onShown?.(), [])
  return <>{children}</>
}

export type SlotBoundaryProps = { slot: string; standard: ReactNode; onFailed?: () => void; children: ReactNode }

/** A theme never breaks the app: when its version of a region throws, the standard one is shown instead. Exported for its spec only. */
export class SlotBoundary extends Component<SlotBoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(`[theme] the theme's version of « ${this.props.slot} » failed, the standard one is shown`, error)
    this.props.onFailed?.()
  }

  render() {
    return this.state.failed ? this.props.standard : this.props.children
  }
}

/**
 * ThemeSlot — a region of the app that a theme may lay out its own way (`ThemeDefinition.slots`).
 *
 * A theme without this slot (or no `VisualThemeProvider` at all: tests, pages outside the app) gets the `standard` component, rendered
 * exactly as if `ThemeSlot` were not there: no wrapper element. Both versions receive the same props, so the data, the rules and the
 * handlers stay in one place, above the slot.
 *
 * ```tsx
 * <ThemeSlot name="myapp.frame" standard={StandardFrame} slotProps={{ children }} />
 * ```
 */
export function ThemeSlot<K extends ThemeSlotName>({ name, standard, slotProps, loading = null, onOutcome }: ThemeSlotProps<K>) {
  const theme = useContext(VisualThemeContext)?.activeTheme
  const own = theme?.slots?.[name] as ComponentType<ThemeSlotMap[K]> | undefined
  // `createElement`: the props type of a slot is only known by its key, which JSX cannot spread.
  const standardNode = createElement(standard as ComponentType<object>, slotProps as object)
  if (!own) return standardNode
  return (
    <SlotBoundary key={theme?.id} slot={String(name)} standard={standardNode} onFailed={() => onOutcome?.('failed')}>
      <Suspense fallback={loading}>
        <Shown onShown={() => onOutcome?.('theme')}>{createElement(own as ComponentType<object>, slotProps as object)}</Shown>
      </Suspense>
    </SlotBoundary>
  )
}
