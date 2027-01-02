import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DashboardData, GuardState, SmartPlanData } from '../types/api';
import { queryKeys } from './queryClient';

export function useEventStream(token: string) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!token || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }

    let closed = false;
    let retryDelay = 2000;
    let src: EventSource | null = null;
    let retryHandle: number | null = null;

    const scheduleInvalidation = (keys: ReadonlyArray<readonly unknown[]>) => {
      if (timerRef.current !== null) return;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        keys.forEach((k) => {
          qc.invalidateQueries({ queryKey: k, refetchType: 'active' });
        });
      }, 300);
    };

    const connect = () => {
      if (closed) return;
      try {
        src = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
        src.addEventListener('hello', () => {
          if (closed) return;
          retryDelay = 2000;
          setConnected(true);
        });

        // Direct in-place cache patch for guard_state (zero HTTP roundtrip)
        src.addEventListener('guard_state', (ev) => {
          if (closed) return;
          try {
            const guard = JSON.parse((ev as MessageEvent).data || '{}') as GuardState;
            qc.setQueryData<DashboardData>(queryKeys.dashboard, (old) =>
              old ? { ...old, guard } : old,
            );
            qc.setQueryData<SmartPlanData>(queryKeys.smartPlan, (old) =>
              old ? { ...old, guard } : old,
            );
          } catch {
            // Ignore malformed event
          }
        });

        src.addEventListener('task_heartbeat', () => {
          if (!closed) scheduleInvalidation([queryKeys.dashboard]);
        });

        src.addEventListener('dashboard_tick', () => {
          if (!closed) scheduleInvalidation([queryKeys.dashboard]);
        });

        src.addEventListener('task_status', () => {
          if (!closed) scheduleInvalidation([queryKeys.dashboard, queryKeys.tasks]);
        });

        src.addEventListener('task_update', () => {
          if (!closed) scheduleInvalidation([queryKeys.dashboard, queryKeys.tasks]);
        });

        src.addEventListener('book_updated', () => {
          if (!closed) scheduleInvalidation([queryKeys.dashboard, queryKeys.books, queryKeys.tasks, queryKeys.smartPlan]);
        });

        src.addEventListener('shelf_updated', () => {
          if (!closed) scheduleInvalidation([queryKeys.books]);
        });

        src.addEventListener('slice_update', () => {
          if (!closed) scheduleInvalidation([queryKeys.smartPlan, queryKeys.dashboard]);
        });

        src.onerror = () => {
          if (closed) return;
          setConnected(false);
          try {
            src?.close();
          } catch {
            // ignore
          }
          src = null;
          if (retryHandle === null) {
            const delay = retryDelay;
            retryDelay = Math.min(15000, Math.round(retryDelay * 1.8));
            retryHandle = window.setTimeout(() => {
              retryHandle = null;
              connect();
            }, delay);
          }
        };
      } catch {
        setConnected(false);
      }
    };

    connect();

    return () => {
      closed = true;
      setConnected(false);
      if (retryHandle !== null) clearTimeout(retryHandle);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      try {
        src?.close();
      } catch {
        // ignore
      }
    };
  }, [token, qc]);

  return connected;
}
