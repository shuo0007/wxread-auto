import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretDown, DownloadSimple, MagicWand, PaperPlaneTilt, SignOut } from '@phosphor-icons/react';
import type { DashboardData } from '../types/api';
import { api, downloadProtectedFile } from '../lib/api';
import { fmtSec } from '../lib/format';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';
import type { ThemeValue } from '../lib/theme';

interface SettingsPageProps {
  dashboard?: DashboardData;
  theme: ThemeValue;
  onSetTheme: (t: ThemeValue) => void;
  onOpenQr: (reauth: boolean) => void;
  onLogoutPanel: () => void;
}

export default function SettingsPage({
  dashboard,
  theme,
  onSetTheme,
  onOpenQr,
  onLogoutPanel,
}: SettingsPageProps) {
  const qc = useQueryClient();
  const toast = useToast();

  const { data: cfg } = useQuery({
    queryKey: queryKeys.settings,
    queryFn: ({ signal }) => api.settings(signal),
  });

  const { data: tel } = useQuery({
    queryKey: queryKeys.telemetry,
    queryFn: ({ signal }) => api.telemetry(signal),
    staleTime: 30_000,
  });

  const [apiKey, setApiKey] = useState('');
  const [goal, setGoal] = useState(60);
  const [channel, setChannel] = useState('');
  const [target, setTarget] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [saving, setSaving] = useState(false);
  const [fetchingKey, setFetchingKey] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  useEffect(() => {
    if (!cfg) return;
    setApiKey(cfg.weread_api_key || '');
    setGoal(Number(cfg.daily_goal_minutes || 60));
    setChannel(cfg.push_channel || '');
    setTarget(cfg.push_target || '');
  }, [cfg]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.updateSettings({
        weread_api_key: apiKey,
        daily_goal_minutes: goal,
        push_channel: channel,
        push_target: target,
        panel_password: newPwd,
      });
      setNewPwd('');
      toast.show('设置已保存', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.settings });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    } catch (err) {
      toast.show((err as Error).message || '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoKey = async () => {
    setFetchingKey(true);
    try {
      const r = await api.autoApiKey();
      if (r.weread_api_key) {
        setApiKey(r.weread_api_key);
        toast.show('已自动获取并保存 API Key', 'ok');
      } else {
        toast.show('未获取到 API Key，请先扫码登录', 'error');
      }
    } catch (err) {
      toast.show((err as Error).message || '获取失败', 'error');
    } finally {
      setFetchingKey(false);
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    try {
      const r = await api.testPush();
      toast.show(r.sent ? '测试推送发送成功' : `未发送: ${r.reason || r.status}`, r.sent ? 'ok' : 'error');
    } catch (err) {
      toast.show((err as Error).message || '测试失败', 'error');
    } finally {
      setTestingPush(false);
    }
  };

  const handleUnbind = async () => {
    try {
      await api.logoutAccount();
      toast.show('账号已解绑', 'ok');
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
      qc.invalidateQueries({ queryKey: queryKeys.books });
    } catch (err) {
      toast.show((err as Error).message || '解绑失败', 'error');
    }
  };

  const handleBackup = async () => {
    try {
      await downloadProtectedFile('/system/backup', 'wxread-auto-backup.db');
      toast.show('数据备份已开始下载', 'ok');
    } catch (err) {
      toast.show((err as Error).message || '备份失败', 'error');
    }
  };

  const acct = dashboard?.account;

  return (
    <div className="mx-auto grid max-w-[920px] grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Left Column: Account & Core Reading Preferences */}
      <div className="space-y-4">
        {/* Clean Account Header Card (Zero clunky QR glyph) */}
        <section className="surface p-4">
          {acct ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[15px] font-semibold"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {acct.avatar ? (
                    <img src={acct.avatar} alt={acct.name} className="h-full w-full object-cover" />
                  ) : (
                    (acct.name || '读').slice(0, 1)
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[14.5px] font-semibold">{acct.name}</div>
                  <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--ok)' }} />
                    <span>登录态有效 · 每 6 小时自动续期</span>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={() => onOpenQr(true)} className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12px]">
                  续期
                </button>
                <button type="button" onClick={handleUnbind} className="ctrl-btn ctrl-btn-danger h-8 px-2.5 text-[12px]">
                  解绑
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-semibold">尚未绑定微信读书</div>
                <div className="mt-0.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                  扫码登录后自动同步书架与云端时长
                </div>
              </div>
              <button type="button" onClick={() => onOpenQr(false)} className="ctrl-btn ctrl-btn-primary h-8 px-3.5 text-[12px]">
                扫码登录
              </button>
            </div>
          )}
        </section>

        {/* Core Goal & API Calibration */}
        <section className="surface space-y-3.5 p-4">
          <h2 className="m-0 text-[13.5px] font-semibold">阅读目标与时长校准</h2>

          <div>
            <label className="mb-1 block text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              每日阅读目标（小时）
            </label>
            <input
              type="number"
              step="0.5"
              min={0.5}
              max={24}
              value={Number((goal / 60).toFixed(1))}
              onChange={(e) => setGoal(Math.max(30, Math.min(1440, Math.round(Number(e.target.value || 1) * 60))))}
              className="ctrl-input font-mono-num"
            />
          </div>

          <div>
            <label className="mb-1 block text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              官方 Skill API Key（自动校准官方阅读时长）
            </label>
            <div className="flex gap-2">
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="wrk-..."
                className="ctrl-input font-mono-num"
              />
              <button
                type="button"
                disabled={fetchingKey}
                onClick={handleAutoKey}
                className="ctrl-btn ctrl-btn-secondary h-[36px] shrink-0 px-3 text-[12px]"
              >
                <MagicWand size={14} />
                {fetchingKey ? '获取中' : '自动获取'}
              </button>
            </div>
          </div>

          <button type="button" disabled={saving} onClick={handleSave} className="ctrl-btn ctrl-btn-primary h-9 w-full">
            {saving ? '保存中...' : '保存设置'}
          </button>
        </section>

        {/* Collapsible Push Notification Channel */}
        <details className="surface group overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13.5px] font-semibold select-none">
            <span>消息推送通道</span>
            <span className="flex items-center gap-2 text-[12px] font-normal" style={{ color: 'var(--ink-tertiary)' }}>
              <span>{channel ? channel : '未开启'}</span>
              <CaretDown size={14} className="transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <div className="hairline-t space-y-2.5 px-4 py-3.5">
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="ctrl-input">
              <option value="">关闭通知</option>
              <option value="bark">Bark</option>
              <option value="pushplus">PushPlus</option>
              <option value="serverchan">Server酱</option>
              <option value="telegram">Telegram (bot_token|chat_id)</option>
              <option value="webhook">自定义 Webhook</option>
            </select>
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="推送 Token 或 Webhook 地址"
              className="ctrl-input"
            />
            <div className="flex gap-2">
              <button type="button" disabled={saving} onClick={handleSave} className="ctrl-btn ctrl-btn-primary h-8 flex-1 text-[12px]">
                保存推送
              </button>
              <button type="button" disabled={testingPush} onClick={handleTestPush} className="ctrl-btn ctrl-btn-secondary h-8 px-3 text-[12px]">
                <PaperPlaneTilt size={13} />
                测试
              </button>
            </div>
          </div>
        </details>
      </div>

      {/* Right Column: Appearance, Security & Diagnostics */}
      <div className="space-y-4">
        {/* Compact Grouped Appearance + Session */}
        <section className="surface divide-y overflow-hidden" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-[13.5px] font-semibold">外观主题</span>
            <div className="inline-grid grid-cols-2 gap-1 rounded-lg p-0.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
              {(
                [
                  ['light', '浅色'],
                  ['dark', '深色'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onSetTheme(val)}
                  className="cursor-pointer rounded-md border-0 px-3.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors"
                  style={{
                    backgroundColor: theme === val ? 'var(--bg-surface)' : 'transparent',
                    color: theme === val ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  }}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderColor: 'var(--border-hairline)' }}>
            <div>
              <div className="text-[13.5px] font-semibold">当前控制台会话</div>
              <div className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                退出后需重新输入管理密码登录
              </div>
            </div>
            <button type="button" onClick={onLogoutPanel} className="ctrl-btn ctrl-btn-danger h-8 shrink-0 px-3 text-[12px]">
              <SignOut size={13} />
              退出登录
            </button>
          </div>
        </section>

        {/* Collapsible Password Update */}
        <details className="surface group overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13.5px] font-semibold select-none">
            <span>修改管理密码</span>
            <CaretDown size={14} className="transition-transform group-open:rotate-180" style={{ color: 'var(--ink-tertiary)' }} />
          </summary>
          <div className="hairline-t flex gap-2 px-4 py-3.5">
            <input
              type="password"
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="输入新管理密码"
              className="ctrl-input"
            />
            <button type="button" disabled={saving || !newPwd} onClick={handleSave} className="ctrl-btn ctrl-btn-secondary h-[36px] shrink-0 px-3.5 text-[12px]">
              更新
            </button>
          </div>
        </details>

        {/* Collapsed Advanced Diagnostics & Backup */}
        <details className="surface group overflow-hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13.5px] font-semibold select-none">
            <span>运行诊断与备份</span>
            <span className="flex items-center gap-2 text-[12px] font-normal" style={{ color: 'var(--ink-tertiary)' }}>
              <span className="font-mono-num">签名 P95 {Number(tel?.wrpa?.p95_ms || 0).toFixed(0)}ms</span>
              <CaretDown size={14} className="transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <div className="hairline-t space-y-3 px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
                云端性能指标与一致性备份
              </span>
              <button type="button" onClick={handleBackup} className="ctrl-btn ctrl-btn-secondary h-7 px-2.5 text-[12px]">
                <DownloadSimple size={13} />
                导出备份
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ['签名耗时 P95', `${Number(tel?.wrpa?.p95_ms || 0).toFixed(1)} ms`],
                ['微信读书 RTT', `${Number(tel?.weread_rtt?.p95_ms || 0).toFixed(0)} ms`],
                ['存储延迟 P95', `${Number(tel?.db?.p95_ms || 0).toFixed(2)} ms`],
                ['章节缓存命中', `${Number(tel?.chapter_cache?.hit_rate_pct || 0).toFixed(0)}%`],
                ['实时订阅连接', `${tel?.sse_subscribers || 0}`],
                ['服务运行时长', fmtSec(tel?.uptime_sec || 0)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--ink-tertiary)' }}>
                    {k}
                  </div>
                  <div className="font-mono-num mt-0.5 text-[13px] font-semibold">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
