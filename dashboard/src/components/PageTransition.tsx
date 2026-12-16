'use client';

/**
 * PRELAZ SA STRANICE NA STRANICU — sadržaj ulazi mekim "blur + podizanje",
 * a na vrhu preleti tanka crvena linija (kao loading traka).
 */

import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';

function RouteProgress({ path }: { path: string }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] overflow-hidden">
      <AnimatePresence mode="wait">
        <motion.div
          key={path}
          className="h-full bg-brand-600 shadow-[0_0_18px_2px_rgba(233,36,46,0.65)]"
          initial={{ x: '-100%' }}
          animate={{ x: '100%' }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.85, ease: 'easeInOut' }}
        />
      </AnimatePresence>
    </div>
  );
}

export function PageTransition({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <>
      <RouteProgress path={path} />
      <motion.div
        key={path}
        initial={{ opacity: 0, y: 14, filter: 'blur(8px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </>
  );
}
