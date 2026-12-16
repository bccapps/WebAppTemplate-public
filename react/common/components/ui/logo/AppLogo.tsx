/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { useState, type CSSProperties } from 'react';
import { Box, type SxProps, type Theme } from '@mui/material';
import { useThemeImage } from '../../../theme/hooks/useThemeImage';
import { appLogoSources, markLogoSourceFailed, readDocumentIcons } from './appLogoSources';

export interface AppLogoProps {
  /** An image to show instead of the theme's `logoMain` (still falls back to the favicon). */
  src?: string;
  alt?: string;
  className?: string;
  style?: CSSProperties;
  sx?: SxProps<Theme>;
}

/**
 * The app's logo: the theme's `logoMain`, else the favicon the page declares, else nothing (never a broken image). A source that fails is
 * dropped for the rest of the page, so every later logo goes straight to the next one.
 */
export function AppLogo({ src, alt = '', className, style, sx }: AppLogoProps) {
  const themeLogo = useThemeImage('logoMain');
  // A failure re-renders, and the list read again no longer holds the failed source (a few `<link>` reads: no memo needed).
  const [, setFailures] = useState(0);
  const current = appLogoSources(src ?? themeLogo, readDocumentIcons())[0];
  if (!current) return null;
  return (
    <Box
      component="img"
      src={current}
      alt={alt}
      className={className}
      style={style}
      sx={sx}
      onError={() => {
        markLogoSourceFailed(current);
        setFailures((count) => count + 1);
      }}
    />
  );
}
