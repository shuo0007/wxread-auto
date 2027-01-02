import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';

export type ToastTone = 'info' | 'ok' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  show: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ show: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const show = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, 2600);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div
        className="pointer-events-none fixed bottom-20 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 lg:right-6 lg:bottom-6 lg:left-auto lg:translate-x-0 lg:items-end"
        style={{ zIndex: 'var(--z-toast)' }}
      >
        <AnimatePresence>
          {items.map((it) => (
            <m.div
              key={it.id}
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-[13px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--ink-primary)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {it.tone === 'ok' ? (
                <CheckCircle size={16} weight="fill" style={{ color: 'var(--ok)' }} />
              ) : it.tone === 'error' ? (
                <WarningCircle size={16} weight="fill" style={{ color: 'var(--danger)' }} />
              ) : (
                <Info size={16} weight="fill" style={{ color: 'var(--accent)' }} />
              )}
              <span>{it.message}</span>
            </m.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
