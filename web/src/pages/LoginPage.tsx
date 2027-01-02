import { useState, type FormEvent } from 'react';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import { api, setAuthToken } from '../lib/api';

const REMEMBER_KEY = 'wr_web_remember_pwd';
const SAVED_PWD_KEY = 'wr_web_saved_pwd';

export function LoginPage({ onSuccess }: { onSuccess: (token: string) => void }) {
  const [remember, setRemember] = useState(() => localStorage.getItem(REMEMBER_KEY) !== '0');
  const [password, setPassword] = useState(() =>
    localStorage.getItem(REMEMBER_KEY) !== '0' ? localStorage.getItem(SAVED_PWD_KEY) || '' : '',
  );
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(password);
      localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
      if (remember) {
        localStorage.setItem(SAVED_PWD_KEY, password);
      } else {
        localStorage.removeItem(SAVED_PWD_KEY);
      }
      setAuthToken(res.token);
      onSuccess(res.token);
    } catch (err) {
      setError((err as Error).message || '管理密码错误，请重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <div className="surface w-full max-w-[380px] p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/static/shared/brand-icon.svg"
            alt="wxread-auto"
            className="mb-3.5 h-12 w-12 rounded-xl"
          />
          <h1 className="m-0 text-[20px] font-semibold tracking-tight">wxread-auto</h1>
          <p className="mt-1 mb-0 text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
            云端自动阅读与手机阅读自动检测控制台
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-pwd" className="mb-1.5 block text-[12px] font-medium" style={{ color: 'var(--ink-secondary)' }}>
              管理密码
            </label>
            <div className="relative">
              <input
                id="login-pwd"
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入管理密码（默认 weread123）"
                autoComplete="current-password"
                className="ctrl-input pr-9"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-1"
                style={{ color: 'var(--ink-tertiary)' }}
                aria-label={showPwd ? '隐藏密码' : '显示密码'}
              >
                {showPwd ? <EyeSlash size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            <span>记住管理密码，下次自动填充</span>
          </label>

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-[12.5px]"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} className="ctrl-btn ctrl-btn-primary h-10 w-full text-[13.5px]">
            {loading ? '正在验证...' : '进入工作台'}
          </button>
        </form>
      </div>
    </div>
  );
}
