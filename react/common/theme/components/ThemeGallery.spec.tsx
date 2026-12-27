/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ThemeDefinition, ThemePreview } from '../types'
import type { ThemeTrial } from '../VisualThemeService'

let trial: ThemeTrial | null = null
vi.mock('../../core/i18n/I18n', () => ({ i18n: { get: (key: string, params: string[] = []) => [key, ...params].join(' ') } }))
vi.mock('../hooks/useThemeTrial', () => ({ useThemeTrial: () => trial }))
vi.mock('../VisualThemeService', () => ({ visualThemeService: { endTrial: () => Promise.resolve() } }))

const { ThemeGallery } = await import('./ThemeGallery')
const { ThemeTrialBar } = await import('./ThemeTrialBar')

const swatch = { chrome: '#101010', page: '#202020', surface: '#303030', text: '#404040', accent: '#505050', mark: '#606060' }
const preview: ThemePreview = { dark: swatch, light: { ...swatch, page: '#fafafa' }, layout: [{ x: 0, y: 0, w: 40, h: 100, tone: 'chrome' }, { x: 60, y: 20, w: 20, h: 20, tone: 'mark', shape: 'disc' }] }
const themes: ThemeDefinition[] = [
  { id: 'a', name: 'A', shell: 'standard', interaction: 'standard', preview },
  { id: 'b', name: 'B', shell: 'standard', interaction: 'standard' },
]
const labelOf = (theme: ThemeDefinition) => `Theme ${theme.name}`
const gallery = (more: Partial<Parameters<typeof ThemeGallery>[0]> = {}) =>
  renderToStaticMarkup(<ThemeGallery themes={themes} activeId="a" scheme="dark" onChoose={() => undefined} labelOf={labelOf} ariaLabel="Looks" {...more} />)
/** The tile of a theme. */
const tile = (html: string, id: string) => html.split('<button').find((part) => part.includes(`data-theme-id="${id}"`)) ?? ''

beforeEach(() => {
  trial = null
})

describe('ThemeGallery', () => {
  it('names the group and each theme, and says which one is worn', () => {
    const html = gallery({ descriptionOf: (theme) => (theme.id === 'a' ? 'The first one.' : undefined) })
    expect(html).toContain('role="group" aria-label="Looks"')
    expect(tile(html, 'a')).toContain('aria-pressed="true"')
    expect(tile(html, 'a')).toMatch(/Theme A.*The first one\./)
    expect(tile(html, 'b')).toContain('aria-pressed="false"')
  })

  it('paints the thumbnail in light or dark; a theme without one still has its tile', () => {
    expect(tile(gallery(), 'a')).toContain('#202020')
    expect(tile(gallery({ scheme: 'light' }), 'a')).toContain('#fafafa')
    expect(tile(gallery(), 'b')).not.toContain('<svg')
  })

  it('makes the others wait while the files of one are fetched', () => {
    const html = gallery({ loadingId: 'b' })
    expect(tile(html, 'b')).toContain('aria-busy="true"')
    expect(tile(html, 'b')).not.toContain('disabled')
    expect(tile(html, 'a')).toContain('disabled')
  })

  it('marks the theme on trial', () => {
    trial = { theme: themes[1], previous: themes[0] }
    expect(tile(gallery({ activeId: 'b' }), 'b')).toContain('common.theme.trial.tag')
    expect(tile(gallery({ activeId: 'b' }), 'a')).not.toContain('common.theme.trial.tag')
  })
})

describe('ThemeTrialBar', () => {
  it('is there only during a trial, and names both themes', () => {
    expect(renderToStaticMarkup(<ThemeTrialBar labelOf={labelOf} />)).toBe('')
    trial = { theme: themes[1], previous: themes[0] }
    const html = renderToStaticMarkup(<ThemeTrialBar labelOf={labelOf} />)
    expect(html).toContain('common.theme.trial.on Theme B')
    expect(html).toContain('common.theme.trial.back Theme A')
    expect(html).toContain('common.theme.trial.keep')
  })
})
