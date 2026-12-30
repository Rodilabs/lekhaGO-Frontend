import { Fragment, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Eye } from "lucide-react";
import {
  Ban,
  Pencil,
  FileText,
  Package,
  Plus,
  Wallet,
  Wrench,
  X,
  Trash2,
  Printer,
  TrendingUp,
  DollarSign,
  Clock,
  Receipt,
  Check,
} from "lucide-react";
import PageHeader from "../../components/layout/PageHeader";
import Notice from "../../components/ui/Notice";
import RefreshButton from "../../components/ui/RefreshButton.jsx";
import PaymentMethodFields from "../../components/form/PaymentMethodFields.jsx";
import NoteTextarea from "../../components/form/NoteTextarea.jsx";
import FormSectionCard from "../../components/ui/FormSectionCard.jsx";
import MobileFormStepper from "../../components/form/MobileFormStepper.jsx";
import QuickPaymentButtons from "../../components/form/QuickPaymentButtons.jsx";
import PartySearchCreateField from "../../components/parties/PartySearchCreateField.jsx";
import StatsCard, { STATS_GRID_CLASS } from "../../components/ui/StatsCard.jsx";
import FlexibleDateInput from "../../components/form/FlexibleDateInput.jsx";
import DateDisplay from "../../components/form/DateDisplay.jsx";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { Dialog } from "../../components/ui/Dialog.tsx";
import Pagination from "../../components/ui/Pagination";
import ConfirmDialog from "../../components/ui/ConfirmDialog.jsx";
import BillPaymentHistoryCard from "../../components/accounts/BillPaymentHistoryCard.jsx";
import ActionMenu from "../../components/ui/ActionMenu.jsx";
import { useI18n } from "../../lib/i18n.jsx";
import AsyncSearchableSelect from "../../components/form/AsyncSearchableSelect.jsx";
import BarcodeScanButton from "../../components/inventory/BarcodeScanButton.jsx";
import useBarcodeScanner from "../../hooks/useBarcodeScanner.js";
import { barcodeUnitType, findProductByBarcode } from "../../lib/inventory/barcode.js";
import { formatMaybeDate, todayISODate } from "../../lib/dates/datetime";
import { usePurchaseStore } from "../../stores/purchases";
import { useProductStore } from "../../stores/products";
import { useBusinessSettings } from "../../lib/business/businessSettings";
import { getCreatorDisplayName } from "../../lib/records";
import InvoiceHeader from "../../components/layout/InvoiceHeader";
import ThermalReceipt from "../../components/print/ThermalReceipt";
import { printElement } from "../../lib/print/print";
import useReceiptPrint from "../../components/print/useReceiptPrint.js";
import ReceiptPrinterButton from "../../components/print/ReceiptPrinterButton.jsx";
import dayjs from "../../lib/dates/datetime";
import {
  buildPaymentPayload,
  normalizePaymentFields,
  requiresBankSelection,
} from "../../lib/money/payments";
import { useIsMobile } from "../../hooks/useIsMobile.js";
import {
  mergeLookupEntities,
  normalizeLookupParty,
  normalizeLookupProduct,
  toProductLookupOption,
} from "../../lib/lookups.js";
import { getIrdReprintLabel, isIrdCancelled, isIrdLocked } from "../../lib/compliance/ird";
import QuickExpense from "../../components/expenses/QuickExpenses.jsx";
import { formatTaxLabel, getBillTaxRate } from "../../lib/money/taxLabel";
import useSubmitOnce from "@/hooks/useSubmitOnce.js";
import useDraftKey from "@/hooks/useDraftKey.js";
import BillPaymentsList from "@/components/accounts/BillPaymentsList.jsx";
import { getBillDetailPath, getPurchaseEntryBillType } from "@/lib/accounts/billPayments.js";
import BillPaymentsToggle from "@/components/accounts/BillPaymentsToggle.jsx";
import BillPaymentMethod from "@/components/accounts/BillPaymentMethod.jsx";
import { useRowPayments } from "@/hooks/useRowPayments.js";

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
function StatusBadge({ status, locked = false }) {
  const normalized = String(status || "").toLowerCase();
  const map = {
    received:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
    ordered:
      "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
    due: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300",
    cancelled: "bg-secondary-200 text-ink-light dark:bg-slate-700/60 dark:text-slate-200",
    canceled: "bg-secondary-200 text-ink-light dark:bg-slate-700/60 dark:text-slate-200",
    void: "bg-secondary-200 text-ink-light dark:bg-slate-700/60 dark:text-slate-200",
  };
  const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : "—";
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${map[normalized] || "bg-secondary-100 text-secondary-700"}`}
      >
        {label}
      </span>
      {locked && !["cancelled", "canceled", "void"].includes(normalized) ? (
        <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
          Locked
        </span>
      ) : null}
    </span>
  );
}

function formatDate(d) {
  return formatMaybeDate(d, "ddd DD, MMM");
}
function getSupplierName(p) {
  return (
    p.partyName || p.supplierName || p.Party?.name || p.Supplier?.name || null
  );
}
function getPurchaseEntryType(p) {
  return String(p?.entryType || p?.type || "purchase").toLowerCase() ===
    "expense"
    ? "expense"
    : "purchase";
}
function getPurchaseDueAmount(p) {
  return Math.max(
    Number(p?.grandTotal || 0) - Number(p?.amountReceived || 0),
    0,
  );
}
function cleanInvoiceNo(raw) {
  const value = String(raw == null ? "" : raw).trim();
  if (!value) return value;
  const match = value.match(/(\d+)\s*$/);
  return match ? match[1] : value;
}
function getVatAmount(lineTotal, taxRate) {
  return (Number(lineTotal || 0) * Number(taxRate || 0)) / 100;
}

const emptyPurchaseItem = {
  productId: "",
  quantity: "1",
  unitType: "primary",
  unitPrice: "0",
  taxRate: "0",
  lineTotal: "0",
  itemType: "part",
  description: "",
  expiryDate: "",
  batchNumber: "",
};
const emptyExpenseItem = {
  productId: "",
  quantity: "1",
  unitType: "primary",
  unitPrice: "0",
  taxRate: "0",
  lineTotal: "0",
  itemType: "expense",
  description: "",
  expiryDate: "",
  batchNumber: "",
};
const TABLE_ROW_OPTIONS = [10, 20, 30, 40, 50];
const getEmptyItem = (t) =>
  t === "expense" ? { ...emptyExpenseItem } : { ...emptyPurchaseItem };

// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────
export default function Purchases() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const rowPayments = useRowPayments();
  const { businessId, canManageFeature } = useAuth();
  const canManagePurchases = canManageFeature("purchases");
  const canManageQuickExpenses = canManageFeature("quickExpenses") || canManagePurchases;
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const createIntentHandledRef = useRef(false);

  const {
    purchases: purchaseList,
    loading: purchasesLoading,
    total: purchaseTotal,
    totalKnown: purchaseTotalKnown,
    fetch: fetchPurchases,
    invalidate: invalidatePurchases,
  } = usePurchaseStore();

  // Preview numbers from /api/meta/next-sequences. Purchases and expenses
  // have their own series (PUR- / EXP-), and the form can switch between the
  // two, so both are kept and the placeholder picks by entry type.
  const [suggestedInvoiceNos, setSuggestedInvoiceNos] = useState({
    purchase: "",
    expense: "",
  });
  const [productDirectory, setProductDirectory] = useState({});
  const [selectedSupplier, setSelectedSupplier] = useState(null);

  // ── Main form ──
  const [statusFilter, setStatusFilter] = useState("all");
  const [entryTypeFilter, setEntryTypeFilter] = useState("all");
  const [isPaid, setIsPaid] = useState(false);
  const [header, setHeader] = useState({
    entryType: "expense",
    partyId: "",
    partyName: "",
    invoiceNo: "",
    purchaseDate: todayISODate(),
    status: "received",
    notes: "",
    amountReceived: "0",
    paymentMethod: "cash",
    bankId: "",
    paymentNote: "",
  });
  const [items, setItems] = useState([]);
  const [showItemDialog, setShowItemDialog] = useState(false);
  const [itemDraft, setItemDraft] = useState(getEmptyItem("purchase"));
  const [editingItemIdx, setEditingItemIdx] = useState(null);
  const [status, setStatus] = useState({ type: "info", message: "" });

  useEffect(() => {
    if (status.type !== "success" && status.type !== "error") return;
    const timer = setTimeout(
      () => setStatus({ type: "info", message: "" }),
      3000,
    );
    return () => clearTimeout(timer);
  }, [status]);

  const [itemStatus, setItemStatus] = useState({ type: "info", message: "" });
  const [isOpen, setIsOpen] = useState(false);
  const [payDialog, setPayDialog] = useState(null);
  const [payAmount, setPayAmount] = useState("");
  const [payPaymentMethod, setPayPaymentMethod] = useState("cash");
  const [payBankId, setPayBankId] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payError, setPayError] = useState("");
  const [formMode, setFormMode] = useState("create");
  const [editingId, setEditingId] = useState(null);
  const [deletedItemIds, setDeletedItemIds] = useState([]);
  const quantityInputRef = useRef(null);
  const [deletePurchase, setDeletePurchase] = useState(null);
  const [cancelPurchase, setCancelPurchase] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancellingPurchaseId, setCancellingPurchaseId] = useState("");
  const [deletingPurchaseId, setDeletingPurchaseId] = useState("");
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [statusDialog, setStatusDialog] = useState(null);
  const [newStatus, setNewStatus] = useState("");
  const [statusError, setStatusError] = useState("");
  const [recordingPaymentId, setRecordingPaymentId] = useState("");
  const [openingPurchaseForm, setOpeningPurchaseForm] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshingPurchases, setRefreshingPurchases] = useState(false);
  const [pageSize, setPageSize] = useState(10);
const [mobileStep, setMobileStep] = useState("details");
  const manualStatusRef = useRef(false);
  const [quickExpenseOpen, setQuickExpenseOpen] = useState(false);

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      setStatsLoading(true);
      const res = await api.getPurchaseStats();
      setStats(res);
    } catch (err) {
      console.error("Failed to fetch purchase stats", err);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (businessId) {
      fetchStats();
    }
  }, [businessId, purchaseList, fetchStats]);

  // ── Invoice / Bill modal ──
  const { settings: bizSettings } = useBusinessSettings();
  const irdModeEnabled = Boolean(bizSettings?.irdModeEnabled);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [isThermalInvoice, setIsThermalInvoice] = useState(false);
  const [autoPrintThermal, setAutoPrintThermal] = useState(false);
  const printReceipt = useReceiptPrint();
  const invoicePrintRef = useRef(null);
  const thermalInvoicePrintRef = useRef(null);

  const isExpense = header.entryType === "expense";
  const money = (v) =>
    t("currency.formatted", {
      symbol: t("currency.symbol"),
      amount: Number(v || 0).toFixed(2),
    });

  const listParams = useMemo(
    () => ({
      limit: pageSize,
      offset: (page - 1) * pageSize,
      ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      ...(entryTypeFilter !== "all" ? { entryType: entryTypeFilter } : {}),
    }),
    [entryTypeFilter, page, pageSize, statusFilter],
  );

  useEffect(() => {
    if (!businessId) return;
    fetchPurchases(listParams);
  }, [businessId, fetchPurchases, listParams]);
  useEffect(() => {
    setPage(1);
  }, [entryTypeFilter, statusFilter]);

  const refreshPurchases = async () => {
    if (refreshingPurchases) return;
    setRefreshingPurchases(true);
    try {
      invalidatePurchases(listParams);
      await fetchPurchases(listParams, true);
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setRefreshingPurchases(false);
    }
  };

  const totals = useMemo(() => {
    const subTotal = items.reduce((s, i) => s + Number(i.lineTotal || 0), 0);
    const taxTotal = items.reduce(
      (s, i) => s + getVatAmount(i.lineTotal, i.taxRate),
      0,
    );
    return { subTotal, taxTotal, grandTotal: subTotal + taxTotal };
  }, [items]);

  const expenseTotals = useMemo(
    () =>
      items.reduce(
        (acc, item) => {
          const amt =
            Number(item.lineTotal || 0) +
            getVatAmount(item.lineTotal, item.taxRate);
          if (item.itemType === "labor") acc.labor += amt;
          else if (item.itemType === "part") acc.part += amt;
          else acc.expense += amt;
          return acc;
        },
        { expense: 0, labor: 0, part: 0 },
      ),
    [items],
  );

  const paidAmount = useMemo(
    () =>
      isPaid
        ? totals.grandTotal
        : Math.min(Number(header.amountReceived || 0), totals.grandTotal),
    [header.amountReceived, isPaid, totals.grandTotal],
  );
  const dueAmount = Math.max(totals.grandTotal - paidAmount, 0);
  const isOverpaid =
    !isPaid && Number(header.amountReceived || 0) > totals.grandTotal + 0.009;
  const overpayMessage = t("purchases.payExceedsBill", {
    total: totals.grandTotal.toFixed(2),
  });

  const purchaseSteps = useMemo(
    () => [
      { id: "details", label: t("common.details") },
      { id: "items", label: t("purchases.items") },
      { id: "payment", label: t("common.payment") },
    ],
    [t],
  );

  useEffect(() => {
    if (!isPaid) return;
    setHeader((p) => ({
      ...p,
      amountReceived: totals.grandTotal.toFixed(2),
      status: p.status === "due" ? "received" : p.status,
    }));
  }, [isPaid, totals.grandTotal]);

  useEffect(() => {
    if (isPaid || manualStatusRef.current || header.status === "ordered")
      return;
    if (dueAmount > 0 && header.status === "received")
      setHeader((p) => ({ ...p, status: "due" }));
    else if (dueAmount === 0 && header.status === "due")
      setHeader((p) => ({ ...p, status: "received" }));
  }, [dueAmount, header.status, isPaid]);

  const handleHeaderChange = (e) => {
    const { name, value } = e.target;
    if (name === "status") {
      manualStatusRef.current = true;
      if (value === "due" || value === "ordered") setIsPaid(false);
      if (value === "received") setIsPaid(true);
    }
    setHeader((p) => ({ ...p, [name]: value }));
  };

  const applyQuickPaidAmount = (next, { markPaid = false } = {}) => {
    manualStatusRef.current = false;
    setIsPaid(markPaid && totals.grandTotal > 0);
    setHeader((p) => ({
      ...p,
      amountReceived: Math.min(
        Math.max(Number(next || 0), 0),
        totals.grandTotal,
      ).toFixed(2),
    }));
  };

  const handleEntryTypeChange = (val) => {
    const value = typeof val === "string" ? val : val.target.value;
    setStatus({ type: "info", message: "" });
    setItemStatus({ type: "info", message: "" });
    setHeader((p) => ({
      ...p,
      entryType: value,
      partyName:
        value === "expense"
          ? p.partyName || selectedSupplier?.name || ""
          : p.partyName,
    }));
    setItems([]);
    setDeletedItemIds([]);
    setShowItemDialog(false);
    setItemDraft(getEmptyItem(value));
    setEditingItemIdx(null);
  };

  const getProductById = (id) => {
    if (!id && id !== 0) return null;
    return productDirectory[String(id)] || null;
  };
  const cacheProducts = (entries) =>
    setProductDirectory((p) => mergeLookupEntities(p, entries));
  const loadProductOptions = async (search) => {
    const data = await api.lookupProducts({ search, limit: 10 });
    const normalized = (data?.items || []).map(normalizeLookupProduct);
    cacheProducts(normalized);
    return normalized.map(toProductLookupOption);
  };

  const handleSupplierSelect = (party) => {
    setSelectedSupplier(party || null);
    setHeader((p) => ({
      ...p,
      partyId: party?.id || "",
      partyName: party?.name || p.partyName,
    }));
  };

  const getUnitLabel = (product, unitType) => {
    if (!product) return "";
    return unitType === "secondary"
      ? product.secondaryUnit || product.primaryUnit || ""
      : product.primaryUnit || product.secondaryUnit || "";
  };

  const syncDraftDefaults = (product) => {
    if (!product) return;
    setItemDraft((prev) => {
      const next = { ...prev };
      if (!next.unitType) next.unitType = "primary";
      if (next.unitType === "secondary") {
        const exp = Number(product.secondarySalePrice || 0);
        if (exp > 0) {
          next.unitPrice = String(exp);
        } else {
          const cr = Number(product.conversionRate || 0),
            pp = Number(product.purchasePrice || 0);
          if (cr > 0 && pp > 0) next.unitPrice = String((pp / cr).toFixed(4));
        }
      } else if (
        next.unitType === "primary" &&
        Number(product.purchasePrice || 0) > 0
      ) {
        next.unitPrice = String(product.purchasePrice);
      }
      next.lineTotal = (
        Number(next.quantity || 0) * Number(next.unitPrice || 0)
      ).toFixed(2);
      return next;
    });
  };

  const handleDraftProductSelection = (option) => {
    const product = option?.entity
      ? normalizeLookupProduct(option.entity)
      : null;
    if (product?.id) cacheProducts([product]);
    setItemDraft((p) => ({
      ...p,
      productId: option?.value || "",
      taxRate: String(product?.taxRate || 0),
    }));
    if (product) {
      syncDraftDefaults(product);
      setTimeout(() => {
        quantityInputRef.current?.focus();
        quantityInputRef.current?.select();
      }, 100);
    }
  };

  const handleDraftChange = (field, value) => {
    if (field === "unitType") {
      const product = getProductById(itemDraft.productId);
      setItemDraft((prev) => {
        const next = { ...prev, unitType: value };
        if (product) {
          if (value === "secondary") {
            const exp = Number(product.secondarySalePrice || 0);
            if (exp > 0) {
              next.unitPrice = String(exp);
            } else {
              const cr = Number(product.conversionRate || 0),
                pp = Number(product.purchasePrice || 0);
              if (cr > 0 && pp > 0)
                next.unitPrice = String((pp / cr).toFixed(4));
            }
          } else if (Number(product.purchasePrice || 0) > 0) {
            next.unitPrice = String(product.purchasePrice);
          }
        }
        next.lineTotal = (
          Number(next.quantity || 0) * Number(next.unitPrice || 0)
        ).toFixed(2);
        return next;
      });
      return;
    }
    setItemDraft((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "itemType" && value !== "part") {
        next.productId = "";
        next.unitType = "primary";
      }
      next.lineTotal = (
        Number(next.quantity || 0) * Number(next.unitPrice || 0)
      ).toFixed(2);
      return next;
    });
    if (field === "productId") {
      const p = getProductById(value);
      if (p) window.setTimeout(() => syncDraftDefaults(p), 0);
    }
  };

  const openItemDialogForCreate = () => {
    setStatus({ type: "info", message: "" });
    setItemStatus({ type: "info", message: "" });
    setItemDraft(getEmptyItem(header.entryType));
    setEditingItemIdx(null);
    setShowItemDialog(true);
    setMobileStep("items");
  };
  const openItemDialogForEdit = (idx) => {
    setStatus({ type: "info", message: "" });
    setItemStatus({ type: "info", message: "" });
    setItemDraft({ ...items[idx] });
    setEditingItemIdx(idx);
    setShowItemDialog(true);
    setMobileStep("items");
  };
  const closeItemDialog = () => {
    setShowItemDialog(false);
    setEditingItemIdx(null);
    setItemDraft(getEmptyItem(header.entryType));
    setItemStatus({ type: "info", message: "" });
  };

  const confirmItem = () => {
    if (header.entryType === "expense") {
      if (itemDraft.itemType === "part" && !itemDraft.productId) {
        setItemStatus({
          type: "error",
          message: t("errors.selectProductPart"),
        });
        return;
      }
      if (Number(itemDraft.lineTotal || 0) <= 0) {
        setItemStatus({
          type: "error",
          message: t("errors.expenseLineRequired"),
        });
        return;
      }
    } else if (!itemDraft.productId) {
      setItemStatus({
        type: "error",
        message: t("errors.selectProductPurchase"),
      });
      return;
    }
    if (
      itemDraft.productId &&
      itemDraft.unitType === "secondary" &&
      Number(getProductById(itemDraft.productId)?.conversionRate || 0) <= 0
    ) {
      setItemStatus({ type: "error", message: t("errors.conversionRequired") });
      return;
    }
    const draft = {
      ...itemDraft,
      lineTotal: (
        Number(itemDraft.quantity || 0) * Number(itemDraft.unitPrice || 0)
      ).toFixed(2),
    };
    if (editingItemIdx !== null)
      setItems((p) =>
        p.map((item, i) => (i === editingItemIdx ? draft : item)),
      );
    else setItems((p) => [...p, draft]);
    setStatus({ type: "info", message: "" });
    setItemStatus({ type: "info", message: "" });
    closeItemDialog();
  };

  // ── Barcode scanning ──────────────────────────────────────────────
  // Outside the item dialog a scan adds one of the item at its purchase
  // price; inside it, a scan picks the item for the line being edited.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const findScannedProduct = async (code) => {
    const cached = findProductByBarcode(Object.values(productDirectory), code);
    if (cached) return { product: cached, unitType: barcodeUnitType(cached, code) };
    const result = await api.scanProduct(code);
    if (!result?.product) return null;
    const product = {
      ...normalizeLookupProduct(result.product),
      taxRate: Number(result.product.taxRate ?? 0),
    };
    if (!product.id) return null;
    cacheProducts([product]);
    return { product, unitType: result.unitType };
  };

  const scannedPurchasePrice = (product, unitType) => {
    if (unitType === "secondary") {
      const explicit = Number(product.secondarySalePrice || 0);
      if (explicit > 0) return String(explicit);
      const rate = Number(product.conversionRate || 0);
      const primary = Number(product.purchasePrice || 0);
      return rate > 0 && primary > 0 ? String((primary / rate).toFixed(4)) : "0";
    }
    return String(Number(product.purchasePrice || 0));
  };

  const scanNotFound = (code) => ({
    tone: "error",
    title: t("barcode.notFound"),
    detail: t("barcode.notFoundHint", { code }),
  });

  const addScannedCode = async (code) => {
    const found = await findScannedProduct(code);
    if (!found) return scanNotFound(code);
    const { product } = found;
    const unitType =
      found.unitType === "secondary" &&
      product.secondaryUnit &&
      Number(product.conversionRate || 0) > 0
        ? "secondary"
        : "primary";
    const unitPrice = scannedPurchasePrice(product, unitType);
    const current = itemsRef.current;
    // Only plain lines are topped up; a line with its own batch or expiry
    // keeps its quantity so stock lands in the right batch.
    const sameLineIndex = current.findIndex(
      (item) =>
        item.itemType === "part" &&
        String(item.productId) === String(product.id) &&
        (item.unitType || "primary") === unitType &&
        Number(item.unitPrice || 0) === Number(unitPrice) &&
        !item.batchNumber &&
        !item.expiryDate,
    );
    const nextQty =
      sameLineIndex >= 0 ? Number(current[sameLineIndex].quantity || 0) + 1 : 1;

    if (sameLineIndex >= 0) {
      setItems((p) =>
        p.map((item, i) =>
          i === sameLineIndex
            ? {
                ...item,
                quantity: String(nextQty),
                lineTotal: (nextQty * Number(item.unitPrice || 0)).toFixed(2),
              }
            : item,
        ),
      );
    } else {
      setItems((p) => [
        ...p,
        {
          ...emptyPurchaseItem,
          productId: product.id,
          unitType,
          unitPrice,
          taxRate: String(product.taxRate || 0),
          lineTotal: Number(unitPrice).toFixed(2),
        },
      ]);
    }
    setStatus({ type: "info", message: "" });
    return {
      tone: "success",
      title: product.name,
      detail: `${t("barcode.addedQty", { qty: nextQty })} · ${money(unitPrice)}`,
    };
  };

  const selectScannedCode = async (code) => {
    const found = await findScannedProduct(code);
    if (!found) return scanNotFound(code);
    handleDraftProductSelection(toProductLookupOption(found.product));
    return {
      tone: "success",
      title: found.product.name,
      detail: t("barcode.itemSelected"),
    };
  };

  useBarcodeScanner(
    async (code) => {
      const dialogOpen = showItemDialog;
      const report = dialogOpen ? setItemStatus : setStatus;
      try {
        const outcome = dialogOpen
          ? await selectScannedCode(code)
          : await addScannedCode(code);
        if (outcome.tone !== "success") {
          report({ type: "error", message: `${outcome.title} · ${outcome.detail}` });
        }
      } catch (error) {
        report({ type: "error", message: error?.message || t("barcode.lookupFailed") });
      }
    },
    { enabled: isOpen },
  );

  const removeItem = (idx) =>
    setItems((p) => {
      const target = p[idx];
      if (target?.id) setDeletedItemIds((ids) => [...ids, target.id]);
      return p.filter((_, i) => i !== idx);
    });

  const filteredPurchases = useMemo(
    () =>
      purchaseList.filter((purchase) => {
        const et = getPurchaseEntryType(purchase);
        if (entryTypeFilter !== "all" && et !== entryTypeFilter) return false;
        if (
          statusFilter !== "all" &&
          String(purchase.status || "").toLowerCase() !== statusFilter
        )
          return false;
        return true;
      }),
    [entryTypeFilter, purchaseList, statusFilter],
  );

  const totalPurchases = purchaseTotalKnown
    ? purchaseTotal
    : filteredPurchases.length;
  const pagedPurchases = filteredPurchases;

  const resetForm = (entryType = "expense") => {
    manualStatusRef.current = false;
    setHeader({
      entryType,
      partyId: "",
      partyName: "",
      invoiceNo: "",
      purchaseDate: todayISODate(),
      status: "received",
      notes: "",
      amountReceived: "0",
      paymentMethod: "cash",
      bankId: "",
      paymentNote: "",
    });
    setItems([]);
    setDeletedItemIds([]);
    setEditingId(null);
    setFormMode("create");
    setIsPaid(false);
    setSuggestedInvoiceNos({ purchase: "", expense: "" });
    setMobileStep("details");
    setProductDirectory({});
    setSelectedSupplier(null);
    setShowItemDialog(false);
    setEditingItemIdx(null);
    setItemDraft(getEmptyItem(entryType));
    setItemStatus({ type: "info", message: "" });
  };

  const closeDialog = () => {
    setIsOpen(false);
    setMobileStep("details");
  };

  const openCreate = async ({ entryType = "expense" } = {}) => {
    if (!canManagePurchases || openingPurchaseForm) return;
    setOpeningPurchaseForm(true);
    resetForm(entryType);
    setMobileStep("details");
    setStatus({ type: "info", message: "" });
    setPayDialog(null);
    setIsOpen(true);
    try {
      if (businessId) {
        try {
          const data = await api.getNextSequences();
          setSuggestedInvoiceNos({
            purchase: data?.nextPurchaseInvoiceNo || "",
            expense: data?.nextExpenseNo || "",
          });
        } catch {
          setSuggestedInvoiceNos({ purchase: "", expense: "" });
        }
      }
    } finally {
      setOpeningPurchaseForm(false);
    }
  };

  useEffect(() => {
    if (searchParams.get("create") !== "1") {
      createIntentHandledRef.current = false;
      return;
    }
    if (createIntentHandledRef.current) return;
    createIntentHandledRef.current = true;
    openCreate({
      entryType:
        searchParams.get("entry") === "purchase" ? "purchase" : "expense",
    });
    const np = new URLSearchParams(searchParams);
    np.delete("create");
    np.delete("entry");
    setSearchParams(np, { replace: true });
  }, [openCreate, searchParams, setSearchParams]);

  const openEdit = async (purchaseId) => {
    if (!canManagePurchases) return;
    try {
      manualStatusRef.current = false;
      setStatus({ type: "info", message: "" });
      setPayDialog(null);
      const purchase = await api.getPurchase(purchaseId);
      if (isIrdLocked(purchase) || isIrdCancelled(purchase)) {
        setStatus({ type: "error", message: t("purchases.messages.lockedEditBlocked") });
        return;
      }
      const purchaseItems = purchase?.PurchaseItems || [];
      const entryType = purchase.entryType || purchase.type || "purchase";
      const party = normalizeLookupParty({
        id:
          purchase.partyId ||
          purchase.supplierId ||
          purchase.Party?.id ||
          purchase.Supplier?.id,
        partyName:
          purchase.partyName ||
          purchase.supplierName ||
          purchase.Party?.name ||
          purchase.Supplier?.name,
        phone:
          purchase.partyPhone ||
          purchase.Party?.phone ||
          purchase.Supplier?.phone,
        currentAmount:
          purchase.Party?.currentAmount ??
          purchase.Supplier?.currentAmount ??
          null,
        type: "supplier",
      });
      cacheProducts(
        purchaseItems.map(normalizeLookupProduct).filter((p) => p.id),
      );
      setHeader({
        entryType,
        partyId: purchase.partyId || purchase.supplierId || "",
        partyName: purchase.partyName || purchase.supplierName || "",
        invoiceNo: purchase.invoiceNo || "",
        purchaseDate: purchase.purchaseDate || "",
        status: purchase.status || "received",
        notes: purchase.notes || "",
        amountReceived: String(purchase.amountReceived ?? 0),
        ...normalizePaymentFields(purchase),
      });
      setSelectedSupplier(party.id ? party : null);
      setItems(
        purchaseItems.map((item) => ({
          id: item.id,
          productId: item.productId || "",
          quantity: String(item.quantity ?? "1"),
          unitType: item.unitType || "primary",
          unitPrice: String(item.unitPrice ?? "0"),
          taxRate: String(item.taxRate ?? "0"),
          lineTotal: String(item.lineTotal ?? "0"),
          itemType:
            item.itemType || (entryType === "expense" ? "expense" : "part"),
          description: item.description || "",
          expiryDate: item.expiryDate || "",
          batchNumber: item.batchNumber || "",
        })),
      );
      setDeletedItemIds([]);
      setEditingId(purchaseId);
      setFormMode("edit");
      setSuggestedInvoiceNos({ purchase: "", expense: "" });
      setIsPaid(
        getPurchaseDueAmount(purchase) <= 0 &&
          String(purchase.status || "").toLowerCase() !== "ordered",
      );
      setMobileStep("details");
      setShowItemDialog(false);
      setEditingItemIdx(null);
      setItemDraft(getEmptyItem(entryType));
      setItemStatus({ type: "info", message: "" });
      setIsOpen(true);
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    }
  };

  const currentStepIndex = purchaseSteps.findIndex((s) => s.id === mobileStep);
  const showDetailsStep = !isMobile || mobileStep === "details";
  const showItemsStep = !isMobile || mobileStep === "items";
  const showPaymentStep = !isMobile || mobileStep === "payment";

  const goToNextMobileStep = () => {
    if (!isMobile) return;
    if (mobileStep === "details" && !header.purchaseDate) {
      setStatus({ type: "error", message: t("errors.purchaseDateRequired") });
      return;
    }
    if (mobileStep === "items" && items.length === 0) {
      setStatus({
        type: "error",
        message: isExpense
          ? t("errors.expenseLineRequired")
          : t("purchases.addFirstItem"),
      });
      return;
    }
    const next = purchaseSteps[currentStepIndex + 1];
    if (next) setMobileStep(next.id);
  };
  const goToPrevMobileStep = () => {
    if (!isMobile) return;
    const prev = purchaseSteps[currentStepIndex - 1];
    if (prev) setMobileStep(prev.id);
  };

  // One save at a time: a double click or a slow connection must never
  // send the same bill twice.
  const [runSaveOnce, saveOnceBusy, isSaveRunning] = useSubmitOnce();
  // One key per bill being entered, so a retry can never save it twice.
  const saveWithDraftKey = useDraftKey();
  const handleSubmit = (...args) => {
    args[0]?.preventDefault?.();
    return runSaveOnce(() => handleSubmitOnce(...args));
  };
  const handleSubmitOnce = async (event) => {
    event.preventDefault();
    if (!canManagePurchases) {
      setStatus({
        type: "error",
        message: t("staffManagement.permissionError"),
      });
      return;
    }
    if (savingPurchase) return;
    if (!businessId) {
      setStatus({ type: "error", message: t("errors.businessIdRequired") });
      return;
    }
    if (!header.purchaseDate) {
      setStatus({ type: "error", message: t("errors.purchaseDateRequired") });
      return;
    }
    if (header.entryType === "expense") {
      if (!(header.partyId || header.partyName?.trim())) {
        setStatus({ type: "error", message: t("errors.payeeRequired") });
        return;
      }
      if (!items.find((i) => Number(i.lineTotal || 0) > 0)) {
        setStatus({ type: "error", message: t("errors.expenseLineRequired") });
        return;
      }
      if (items.find((i) => i.itemType === "part" && !i.productId)) {
        setStatus({ type: "error", message: t("errors.selectProductPart") });
        return;
      }
    } else {
      if (!items.length) {
        setStatus({ type: "error", message: t("purchases.addFirstItem") });
        return;
      }
      if (items.find((i) => !i.productId)) {
        setStatus({
          type: "error",
          message: t("errors.selectProductPurchase"),
        });
        return;
      }
    }
    if (
      items.find(
        (i) =>
          i.productId &&
          i.unitType === "secondary" &&
          Number(getProductById(i.productId)?.conversionRate || 0) <= 0,
      )
    ) {
      setStatus({ type: "error", message: t("errors.conversionRequired") });
      return;
    }
    if (isOverpaid) {
      setStatus({ type: "error", message: overpayMessage });
      return;
    }
    if (requiresBankSelection(header, paidAmount)) {
      setStatus({ type: "error", message: t("payments.bankRequired") });
      return;
    }
    try {
      setSavingPurchase(true);
      const manualInvoiceNo = String(header.invoiceNo || "").trim();
      const { paymentMethod, bankId, paymentNote, ...headerFields } = header;
      const shouldClearEmptyBankId = formMode === "edit" && Boolean(editingId);
      const paymentPayload =
        Number(paidAmount || 0) > 0
          ? buildPaymentPayload(
              { paymentMethod, bankId, paymentNote },
              { includeEmptyBankId: shouldClearEmptyBankId },
            )
          : {
              paymentMethod: "cash",
              ...(shouldClearEmptyBankId ? { bankId: null } : {}),
            };
      const payload = {
        ...headerFields,
        partyId: header.partyId || null,
        partyName:
          header.entryType === "expense" ? header.partyName || null : null,
        amountReceived: paidAmount,
        ...paymentPayload,
        ...totals,
        items: [
          ...items.map((item) => ({
            ...item,
            quantity: Number(item.quantity),
            unitType: item.unitType || "primary",
            conversionRate: Number(
              getProductById(item.productId)?.conversionRate || 0,
            ),
            unitPrice: Number(item.unitPrice),
            taxRate: Number(item.taxRate),
            lineTotal: Number(item.lineTotal),
            itemType:
              item.itemType ||
              (header.entryType === "expense" ? "expense" : "part"),
            description: item.description || "",
            expiryDate:
              (item.itemType ||
                (header.entryType === "expense" ? "expense" : "part")) === "part"
                ? item.expiryDate || null
                : null,
            batchNumber:
              (item.itemType ||
                (header.entryType === "expense" ? "expense" : "part")) === "part"
                ? String(item.batchNumber || "").trim() || null
                : null,
          })),
          ...deletedItemIds.map((id) => ({ id, _delete: true })),
        ],
      };
      if (irdModeEnabled && formMode !== "edit") {
        delete payload.invoiceNo;
      } else if (manualInvoiceNo) {
        payload.invoiceNo = manualInvoiceNo;
      } else {
        delete payload.invoiceNo;
      }
      const isExpense = header.entryType === "expense";
      const successMsg =
        formMode === "edit" && editingId
          ? isExpense
            ? t("purchases.messages.expenseUpdated")
            : t("purchases.messages.updated")
          : isExpense
            ? t("purchases.messages.expenseCreated")
            : t("purchases.messages.created");
      if (formMode === "edit" && editingId) {
        await api.updatePurchase(editingId, payload);
      } else {
        await saveWithDraftKey((idempotencyKey) => api.createPurchase(payload, { idempotencyKey }));
      }
      resetForm();
      setIsOpen(false);
      useProductStore.getState().invalidate();
      invalidatePurchases();
      try {
        await fetchPurchases(listParams, true);
      } catch {
        /* list refresh failure is non-critical */
      }
      setStatus({ type: "success", message: successMsg });
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setSavingPurchase(false);
    }
  };

  const closeDeleteDialog = () => {
    if (deletePurchase && deletingPurchaseId === deletePurchase.id) return;
    setDeletePurchase(null);
  };

  const closeCancelDialog = () => {
    if (cancelPurchase && cancellingPurchaseId === cancelPurchase.id) return;
    setCancelPurchase(null);
    setCancelReason("");
  };
  const handleDeletePurchase = async () => {
    if (
      !canManagePurchases ||
      !deletePurchase ||
      deletingPurchaseId === deletePurchase.id
    )
      return;
    setDeletingPurchaseId(deletePurchase.id);
    setStatus({ type: "info", message: "" });
    try {
      await api.deletePurchase(deletePurchase.id);
      useProductStore.getState().invalidate();
      invalidatePurchases();
      const isExpense = getPurchaseEntryType(deletePurchase) === "expense";
      setStatus({
        type: "success",
        message: isExpense
          ? t("purchases.messages.expenseDeleted")
          : t("purchases.messages.deleted"),
      });
      if (pagedPurchases.length === 1 && page > 1)
        setPage((c) => Math.max(1, c - 1));
      await fetchPurchases(listParams, true);
    } catch (err) {
      const isExpense = getPurchaseEntryType(deletePurchase) === "expense";
      setStatus({
        type: "error",
        message:
          err.message ||
          (isExpense
            ? t("purchases.messages.expenseDeleteFailed")
            : t("purchases.messages.deleteFailed")),
      });
    } finally {
      setDeletingPurchaseId("");
      setDeletePurchase(null);
    }
  };

  const handleCancelPurchase = async () => {
    if (!cancelPurchase) return;
    if (cancellingPurchaseId === cancelPurchase.id) return;

    const reason = cancelReason.trim();
    if (!reason) {
      setStatus({ type: "error", message: t("purchases.cancelReasonRequired") });
      return;
    }

    setCancellingPurchaseId(cancelPurchase.id);
    setStatus({ type: "info", message: "" });
    try {
      await api.cancelPurchase(cancelPurchase.id, { reason });
      setStatus({ type: "success", message: t("purchases.messages.cancelled") });
      useProductStore.getState().invalidate();
      invalidatePurchases(listParams);
      await fetchPurchases(listParams, true);
      setCancelPurchase(null);
      setCancelReason("");
    } catch (err) {
      setStatus({
        type: "error",
        message: err.message || t("purchases.messages.cancelFailed"),
      });
    } finally {
      setCancellingPurchaseId("");
    }
  };

  const openPayDialog = (purchase) => {
    if (!canManagePurchases) return;
    if (isIrdCancelled(purchase)) return;
    setPayDialog(purchase);
    setPayAmount("");
    setPayPaymentMethod("cash");
    setPayBankId("");
    setPayNotes("");
    setPayError("");
  };
  const closePayDialog = () => {
    setPayDialog(null);
    setPayError("");
  };
  const closeQuickExpense = () => setQuickExpenseOpen(false);
  const handleQuickExpenseSaved = async () => {
    invalidatePurchases(listParams);
    try {
      await fetchPurchases(listParams, true);
    } catch {
      /* list refresh failure is non-critical */
    }
    setStatus({
      type: "success",
      message: t("purchases.messages.expenseCreated"),
    });
  };

  // ── Invoice / Bill modal handlers ──
  const openInvoiceModal = async (purchase, options = {}) => {
    setIsThermalInvoice(options.thermal === true);
    setAutoPrintThermal(options.print === true && options.thermal === true);
setInvoiceOrder(purchase);
    setInvoiceLoading(true);
    try {
      const full = await api.getPurchase(purchase.id);
      setInvoiceOrder(full);
    } catch (_) {
      // use list data if full fetch fails
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handlePrint = async () => {
    printElement(invoicePrintRef.current);
    await trackPurchaseReprint();
  };
  const handlePrintThermal = async () => {
    const result = await printReceipt(thermalInvoicePrintRef.current, {
      invoiceNo: cleanInvoiceNo(invoiceOrder?.invoiceNo) || "",
    });
    await trackPurchaseReprint();
    return result;
  };

  // "Print Thermal" from the list prints as soon as the bill has loaded.
  const handlePrintThermalRef = useRef(handlePrintThermal);
  handlePrintThermalRef.current = handlePrintThermal;
  useEffect(() => {
    if (!autoPrintThermal || !invoiceOrder || invoiceLoading || !isThermalInvoice) return undefined;
    const frame = window.requestAnimationFrame(async () => {
      setAutoPrintThermal(false);
      await handlePrintThermalRef.current();
      setInvoiceOrder(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoPrintThermal, invoiceOrder, invoiceLoading, isThermalInvoice]);

  const trackPurchaseReprint = async () => {
    if (!invoiceOrder?.id || !isIrdLocked(invoiceOrder)) return;
    try {
      const updated = await api.recordPurchaseReprint(invoiceOrder.id);
      setInvoiceOrder(updated);
    } catch {
      // Printing already happened; tracking failure should not block the user.
    }
  };

  const invoiceReprintLabel = getIrdReprintLabel(invoiceOrder);

  const PURCHASE_STATUS_STEPS = [
    { value: "received", label: "Received", desc: "Goods received", selectedClass: "border-emerald-400 bg-emerald-50 dark:bg-emerald-900/20", dotClass: "bg-emerald-500", checkClass: "text-emerald-600" },
    { value: "due", label: "Due", desc: "Payment pending", selectedClass: "border-rose-400 bg-rose-50 dark:bg-rose-900/20", dotClass: "bg-rose-500", checkClass: "text-rose-600" },
    { value: "ordered", label: "Ordered", desc: "Order placed", selectedClass: "border-amber-400 bg-amber-50 dark:bg-amber-900/20", dotClass: "bg-amber-500", checkClass: "text-amber-600" },
  ];

  const openStatusDialog = (purchase) => {
    if (!canManagePurchases) return;
    if (isIrdCancelled(purchase)) return;
    setStatusDialog(purchase);
    setNewStatus(purchase.status || "received");
    setStatusError("");
  };

  const closeStatusDialog = () => setStatusDialog(null);

  const handleUpdateStatus = async () => {
    if (!canManagePurchases || !statusDialog) return;
    const grandTotal = Number(statusDialog.grandTotal || 0);
    try {
      await api.updatePurchase(statusDialog.id, {
        status: newStatus,
        amountReceived: newStatus === "received" ? grandTotal : newStatus === "due" ? 0 : undefined,
      });
      closeStatusDialog();
      invalidatePurchases(listParams);
      await fetchPurchases(listParams, true);
    } catch (err) {
      setStatusError(err.message);
    }
  };

  const buildPurchaseActions = (purchase) => {
    const locked = isIrdLocked(purchase);
    const cancelled = isIrdCancelled(purchase);
    const actions = [];

    if (canManagePurchases && !locked && !cancelled) {
      actions.push({
        label: t("common.edit"),
        icon: Pencil,
        onClick: () => openEdit(purchase.id),
      });
    }

    actions.push(
      {
        label: "View Bill",
        icon: FileText,
        onClick: () => openInvoiceModal(purchase),
      },
      {
        label: t("moneyTrail.bill.viewDetails"),
        icon: Eye,
        onClick: () => navigate(getBillDetailPath(getPurchaseEntryBillType(purchase), purchase.id)),
      },
      {
        label: "Print Bill",
        icon: Printer,
        onClick: () => openInvoiceModal(purchase),
      },
      {
        label: "Print Thermal",
        icon: Printer,
        onClick: () => openInvoiceModal(purchase, { print: true, thermal: true }),
      },
    );

    if (canManagePurchases && locked && !cancelled) {
      actions.push({
        label: t("purchases.cancelInvoice"),
        icon: Ban,
        tone: "danger",
        disabled: cancellingPurchaseId === purchase.id,
        onClick: () => {
          setCancelReason("");
          setCancelPurchase(purchase);
        },
      });
    }

    if (canManagePurchases && !locked && !cancelled) {
      actions.push({
        label: t("common.delete"),
        icon: Trash2,
        tone: "danger",
        disabled: deletingPurchaseId === purchase.id,
        onClick: () => setDeletePurchase(purchase),
      });
    }

    return actions;
  };

  const [runPaymentOnce, paymentOnceBusy] = useSubmitOnce();
  const handleRecordPayment = (...args) => {
    args[0]?.preventDefault?.();
    return runPaymentOnce(() => handleRecordPaymentOnce(...args));
  };
  const handleRecordPaymentOnce = async (event) => {
    event.preventDefault();
    if (!canManagePurchases) {
      setPayError(t("staffManagement.permissionError"));
      return;
    }
    if (!payDialog || recordingPaymentId === payDialog.id) return;
    const amount = Number(payAmount || 0);
    if (!amount || amount <= 0) {
      setPayError("Enter a valid amount.");
      return;
    }
    if (
      requiresBankSelection(
        { paymentMethod: payPaymentMethod, bankId: payBankId },
        amount,
      )
    ) {
      setPayError(t("payments.bankRequired"));
      return;
    }
    const currentDue = getPurchaseDueAmount(payDialog);
    if (amount > currentDue) {
      setPayError(`Amount cannot exceed due of ${money(currentDue)}.`);
      return;
    }
    try {
      setRecordingPaymentId(payDialog.id);
      const nextReceived = Number(payDialog.amountReceived || 0) + amount;
      const nextDue = Math.max(currentDue - amount, 0);
      const cs = String(payDialog.status || "").toLowerCase();
      await api.updatePurchase(payDialog.id, {
        amountReceived: nextReceived,
        status: cs === "ordered" ? "ordered" : nextDue > 0 ? "due" : "received",
        ...buildPaymentPayload({
          paymentMethod: payPaymentMethod,
          bankId: payBankId,
          paymentNote: payNotes,
        }, { includeEmptyBankId: true }),
      });
      closePayDialog();
      await fetchPurchases(listParams, true);
    } catch (err) {
      setPayError(err.message);
    } finally {
      setRecordingPaymentId("");
    }
  };

  const itemDraftProduct = getProductById(itemDraft.productId);
  const itemDraftVatAmount = getVatAmount(
    itemDraft.lineTotal,
    itemDraft.taxRate,
  );
  const canSaveDraftItem = (() => {
    if (Number(itemDraft.lineTotal || 0) <= 0) return false;
    if (header.entryType === "expense") {
      if (itemDraft.itemType === "part" && !itemDraft.productId) return false;
      if (
        itemDraft.itemType === "part" &&
        itemDraft.unitType === "secondary" &&
        Number(itemDraftProduct?.conversionRate || 0) <= 0
      )
        return false;
      return true;
    }
    if (!itemDraft.productId) return false;
    if (
      itemDraft.unitType === "secondary" &&
      Number(itemDraftProduct?.conversionRate || 0) <= 0
    )
      return false;
    return true;
  })();

  const getTransactionMeta = (et) =>
    et === "expense"
      ? {
          label: t("purchases.expense"),
          icon: Wallet,
          badgeClassName:
            "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
          panelClassName:
            "border-emerald-200/70 bg-emerald-50/70 dark:border-emerald-900/40 dark:bg-emerald-950/30",
          iconWrapClassName:
            "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
        }
      : {
          label: t("purchases.purchase"),
          icon: Package,
          badgeClassName:
            "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
          panelClassName:
            "border-amber-200/70 bg-amber-50/70 dark:border-amber-900/40 dark:bg-amber-950/30",
          iconWrapClassName:
            "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
        };

  const getLineMeta = (item, et = header.entryType) => {
    if (et !== "expense")
      return {
        label: t("purchases.purchaseLine"),
        icon: Package,
        badgeClassName:
          "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
        iconWrapClassName:
          "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
      };
    if (item.itemType === "labor")
      return {
        label: t("purchases.labor"),
        icon: Wrench,
        badgeClassName:
          "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
        iconWrapClassName:
          "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
      };
    if (item.itemType === "part")
      return {
        label: t("purchases.part"),
        icon: Package,
        badgeClassName:
          "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
        iconWrapClassName:
          "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
      };
    return {
      label: t("purchases.expenseLine"),
      icon: Wallet,
      badgeClassName:
        "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
      iconWrapClassName:
        "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
    };
  };

  const transactionMeta = getTransactionMeta(header.entryType);
  const TransactionIcon = transactionMeta.icon;
  const draftLineMeta = getLineMeta(itemDraft);
  const DraftLineIcon = draftLineMeta.icon;

  const statusFilterOptions = [
    { value: "all", label: t("purchases.allStatuses") },
    { value: "received", label: t("purchases.received") },
    { value: "ordered", label: t("purchases.ordered") },
    { value: "due", label: t("purchases.due") },
  ];
  const entryTypeFilterOptions = [
    { value: "all", label: t("purchases.allEntries") },
    { value: "purchase", label: t("purchases.purchaseEntries") },
    { value: "expense", label: t("purchases.expenseEntries") },
  ];

  // all categories including "Add New" sentinel

  // ─────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────
  return (
    <div className="space-y-8">
      {/* PAGE HEADER */}
      <PageHeader
        title={t("purchases.title")}
        subtitle={t("purchases.subtitle")}
        action={
          canManageQuickExpenses || canManagePurchases ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              {canManageQuickExpenses && (
                <button
                  className="btn-secondary w-full sm:w-auto"
                  type="button"
                  onClick={() => setQuickExpenseOpen(true)}
                  disabled={openingPurchaseForm}
                >
                  <Wallet size={15} className="mr-1.5 inline" />
                  {t("purchases.quickExpense")}
                </button>
              )}

              {canManagePurchases && (
                <button
                  className="btn-primary w-full sm:w-auto"
                  type="button"
                  onClick={openCreate}
                  disabled={openingPurchaseForm}
                >
                  {openingPurchaseForm
                    ? t("common.loading")
                    : t("purchases.newPurchase")}
                </button>
              )}
            </div>
          ) : null
        }
      />

      <Dialog
        isOpen={quickExpenseOpen}
        onClose={closeQuickExpense}
        title={t("purchases.quickExpense")}
        size="xl"
      >
        <QuickExpense
          listParams={listParams}
          onClose={closeQuickExpense}
          onSaved={handleQuickExpenseSaved}
        />
      </Dialog>

      {/* ══════════════════════════════════════════
          FULL PURCHASE / EXPENSE DIALOG
      ══════════════════════════════════════════ */}
      <Dialog
        isOpen={isOpen}
        onClose={closeDialog}
        title={
          formMode === "edit"
            ? t("purchases.editPurchase")
            : t("purchases.newPurchase")
        }
        size="full"
      >
        <div className="md:hidden">
          <MobileFormStepper
            steps={purchaseSteps}
            currentStep={mobileStep}
            onStepChange={setMobileStep}
            onNext={goToNextMobileStep}
            onBack={goToPrevMobileStep}
            showNavigation={false}
          />
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {["purchase", "expense"].map((et) => {
                const om = getTransactionMeta(et);
                const OI = om.icon;
                const isActive = header.entryType === et;
                return (
                  <button
                    key={et}
                    type="button"
                    aria-pressed={isActive}
                    className={`rounded-[22px] border px-4 py-4 text-left transition ${isActive ? om.panelClassName : "border-secondary-200/80 bg-white/90 hover:border-secondary-300 hover:bg-mist dark:border-slate-700/80 dark:bg-slate-950/40 dark:hover:border-slate-600 dark:hover:bg-slate-900/40"}`}
                    onClick={() => handleEntryTypeChange(et)}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 items-center justify-center rounded-2xl ${om.iconWrapClassName}`}
                      >
                        <OI size={18} />
                      </div>
                      <div>
                        <p className="font-semibold text-ink">
                          {om.label}
                        </p>
                        <p className="text-xs text-secondary-500">
                          {t("purchases.items")}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {showDetailsStep && (
            <>
              <FormSectionCard
                title={t("common.details")}
                hint={t("purchases.supplierOptional")}
                className="rounded-[28px] border-secondary-200/80 bg-white/95 shadow-sm shadow-slate-200/20 dark:border-slate-800/70 dark:bg-slate-950/40"
              >
                <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                  <div className="xl:col-span-2">
                    <div className="flex items-center justify-between">
                      <label className="label">{t("purchases.supplier")}</label>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-secondary-400">
                        {t("common.optional")}
                      </span>
                    </div>
                    <div className="mt-1">
                      <PartySearchCreateField
                        type="supplier"
                        selectedParty={selectedSupplier}
                        onSelect={handleSupplierSelect}
                        placeholder={t("purchases.selectSupplier")}
                        searchPlaceholder={t("purchases.selectSupplier")}
                        entityLabel={t("purchases.supplier")}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label">{t("purchases.invoiceNo")}</label>
                    <input
                      className="input mt-1"
                      name="invoiceNo"
                      value={header.invoiceNo}
                      onChange={handleHeaderChange}
                      disabled={irdModeEnabled}
                      placeholder={
                        formMode === "create"
                          ? header.entryType === "expense"
                            ? suggestedInvoiceNos.expense
                            : suggestedInvoiceNos.purchase
                          : ""
                      }
                    />
                  </div>
                  <div>
                    <label className="label">
                      {t("purchases.purchaseDate")}
                    </label>
                    <FlexibleDateInput
                      className="input mt-1"
                      name="purchaseDate"
                      value={header.purchaseDate}
                      onChange={handleHeaderChange}
                    />
                  </div>
                  <div>
                    <label className="label">{t("purchases.status")}</label>
                    <select
                      className="input mt-1"
                      name="status"
                      value={header.status}
                      onChange={handleHeaderChange}
                    >
                      <option value="received">
                        {t("purchases.received")}
                      </option>
                      <option value="ordered">{t("purchases.ordered")}</option>
                      <option value="due">{t("purchases.due")}</option>
                    </select>
                  </div>
                </div>
              </FormSectionCard>
              <FormSectionCard
                title={t("purchases.notes")}
                className="rounded-[28px] border-secondary-200/80 bg-white/95 shadow-sm shadow-slate-200/20 dark:border-slate-800/70 dark:bg-slate-950/40"
              >
                <NoteTextarea
                  className="input h-28 resize-none"
                  name="notes"
                  value={header.notes}
                  onChange={handleHeaderChange}
                />
              </FormSectionCard>
            </>
          )}

          {showItemsStep && (
            <FormSectionCard
              title={t("purchases.items")}
              hint={t("purchases.itemComposerHint")}
              action={
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <span className="text-sm font-semibold text-secondary-500">
                    {items.length} {t("purchases.items")}
                  </span>
                  <div className="flex gap-2">
                    {!isExpense ? (
                      <BarcodeScanButton
                        variant="button"
                        continuous
                        className="flex-1 sm:flex-none"
                        title={t("barcode.scanItemsTitle")}
                        hint={t("barcode.scanItemsHint")}
                        onDetected={addScannedCode}
                      />
                    ) : null}
                    <button
                      className="btn-ghost flex-1 sm:w-auto sm:flex-none"
                      type="button"
                      onClick={openItemDialogForCreate}
                    >
                      <Plus size={15} className="mr-1.5 inline" />
                      {isExpense
                        ? t("purchases.addExpenseLine")
                        : t("common.addItem")}
                    </button>
                  </div>
                </div>
              }
              className="rounded-[28px] border-secondary-200/80 bg-white/95 shadow-sm shadow-slate-200/20 dark:border-slate-800/70 dark:bg-slate-950/40"
            >
              {items.length > 0 ? (
                <div className="space-y-3">
                  {items.map((item, idx) => {
                    const product = getProductById(item.productId);
                    const ivat = getVatAmount(item.lineTotal, item.taxRate);
                    const lm = getLineMeta(item);
                    const LI = lm.icon;
                    const ul = getUnitLabel(product, item.unitType);
                    const dn =
                      header.entryType === "expense"
                        ? item.itemType === "part"
                          ? product?.name ||
                            item.description ||
                            t("purchases.part")
                          : item.description || lm.label
                        : product?.name ||
                          item.description ||
                          `${t("purchases.product")} ${idx + 1}`;
                    return (
                      <div
                        key={item.id || `pi-${idx}`}
                        className="rounded-[24px] border border-secondary-200/70 bg-mist/60 p-3.5 dark:border-slate-800/60 dark:bg-slate-900/40"
                      >
                        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start gap-3">
                              <div
                                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${lm.iconWrapClassName}`}
                              >
                                <LI size={18} />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${lm.badgeClassName}`}
                                  >
                                    {lm.label}
                                  </span>
                                  <p className="truncate font-semibold text-ink">
                                    {dn}
                                  </p>
                                </div>
                                {item.description &&
                                  product?.name &&
                                  item.description !== product.name && (
                                    <p className="mt-1 text-sm text-secondary-500">
                                      {item.description}
                                    </p>
                                  )}
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                    {t("purchases.qty")}: {item.quantity}
                                    {ul ? ` ${ul}` : ""}
                                  </span>
                                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                    {t("purchases.unitPrice")}:{" "}
                                    {money(item.unitPrice)}
                                  </span>
                                  {item.batchNumber ? (
                                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                      {t("purchases.batchNumber") || "Batch"}:{" "}
                                      {item.batchNumber}
                                    </span>
                                  ) : null}
                                  {item.expiryDate ? (
                                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                      {t("purchases.expiryDate") || "Expiry"}:{" "}
                                      {formatMaybeDate(item.expiryDate, "D MMM YYYY")}
                                    </span>
                                  ) : null}
                                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                    {t("purchases.tax")}:{" "}
                                    {Number(item.taxRate || 0).toFixed(2)}%
                                  </span>
                                  <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-secondary-700 ring-1 ring-slate-200 dark:bg-slate-950/60 dark:text-secondary-300 dark:ring-slate-700/70">
                                    {t("purchases.taxTotal")}: {money(ivat)}
                                  </span>
                                  <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white dark:bg-primary-900/70">
                                    {t("common.total")}:{" "}
                                    {money(Number(item.lineTotal || 0) + ivat)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div className="flex gap-2 xl:pl-4">
                            <button
                              type="button"
                              className="btn-ghost flex-1 text-sm xl:flex-none"
                              onClick={() => openItemDialogForEdit(idx)}
                            >
                              <Pencil size={14} className="mr-1.5 inline" />
                              {t("common.edit")}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost flex-1 border-rose-200 text-rose-600 hover:bg-rose-50 xl:flex-none dark:border-rose-900/40 dark:text-rose-300 dark:hover:bg-rose-900/20"
                              onClick={() => removeItem(idx)}
                            >
                              <X size={14} className="mr-1.5 inline" />
                              {t("common.remove")}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-[24px] border border-dashed border-slate-300 bg-mist/70 px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-900/30">
                  <p className="text-sm text-secondary-500">
                    {t("purchases.addFirstItem")}
                  </p>
                  <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row">
                    <button
                      type="button"
                      className="btn-primary w-full sm:w-auto"
                      onClick={openItemDialogForCreate}
                    >
                      <Plus size={15} className="mr-1.5 inline" />
                      {isExpense
                        ? t("purchases.addExpenseLine")
                        : t("common.addItem")}
                    </button>
                    {!isExpense ? (
                      <BarcodeScanButton
                        variant="button"
                        continuous
                        className="w-full sm:w-auto"
                        label={t("barcode.scanItemsTitle")}
                        title={t("barcode.scanItemsTitle")}
                        hint={t("barcode.scanItemsHint")}
                        onDetected={addScannedCode}
                      />
                    ) : null}
                  </div>
                </div>
              )}
            </FormSectionCard>
          )}

          <Dialog
            isOpen={showItemDialog}
            onClose={closeItemDialog}
            closeOnOverlayClick={false}
            title={
              editingItemIdx !== null
                ? t("common.edit")
                : isExpense
                  ? t("purchases.addExpenseLine")
                  : t("common.addItem")
            }
            size="full"
            footer={
              <>
                <button
                  type="button"
                  className="btn-secondary w-full sm:w-auto"
                  onClick={closeItemDialog}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  className="btn-primary w-full sm:w-auto"
                  onClick={confirmItem}
                  disabled={!canSaveDraftItem}
                >
                  {editingItemIdx !== null
                    ? t("common.update")
                    : t("common.add")}
                </button>
              </>
            }
          >
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary-700 dark:text-primary-200">
                    {t("purchases.itemComposerTitle")}
                  </p>
                  <p className="mt-2 text-sm text-secondary-700">
                    {t("purchases.itemComposerHint")}
                  </p>
                </div>
                {itemStatus.message && (
                  <Notice title={itemStatus.message} tone={itemStatus.type} />
                )}
                <div className="grid gap-4 sm:grid-cols-2">
<div>
                    <label className="label">{t("purchases.lineType")}</label>
                    <select
                      className="input mt-1"
                      value={isExpense ? itemDraft.itemType : "part"}
                      onChange={(e) =>
                        handleDraftChange("itemType", e.target.value)
                      }
                    >
                      {isExpense ? (
                        <>
                          <option value="expense">
                            {t("purchases.normalExpense")}
                          </option>
                          <option value="labor">{t("purchases.labor")}</option>
                        </>
                      ) : null}
                      <option value="part">{t("purchases.part")}</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">
                      {t("purchases.expenseDescription")}
                    </label>
                    <input
                      className="input mt-1"
                      value={itemDraft.description}
                      onChange={(e) =>
                        handleDraftChange("description", e.target.value)
                      }
                      placeholder={t("purchases.expenseDescription")}
                    />
                  </div>
                  {(!isExpense || itemDraft.itemType === "part") && (
                    <div className="sm:col-span-2">
                      <label className="label">{t("purchases.product")}</label>
                      <div className="mt-1 flex items-start gap-2">
                      <AsyncSearchableSelect
                        className="min-w-0 flex-1"
                        value={itemDraft.productId}
                        selectedOption={
                          itemDraftProduct
                            ? toProductLookupOption(itemDraftProduct)
                            : null
                        }
                        onChange={handleDraftProductSelection}
                        loadOptions={loadProductOptions}
                        placeholder={t("purchases.selectProduct")}
                        searchPlaceholder={t("purchases.selectProduct")}
                        noResultsLabel={t("common.noData")}
                        loadingLabel={t("common.loading")}
                        renderOption={(option) => (
                          <div className="flex items-center gap-2">
                            {option.entity?.imageUrl ? (
                              <img src={option.entity.imageUrl} alt={option.label} className="h-6 w-6 rounded object-cover border border-secondary-200 dark:border-slate-800" />
                            ) : (
                              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-secondary-100 text-[10px] font-bold text-secondary-400 dark:bg-slate-800">
                                {option.entity?.name?.charAt(0).toUpperCase() || 'P'}
                              </div>
                            )}
                            <span>{option.label}</span>
                          </div>
                        )}
                      />
                      <BarcodeScanButton
                        title={t("barcode.findItemTitle")}
                        hint={t("barcode.scanCodeHint")}
                        onDetected={selectScannedCode}
                      />
                      </div>
                    </div>
                  )}
                  {itemDraft.itemType === "part" && (
                    <div>
                      <label className="label">{t("purchases.qty")}</label>
                      <input
                        ref={quantityInputRef}
                        className="input mt-1"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={itemDraft.quantity}
                        onChange={(e) =>
                          handleDraftChange("quantity", e.target.value)
                        }
                      />
                      {itemDraftProduct && (
                        <p className="mt-1 text-xs text-secondary-500">
                          {getUnitLabel(itemDraftProduct, itemDraft.unitType)}
                        </p>
                      )}
                    </div>
                  )}
                  {itemDraft.itemType === "part" && (
                    <div>
                      <label className="label">{t("products.unitType")}</label>
                      <select
                        className="input mt-1"
                        value={itemDraft.unitType}
                        onChange={(e) =>
                          handleDraftChange("unitType", e.target.value)
                        }
                      >
<option value="primary">
                          {itemDraftProduct?.primaryUnit ||
                            t("products.primaryUnit")}
                        </option>
                        <option value="secondary">
                          {itemDraftProduct?.secondaryUnit ||
                            t("products.secondaryUnit")}
                        </option>
                      </select>
                    </div>
                  )}
                  {itemDraft.itemType === "part" && (
                    <div className="min-w-0">
                      <label className="label">
                        {t("purchases.expiryDateOptional") || "Expiry (optional)"}
                      </label>
                      <div className="mt-1">
                        <FlexibleDateInput
                          id="purchase-item-expiry-date"
                          name="expiryDate"
                          value={itemDraft.expiryDate || ""}
                          onChange={(e) =>
                            handleDraftChange("expiryDate", e.target.value || "")
                          }
                        />
                      </div>
                    </div>
                  )}
                  {itemDraft.itemType === "part" && (
                    <div>
                      <label className="label">
                        {t("purchases.batchNumberOptional") || "Batch no. (optional)"}
                      </label>
                      <input
                        id="purchase-item-batch-number"
                        className="input mt-1"
                        value={itemDraft.batchNumber || ""}
                        onChange={(e) =>
                          handleDraftChange("batchNumber", e.target.value || "")
                        }
                        placeholder={t("purchases.batchNumberPlaceholder") || "Eg. LOT-A12"}
                      />
                    </div>
                  )}
                  <div>
                    <label className="label">{t("purchases.unitPrice")}</label>
                    <input
                      className="input mt-1"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={itemDraft.unitPrice}
                      onChange={(e) =>
                        handleDraftChange("unitPrice", e.target.value)
                      }
                    />
                  </div>
                  <div>
                    <label className="label">{t("purchases.tax")}</label>
                    <input
                      className="input mt-1"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={itemDraft.taxRate}
                      onChange={(e) =>
                        handleDraftChange("taxRate", e.target.value)
                      }
                    />
                  </div>
                </div>
              </div>
              <div className="rounded-[24px] border border-secondary-200/80 bg-mist/80 p-4 dark:border-slate-800/60 dark:bg-slate-900/40">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl ${draftLineMeta.iconWrapClassName}`}
                  >
                    <DraftLineIcon size={18} />
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-secondary-400">
                      {t("purchases.transactionType")}
                    </p>
                    <p className="font-semibold text-ink">
                      {draftLineMeta.label}
                    </p>
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  <div className="rounded-[20px] bg-white p-4 ring-1 ring-slate-200 dark:bg-slate-950/50 dark:ring-slate-700/70">
                    <p className="truncate font-semibold text-ink">
                      {itemDraftProduct?.name ||
                        itemDraft.description ||
                        draftLineMeta.label}
                    </p>
                    <p className="mt-1 text-sm text-secondary-500">
                      {t("purchases.qty")}:{" "}
                      {Number(itemDraft.quantity || 0).toFixed(2)}
                    </p>
                  </div>
                  <div className="space-y-2 rounded-[20px] bg-white p-4 ring-1 ring-slate-200 dark:bg-slate-950/50 dark:ring-slate-700/70">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-secondary-500">
                        {t("purchases.unitPrice")}
                      </span>
                      <span className="font-semibold text-ink">
                        {money(itemDraft.unitPrice)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-secondary-500">
                        {t("purchases.taxTotal")}
                      </span>
                      <span className="font-semibold text-ink">
                        {money(itemDraftVatAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-secondary-200 pt-3 text-sm dark:border-slate-700">
                      <span className="font-medium text-secondary-700">
                        {t("common.total")}
                      </span>
                      <span className="text-lg font-bold text-ink">
                        {money(
                          Number(itemDraft.lineTotal || 0) + itemDraftVatAmount,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Dialog>

          {showPaymentStep && (
            <FormSectionCard
              title={t("payments.summaryTitle")}
              className="rounded-[28px] border-secondary-200/80 bg-white/95 shadow-sm shadow-slate-200/20 dark:border-slate-800/70 dark:bg-slate-950/40"
            >
              <div className="grid gap-3 text-sm sm:grid-cols-3">
                {isExpense ? (
                  <>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.normalExpense")}
                      </span>
                      <p className="mt-2 font-semibold text-ink dark:text-slate-200">
                        {money(expenseTotals.expense)}
                      </p>
                    </div>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.labor")}
                      </span>
                      <p className="mt-2 font-semibold text-ink dark:text-slate-200">
                        {money(expenseTotals.labor)}
                      </p>
                    </div>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.part")}
                      </span>
                      <p className="mt-2 font-semibold text-ink dark:text-slate-200">
                        {money(expenseTotals.part)}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.subTotal")}
                      </span>
                      <p className="mt-2 font-semibold text-ink dark:text-slate-200">
                        {money(totals.subTotal)}
                      </p>
                    </div>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.taxTotal")}
                      </span>
                      <p className="mt-2 font-semibold text-ink dark:text-slate-200">
                        {money(totals.taxTotal)}
                      </p>
                    </div>
                    <div className="rounded-[22px] bg-mist/90 p-4 dark:bg-slate-900/40">
                      <span className="text-secondary-500">
                        {t("purchases.grandTotal")}
                      </span>
                      <p className="mt-2 text-lg font-bold text-ink">
                        {money(totals.grandTotal)}
                      </p>
                    </div>
                  </>
                )}
              </div>
              {isExpense && (
                <div className="mt-3 flex justify-between border-t border-secondary-200/70 pt-3 text-sm dark:border-slate-700/60">
                  <span className="font-medium text-secondary-500">
                    {t("purchases.grandTotal")}
                  </span>
                  <span className="text-lg font-bold text-ink">
                    {money(totals.grandTotal)}
                  </span>
                </div>
              )}
              <div className="mt-4 border-t border-secondary-200/70 pt-4 dark:border-slate-700/60">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <label className="label">{t("purchases.totalPaid")}</label>
                    <div className="mt-1 flex items-center gap-3">
                      <input
                        className="input flex-1"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={
                          isPaid
                            ? totals.grandTotal.toFixed(2)
                            : header.amountReceived
                        }
                        disabled={isPaid}
                        onChange={(e) =>
                          setHeader((p) => ({
                            ...p,
                            amountReceived: e.target.value,
                          }))
                        }
                      />
                      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold text-ink-light dark:text-secondary-300">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded accent-primary-600"
                          checked={isPaid}
                          onChange={(e) => setIsPaid(e.target.checked)}
                        />
                        {t("services.fullyPaid")}
                      </label>
                    </div>
                    {isOverpaid && (
                      <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                        {overpayMessage}
                      </p>
                    )}
                    <QuickPaymentButtons
                      disabled={totals.grandTotal <= 0}
                      onNoPayment={() => applyQuickPaidAmount(0)}
                      onHalfPayment={() =>
                        applyQuickPaidAmount(totals.grandTotal / 2)
                      }
                      onFullPayment={() =>
                        applyQuickPaidAmount(totals.grandTotal, {
                          markPaid: true,
                        })
                      }
                    />
                  </div>
                </div>
                {dueAmount > 0 && (
                  <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200/70 bg-rose-50/60 px-3 py-2.5 text-sm dark:border-rose-800/40 dark:bg-rose-900/20">
                    <span className="text-rose-500 dark:text-rose-400">
                      {t("services.dueAmount")}:
                    </span>
                    <span className="font-bold text-rose-700 dark:text-rose-300">
                      {money(dueAmount)}
                    </span>
                  </div>
                )}
                <div className="mt-4 border-t border-secondary-200/70 pt-4 dark:border-slate-700/60">
                  <PaymentMethodFields
                    value={header}
                    onChange={(patch) => setHeader((p) => ({ ...p, ...patch }))}
                  />
                </div>
              </div>
            </FormSectionCard>
          )}

          {status.message && (
            <Notice title={status.message} tone={status.type} />
          )}

          <div
            className={`${isMobile ? "mobile-sticky-actions" : ""} flex flex-col-reverse gap-2 sm:flex-row sm:justify-end`}
          >
            {isMobile && mobileStep !== "details" ? (
              <button
                className="btn-secondary w-full sm:w-auto"
                type="button"
                onClick={goToPrevMobileStep}
              >
                {t("common.back")}
              </button>
            ) : (
              <button
                className="btn-secondary w-full sm:w-auto"
                type="button"
                onClick={closeDialog}
              >
                {t("common.cancel")}
              </button>
            )}
            {isMobile && mobileStep !== "payment" ? (
              <button
                className="btn-primary w-full sm:w-auto"
                type="button"
                onClick={goToNextMobileStep}
              >
                {t("common.continue")}
              </button>
            ) : (
              <button
                className="btn-primary w-full sm:w-auto"
                type="submit"
                disabled={savingPurchase || saveOnceBusy}
              >
                {savingPurchase || saveOnceBusy
                  ? t("common.saving")
                  : formMode === "edit"
                    ? t("purchases.updatePurchase")
                    : t("purchases.savePurchase")}
              </button>
            )}
          </div>
        </form>
      </Dialog>

      {/* ══════════════════════════════════════════
          RECORD PAYMENT DIALOG
      ══════════════════════════════════════════ */}
      <Dialog
        isOpen={Boolean(payDialog)}
        onClose={closePayDialog}
        title={t("RecordPayment")}
        size="sm"
      >
        {payDialog && (
          <form className="space-y-4" onSubmit={handleRecordPayment}>
            {payError ? (
              <div className="space-y-3">
                <Notice title={payError} tone="error" />
                <button
                  type="button"
                  className="btn-secondary w-full sm:w-auto"
                  onClick={() => setPayError("")}
                >
                  {t("common.back")}
                </button>
              </div>
            ) : null}
            <div className="rounded-[22px] bg-mist p-4 text-sm dark:bg-slate-900/60">
              <p className="font-semibold text-ink dark:text-slate-200">
                {cleanInvoiceNo(payDialog.invoiceNo) || payDialog.id.slice(0, 8)}
              </p>
              {getSupplierName(payDialog) && (
                <p className="text-secondary-500">
                  {getSupplierName(payDialog)}
                </p>
              )}
              <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                <span className="text-secondary-500">
                  {t("common.total")}: {money(payDialog.grandTotal)}
                </span>
                <span className="font-semibold text-rose-600 dark:text-rose-400">
                  {t("purchases.dueLabel")}:{" "}
                  {money(getPurchaseDueAmount(payDialog))}
                </span>
              </div>
            </div>
            <BillPaymentsList type={getPurchaseEntryBillType(payDialog)} id={payDialog.id} />
            <div>
              <label className="label">{t("Amount")}</label>
              <input
                className="input mt-1"
                type="number"
                step="0.01"
                min="0"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="0.00"
                autoFocus
              />
            </div>
            <PaymentMethodFields
              value={{
                paymentMethod: payPaymentMethod,
                bankId: payBankId,
                paymentNote: payNotes,
              }}
              onChange={(patch) => {
                setPayPaymentMethod(patch.paymentMethod);
                setPayBankId(patch.bankId);
                setPayNotes(patch.paymentNote);
              }}
              noteLabel={t("payments.paymentNote")}
            />
            <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row">
              <button
                type="button"
                className="btn-ghost flex-1"
                onClick={closePayDialog}
                disabled={recordingPaymentId === payDialog.id}
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                className="btn-primary flex-1"
                disabled={recordingPaymentId === payDialog.id || paymentOnceBusy}
              >
                {recordingPaymentId === payDialog.id || paymentOnceBusy
                  ? t("common.loading")
                  : t("Record Payment")}
              </button>
            </div>
          </form>
        )}
      </Dialog>

      {/* QUICK STATS */}
      {!isOpen && (
        <div className={STATS_GRID_CLASS}>
          <StatsCard
            title={t("purchases.totalPurchases") || "Total Purchases"}
            value={money(stats?.totalPurchases ?? 0)}
            icon={TrendingUp}
            tone="default"
            loading={statsLoading}
          />
          <StatsCard
            title={t("purchases.totalExpenses") || "Total Expenses"}
            value={money(stats?.totalExpenses ?? 0)}
            icon={Receipt}
            tone="info"
            loading={statsLoading}
          />
          <StatsCard
            title={t("purchases.totalPaid") || "Total Paid"}
            value={money(stats?.totalPaid ?? 0)}
            icon={DollarSign}
            tone="success"
            loading={statsLoading}
          />
          <StatsCard
            title={t("purchases.totalDue") || "Total Due"}
            value={money(stats?.totalDue ?? 0)}
            icon={Clock}
            tone="danger"
            loading={statsLoading}
          />
        </div>
      )}

      {/* ══════════════════════════════════════════
          PURCHASES LIST
      ══════════════════════════════════════════ */}
      <div className="card">
        {!isOpen && status.message && (
          <Notice title={status.message} tone={status.type} />
        )}
        <div className="grid gap-3 sm:grid-cols-2 xl:max-w-3xl xl:grid-cols-[1fr_1fr_auto] xl:items-end">
          <div>
            <label className="label">{t("inventory.itemType")}</label>
            <select
              className="input mt-1"
              value={entryTypeFilter}
              onChange={(e) => setEntryTypeFilter(e.target.value)}
            >
              {entryTypeFilterOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">{t("common.status")}</label>
            <select
              className="input mt-1"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {statusFilterOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <RefreshButton
            className="min-h-[44px] xl:self-end"
            refreshing={refreshingPurchases}
            onClick={refreshPurchases}
          />
        </div>

        {/* Mobile */}
        <div className="mt-4 space-y-3 md:hidden">
          {purchasesLoading && filteredPurchases.length === 0 ? (
            <p className="py-3 text-sm text-secondary-500">{t("common.loading")}</p>
          ) : pagedPurchases.length === 0 ? (
            <p className="py-3 text-sm text-secondary-500">
              {t("purchases.noPurchases")}
            </p>
          ) : (
            pagedPurchases.map((purchase) => {
              const sn = getSupplierName(purchase);
              const due = getPurchaseDueAmount(purchase);
              const pm = getTransactionMeta(getPurchaseEntryType(purchase));
              const PI = pm.icon;
              return (
                <div
                  key={purchase.id}
                  className="rounded-[24px] border border-secondary-200/70 bg-white/80 p-4 text-sm dark:border-slate-800/60 dark:bg-slate-900/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${pm.badgeClassName}`}
                        >
                          <PI size={12} />
                          {pm.label}
                        </span>
                        {canManagePurchases && !isIrdLocked(purchase) && !isIrdCancelled(purchase) ? (
                          <button type="button" className="transition hover:opacity-75" onClick={() => openStatusDialog(purchase)}>
                            <StatusBadge status={purchase.status} locked={isIrdLocked(purchase)} />
                          </button>
                        ) : (
                          <StatusBadge status={purchase.status} locked={isIrdLocked(purchase)} />
                        )}
                      </div>
                      <p className="mt-2 truncate font-semibold text-ink">
                        {cleanInvoiceNo(purchase.invoiceNo) || purchase.id.slice(0, 8)}
                      </p>
                      <p className="mt-0.5 text-xs text-secondary-500">
                        <DateDisplay date={purchase.purchaseDate} format="ddd DD, MMM" />
                      </p>
                      <p className="mt-1 truncate text-xs text-secondary-500">
                        {sn || "—"}
                      </p>
                      <BillPaymentMethod
                        source={purchase}
                        payments={rowPayments.paymentsFor(purchase.id)}
                        className="mt-2"
                        labelClassName="text-xs font-medium"
                        metaClassName="text-[11px]"
                      />
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold text-ink dark:text-slate-200">
                        {money(purchase.grandTotal)}
                      </p>
                      {due > 0 && !isIrdCancelled(purchase) ? (
                        <button
                          type="button"
                          className="mt-1 inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-200 dark:bg-rose-900/40 dark:text-rose-300 dark:hover:bg-rose-900/60"
                          onClick={() => openPayDialog(purchase)}
                        >
                          {money(due)} {t("common.due")}
                        </button>
                      ) : (
                        <p className="mt-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          {t("common.paid")}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className={`mt-3 flex items-center border-t border-secondary-200/50 pt-2.5 dark:border-slate-700/40 ${rowPayments.enabled ? "justify-between" : "justify-end"}`}>
                    {rowPayments.enabled ? (
                      <BillPaymentsToggle
                        open={rowPayments.isOpen(purchase.id)}
                        onToggle={() => rowPayments.toggle(purchase.id)}
                        controls={`purchase-payments-m-${purchase.id}`}
                      />
                    ) : null}
                    <ActionMenu actions={buildPurchaseActions(purchase)} />
                  </div>
                  {rowPayments.enabled && rowPayments.isOpen(purchase.id) ? (
                    <div id={`purchase-payments-m-${purchase.id}`} className="mt-3 rounded-xl bg-mist/60 p-3 dark:bg-slate-950/40">
                      <BillPaymentsList
                        type={getPurchaseEntryBillType(purchase)}
                        id={purchase.id}
                        refreshKey={`${purchase.amountReceived}|${purchase.status}|${purchase.updatedAt || ""}`}
                        onData={(payments) => rowPayments.remember(purchase.id, payments)}
                        showDetailsLink
                      />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop */}
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="text-xs uppercase text-ink">
              <tr>
                <th className="py-2 pr-4 text-left">{t("common.invoice")}</th>
                <th className="py-2 pr-4 text-left">
                  {t("purchases.transactionType")}
                </th>
                <th className="py-2 pr-4 text-left">{t("common.date")}</th>
                <th className="py-2 pr-4 text-left">{t("common.status")}</th>
                <th className="py-2 pr-4 text-left">
                  {t("purchases.supplier")}
                </th>
                <th className="py-2 pr-4 text-left">{t("common.payment")}</th>
                <th className="py-2 pr-4 text-right">{t("common.total")}</th>
                <th className="py-2 pr-4 text-right">
                  {t("purchases.totalPaid")}
                </th>
                <th className="py-2 pr-4 text-right">
                  {t("purchases.dueLabel")}
                </th>
                <th className="py-2 text-right">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {purchasesLoading && filteredPurchases.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-3 text-secondary-500">
                    {t("common.loading")}
                  </td>
                </tr>
              ) : pagedPurchases.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-3 text-secondary-500">
                    {t("purchases.noPurchases")}
                  </td>
                </tr>
              ) : (
                pagedPurchases.map((purchase) => {
                  const sn = getSupplierName(purchase);
                  const due = getPurchaseDueAmount(purchase);
                  const pm = getTransactionMeta(getPurchaseEntryType(purchase));
                  const PI = pm.icon;
                  return (
                    <Fragment key={purchase.id}>
                    <tr className="border-t border-secondary-200/70">
                      <td className="py-2.5 pr-4 font-medium text-ink dark:text-slate-200">
                        {cleanInvoiceNo(purchase.invoiceNo) || purchase.id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${pm.badgeClassName}`}
                        >
                          <PI size={12} />
                          {pm.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-ink-light dark:text-secondary-300">
                        <DateDisplay date={purchase.purchaseDate} format="ddd DD, MMM" />
                      </td>
                      <td className="py-2.5 pr-4">
                        {canManagePurchases && !isIrdLocked(purchase) && !isIrdCancelled(purchase) ? (
                          <button type="button" className="transition hover:opacity-75" onClick={() => openStatusDialog(purchase)}>
                            <StatusBadge status={purchase.status} locked={isIrdLocked(purchase)} />
                          </button>
                        ) : (
                          <StatusBadge status={purchase.status} locked={isIrdLocked(purchase)} />
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-ink-light dark:text-secondary-300">
                        {sn || <span className="text-secondary-400">—</span>}
                      </td>
                      <td className="py-2.5 pr-4">
                        <BillPaymentMethod source={purchase} payments={rowPayments.paymentsFor(purchase.id)} />
                        {rowPayments.enabled ? (
                          <BillPaymentsToggle
                            className="mt-1"
                            open={rowPayments.isOpen(purchase.id)}
                            onToggle={() => rowPayments.toggle(purchase.id)}
                            controls={`purchase-payments-${purchase.id}`}
                          />
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-semibold text-ink dark:text-slate-200">
                        {money(purchase.grandTotal)}
                      </td>
                      <td className="py-2.5 pr-4 text-right text-emerald-700 dark:text-emerald-400">
                        {money(purchase.amountReceived)}
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        {due > 0 && !isIrdCancelled(purchase) ? (
                          <button
                            type="button"
                            className="inline-flex items-center rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-200 dark:bg-rose-900/40 dark:text-rose-300 dark:hover:bg-rose-900/60"
                            onClick={() => openPayDialog(purchase)}
                          >
                            {money(due)} {t("common.due")}
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            {t("common.paid")}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <ActionMenu actions={buildPurchaseActions(purchase)} />
                      </td>
                    </tr>
                    {rowPayments.enabled && rowPayments.isOpen(purchase.id) ? (
                      <tr id={`purchase-payments-${purchase.id}`} className="bg-mist/50 dark:bg-slate-950/30">
                        <td colSpan={10} className="px-4 py-3">
                          <BillPaymentsList
                            className="max-w-2xl"
                            type={getPurchaseEntryBillType(purchase)}
                            id={purchase.id}
                            refreshKey={`${purchase.amountReceived}|${purchase.status}|${purchase.updatedAt || ""}`}
                            onData={(payments) => rowPayments.remember(purchase.id, payments)}
                            showDetailsLink
                          />
                        </td>
                      </tr>
                    ) : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          pageSize={pageSize}
          total={purchaseTotalKnown ? totalPurchases : null}
          hasNext={pagedPurchases.length >= pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          pageSizeOptions={TABLE_ROW_OPTIONS}
        />
      </div>

{/* ══════════════════════════════════════════
          INVOICE / BILL MODAL (View / Print / Thermal)
      ══════════════════════════════════════════ */}
      {invoiceOrder && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 p-4 pb-10 backdrop-blur-sm print:relative print:inset-auto print:overflow-visible print:bg-transparent print:p-0">
          <div className="relative mt-4 w-full max-w-3xl md:mt-8">
<div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setInvoiceOrder(null)}
                  >
                    ← Close
                  </button>
                  <button
                    type="button"
                    className={`btn ${!isThermalInvoice ? "btn-primary bg-primary text-white hover:bg-primary-600" : "btn-secondary"}`}
                    onClick={() => setIsThermalInvoice(false)}
                  >
                    Standard A4
                  </button>
                  <button
                    type="button"
                    className={`btn ${isThermalInvoice ? "btn-primary bg-primary text-white hover:bg-primary-600" : "btn-secondary"}`}
                    onClick={() => setIsThermalInvoice(true)}
                  >
                    Thermal POS
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isThermalInvoice ? <ReceiptPrinterButton className="btn-secondary" /> : null}
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={isThermalInvoice ? () => handlePrintThermal() : handlePrint}
                  >
{isThermalInvoice ? "Print Thermal" : "Download PDF"}
                  </button>
                </div>
              </div>
{!invoiceOrder || invoiceLoading ? (
              <div className="card flex items-center justify-center py-16">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
              </div>
            ) : isThermalInvoice ? (
              <div className="mx-auto max-w-[340px] overflow-hidden rounded-2xl border border-secondary-200 bg-white p-6 text-black shadow-sm">
                <div ref={thermalInvoicePrintRef}>
                  <ThermalReceipt
                    biz={bizSettings}
                    receiptType="Expense Receipt"
                    invoiceNo={cleanInvoiceNo(invoiceOrder.invoiceNo) || invoiceOrder.id?.slice(0, 8)}
                    date={<DateDisplay date={invoiceOrder.purchaseDate} format="MMMM D, YYYY" mode="inline" />}
                    partyName={getSupplierName(invoiceOrder) || "—"}
                    creatorName={getCreatorDisplayName(invoiceOrder)}
                    items={(invoiceOrder.PurchaseItems || []).map((item) => ({
                      description: item.Product?.name || item.description || "—",
                      quantity: item.quantity,
                      unitPrice: item.unitPrice,
                      lineTotal: item.lineTotal,
                    }))}
                    totals={{
                      subTotal: invoiceOrder.subTotal,
                      taxRate: getBillTaxRate(invoiceOrder),
                      taxTotal: invoiceOrder.taxTotal,
                      discountTotal: invoiceOrder.discountTotal,
                      grandTotal: invoiceOrder.grandTotal,
                      amountReceived: invoiceOrder.amountReceived,
                      dueAmount: getPurchaseDueAmount(invoiceOrder),
                    }}
                    reprintLabel={invoiceReprintLabel}
                  />
                </div>
              </div>
            ) : (
              <div
                ref={invoicePrintRef}
                className="print-area overflow-hidden rounded-3xl border border-secondary-200/70 bg-white shadow-sm dark:border-slate-800/70 dark:bg-slate-950"
              >
                {/* ── Header ── */}
                <div className="px-4 pt-0 sm:px-8">
                  <InvoiceHeader
                    biz={bizSettings}
                    invoiceType="Expense Bill"
                    invoiceNo={cleanInvoiceNo(invoiceOrder.invoiceNo) || invoiceOrder.id?.slice(0, 8)}
                    date={<DateDisplay date={invoiceOrder.purchaseDate} format="MMMM D, YYYY" mode="inline" />}
                    status={invoiceOrder.status}
                    statusColor="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                    reprintLabel={invoiceReprintLabel}
                  />
                </div>

                {/* ── Supplier + Notes ── */}
                <div className="border-b border-secondary-200/70 bg-mist/60 px-4 py-5 dark:border-slate-800/70 dark:bg-slate-900/30 sm:px-8">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-ink">
                        Supplier / Payee
                      </p>
                      <p className="font-semibold text-ink">
                        {getSupplierName(invoiceOrder) || "—"}
                      </p>
                      {invoiceOrder.partyPhone && (
                        <p className="mt-0.5 text-sm text-secondary-500">
                          {invoiceOrder.partyPhone}
                        </p>
                      )}
                      <p className="mt-2 text-sm text-secondary-500">
                        Created By:{" "}
                        <span className="font-medium text-ink">
                          {getCreatorDisplayName(invoiceOrder)}
                        </span>
                      </p>
                    </div>
                    {invoiceOrder.notes && (
                      <div>
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-ink">
                          Notes
                        </p>
                        <p className="whitespace-pre-wrap text-sm text-secondary-700 dark:text-secondary-400">
                          {invoiceOrder.notes}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* ── Line Items ── */}
                <div className="overflow-x-auto px-4 py-6 sm:px-8">
                  <table className="w-full min-w-[540px] text-sm">
                    <thead>
                      <tr className="border-b-2 border-secondary-200/70 dark:border-slate-700/70">
                        <th className="pb-3 text-left text-[10px] font-bold uppercase tracking-wider text-black">
                          Item
                        </th>
                        <th className="pb-3 text-right text-[10px] font-bold uppercase tracking-wider text-black">
                          Qty
                        </th>
                        <th className="pb-3 text-right text-[10px] font-bold uppercase tracking-wider text-black">
                          Rate
                        </th>
                        <th className="pb-3 text-right text-[10px] font-bold uppercase tracking-wider text-black">
                          Tax
                        </th>
                        <th className="pb-3 text-right text-[10px] font-bold uppercase tracking-wider text-black">
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                      {(invoiceOrder.PurchaseItems || []).map((item, idx) => (
                        <tr key={item.id || idx}>
                          <td className="py-3 pr-4 font-medium text-black">
                            {item.Product?.name || item.description || "—"}
                          </td>
                          <td className="py-3 text-right text-ink">
                            {Number(item.quantity || 0).toFixed(2)}
                          </td>
                          <td className="py-3 text-right text-black">
                            {money(item.unitPrice)}
                          </td>
                          <td className="py-3 text-right text-black">
                            {Number(item.taxRate || 0) > 0
                              ? `${Number(item.taxRate).toFixed(1)}%`
                              : "—"}
                          </td>
                          <td className="py-3 text-right font-semibold text-black">
                            {money(item.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* ── Totals ── */}
                <div className="border-t border-secondary-200/70 px-4 py-6 dark:border-slate-800/70 sm:px-8">
                  <div className="ml-auto max-w-xs space-y-2 text-sm">
                    {Number(invoiceOrder.subTotal || 0) > 0 && (
                      <div className="flex justify-between text-black">
                        <span>Subtotal</span>
                        <span>{money(invoiceOrder.subTotal)}</span>
                      </div>
                    )}
                    {Number(invoiceOrder.taxTotal || 0) > 0 && (
                      <div className="flex justify-between text-black">
                        <span>{formatTaxLabel(getBillTaxRate(invoiceOrder))}</span>
                        <span>{money(invoiceOrder.taxTotal)}</span>
                      </div>
                    )}
                    {Number(invoiceOrder.discountTotal || invoiceOrder.discount || 0) > 0 && (
                      <div className="flex justify-between text-rose-600 dark:text-rose-300">
                        <span>Discount</span>
                        <span>-{money(invoiceOrder.discountTotal || invoiceOrder.discount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-secondary-200/70 pt-3 font-bold text-black dark:border-slate-700 dark:text-white">
                      <span className="text-base">Grand Total</span>
                      <span className="text-lg">{money(invoiceOrder.grandTotal)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                      <span>Amount Paid</span>
                      <span className="font-semibold">{money(invoiceOrder.amountReceived)}</span>
                    </div>
                    {getPurchaseDueAmount(invoiceOrder) > 0 && (
                      <div className="flex justify-between rounded-xl bg-rose-50 px-4 py-2.5 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300">
                        <span className="font-semibold">Due Amount</span>
                        <span className="font-bold">{money(getPurchaseDueAmount(invoiceOrder))}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* ── Footer ── */}
                <div className="flex items-center justify-between border-t border-secondary-200/70 bg-mist/60 px-4 py-4 dark:border-slate-800/70 dark:bg-slate-900/30 sm:px-8">
                  <p className="text-xs text-black">Thank you for your business!</p>
                  <p className="text-xs text-black">
                    Printed {dayjs().format("D MMM YYYY")}
                  </p>
                </div>
              </div>
            )}
            {invoiceOrder?.id && !invoiceLoading && !isThermalInvoice ? (
              <BillPaymentHistoryCard
                className="mt-4"
                type={getPurchaseEntryType(invoiceOrder)}
                id={invoiceOrder.id}
                refreshKey={`${invoiceOrder.updatedAt || ''}|${invoiceOrder.amountReceived ?? ''}|${invoiceOrder.grandTotal ?? ''}`}
              />
            ) : null}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletePurchase)}
        onClose={closeDeleteDialog}
        onConfirm={handleDeletePurchase}
        description={
          deletePurchase
            ? t("purchases.deleteConfirm", {
                name: cleanInvoiceNo(deletePurchase.invoiceNo) || deletePurchase.id.slice(0, 8),
              })
            : t("common.confirmDelete")
        }
        confirming={
          Boolean(deletePurchase) && deletingPurchaseId === deletePurchase.id
        }
      />

      <Dialog
        isOpen={Boolean(cancelPurchase)}
        onClose={closeCancelDialog}
        title={t("purchases.cancelInvoice")}
        size="sm"
        showCloseButton={!(cancelPurchase && cancellingPurchaseId === cancelPurchase.id)}
        closeOnOverlayClick={!(cancelPurchase && cancellingPurchaseId === cancelPurchase.id)}
        footer={(
          <>
            <button
              type="button"
              className="btn-secondary w-full sm:w-auto"
              onClick={closeCancelDialog}
              disabled={Boolean(cancelPurchase && cancellingPurchaseId === cancelPurchase.id)}
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              onClick={handleCancelPurchase}
              disabled={Boolean(cancelPurchase && cancellingPurchaseId === cancelPurchase.id)}
            >
              {cancelPurchase && cancellingPurchaseId === cancelPurchase.id
                ? t("common.loading")
                : t("purchases.confirmCancelInvoice")}
            </button>
          </>
        )}
      >
        <div className="space-y-3">
          <p className="text-sm leading-6 text-secondary-700">
            {cancelPurchase
              ? t("purchases.cancelConfirm", {
                  name: cleanInvoiceNo(cancelPurchase.invoiceNo) || cancelPurchase.id.slice(0, 8),
                })
              : ""}
          </p>
          <div className="space-y-1">
            <label className="label" htmlFor="purchase-cancel-reason">
              {t("purchases.cancelReason")}
            </label>
            <textarea
              id="purchase-cancel-reason"
              className="input min-h-[96px] resize-none"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder={t("purchases.cancelReasonPlaceholder")}
              disabled={Boolean(cancelPurchase && cancellingPurchaseId === cancelPurchase.id)}
            />
          </div>
        </div>
      </Dialog>

      {/* ── Status Update Dialog ── */}
      {statusDialog && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => { if (e.target === e.currentTarget) closeStatusDialog(); }}
        >
          <div className="w-full max-w-sm rounded-t-3xl bg-white shadow-2xl dark:bg-slate-950 sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-secondary-200/70 px-6 py-4 dark:border-slate-800/70">
              <h2 className="font-serif text-xl text-ink">{t("services.updateStatus") || "Update Status"}</h2>
              <button type="button" onClick={closeStatusDialog} className="rounded-xl p-2 text-secondary-400 hover:bg-secondary-100 dark:hover:bg-slate-800">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-4 p-6">
              {statusError ? <Notice title={statusError} tone="error" /> : null}
              <div className="rounded-xl bg-mist p-3 text-sm dark:bg-slate-900/60">
                <p className="font-semibold text-ink dark:text-slate-200">{cleanInvoiceNo(statusDialog.invoiceNo) || statusDialog.id.slice(0, 8)}</p>
              </div>
              <div className="space-y-2">
                {PURCHASE_STATUS_STEPS.map((step) => {
                  const isSelected = newStatus === step.value;
                  return (
                    <button
                      key={step.value}
                      type="button"
                      onClick={() => setNewStatus(step.value)}
                      className={`flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition ${isSelected ? step.selectedClass : "border-secondary-200 bg-white dark:border-slate-700 dark:bg-slate-900"}`}
                    >
                      <span className={`h-3 w-3 shrink-0 rounded-full ${step.dotClass}`} />
                      <div className="flex-1">
                        <p className="font-semibold text-ink dark:text-slate-200">{step.label}</p>
                        <p className="text-xs text-secondary-500">{step.desc}</p>
                      </div>
                      {isSelected && <Check size={16} className={step.checkClass} />}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row">
                <button type="button" className="btn-ghost flex-1" onClick={closeStatusDialog}>{t("common.cancel")}</button>
                <button type="button" className="btn-primary flex-1" onClick={handleUpdateStatus} disabled={newStatus === statusDialog.status}>
                  {t("services.updateStatus") || "Update Status"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
