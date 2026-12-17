'use client';

/**
 * LOGO GIGA.ba — zvanični znak (crveno-crni), dvije verzije:
 *   tamna pozadina    -> /brand/giga-logo-dark.png  (crna slova prebojena u bijelo)
 *   svijetla pozadina -> /brand/giga-logo.png
 */

import { useTheme } from './ThemeProvider';

export function BrandLogo({
  className = 'h-10 w-auto',
  alt = 'GIGA.ba',
}: {
  className?: string;
  alt?: string;
}) {
  const { theme } = useTheme();
  const src = theme === 'light' ? '/brand/giga-logo.png' : '/brand/giga-logo-dark.png';

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={`object-contain ${className}`} draggable={false} />
  );
}
