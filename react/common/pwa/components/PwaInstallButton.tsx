/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useState } from 'react'
import { IconButton, Tooltip, type IconButtonProps } from '@mui/material'
import InstallMobileRoundedIcon from '@mui/icons-material/InstallMobileRounded'
import { i18n } from '../../core/i18n/I18n'
import { usePwaInstallPrompt } from '../hooks/usePwaInstallPrompt'
import { IosInstallDialog } from './IosInstallDialog'

export interface PwaInstallButtonProps {
  size?: IconButtonProps['size']
  sx?: IconButtonProps['sx']
  /** Called when the iOS steps are shown (an app may trace it). */
  onIosGuide?: () => void
}

/**
 * Button offering to install the app. Rendered only when the browser fires `beforeinstallprompt` (Chromium: a press opens its
 * own dialog) or on iOS, where a press shows the steps of the Share menu. Hidden once the app is installed. Keep it mounted
 * from the start of the page: the browser fires its event once.
 */
export function PwaInstallButton({ size, sx, onIosGuide }: PwaInstallButtonProps) {
  const { canInstall, isIos, isInstalled, prompt } = usePwaInstallPrompt()
  const [guideOpen, setGuideOpen] = useState(false)
  if (isInstalled || (!canInstall && !isIos)) return null

  const install = () => {
    if (canInstall) {
      void prompt()
      return
    }
    setGuideOpen(true)
    onIosGuide?.()
  }
  const label = i18n.get('common.pwa.install')
  return (
    <>
      <Tooltip title={label}>
        <IconButton size={size} color="inherit" onClick={install} aria-label={label} sx={sx}>
          <InstallMobileRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <IosInstallDialog open={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  )
}
