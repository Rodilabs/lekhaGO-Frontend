import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Minus,
  Package,
  Plus,
  ReceiptText,
  Trash2,
  Wrench,
} from "lucide-react";
import { getVatAmount, hasSecondaryUnit } from "@/pages/services/serviceOrderUtils.js";
import { UnitSwitch } from "@/components/services/ServiceItemPicker.jsx";

const fieldLabel =
  "text-[11px] font-semibold uppercase tracking-[0.14em] text-secondary-400";

function NumberField({
  id,
  label,
  value,
  onChange,
  step = "0.01",
  suffix,
  invalid = false,
  inputRef,
  placeholder,
}) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className={`${fieldLabel} ${invalid ? "!text-rose-600 dark:!text-rose-300" : ""}`}
      >
        {label}
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          ref={inputRef}
          className={`input min-h-[40px] w-full py-2 text-base tabular-nums sm:text-sm ${suffix ? "pr-8" : ""} ${
            invalid ? "!border-rose-400 focus:!ring-rose-100 dark:focus:!ring-rose-900/40" : ""
          }`}
          type="number"
          inputMode="decimal"
          min="0"
          step={step}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) => event.target.select()}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-secondary-400">
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function BillLine({
  item,
  t,
  money,
  product,
  unitLabel,
  highlighted,
  onUpdate,
  onRemove,
}) {
  const isService = item.itemType === "labor";
  const taxRate = Number(item.taxRate || 0);
  const discount = Number(item.discount || 0);
  const hasExtras = taxRate > 0 || discount > 0;
  const [open, setOpen] = useState(false);
  const priceRef = useRef(null);
  const quantity = Number(item.quantity || 0);
  const vat = getVatAmount(item.lineTotal, item.taxRate);
  const missingPrice = !(Number(item.unitPrice) > 0);
  const name = isService
    ? item.description
    : product?.name || item.description || t("services.productLine");
  const idBase = `bill-line-${item._key}`;
  const showUnitSwitch = !isService && hasSecondaryUnit(product);

  // A line added without a saved price is ready for the price to be typed.
  useEffect(() => {
    if (highlighted && missingPrice) priceRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlighted]);

  const extrasSummary = [
    taxRate > 0 ? t("services.vatPercent", { rate: Number(taxRate.toFixed(2)) }) : "",
    discount > 0 ? `−${money(discount)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li
      className={`rounded-2xl border bg-white p-3 transition-shadow duration-300 dark:bg-slate-900/60 ${
        highlighted
          ? "border-primary-400 shadow-[0_0_0_3px] shadow-primary-200/80 dark:border-primary-500 dark:shadow-primary-900/60"
          : missingPrice
            ? "border-rose-200 dark:border-rose-900/50"
            : "border-secondary-200/80 dark:border-slate-800"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          aria-hidden="true"
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            isService
              ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
              : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
          }`}
        >
          {isService ? <Wrench size={15} /> : <Package size={15} />}
        </span>

        <div className="min-w-0 flex-1">
          {isService ? (
            <input
              aria-label={t("services.serviceName")}
              className="-ml-1.5 w-full rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-ink outline-none hover:border-secondary-200 focus:border-primary-400 focus:ring-2 focus:ring-primary-100 dark:text-slate-100 dark:hover:border-slate-700 dark:focus:ring-primary-900/40"
              placeholder={t("services.serviceName")}
              value={item.description}
              onChange={(event) =>
                onUpdate(item._key, { description: event.target.value })
              }
            />
          ) : (
            <p className="truncate py-0.5 text-sm font-semibold text-ink dark:text-slate-100">
              {name}
            </p>
          )}
          <p className="text-xs text-secondary-500">
            {isService ? t("services.serviceLine") : t("services.productLine")}
            {!isService && unitLabel ? ` · ${unitLabel}` : ""}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="text-sm font-bold tabular-nums text-ink dark:text-slate-100">
            {money(Number(item.lineTotal || 0) + vat)}
          </p>
          {vat > 0 ? (
            <p className="text-[11px] tabular-nums text-secondary-400">
              {t("services.inclVat", { amount: money(vat) })}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onRemove(item._key)}
          aria-label={t("services.removeItemAria", { name: name || "" })}
          className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 dark:text-rose-300 dark:hover:bg-rose-900/20"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-end gap-2">
        {!isService ? (
          <div className="shrink-0">
            <span className={fieldLabel}>{t("services.qty")}</span>
            <div className="mt-1 flex h-10 items-center rounded-xl border border-secondary-200 dark:border-slate-700">
              <button
                type="button"
                aria-label={t("services.decreaseQty")}
                disabled={quantity <= 1}
                onClick={() =>
                  onUpdate(item._key, { quantity: String(Math.max(quantity - 1, 1)) })
                }
                className="flex h-10 w-10 items-center justify-center rounded-l-xl text-secondary-600 hover:bg-secondary-100 disabled:opacity-40 dark:text-secondary-300 dark:hover:bg-slate-800"
              >
                <Minus size={15} aria-hidden="true" />
              </button>
              <input
                aria-label={t("services.qty")}
                className="h-full w-12 border-0 bg-transparent p-0 text-center text-base font-semibold tabular-nums outline-none focus:ring-0 dark:text-slate-100 sm:text-sm"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                value={item.quantity}
                onChange={(event) =>
                  onUpdate(item._key, { quantity: event.target.value })
                }
                onFocus={(event) => event.target.select()}
              />
              <button
                type="button"
                aria-label={t("services.increaseQty")}
                onClick={() =>
                  onUpdate(item._key, { quantity: String(quantity + 1) })
                }
                className="flex h-10 w-10 items-center justify-center rounded-r-xl text-secondary-600 hover:bg-secondary-100 dark:text-secondary-300 dark:hover:bg-slate-800"
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : null}

        <div className="min-w-[96px] flex-1">
          <NumberField
            id={`${idBase}-price`}
            inputRef={priceRef}
            label={
              missingPrice
                ? t("services.enterPrice")
                : isService
                  ? t("services.price")
                  : t("services.unitPriceShort")
            }
            placeholder="0.00"
            invalid={missingPrice}
            value={item.unitPrice}
            onChange={(value) => onUpdate(item._key, { unitPrice: value })}
          />
        </div>

        {showUnitSwitch ? (
          <div className="min-w-[132px] flex-1">
            <span className={fieldLabel}>{t("products.unitType")}</span>
            <div className="mt-1">
              <UnitSwitch
                product={product}
                value={item.unitType || "primary"}
                label={t("products.unitType")}
                onChange={(value) =>
                  onUpdate(item._key, {
                    unitType: value,
                    actualUnit:
                      (value === "secondary" ? product.secondaryUnit : product.primaryUnit) || "",
                  })
                }
              />
            </div>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls={`${idBase}-extras`}
        className={`mt-2 flex min-h-[36px] w-full min-w-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
          hasExtras
            ? "bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-200"
            : "text-secondary-500 hover:bg-secondary-100 dark:hover:bg-slate-800"
        }`}
      >
        <span className="shrink-0">{t("services.taxAndDiscount")}</span>
        {extrasSummary ? (
          <span className="truncate font-medium tabular-nums opacity-80">· {extrasSummary}</span>
        ) : null}
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`ml-auto shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open ? (
        <div
          id={`${idBase}-extras`}
          className="mt-2 grid grid-cols-2 gap-2 rounded-xl bg-mist/80 p-2.5 dark:bg-slate-950/50"
        >
          <NumberField
            id={`${idBase}-tax`}
            label={t("services.tax")}
            value={item.taxRate}
            step="1"
            suffix="%"
            onChange={(value) => onUpdate(item._key, { taxRate: value })}
          />
          <NumberField
            id={`${idBase}-discount`}
            label={t("services.lineDiscount")}
            value={item.discount ?? "0"}
            onChange={(value) => onUpdate(item._key, { discount: value })}
          />
        </div>
      ) : null}
    </li>
  );
}

export default function ServiceBillLines({
  t,
  money,
  items,
  totals,
  getProductById,
  getUnitLabel,
  highlightKey,
  onUpdateLine,
  onRemoveLine,
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-ink dark:text-slate-100">
          {t("services.billItems")}
        </h4>
        <span className="rounded-full bg-secondary-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-secondary-600 dark:bg-slate-800 dark:text-secondary-300">
          {items.length}
        </span>
      </div>

      {items.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-live="polite">
          {items.map((item) => {
            const product = getProductById(item.productId);
            return (
              <BillLine
                key={item._key}
                item={item}
                t={t}
                money={money}
                product={product}
                unitLabel={
                  item.itemType === "part" ? getUnitLabel(product, item.unitType) : ""
                }
                highlighted={highlightKey === item._key}
                onUpdate={onUpdateLine}
                onRemove={onRemoveLine}
              />
            );
          })}
        </ul>
      ) : (
        <div className="mt-3 rounded-2xl border border-dashed border-secondary-300 px-4 py-10 text-center dark:border-slate-700">
          <ReceiptText size={22} className="mx-auto text-secondary-300" aria-hidden="true" />
          <p className="mt-2 text-sm text-secondary-500">{t("services.billEmpty")}</p>
        </div>
      )}

      {items.length > 0 ? (
        <dl className="mt-3 space-y-1.5 rounded-2xl bg-mist/80 px-4 py-3 text-sm dark:bg-slate-950/50">
          <div className="flex justify-between text-secondary-500">
            <dt>{t("services.subTotal")}</dt>
            <dd className="tabular-nums">{money(totals.subTotal)}</dd>
          </div>
          {totals.taxTotal > 0 ? (
            <div className="flex justify-between text-secondary-500">
              <dt>{t("services.taxTotal")}</dt>
              <dd className="tabular-nums">{money(totals.taxTotal)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-secondary-200/70 pt-1.5 font-semibold text-ink dark:border-slate-800 dark:text-slate-100">
            <dt>{t("common.total")}</dt>
            <dd className="tabular-nums">{money(totals.subTotal + totals.taxTotal)}</dd>
          </div>
          <p className="pt-1 text-xs text-secondary-400">{t("services.orderDiscountHint")}</p>
        </dl>
      ) : null}
    </div>
  );
}
