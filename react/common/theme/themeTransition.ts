/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/** The part of the View Transitions API used here (absent from older browsers and from the test DOM). */
type ViewTransitionLike = { updateCallbackDone: Promise<void>; ready: Promise<void>; finished: Promise<void> }
type TransitionDocument = { startViewTransition?: (update: () => Promise<void>) => ViewTransitionLike }

/** Time the new theme gets to draw its first components before the old picture is let go (ms). Rendering is paused meanwhile: a frame callback would never fire. */
const SETTLE_MS = 60

function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Whether a change of theme cross-fades: the browser knows how, the page is visible, and the person did not ask for less motion. */
export function canCrossFade(): boolean {
  if (typeof document === 'undefined' || typeof (document as unknown as TransitionDocument).startViewTransition !== 'function') return false
  return document.visibilityState !== 'hidden' && !reducedMotion()
}

/**
 * Cross-fades from the page as it is to the page `update` leaves (it must change the page before it returns). Call it only when `canCrossFade()`.
 * Resolves when the page has changed, not when the fade ends.
 */
export async function crossFade(update: () => void): Promise<void> {
  const transition = (document as unknown as Required<TransitionDocument>).startViewTransition(async () => {
    update()
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  })
  // A skipped fade (another change came first) is not an error: the page did change.
  transition.ready.catch(() => undefined)
  transition.finished.catch(() => undefined)
  await transition.updateCallbackDone
}
