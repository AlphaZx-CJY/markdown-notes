import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react';
import type { ToastTone } from '../lib/toast';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export function ToastHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message: string; tone: ToastTone }>).detail;
      const id = Date.now() + Math.random();
      setToasts((current) => [...current.slice(-2), { id, ...detail }]);
      window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 3600);
    };
    window.addEventListener('shimo:toast', handler);
    return () => window.removeEventListener('shimo:toast', handler);
  }, []);

  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast toast-${toast.tone}`} key={toast.id}>
          {toast.tone === 'success' ? <CheckCircle2 size={17} /> : toast.tone === 'error' ? <CircleAlert size={17} /> : <Info size={17} />}
          <span>{toast.message}</span>
          <button aria-label="关闭提示" onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
