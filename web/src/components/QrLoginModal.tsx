import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowsClockwise, QrCode, X } from '@phosphor-icons/react';
import { api } from '../lib/api';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/toast';

interface QrLoginModalProps {
  open: boolean;
  reauth: boolean;
  onClose: () => void;
}

export function QrLoginModal({ open, reauth, onClose }: QrLoginModalProps) {
  const qc = useQueryClient();
  const toast = useToast();
  const abortRef = useRef<AbortController | null>(null);

  const [qrImage, setQrImage] = useState('');
  const [uid, setUid] = useState('');
  const [stageText, setStageText] = useState('正在生成二维码...');
  const [stageTone, setStageTone] = useState<'run' | 'ok' | 'warn' | 'err'>('run');
  const [needOtp, setNeedOtp] = useState(false);
  const [otp, setOtp] = useState('');
  const [verifying, setVerifying] = useState(false);

  const stopPolling = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const loadQr = useCallback(async () => {
    stopPolling();
    setQrImage('');
    setUid('');
    setNeedOtp(false);
    setOtp('');
    setStageText('正在建立会话并生成二维码...');
    setStageTone('run');

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const data = await api.getQr(reauth);
      if (ctrl.signal.aborted) return;
      setQrImage(data.qr_image);
      setUid(data.uid);
      setStageText('请使用微信扫一扫确认登录');
      setStageTone('run');

      while (!ctrl.signal.aborted) {
        try {
          const p = await api.pollQr(data.uid, ctrl.signal);
          if (ctrl.signal.aborted) break;
          if (p.status === 'success') {
            toast.show(`欢迎回来，${p.name || '微信读书用户'}`, 'ok');
            qc.invalidateQueries({ queryKey: queryKeys.dashboard });
            qc.invalidateQueries({ queryKey: queryKeys.settings });
            api.syncShelf().then(() => qc.invalidateQueries({ queryKey: queryKeys.books })).catch(() => {});
            onClose();
            break;
          }
          if (p.status === 'waiting' && p.scanned) {
            setStageText('已扫描，请在手机上点击确认登录');
            setStageTone('ok');
          }
          if (p.status === 'need_otp') {
            setNeedOtp(true);
            setStageText('需要输入 6 位异地登录验证码');
            setStageTone('warn');
            break;
          }
          if (p.status === 'expired') {
            setStageText('二维码已过期，请点击刷新');
            setStageTone('err');
            break;
          }
        } catch {
          if (ctrl.signal.aborted) break;
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setStageText((err as Error).message || '生成二维码失败');
        setStageTone('err');
      }
    }
  }, [reauth, stopPolling, toast, qc, onClose]);

  useEffect(() => {
    if (open) {
      loadQr();
    } else {
      stopPolling();
    }
    return stopPolling;
  }, [open, loadQr, stopPolling]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const submitOtp = async () => {
    if (!otp.trim() || !uid) return;
    setVerifying(true);
    try {
      const res = await api.verifyOtp(uid, otp.trim());
      if (res.status === 'success') {
        toast.show('验证成功，已登录', 'ok');
        qc.invalidateQueries({ queryKey: queryKeys.dashboard });
        onClose();
      } else {
        toast.show(`验证失败: ${res.status}`, 'error');
      }
    } catch (err) {
      toast.show((err as Error).message || '验证失败', 'error');
    } finally {
      setVerifying(false);
    }
  };

  const badgeColors = {
    run: { bg: 'var(--accent-soft)', color: 'var(--accent)' },
    ok: { bg: 'var(--ok-soft)', color: 'var(--ok)' },
    warn: { bg: 'var(--warn-soft)', color: 'var(--warn)' },
    err: { bg: 'var(--danger-soft)', color: 'var(--danger)' },
  }[stageTone];

  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          style={{ zIndex: 'var(--z-sheet)' }}
        >
          <m.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[380px] rounded-t-2xl border p-5 pb-7 text-center sm:rounded-xl sm:pb-5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-left">
                <QrCode size={18} style={{ color: 'var(--accent)' }} />
                <span className="text-[15px] font-semibold">微信扫码登录</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={loadQr} className="ctrl-btn ctrl-btn-subtle h-8 px-2.5 text-[12px]">
                  <ArrowsClockwise size={14} />
                  刷新
                </button>
                <button type="button" onClick={onClose} className="ctrl-btn ctrl-btn-ghost h-8 w-8 p-0" aria-label="关闭">
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="flex min-h-[228px] flex-col items-center justify-center">
              {qrImage ? (
                <img
                  src={qrImage}
                  alt="微信读书登录二维码"
                  className="h-[208px] w-[208px] rounded-xl border bg-white p-2.5"
                  style={{ borderColor: 'var(--border-hairline)' }}
                />
              ) : (
                <div className="skeleton-pulse h-[208px] w-[208px] rounded-xl" />
              )}
              <span
                className="mt-3.5 inline-flex rounded-full px-3 py-1 text-[12px] font-medium"
                style={{ backgroundColor: badgeColors.bg, color: badgeColors.color }}
              >
                {stageText}
              </span>
            </div>

            {needOtp && (
              <div className="mt-4 flex flex-col gap-2 text-left">
                <input
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="输入 6 位异地登录验证码"
                  className="ctrl-input font-mono-num"
                />
                <button
                  type="button"
                  disabled={verifying}
                  onClick={submitOtp}
                  className="ctrl-btn ctrl-btn-primary h-9 w-full"
                >
                  {verifying ? '验证中...' : '提交验证码'}
                </button>
              </div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
