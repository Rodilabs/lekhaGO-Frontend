import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import FormSectionCard from '@/components/ui/FormSectionCard.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import { useI18n } from '@/lib/i18n.jsx';
import { moveItem } from '@/lib/onlineStore/content.js';

/**
 * One part of the storefront content (announcements, highlights, banners,
 * services) as a list of cards: Add, Edit, Delete and Reorder by dragging
 * the handle or with the up/down buttons. The order is the website's order.
 */
export default function ContentList({
  list,
  items,
  max = 0,
  canManage = false,
  openKeys,
  onToggle,
  onChange,
  onAdd,
  summary,
  badge,
  hasError,
  children,
}) {
  const { t } = useI18n();
  const [pendingDelete, setPendingDelete] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const cardRefs = useRef({});
  const atLimit = max > 0 && items.length >= max;

  const move = (from, to) => {
    onChange(moveItem(items, from, to));
    // Keep keyboard focus on the moved card's button.
    window.setTimeout(() => {
      const card = cardRefs.current[items[from]?.key];
      card?.querySelector(`[data-move="${to < from ? 'up' : 'down'}"]`)?.focus();
    }, 0);
  };

  const endDrag = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  return (
    <FormSectionCard
      title={(
        <span className="flex flex-wrap items-center gap-2">
          {t(`storefrontContent.sections.${list}.title`)}
          <span id={`sc-${list}-count`} className="rounded-full bg-secondary-100 px-2 py-0.5 text-[11px] font-semibold text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
            {t('storefrontContent.count', { count: items.length, max })}
          </span>
        </span>
      )}
      hint={t(`storefrontContent.sections.${list}.hint`)}
      action={canManage ? (
        <button
          id={`sc-${list}-add`}
          type="button"
          className="btn-secondary inline-flex items-center gap-1.5"
          onClick={onAdd}
          disabled={atLimit}
          title={atLimit ? t('storefrontContent.count', { count: items.length, max }) : undefined}
        >
          <Plus size={16} />
          {t('storefrontContent.add')}
        </button>
      ) : null}
    >
      {items.length ? (
        <ol className="space-y-2">
          {items.map((item, index) => {
            const open = openKeys.has(item.key);
            const error = hasError?.(index);
            return (
              <li
                key={item.key}
                ref={(node) => { cardRefs.current[item.key] = node; }}
                data-card={`${list}-${index}`}
                className={`rounded-2xl border bg-white transition dark:bg-slate-900 ${
                  error ? 'border-rose-300 dark:border-rose-900' : 'border-secondary-200 dark:border-slate-800'
                } ${overIndex === index && dragIndex !== null && dragIndex !== index ? 'ring-2 ring-primary/40' : ''} ${
                  dragIndex === index ? 'opacity-50' : ''
                }`}
                onDragOver={(event) => {
                  if (dragIndex === null) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                  if (overIndex !== index) setOverIndex(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null && dragIndex !== index) onChange(moveItem(items, dragIndex, index));
                  endDrag();
                }}
              >
                <div className="flex items-center gap-1.5 px-2 py-2">
                  {canManage ? (
                    <span
                      draggable
                      onDragStart={(event) => {
                        setDragIndex(index);
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(index));
                        const card = cardRefs.current[item.key];
                        if (card) event.dataTransfer.setDragImage(card, 16, 16);
                      }}
                      onDragEnd={endDrag}
                      className="cursor-grab rounded-lg p-1 text-secondary-400 hover:bg-secondary-100 active:cursor-grabbing dark:hover:bg-slate-800"
                      title={t('storefrontContent.dragHandle')}
                      aria-hidden="true"
                    >
                      <GripVertical size={16} />
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left"
                    onClick={() => onToggle(item.key)}
                    aria-expanded={open}
                    aria-controls={`sc-${list}-${index}-body`}
                  >
                    <span className="shrink-0 text-xs font-semibold text-secondary-400 tabular-nums">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink dark:text-white">
                      {summary(item, index) || <span className="font-normal italic text-secondary-400">{t('storefrontContent.untitled')}</span>}
                    </span>
                    {badge ? badge(item, index) : null}
                    <ChevronDown size={16} className={`shrink-0 text-secondary-400 transition ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {canManage ? (
                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        data-move="up"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
                        onClick={() => move(index, index - 1)}
                        disabled={index === 0}
                        aria-label={`${t('storefrontContent.moveUp')}: ${t(`storefrontContent.sections.${list}.item`, { number: index + 1 })}`}
                        title={t('storefrontContent.moveUp')}
                      >
                        <ArrowUp size={15} />
                      </button>
                      <button
                        type="button"
                        data-move="down"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
                        onClick={() => move(index, index + 1)}
                        disabled={index === items.length - 1}
                        aria-label={`${t('storefrontContent.moveDown')}: ${t(`storefrontContent.sections.${list}.item`, { number: index + 1 })}`}
                        title={t('storefrontContent.moveDown')}
                      >
                        <ArrowDown size={15} />
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800 hidden sm:inline-flex"
                        onClick={() => onToggle(item.key)}
                        aria-label={`${t('storefrontContent.edit')}: ${t(`storefrontContent.sections.${list}.item`, { number: index + 1 })}`}
                        title={t('storefrontContent.edit')}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary-500 transition hover:bg-secondary-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800 !text-rose-600"
                        onClick={() => setPendingDelete(index)}
                        aria-label={`${t('storefrontContent.delete')}: ${t(`storefrontContent.sections.${list}.item`, { number: index + 1 })}`}
                        title={t('storefrontContent.delete')}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ) : null}
                </div>
                {open ? (
                  <div id={`sc-${list}-${index}-body`} className="border-t border-secondary-100 px-3 pb-4 pt-3 dark:border-slate-800 sm:px-4">
                    {children(item, index)}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="rounded-2xl border border-dashed border-secondary-200 px-4 py-6 text-center text-sm text-secondary-500 dark:border-slate-700">
          {t('storefrontContent.empty')}
        </p>
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          onChange(items.filter((_, position) => position !== pendingDelete));
          setPendingDelete(null);
        }}
        title={t('storefrontContent.delete')}
        description={t('storefrontContent.deleteConfirm')}
        confirmLabel={t('storefrontContent.delete')}
      />
    </FormSectionCard>
  );
}
