/**
 * An on/off switch with its label and an optional hint, as one row a person
 * can tap anywhere on. Use instead of a checkbox for settings that turn
 * something on or off.
 */
export default function Switch({
  id,
  checked = false,
  onChange,
  label,
  hint,
  disabled = false,
  size = 'md',
  className = '',
}) {
  const track = size === 'sm' ? 'h-5 w-9' : 'h-6 w-11';
  const knob = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  const shift = size === 'sm' ? 'translate-x-[18px]' : 'translate-x-[22px]';
  const toggle = () => {
    if (!disabled) onChange?.(!checked);
  };

  const button = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ? undefined : 'toggle'}
      aria-labelledby={label && id ? `${id}-label` : undefined}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        toggle();
      }}
      className={`relative inline-flex ${track} shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 ${
        checked ? 'bg-primary' : 'bg-secondary-200 dark:bg-slate-700'
      } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block ${knob} transform rounded-full bg-white shadow transition-transform ${
          checked ? shift : 'translate-x-0.5'
        }`}
      />
    </button>
  );

  if (!label) return button;

  return (
    <div
      className={`flex items-start justify-between gap-4 rounded-2xl border px-4 py-3 transition ${
        checked
          ? 'border-primary/40 bg-primary/5 dark:border-primary/40 dark:bg-primary/10'
          : 'border-secondary-200 bg-white dark:border-slate-800 dark:bg-slate-900/40'
      } ${disabled ? '' : 'cursor-pointer'} ${className}`}
      onClick={toggle}
    >
      <div className="min-w-0">
        <p id={id ? `${id}-label` : undefined} className="text-sm font-semibold text-ink">{label}</p>
        {hint ? <p className="mt-0.5 text-xs text-secondary-500">{hint}</p> : null}
      </div>
      {button}
    </div>
  );
}
