'use client';

/**
 * Logo „AI CALL AGENT" — dvije verzije:
 *   tamna pozadina  -> /ai-call-agent-dark.png
 *   svijetla pozadina -> /ai-call-agent-light.png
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
