import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  AlertTriangle,
  X,
  Download,
  Bell
} from 'lucide-react';

const ToastContext = createContext(null);

// Global event bus for fallback calls before React context mounts
let globalToastDispatcher = null;

if (typeof window !== 'undefined') {
  // Override native alert immediately at script execution
  window.alert = (msg) => {
    if (globalToastDispatcher) {
      globalToastDispatcher({
        type: 'info',
        title: 'Azera Notice',
        message: String(msg || '')
      });
    } else {
      console.warn('[Azera Alert Intercepted]:', msg);
    }
  };
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(({ type = 'info', title, message, duration = 4000 }) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newToast = { id, type, title, message };

    setToasts((prev) => [...prev.slice(-3), newToast]); // Limit to max 4 active toasts

    if (duration > 0) {
      setTimeout(() => {
        removeToast(id);
      }, duration);
    }
    return id;
  }, [removeToast]);

  // Connect global dispatcher
  useEffect(() => {
    globalToastDispatcher = (item) => addToast(item);
    window.alert = (msg) => {
      addToast({
        type: 'info',
        title: 'Azera Notice',
        message: String(msg || '')
      });
    };
    return () => {
      globalToastDispatcher = null;
    };
  }, [addToast]);

  const showDialog = useCallback(({
    title = 'Notice',
    message,
    type = 'info',
    confirmText = 'OK',
    cancelText = null,
    onConfirm,
    onCancel
  }) => {
    setDialog({
      title,
      message,
      type,
      confirmText,
      cancelText,
      onConfirm: () => {
        setDialog(null);
        if (onConfirm) onConfirm();
      },
      onCancel: () => {
        setDialog(null);
        if (onCancel) onCancel();
      }
    });
  }, []);

  const closeDialog = useCallback(() => {
    setDialog(null);
  }, []);

  const toast = {
    success: (message, title = 'Success') => addToast({ type: 'success', title, message }),
    error: (message, title = 'Notice') => addToast({ type: 'error', title, message }),
    info: (message, title = 'Information') => addToast({ type: 'info', title, message }),
    warning: (message, title = 'Attention') => addToast({ type: 'warning', title, message }),
    download: (fileName, message) =>
      addToast({
        type: 'download',
        title: 'Downloading Document',
        message: message || fileName
      }),
    modal: (options) => showDialog(options)
  };

  return (
    <ToastContext.Provider value={{ toast, addToast, removeToast, showDialog, closeDialog }}>
      {children}

      {/* Clean UI Toast Stack Container */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed top-5 right-5 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
            style={{ zIndex: 999999 }}
            aria-live="polite"
          >
            {toasts.map((t) => (
              <div
                key={t.id}
                className="toast-animate-in pointer-events-auto bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-xl shadow-slate-900/10 p-3.5 sm:p-4 flex items-start gap-3 transition-all hover:shadow-2xl text-left"
              >
                <div className="shrink-0 mt-0.5">
                  {t.type === 'success' && (
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                  )}
                  {t.type === 'error' && (
                    <div className="w-8 h-8 rounded-xl bg-rose-50 text-[#F20047] flex items-center justify-center border border-rose-100">
                      <AlertCircle className="w-4 h-4" />
                    </div>
                  )}
                  {t.type === 'warning' && (
                    <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                  )}
                  {t.type === 'download' && (
                    <div className="w-8 h-8 rounded-xl bg-rose-50 text-[#F20047] flex items-center justify-center border border-rose-100">
                      <Download className="w-4 h-4 animate-bounce" />
                    </div>
                  )}
                  {t.type === 'info' && (
                    <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center border border-slate-200">
                      <Info className="w-4 h-4 text-[#F20047]" />
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 pr-1">
                  {t.title && (
                    <h4 className="text-xs font-bold text-slate-900 leading-tight">
                      {t.title}
                    </h4>
                  )}
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed font-medium break-words">
                    {t.message}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => removeToast(t.id)}
                  className="shrink-0 p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>,
          document.body
        )}

      {/* Clean UI Modal Dialog (Replaces native browser modal alerts/confirms) */}
      {dialog && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 z-[999999]"
            role="dialog"
            aria-modal="true"
          >
            <div className="modal-animate-in bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 text-left relative overflow-hidden">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-rose-50 text-[#F20047] flex items-center justify-center shrink-0 border border-rose-100">
                  {dialog.type === 'error' ? (
                    <AlertCircle className="w-5 h-5" />
                  ) : dialog.type === 'warning' ? (
                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                  ) : dialog.type === 'success' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  ) : (
                    <Bell className="w-5 h-5" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-slate-900">
                    {dialog.title}
                  </h3>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed font-medium break-words">
                    {dialog.message}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
                {dialog.cancelText && (
                  <button
                    type="button"
                    onClick={dialog.onCancel}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    {dialog.cancelText}
                  </button>
                )}
                <button
                  type="button"
                  onClick={dialog.onConfirm}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#F20047] hover:bg-[#d9003f] rounded-xl shadow-sm transition-all cursor-pointer"
                >
                  {dialog.confirmText || 'OK'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    return {
      toast: {
        success: (msg) => console.log('Toast success:', msg),
        error: (msg) => console.error('Toast error:', msg),
        info: (msg) => console.info('Toast info:', msg),
        warning: (msg) => console.warn('Toast warning:', msg),
        download: (name) => console.info('Toast download:', name),
        modal: (opt) => console.info('Toast modal:', opt)
      },
      showDialog: (opt) => console.info('Show dialog:', opt),
      closeDialog: () => {}
    };
  }
  return context;
}
