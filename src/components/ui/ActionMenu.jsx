import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { MoreVertical } from 'lucide-react';

export default function ActionMenu({
  actions = [],
  label = 'Actions',
}) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);

  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const dropdownRef = useRef(null);

  // Place the menu once it is in the page, so its real height is known and it can
  // open upwards (or shrink and scroll) instead of running off the bottom of the screen.
  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return undefined;
    }

    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      const dropdown = dropdownRef.current;
      if (!rect || !dropdown) return;

      const padding = 8;
      const gap = 4;
      const dropdownWidth = dropdown.offsetWidth || 176;
      const dropdownHeight = dropdown.scrollHeight || dropdown.offsetHeight || 0;

      // Line the menu's right edge up with the button, then keep it on screen.
      let left = rect.right - dropdownWidth;
      left = Math.min(left, window.innerWidth - dropdownWidth - padding);
      left = Math.max(padding, left);

      const spaceBelow = window.innerHeight - rect.bottom - gap - padding;
      const spaceAbove = rect.top - gap - padding;
      const openUp = dropdownHeight > spaceBelow && spaceAbove > spaceBelow;
      const room = openUp ? spaceAbove : spaceBelow;
      const height = Math.min(dropdownHeight, Math.max(room, 0));
      const top = openUp ? rect.top - gap - height : rect.bottom + gap;

      setMenuStyle({
        left,
        top,
        maxHeight: dropdownHeight > room ? Math.max(room, 0) : undefined,
      });
    };

    updatePosition();

    const handleOutside = (e) => {
      if (
        !rootRef.current?.contains(e.target) &&
        !dropdownRef.current?.contains(e.target)
      ) {
        setOpen(false);
      }
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };

    // Scrolling the page would leave the menu floating away from its button.
    const handleScroll = (e) => {
      if (dropdownRef.current?.contains(e.target)) return;
      updatePosition();
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  const enabledActions = actions.filter(Boolean);

  const dropdown =
    open ? (
      <div
        ref={dropdownRef}
        role="menu"
        className="fixed z-[9999] w-44 overflow-y-auto rounded-xl border border-secondary-200 bg-white py-1 text-left shadow-xl shadow-slate-900/15 dark:border-slate-800 dark:bg-slate-950"
        style={menuStyle || { left: 0, top: 0, visibility: 'hidden' }}
      >
        {enabledActions.map((action) => {
          const Icon = action.icon;

          const base =
            'flex w-full items-center gap-2 px-3 py-2 text-sm font-medium transition disabled:opacity-60 disabled:cursor-not-allowed';

          const tone =
            action.tone === 'danger'
              ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40'
              : 'text-ink-light hover:bg-mist dark:text-slate-200 dark:hover:bg-slate-900';

          const className = `${base} ${tone}`;

          const content = (
            <>
              {Icon && <Icon size={14} />}
              <span>{action.label}</span>
            </>
          );

          if (action.to) {
            return (
              <Link
                key={action.label}
                to={action.to}
                className={className}
                onClick={() => setOpen(false)}
              >
                {content}
              </Link>
            );
          }

          return (
            <button
              key={action.label}
              type="button"
              className={className}
              disabled={action.disabled}
              onClick={() => {
                setOpen(false);
                action.onClick?.();
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-secondary-500 transition hover:bg-secondary-100 hover:text-ink-light dark:hover:bg-slate-800"
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreVertical size={16} />
      </button>

      {dropdown ? createPortal(dropdown, document.body) : null}
    </div>
  );
}
