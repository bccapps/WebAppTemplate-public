/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const prompt = vi.fn()
let state = { canInstall: false, isIos: false, isInstalled: false, prompt }
let press: (() => void) | undefined
vi.mock('../hooks/usePwaInstallPrompt', () => ({ usePwaInstallPrompt: () => state }))
vi.mock('../../core/i18n/I18n', () => ({ i18n: { get: (key: string) => key } }))
vi.mock('@mui/material', async (original) => ({
  ...(await original<typeof import('@mui/material')>()),
  // In place instead of a portal, which a static render drops.
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div role="dialog">{children}</div> : null),
  IconButton: ({ onClick, children, 'aria-label': label }: { onClick?: () => void; children: ReactNode; 'aria-label'?: string }) => {
    press = onClick
    return <button aria-label={label}>{children}</button>
  },
}))

const { PwaInstallButton } = await import('./PwaInstallButton')
const { IosInstallDialog } = await import('./IosInstallDialog')
const fr = (await import('../../locales/locales.fr.json')).default as Record<string, string>
const en = (await import('../../locales/locales.en.json')).default as Record<string, string>

beforeEach(() => {
  prompt.mockClear()
  press = undefined
  state = { canInstall: false, isIos: false, isInstalled: false, prompt }
})

describe('PwaInstallButton', () => {
  it('is hidden when nothing can be installed, or once it is', () => {
    expect(renderToStaticMarkup(<PwaInstallButton />)).toBe('')
    state = { ...state, isIos: true, isInstalled: true }
    expect(renderToStaticMarkup(<PwaInstallButton />)).toBe('')
  })

  it("opens the browser's own dialog where there is one", () => {
    state = { ...state, canInstall: true }
    const onIosGuide = vi.fn()
    renderToStaticMarkup(<PwaInstallButton onIosGuide={onIosGuide} />)
    press?.()
    expect(prompt).toHaveBeenCalledOnce()
    expect(onIosGuide).not.toHaveBeenCalled()
  })

  it('shows the steps on iOS, where a page cannot start the installation', () => {
    state = { ...state, isIos: true }
    const onIosGuide = vi.fn()
    expect(renderToStaticMarkup(<PwaInstallButton onIosGuide={onIosGuide} />)).toContain('aria-label="common.pwa.install"')
    press?.()
    expect(onIosGuide).toHaveBeenCalledOnce()
    expect(prompt).not.toHaveBeenCalled()
  })
})

describe('IosInstallDialog', () => {
  it('gives the steps in order, each with its text in both languages', () => {
    const html = renderToStaticMarkup(<IosInstallDialog open onClose={() => undefined} />)
    expect(html).toMatch(/step\.share.*step\.add.*step\.confirm/)
    for (const key of html.match(/common\.pwa\.[A-Za-z.]+/g) ?? []) {
      expect(fr[key], key).toBeTruthy()
      expect(en[key], key).toBeTruthy()
    }
  })
})
