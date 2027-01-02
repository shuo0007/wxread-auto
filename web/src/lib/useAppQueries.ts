import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { queryKeys, readCacheSeed, writeCacheSeed } from './queryClient';
import type { BookItem, DashboardData, GuardState, SmartPlanData, StatsOverview, TaskItem } from '../types/api';
import { useToast } from './toast';

export function useDashboardQuery(enabled: boolean) {
  const seed = readCacheSeed<DashboardData>('dashboard');
  return useQuery({
    queryKey: queryKeys.dashboard,
    enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    queryFn: async ({ signal }) => {
      const data = await api.dashboard(signal);
      writeCacheSeed('dashboard', data);
      return data;
    },
    refetchInterval: 30_000,
  });
}

export function useStatsQuery(enabled: boolean) {
  const seed = readCacheSeed<StatsOverview>('stats');
  return useQuery({
    queryKey: queryKeys.stats,
    enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const data = await api.statsOverview(signal);
      writeCacheSeed('stats', data);
      return data;
    },
  });
}

export function useBooksQuery(enabled: boolean) {
  const seed = readCacheSeed<BookItem[]>('books');
  return useQuery({
    queryKey: queryKeys.books,
    enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    staleTime: 45_000,
    queryFn: async ({ signal }) => {
      const data = await api.books(signal);
      writeCacheSeed('books', data);
      return data;
    },
  });
}

export function useTasksQuery(enabled: boolean) {
  const seed = readCacheSeed<TaskItem[]>('tasks');
  return useQuery({
    queryKey: queryKeys.tasks,
    enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    queryFn: async ({ signal }) => {
      const data = await api.tasks(signal);
      writeCacheSeed('tasks', data);
      return data;
    },
  });
}

export function useSmartPlanQuery(enabled: boolean) {
  const seed = readCacheSeed<SmartPlanData>('smartPlan');
  return useQuery({
    queryKey: queryKeys.smartPlan,
    enabled,
    initialData: seed?.data,
    initialDataUpdatedAt: seed?.updatedAt,
    queryFn: async ({ signal }) => {
      const data = await api.smartPlan(signal);
      writeCacheSeed('smartPlan', data);
      return data;
    },
  });
}

export function useGuardMutations() {
  const qc = useQueryClient();
  const toast = useToast();

  const applyGuardOptimistic = (patch: Partial<GuardState>) => {
    const prevDash = qc.getQueryData<DashboardData>(queryKeys.dashboard);
    const prevSmart = qc.getQueryData<SmartPlanData>(queryKeys.smartPlan);
    if (prevDash) {
      qc.setQueryData<DashboardData>(queryKeys.dashboard, {
        ...prevDash,
        guard: { ...prevDash.guard, ...patch },
      });
    }
    if (prevSmart) {
      qc.setQueryData<SmartPlanData>(queryKeys.smartPlan, {
        ...prevSmart,
        guard: { ...prevSmart.guard, ...patch },
      });
    }
    return { prevDash, prevSmart };
  };

  const pauseMutation = useMutation({
    mutationFn: (minutes: number) => api.muteGuard(minutes),
    onMutate: async (minutes) => {
      await qc.cancelQueries({ queryKey: queryKeys.dashboard });
      return applyGuardOptimistic({
        muted: true,
        mute_source: 'manual',
        mute_until: minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : '',
      });
    },
    onSuccess: (guard, minutes) => {
      qc.setQueryData<DashboardData>(queryKeys.dashboard, (old) => (old ? { ...old, guard } : old));
      qc.setQueryData<SmartPlanData>(queryKeys.smartPlan, (old) => (old ? { ...old, guard } : old));
      const label =
        minutes === 0
          ? '已暂停挂机，直到你手动恢复'
          : minutes >= 60
            ? `已暂停挂机 ${minutes / 60} 小时`
            : `已暂停挂机 ${minutes} 分钟`;
      toast.show(label, 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err: Error, _v, ctx) => {
      if (ctx?.prevDash) qc.setQueryData(queryKeys.dashboard, ctx.prevDash);
      if (ctx?.prevSmart) qc.setQueryData(queryKeys.smartPlan, ctx.prevSmart);
      toast.show(err.message || '暂停失败', 'error');
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => api.resumeGuard(),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: queryKeys.dashboard });
      return applyGuardOptimistic({ muted: false, mute_source: '', mute_until: '' });
    },
    onSuccess: (guard) => {
      qc.setQueryData<DashboardData>(queryKeys.dashboard, (old) => (old ? { ...old, guard } : old));
      qc.setQueryData<SmartPlanData>(queryKeys.smartPlan, (old) => (old ? { ...old, guard } : old));
      toast.show('已恢复云端自动挂机', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err: Error, _v, ctx) => {
      if (ctx?.prevDash) qc.setQueryData(queryKeys.dashboard, ctx.prevDash);
      if (ctx?.prevSmart) qc.setQueryData(queryKeys.smartPlan, ctx.prevSmart);
      toast.show(err.message || '恢复失败', 'error');
    },
  });

  const probeMutation = useMutation({
    mutationFn: () => api.probeGuard(),
    onSuccess: (res) => {
      if (res.guard) {
        qc.setQueryData<DashboardData>(queryKeys.dashboard, (old) =>
          old ? { ...old, guard: res.guard } : old,
        );
      }
      toast.show(res.decision?.reason || (res.decision?.allowed ? '手机空闲，可正常挂机' : '检测到手机在读'), 'info');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err: Error) => toast.show(err.message || '检测失败', 'error'),
  });

  return { pauseMutation, resumeMutation, probeMutation };
}

export function useTaskMutations() {
  const qc = useQueryClient();
  const toast = useToast();

  const startTask = useMutation({
    mutationFn: (id: number) => api.startTask(id),
    onSuccess: () => {
      toast.show('阅读任务已开始', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
    },
    onError: (err: Error) => toast.show(err.message || '启动失败', 'error'),
  });

  const stopTask = useMutation({
    mutationFn: (id: number) => api.stopTask(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.dashboard });
      const prevDash = qc.getQueryData<DashboardData>(queryKeys.dashboard);
      if (prevDash) {
        qc.setQueryData<DashboardData>(queryKeys.dashboard, {
          ...prevDash,
          running_tasks: prevDash.running_tasks.filter((t) => t.id !== id),
        });
      }
      return { prevDash };
    },
    onSuccess: () => {
      toast.show('已停止阅读任务', 'info');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
    },
    onError: (err: Error, _id, ctx) => {
      if (ctx?.prevDash) qc.setQueryData(queryKeys.dashboard, ctx.prevDash);
      toast.show(err.message || '停止失败', 'error');
    },
  });

  const quickStartBook = useMutation({
    mutationFn: async (book: BookItem) => {
      const existingTasks = qc.getQueryData<TaskItem[]>(queryKeys.tasks) || [];
      const found = existingTasks.find((t) => String(t.book_id) === String(book.book_id));
      if (found) {
        await api.startTask(found.id);
        return book.title;
      }
      const created = await api.createTask({
        book_id: String(book.book_id),
        book_title: book.title || String(book.book_id),
        target_minutes: 60,
        schedule_type: 'manual',
        cron_expr: '30 8 * * *',
        words_per_hour: 4.0,
        progress_sync_mode: 'cloud_latest',
        on_finish_action: 'mark_stop',
        auto_mark_finish: true,
      });
      if (created?.id) await api.startTask(created.id);
      return book.title;
    },
    onSuccess: (title) => {
      toast.show(`已开始挂机《${title}》`, 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
    },
    onError: (err: Error) => toast.show(err.message || '启动失败', 'error'),
  });

  const patchTask = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) => api.updateTask(id, body),
    onMutate: async ({ id, body }) => {
      await qc.cancelQueries({ queryKey: queryKeys.tasks });
      const prev = qc.getQueryData<TaskItem[]>(queryKeys.tasks);
      if (prev) {
        qc.setQueryData<TaskItem[]>(
          queryKeys.tasks,
          prev.map((t) => (t.id === id ? { ...t, ...body } : t)),
        );
      }
      return { prev };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
    },
    onError: (err: Error, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.tasks, ctx.prev);
      toast.show(err.message || '更新失败', 'error');
    },
  });

  const deleteTask = useMutation({
    mutationFn: (id: number) => api.deleteTask(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.tasks });
      const prev = qc.getQueryData<TaskItem[]>(queryKeys.tasks);
      if (prev) {
        qc.setQueryData<TaskItem[]>(
          queryKeys.tasks,
          prev.filter((t) => t.id !== id),
        );
      }
      return { prev };
    },
    onSuccess: () => {
      toast.show('计划已删除', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.smartPlan });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
    onError: (err: Error, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.tasks, ctx.prev);
      toast.show(err.message || '删除失败', 'error');
    },
  });

  return { startTask, stopTask, quickStartBook, patchTask, deleteTask };
}
