/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import { i18n } from '../../core/i18n/I18n'

/** The gestures of the iOS installation, in order. */
const STEPS = ['common.pwa.ios.step.share', 'common.pwa.ios.step.add', 'common.pwa.ios.step.confirm']

export interface IosInstallDialogProps {
  open: boolean
  onClose: () => void
}

/** How to add the app to the home screen of an iPhone or iPad: iOS gives a page no way to start the installation itself. */
export function IosInstallDialog({ open, onClose }: IosInstallDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="pwa-ios-install-title"
      slotProps={{ backdrop: { sx: { backdropFilter: 'blur(4px)' } } }}
    >
      <DialogTitle id="pwa-ios-install-title">{i18n.get('common.pwa.install')}</DialogTitle>
      <DialogContent>
        <Box component="ol" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 1.5 }}>
          {STEPS.map((id) => (
            <Typography component="li" key={id}>
              {i18n.get(id)}
            </Typography>
          ))}
        </Box>
        <Typography variant="body2" sx={{ mt: 2, opacity: 0.8 }}>
          {i18n.get('common.pwa.ios.otherBrowser')}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{i18n.get('common.pwa.ios.close')}</Button>
      </DialogActions>
    </Dialog>
  )
}
