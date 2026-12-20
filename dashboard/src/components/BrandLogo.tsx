'use client';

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

    <img src={src} alt={alt} className={`object-contain ${className}`} draggable={false} />
  );
}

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
    <img src={src} alt={alt} className={`object-contain ${className}`} draggable={false} />
  );
}
