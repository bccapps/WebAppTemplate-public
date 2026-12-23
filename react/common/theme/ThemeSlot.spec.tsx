/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it, vi } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SlotBoundary, ThemeSlot, type ThemeSlotProps } from './ThemeSlot'
import type { ThemeDefinition, ThemeSlotName, ThemeSlots } from './types'
import { VisualThemeContext } from './useVisualThemeContext'

// The map of slots belongs to the apps (declaration merging): the shared module knows none, so the names are cast here.
const NAME = 'spec.region' as ThemeSlotName
type SpecProps = { label: string }
const Slot = ThemeSlot as unknown as ComponentType<Omit<ThemeSlotProps<ThemeSlotName>, 'standard' | 'slotProps'> & { standard: ComponentType<SpecProps>; slotProps: SpecProps }>

const Standard = ({ label }: SpecProps) => <p>standard {label}</p>
const Own = ({ label }: SpecProps) => <p>own {label}</p>

const region = createElement(Slot, { name: NAME, standard: Standard, slotProps: { label: 'A' } })

function under(slots: Record<string, ComponentType<SpecProps>> | undefined): string {
  const theme: ThemeDefinition = { id: 'spec', name: 'spec', shell: 'standard', interaction: 'standard', slots: slots as unknown as ThemeSlots | undefined }
  return renderToStaticMarkup(
    <VisualThemeContext.Provider value={{ activeTheme: theme, availableThemes: [theme], setTheme: () => undefined, isEnabled: true }}>{region}</VisualThemeContext.Provider>,
  )
}

describe('ThemeSlot', () => {
  it('renders the standard version, without any wrapper, for a theme that has no slot or not this one', () => {
    expect(under(undefined)).toBe('<p>standard A</p>')
    expect(under({ 'spec.other': Own })).toBe('<p>standard A</p>')
  })

  it('renders the standard version outside a VisualThemeProvider', () => {
    expect(renderToStaticMarkup(region)).toBe('<p>standard A</p>')
  })

  it('renders the version of the theme with the same props', () => {
    expect(under({ [NAME as string]: Own })).toContain('<p>own A</p>')
  })
})

// The boundary is exercised by hand: static rendering has no error boundary, and the app ships no DOM for its specs.
describe('SlotBoundary', () => {
  it('shows the standard version, and reports it, once the version of the theme has thrown', () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const onFailed = vi.fn()
    const boundary = new SlotBoundary({ slot: 'spec.region', standard: 'standard', onFailed, children: 'own' })
    expect(boundary.render()).toBe('own')
    boundary.state = SlotBoundary.getDerivedStateFromError()
    boundary.componentDidCatch(new Error('boom'))
    expect(boundary.render()).toBe('standard')
    expect(onFailed).toHaveBeenCalledTimes(1)
    silent.mockRestore()
  })
})
