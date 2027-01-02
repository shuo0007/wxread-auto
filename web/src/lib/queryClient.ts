import { QueryClient } from '@tanstack/react-query';

const CACHE_PREFIX = 'wr_swr_v3_';
const CACHE_TTL_MS = 1000 * 60 * 60 * 12;

export function readCacheSeed<T>(key: string): { data: T; updatedAt: number } | undefined {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { data: T; updatedAt: number };
    if (!parsed || typeof parsed.updatedAt !== 'number') return undefined;
    if (Date.now() - parsed.updatedAt > CACHE_TTL_MS) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

export function writeCacheSeed<T>(key: string, data: T): void {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ data, updatedAt: Date.now() }));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCacheSeeds(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: 1000 * 60 * 10,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});

export const queryKeys = {
  dashboard: ['dashboard'] as const,
  stats: ['stats'] as const,
  books: ['books'] as const,
  tasks: ['tasks'] as const,
  smartPlan: ['smartPlan'] as const,
  logs: (status: string) => ['logs', status] as const,
  settings: ['settings'] as const,
  telemetry: ['telemetry'] as const,
};
