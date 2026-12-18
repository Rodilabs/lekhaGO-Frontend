import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * A panel that slides in from the right on wide screens and fills the screen
 * on phones. Escape, the close button and the backdrop all close it.
 */
export default function SidePanel({ open, onClose, title, subtitle, children, footer, closeLabel = 'Close' }) {
  const titleId = useId();
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const handleKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current?.();
    };
    document.addEventListener('keydown', handleKey);
    const body = document.body;
    const overflow = body.style.overflow;
    body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', handleKey);
      body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end print:hidden">
      <button
        type="button"
        aria-label={closeLabel}
        className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
        onClick={() => onCloseRef.current?.()}
      />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl outline-none dark:bg-slate-950"
      >
        <header className="flex items-start justify-between gap-3 border-b border-secondary-200/80 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-lg font-bold text-ink dark:text-slate-100">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-secondary-500 dark:text-secondary-400">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="btn-ghost h-10 w-10 shrink-0 p-0"
            onClick={() => onCloseRef.current?.()}
            aria-label={closeLabel}
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <footer className="border-t border-secondary-200/80 px-5 py-3 dark:border-slate-800">{footer}</footer> : null}
      </section>
    </div>,
    document.body,
  );
}
