'use client';

import { MotionConfig } from 'motion/react';
import { useEffect, useState } from 'react';

export function MotionGate({ children }: { children: React.ReactNode }) {
  const [low, setLow] = useState(false);

  useEffect(() => {
    setLow(document.documentElement.getAttribute('data-lowpower') === '1');
  }, []);

  return <MotionConfig reducedMotion={low ? 'always' : 'user'}>{children}</MotionConfig>;
}
