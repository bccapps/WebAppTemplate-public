/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ThemeDefinition, ThemeScheme } from './types'
import { themeRegistry } from './themes'
import { discoverThemes } from './discoverThemes'
import { canCrossFade, crossFade } from './themeTransition'
import { commandRegistry } from './commands/CommandRegistry'
import { configurationService } from '../services/ConfigurationService'

const STORAGE_KEY = 'vx_visual_theme'

type ChangeListener = (theme: ThemeDefinition) => void

/** The theme being tried, and the one that comes back if it is not kept. */
export type ThemeTrial = { theme: ThemeDefinition; previous: ThemeDefinition }

export class VisualThemeService {
  private listeners: Set<ChangeListener> = new Set()
  private trialListeners: Set<() => void> = new Set()
  private active: ThemeDefinition | null = null
  private trial: ThemeTrial | null = null
  private injectedFonts: Set<string> = new Set()
  /** `ThemeDefinition.load` in progress or done, by theme id; forgotten when it fails, so that a new choice asks again. */
  private loads: Map<string, Promise<void>> = new Map()
  private loaded: Set<string> = new Set()
  /** The last theme asked for: one asked before it and slower to load is dropped when it arrives. */
  private wanted = ''
  private ready: Promise<void> = Promise.resolve()
  /** What `index.html` says of the browser's bar, tag by tag, for the themes that name no colour. */
  private pageChromeColors: Map<HTMLMetaElement, string> = new Map()

  /**
   * Call once at app boot (after configurationService is ready): applies the theme `bootstrap` resolved from localStorage.
   */
  init(): void {
    this.applyTheme(this.active ?? this.resolveInitial())
  }

  /**
   * Sets `data-theme` as soon as the module is evaluated (before any render and before the configuration is
   * loaded), so the theme tokens exist for pages rendered outside VisualThemeProvider (e.g. the landing page).
   * A theme that loads its own files starts here: the app waits for `whenReady()` before its first render.
   */
  bootstrap(): void {
    const theme = this.resolveInitial()
    this.active = theme
    this.wanted = theme.id
    if (typeof document === 'undefined') return
    document.documentElement.setAttribute('data-theme', theme.id)
    this.watchScheme()
    if (theme.load) this.ready = this.loadTheme(theme).catch((error: unknown) => this.giveUp(theme, error))
  }

  /**
   * Resolved when the theme of the first render has its files (at once when it needs none). Never rejects: a theme that cannot load gives way to
   * the default one.
   */
  whenReady(): Promise<void> {
    return this.ready
  }

  private async giveUp(theme: ThemeDefinition, error: unknown): Promise<void> {
    console.error(`[theme] « ${theme.id} » could not be loaded, the default theme is used`, error)
    const fallback = themeRegistry.getDefault()
    if (fallback.id !== theme.id) await this.loadTheme(fallback).catch(() => undefined)
    if (this.wanted !== theme.id) return
    this.wanted = fallback.id
    this.applyTheme(fallback)
  }

  private resolveInitial(): ThemeDefinition {
    const saved = this.readSaved()
    const selectable = themeRegistry.getSelectable().find((theme: ThemeDefinition) => theme.id === saved)
    return selectable ?? themeRegistry.getDefault()
  }

  /** Whether the theming system is enabled (config flag). */
  isEnabled(): boolean {
    const val = configurationService.get('common_themes_enabled')
    // Default is true — only disabled when explicitly set to false
    return val !== false && val !== 'false'
  }

  getActive(): ThemeDefinition {
    return this.active ?? themeRegistry.getDefault()
  }

  /**
   * Applies a theme and keeps it. Resolves once the page wears it; when its files cannot be loaded, rejects and changes nothing.
   * A theme without files to load, in a browser without cross-fade, is applied before this returns.
   */
  setTheme(id: string): Promise<void> {
    const theme = themeRegistry.get(id) ?? themeRegistry.getDefault()
    return this.change(theme, () => {
      this.setTrial(null)
      this.save(theme.id)
    })
  }

  /**
   * Puts a theme on without keeping it: a reload, or `endTrial(false)`, brings the previous one back. Trying the kept theme ends the trial.
   * Same promise as `setTheme`.
   */
  tryTheme(id: string): Promise<void> {
    const theme = themeRegistry.get(id) ?? themeRegistry.getDefault()
    const previous = this.trial?.previous ?? this.getActive()
    return this.change(theme, () => this.setTrial(theme.id === previous.id ? null : { theme, previous }))
  }

  /** The trial in progress; `null` when the page wears the theme that is kept. */
  getTrial(): ThemeTrial | null {
    return this.trial
  }

  /** Keeps the theme being tried, or goes back to the previous one. */
  endTrial(keep: boolean): Promise<void> {
    if (!this.trial) return Promise.resolve()
    return this.setTheme((keep ? this.trial.theme : this.trial.previous).id)
  }

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Told when a trial starts, moves to another theme or ends. */
  subscribeTrial(listener: () => void): () => void {
    this.trialListeners.add(listener)
    return () => this.trialListeners.delete(listener)
  }

  private setTrial(trial: ThemeTrial | null): void {
    if (this.trial === trial) return
    this.trial = trial
    this.trialListeners.forEach((fn) => fn())
  }

  private change(theme: ThemeDefinition, onApplied: () => void): Promise<void> {
    this.wanted = theme.id
    const apply = () => {
      if (this.wanted !== theme.id) return
      onApplied()
      if (theme.id !== this.active?.id) this.applyTheme(theme)
    }
    const show = (): Promise<void> => {
      if (theme.id !== this.active?.id && canCrossFade()) return crossFade(apply)
      apply()
      return Promise.resolve()
    }
    return !theme.load || this.loaded.has(theme.id) ? show() : this.loadTheme(theme).then(show)
  }

  private loadTheme(theme: ThemeDefinition): Promise<void> {
    if (!theme.load) return Promise.resolve()
    const known = this.loads.get(theme.id)
    if (known) return known
    const load = theme.load().then(
      () => void this.loaded.add(theme.id),
      (error: unknown) => {
        this.loads.delete(theme.id)
        throw error
      },
    )
    this.loads.set(theme.id, load)
    return load
  }

  private applyTheme(theme: ThemeDefinition): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme.id)
    }

    this.loadFonts(theme)
    this.syncCommands(theme)

    this.active = theme
    this.syncChromeColor()

    this.listeners.forEach((fn) => fn(theme))
  }

  /**
   * The browser's own bar follows the theme and light / dark (`data-color-scheme`, set by `ThemeModeProvider`). A page may have one tag per scheme of
   * the system (`media`): the app's own choice of light or dark goes in all of them.
   */
  private syncChromeColor(): void {
    if (typeof document === 'undefined') return
    const scheme: ThemeScheme = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark'
    const color = this.getActive().chromeColor?.[scheme]
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((tag) => {
      const own = this.pageChromeColors.get(tag) ?? tag.content
      this.pageChromeColors.set(tag, own)
      tag.content = color ?? own
    })
  }

  private watchScheme(): void {
    this.syncChromeColor()
    if (typeof MutationObserver === 'undefined') return
    new MutationObserver(() => this.syncChromeColor()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme'] })
  }

  private loadFonts(theme: ThemeDefinition): void {
    if (!theme.fonts || typeof document === 'undefined') return
    theme.fonts.forEach(({ url }) => {
      if (!url || this.injectedFonts.has(url)) return
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = url
      document.head.appendChild(link)
      this.injectedFonts.add(url)
    })
  }

  private syncCommands(theme: ThemeDefinition): void {
    commandRegistry.clearThemeCommands()
    if (theme.commands) {
      commandRegistry.registerThemeCommands(theme.commands)
    }
  }

  private save(id: string): void {
    try { localStorage.setItem(STORAGE_KEY, id) } catch { /* ignore */ }
  }

  private readSaved(): string {
    try { return localStorage.getItem(STORAGE_KEY) ?? '' } catch { return '' }
  }
}

export const visualThemeService = new VisualThemeService()

discoverThemes()
visualThemeService.bootstrap()
