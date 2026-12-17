'use client';

/**
 * Brend za dvije stvari:
 *   BrandLogo -> AI CALL AGENT (logo proizvoda; tamna i svijetla verzija)
 *   GigaMark  -> GIGA.ba (znak firme, koristi se kao mali potpis)
 */

import { useTheme } from './ThemeProvider';

export function BrandLogo({
  className = 'h-10 w-auto',
  alt = 'AI Call Agent',
}: {
  className?: string;
  alt?: string;
}) {
  const { theme } = useTheme();
  const src = theme === 'light' ? '/ai-call-agent-light.png' : '/ai-call-agent-dark.png';

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={`object-contain ${className}`} draggable={false} />
  );
}

/** Znak firme GIGA.ba (crveno-crni). */
export function GigaMark({
  className = 'h-6 w-auto',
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
