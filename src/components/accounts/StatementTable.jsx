import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n.jsx';
import { useReportFormat } from '@/lib/accounts/format.js';

function lineKey(line, index) {
  return line?.key || `${line?.label || 'line'}-${index}`;
}

function CountBadge({ count }) {
  const { t } = useI18n();
  if (!Number.isFinite(Number(count)) || count === null || count === undefined) return null;
  const n = Number(count);
  return (
    <span className="ml-1.5 whitespace-nowrap text-[11px] font-medium text-secondary-400 dark:text-secondary-500">
      {n === 1 ? t('accounts.common.oneBill') : t('accounts.common.bills', { count: n.toLocaleString('en-IN') })}
    </span>
  );
}

function LineLabel({ line, action }) {
  const { t } = useI18n();
  const text = line.label || line.key;
  const className = 'text-left underline decoration-secondary-300 decoration-dotted underline-offset-4 hover:text-primary hover:decoration-primary print:no-underline';
  if (action?.to) {
    return <Link to={action.to} className={className} title={t('accounts.statements.openLineHint')}>{text}</Link>;
  }
  if (action?.onClick) {
    return (
      <button type="button" onClick={action.onClick} className={className} title={action.title || t('accounts.statements.openLineHint')}>
        {text}
      </button>
    );
  }
  return <span>{text}</span>;
}

/**
 * One line of a statement and, when it has `children`, its breakdown. The
 * breakdown starts folded on screen but always prints.
 */
function StatementLine({ line, depth = 0, getLineAction, expanded, onToggle, path }) {
  const { t } = useI18n();
  const { amount } = useReportFormat();
  const children = Array.isArray(line.children) ? line.children : [];
  const hasChildren = children.length > 0;
  const isOpen = expanded.has(path);
  const action = getLineAction?.(line) || null;
  const isBalancing = line.balancing === true;

  return (
    <>
      <div
        className={`flex items-start justify-between gap-3 py-1.5 text-sm ${depth ? 'text-[13px] text-secondary-600 dark:text-secondary-300' : 'text-ink dark:text-slate-100'} ${isBalancing ? 'font-bold' : ''}`}
        style={depth ? { paddingLeft: `${depth * 1.25}rem` } : undefined}
        data-line-key={line.key}
      >
        <div className="flex min-w-0 items-start gap-1">
          {hasChildren ? (
            <button
              type="button"
              onClick={() => onToggle(path)}
              aria-expanded={isOpen}
              aria-label={isOpen ? t('accounts.common.collapse') : t('accounts.common.expand')}
              className="-ml-1 mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-secondary-500 hover:bg-secondary-100 hover:text-ink print:hidden dark:hover:bg-slate-800"
            >
              <ChevronRight size={14} className={`transition-transform ${isOpen ? 'rotate-90' : ''}`} />
            </button>
          ) : null}
          <div className="min-w-0">
            <LineLabel line={line} action={action} />
            <CountBadge count={line.count} />
            {line.note ? (
              <p className="mt-0.5 text-[11px] font-normal leading-snug text-secondary-500 dark:text-secondary-400">{line.note}</p>
            ) : null}
          </div>
        </div>
        <span className={`shrink-0 tabular-nums ${depth ? '' : 'font-semibold'} ${isBalancing ? 'font-bold' : ''}`}>
          {amount(line.amount)}
        </span>
      </div>
      {hasChildren ? (
        <div className={isOpen ? '' : 'hidden print:block'}>
          {children.map((child, index) => (
            <StatementLine
              key={lineKey(child, index)}
              line={child}
              depth={depth + 1}
              getLineAction={getLineAction}
              expanded={expanded}
              onToggle={onToggle}
              path={`${path}/${lineKey(child, index)}`}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}

function StatementSide({ side, getLineAction, expanded, onToggle, showRs }) {
  const { t } = useI18n();
  const { amount } = useReportFormat();
  const sections = Array.isArray(side.sections) ? side.sections : [];

  return (
    <div className="flex min-w-0 flex-1 flex-col" data-side={side.key}>
      <div className="flex items-center justify-between gap-3 border-b border-secondary-200 bg-mist/70 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.14em] text-secondary-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-secondary-400">
        <span>{side.title}</span>
        {showRs ? <span>{t('accounts.statements.rs')}</span> : null}
      </div>
      <div className="flex-1 px-4 py-2">
        {sections.map((section, sectionIndex) => (
          <Fragment key={section.key || sectionIndex}>
            {section.title ? (
              <p className={`text-[11px] font-bold uppercase tracking-[0.12em] text-secondary-400 ${sectionIndex ? 'mt-3' : 'mt-1'}`}>
                {section.title}
              </p>
            ) : null}
            {(section.lines || []).map((line, index) => (
              <StatementLine
                key={lineKey(line, index)}
                line={line}
                getLineAction={getLineAction}
                expanded={expanded}
                onToggle={onToggle}
                path={`${side.key}/${section.key || sectionIndex}/${lineKey(line, index)}`}
              />
            ))}
            {section.subtotal !== undefined && section.subtotalLabel ? (
              <div className="flex justify-between gap-3 border-t border-dashed border-secondary-200 py-1.5 text-sm font-semibold text-ink dark:border-slate-800 dark:text-slate-100">
                <span>{section.subtotalLabel}</span>
                <span className="tabular-nums">{amount(section.subtotal)}</span>
              </div>
            ) : null}
          </Fragment>
        ))}
        {!sections.some((section) => (section.lines || []).length) ? (
          <p className="py-3 text-sm text-secondary-400">—</p>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-3 border-t-2 border-double border-secondary-300 px-4 py-2.5 text-sm font-bold text-ink dark:border-slate-700 dark:text-slate-100" data-total>
        <span>{side.totalLabel || t('accounts.common.total')}</span>
        <span className="tabular-nums">{amount(side.total)}</span>
      </div>
    </div>
  );
}

/**
 * A statement in the account form: two sides next to each other on wide
 * screens, one above the other on phones. Each side's total sits at the foot
 * of its column so the two totals line up on one row.
 *
 * `sides`: `[{ key, title, sections: [{ key, title?, lines }], total, totalLabel? }]`.
 * `layout="stacked"` keeps every side full width (the vertical Balance Sheet).
 */
export default function StatementTable({ sides = [], getLineAction, layout = 'columns', showRs = true, caption }) {
  const [expanded, setExpanded] = useState(() => new Set());
  const onToggle = (path) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };
  const columns = layout === 'columns' && sides.length === 2;

  return (
    <div
      className={`overflow-hidden rounded-2xl border border-secondary-200/80 bg-white dark:border-slate-800 dark:bg-slate-950/60 ${columns ? 'grid md:grid-cols-2 print:grid-cols-2' : 'flex flex-col'}`}
      aria-label={caption}
    >
      {sides.map((side, index) => (
        <div
          key={side.key}
          className={`flex min-w-0 flex-col ${index ? (columns ? 'border-t border-secondary-200/80 md:border-l md:border-t-0 print:border-l print:border-t-0 dark:border-slate-800' : 'border-t border-secondary-200/80 dark:border-slate-800') : ''}`}
        >
          <StatementSide side={side} getLineAction={getLineAction} expanded={expanded} onToggle={onToggle} showRs={showRs} />
        </div>
      ))}
    </div>
  );
}
