'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type Theme = 'dark' | 'light';

interface ThemeCtx {
  theme: Theme;
  toggle: () => void;
  setTheme: (t: Theme) => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

export const THEME_STORAGE_KEY = 'giga-theme';

export const themeInitScript = `
(function(){
  try {
    var saved = localStorage.getItem('${THEME_STORAGE_KEY}');
    var theme = saved === 'light' || saved === 'dark'
      ? saved
      : (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.classList.remove('dark','light');
    document.documentElement.classList.add(theme);
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('dark');

  useEffect(() => {
    const current = document.documentElement.classList.contains('light') ? 'light' : 'dark';
    setThemeState(current);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    document.documentElement.classList.remove('dark', 'light');
    document.documentElement.classList.add(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {

    }
  }, []);

  const toggle = useCallback(() => {
    setTheme(document.documentElement.classList.contains('light') ? 'dark' : 'light');
  }, [setTheme]);

  return <Ctx.Provider value={{ theme, toggle, setTheme }}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) return { theme: 'dark', toggle: () => {}, setTheme: () => {} };
  return ctx;
}

export const lowPowerScript = `
(function(){
  try {
    var q = new URLSearchParams(location.search);
    var flag = q.get('lowpower');
    var cores = navigator.hardwareConcurrency || 8;
    var mem = navigator.deviceMemory || 8;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var low = flag === '1' || flag === 'true' ? true
      : (flag === '0' ? false : (cores <= 4 || mem <= 4 || reduced));
    if (low) document.documentElement.setAttribute('data-lowpower','1');
    else document.documentElement.removeAttribute('data-lowpower');
  } catch (e) {}
})();
`;
