/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThemeDefinition } from './types'

type Tag = { content: string }

// The themes are the ones each case registers, not those of the app the module is linked in.
vi.mock('./discoverThemes', () => ({ discoverThemes: () => undefined }))

/** The few things of the page the service touches: the app ships no DOM for its specs. */
function fakePage(saved: string | null, tag: Tag) {
  const attributes = new Map<string, string>()
  const storage = new Map<string, string>(saved === null ? [] : [['vx_visual_theme', saved]])
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) })
  vi.stubGlobal('document', {
    documentElement: { getAttribute: (name: string) => attributes.get(name) ?? null, setAttribute: (name: string, value: string) => void attributes.set(name, value) },
    querySelectorAll: () => [tag],
  })
  return { worn: () => attributes.get('data-theme'), kept: () => storage.get('vx_visual_theme') ?? null }
}

const make = (id: string, extra: Partial<ThemeDefinition> = {}): ThemeDefinition => ({ id, name: id, shell: 'standard', interaction: 'standard', ...extra })

/** A load that ends when the spec says so. */
function files() {
  let done: () => void = () => undefined
  let fail: (error: Error) => void = () => undefined
  const load = vi.fn(() => new Promise<void>((resolve, reject) => ((done = resolve), (fail = reject))))
  return { load, arrive: () => done(), break: () => fail(new Error('offline')) }
}

let tag: Tag

async function start(saved: string | null, themes: ThemeDefinition[]) {
  vi.resetModules()
  const { themeRegistry } = await import('./themes')
  // Before the service: its module puts a theme on as soon as it is evaluated.
  themeRegistry.register(make('home', { appDefault: true }))
  themes.forEach((theme) => themeRegistry.register(theme))
  const { VisualThemeService } = await import('./VisualThemeService')
  tag = { content: '#page' }
  const page = fakePage(saved, tag)
  const service = new VisualThemeService()
  service.bootstrap()
  return { service, page }
}

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('a theme that loads its own files', () => {
  it('is worn once they are there, never before', async () => {
    const slow = files()
    const { service, page } = await start(null, [make('slow', { load: slow.load })])
    const change = service.setTheme('slow')
    expect(page.worn()).toBe('home')
    slow.arrive()
    await change
    expect([page.worn(), page.kept(), service.getActive().id]).toEqual(['slow', 'slow', 'slow'])
  })

  it('is loaded once, and gives way to a choice made since', async () => {
    const slow = files()
    const { service, page } = await start(null, [make('slow', { load: slow.load }), make('quick')])
    const first = service.setTheme('slow')
    await service.setTheme('quick')
    slow.arrive()
    await first
    expect(page.worn()).toBe('quick')
    await service.setTheme('slow')
    expect(slow.load).toHaveBeenCalledTimes(1)
    expect(page.worn()).toBe('slow')
  })

  it('changes nothing when they cannot be loaded, and is asked for again the next time', async () => {
    const slow = files()
    const { service, page } = await start(null, [make('slow', { load: slow.load })])
    const change = service.setTheme('slow')
    slow.break()
    await expect(change).rejects.toThrow('offline')
    expect([page.worn(), page.kept()]).toEqual(['home', null])
    const again = service.setTheme('slow')
    slow.arrive()
    await again
    expect(page.worn()).toBe('slow')
  })

  it('holds the first render, and leaves its place to the default theme when it fails there', async () => {
    const slow = files()
    const { service, page } = await start('slow', [make('slow', { load: slow.load })])
    expect(page.worn()).toBe('slow')
    slow.break()
    await service.whenReady()
    expect([page.worn(), service.getActive().id]).toEqual(['home', 'home'])
    // The choice stays: the next visit may have the network.
    expect(page.kept()).toBe('slow')
  })
})

describe('a theme on trial', () => {
  it('is worn without being kept, and the first theme comes back whatever was tried since', async () => {
    const { service, page } = await start(null, [make('a'), make('b')])
    await service.tryTheme('a')
    await service.tryTheme('b')
    expect([page.worn(), page.kept(), service.getTrial()?.previous.id]).toEqual(['b', null, 'home'])
    await service.endTrial(false)
    expect([page.worn(), service.getTrial()]).toEqual(['home', null])
  })

  it('is kept when the person says so', async () => {
    const { service, page } = await start(null, [make('a')])
    const told = vi.fn()
    service.subscribeTrial(told)
    await service.tryTheme('a')
    await service.endTrial(true)
    expect([page.worn(), page.kept(), service.getTrial()]).toEqual(['a', 'a', null])
    expect(told).toHaveBeenCalledTimes(2)
  })

  it('ends when the kept theme is tried', async () => {
    const { service, page } = await start(null, [make('a')])
    await service.tryTheme('a')
    await service.tryTheme('home')
    expect([page.worn(), service.getTrial()]).toEqual(['home', null])
  })
})

describe('the bar of the browser', () => {
  it('takes the colour of the theme, and the one of the page back for a theme that names none', async () => {
    const { service } = await start(null, [make('a', { chromeColor: { dark: '#111', light: '#eee' } })])
    await service.setTheme('a')
    expect(tag.content).toBe('#111')
    await service.setTheme('home')
    expect(tag.content).toBe('#page')
  })
})
