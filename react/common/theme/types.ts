/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import type { ComponentType } from 'react'
import type { Theme } from '@mui/material/styles'

/** Which shell component wraps the app layout. */
export type ShellType = 'standard' | 'terminal' | 'amstrad'

/** How navigation and actions are triggered. */
export type InteractionMode = 'standard' | 'cli' | 'basic'

/** Semantic image keys — themes override only what they need. */
export type ThemeImageKey = 'logoMain' | 'logoSmall' | 'heroBackground' | 'favicon'

/** A command entry used by CLI / Amstrad themes. */
export type ThemeCommand = {
  /** Navigate to this React Router route. */
  route?: string
  /** Dispatch this named action (resolved by ThemeShell). */
  action?: string
  /** Short description shown in autocomplete / help. */
  description?: string
}

/**
 * The regions of the app a theme may lay out its own way, with the props each one receives. Empty here: an app (or a module) declares its regions by
 * declaration merging, then renders them through `ThemeSlot`:
 *
 * ```ts
 * declare module '@/modules_shared/common/theme/types' {
 *   interface ThemeSlotMap { 'myapp.frame': { children: ReactNode } }
 * }
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by declaration merging
export interface ThemeSlotMap {}

export type ThemeSlotName = keyof ThemeSlotMap

/** A theme's own version of some regions; a region that is not listed keeps the app's standard one. Prefer `React.lazy` components: a theme that is not chosen then costs nothing. */
export type ThemeSlots = { [K in ThemeSlotName]?: ComponentType<ThemeSlotMap[K]> }

export type ThemeFontDefinition = {
  family: string
  /** Optional Google Fonts or self-hosted URL to inject as <link>. */
  url?: string
}

export type ThemeScheme = 'dark' | 'light'

/** The colours a thumbnail of the theme is painted with (plain CSS colours: the thumbnail shows themes that are not loaded). */
export type ThemeSwatch = {
  /** The navigation, whatever surrounds the page. */
  chrome: string
  /** The page. */
  page: string
  /** What is laid on the page: a card, a panel. */
  surface: string
  text: string
  accent: string
  /** A second colour, for the one mark that makes the theme recognisable. */
  mark: string
}

/**
 * One block of the thumbnail, in a 160 x 100 box: `tone` is the colour of the swatch it takes. Left out of a definition, `shape` is a rectangle.
 * A `line` is a hairline of `h` (or `w`) units; a `disc` fills the largest circle of its box, a `ring` draws its outline.
 */
export type ThemePreviewShape = {
  x: number
  y: number
  w: number
  h: number
  tone: keyof ThemeSwatch
  shape?: 'rect' | 'disc' | 'ring'
  radius?: number
  opacity?: number
}

/** What the theme picker shows of a theme before it is loaded: its colours and a sketch of how it lays the app out (`ThemeGallery`). */
export type ThemePreview = Record<ThemeScheme, ThemeSwatch> & { layout: readonly ThemePreviewShape[] }

/**
 * A theme definition registered in the ThemeRegistry.
 * - `id` must be unique (kebab-case).
 * - `shell` and `interaction` control the paradigm of the theme.
 * - `commands` is only used by cli / basic interaction themes.
 * - `images` are merged over defaultImages — only declared keys are overridden.
 * - The theme CSS lives alongside the definition and must be imported in the
 *   definition's `index.ts` as a side-effect import so Vite bundles it.
 */
export type ThemeDefinition = {
  id: string
  /** Display name — either a plain string or an i18n key. */
  name: string
  /** Optional short description — i18n key or plain string. */
  description?: string
  shell: ShellType
  interaction: InteractionMode
  /** Fonts to load when this theme is active (injected as <link> tags). */
  fonts?: ThemeFontDefinition[]
  /** Image overrides keyed by ThemeImageKey. */
  images?: Partial<Record<ThemeImageKey, string>>
  /** Command vocabulary (cli / basic themes only). */
  commands?: Record<string, ThemeCommand>
  /** Regions this theme lays out its own way (`ThemeSlot`); every other region keeps the standard version. */
  slots?: ThemeSlots
  /**
   * Everything the theme needs on screen before it is shown (its sheets, the first component of its frame), as dynamic imports: a theme that is
   * not chosen then costs only its definition. The theme is applied once it resolves; if it rejects, the theme in use stays. Without it, the
   * sheets are imported by the definition itself and the theme applies at once.
   */
  load?: () => Promise<unknown>
  /** The theme's MUI layer, on top of the palette the app read from the tokens. The app calls it where it builds its MUI theme. */
  mui?: (base: Theme) => Theme
  /** Colour of the browser's own bar (`<meta name="theme-color">`) while the theme is on, by light / dark. */
  chromeColor?: Record<ThemeScheme, string>
  /** Its thumbnail in the theme picker (`ThemeGallery`). */
  preview?: ThemePreview
  /** Whether this theme can be deleted by users. Built-in themes are protected. */
  builtIn?: boolean
  /**
   * The app's own theme: used when nothing is saved or the saved id is unknown, and the only one offered in the
   * selector together with the other private themes (the shared `default` is then hidden). At most one per app.
   */
  appDefault?: boolean
}
