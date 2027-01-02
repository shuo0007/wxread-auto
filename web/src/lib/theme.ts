import { useCallback, useEffect, useState } from 'react';

export type ThemeValue = 'light' | 'dark';

export function getInitialTheme(): ThemeValue {
  const qp = new URLSearchParams(window.location.search).get('theme');
  if (qp === 'dark' || qp === 'light') return qp;
  const saved = localStorage.getItem('wr_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyThemeDom(theme: ThemeValue, persist = true): void {
  document.documentElement.setAttribute('data-theme', theme);
  if (persist) localStorage.setItem('wr_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#09090b' : '#fafafa');
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemeValue>(() => getInitialTheme());

  useEffect(() => {
    const hasQueryOverride = new URLSearchParams(window.location.search).has('theme');
    applyThemeDom(theme, !hasQueryOverride);
  }, [theme]);

  const toggle = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, setTheme: setThemeState, toggle };
}
