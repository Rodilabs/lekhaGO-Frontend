import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";

import { Link, useNavigate } from "react-router-dom";
import PageHeader from "../../components/layout/PageHeader";
import Notice from "../../components/ui/Notice";
import RefreshButton from "../../components/ui/RefreshButton.jsx";
import PaymentMethodFields from "../../components/form/PaymentMethodFields.jsx";
import PaymentTypeSummary from "../../components/form/PaymentTypeSummary.jsx";
import ActionMenu from '../../components/ui/ActionMenu.jsx';
import FlexibleDateInput from '../../components/form/FlexibleDateInput.jsx';
import DateDisplay from '../../components/form/DateDisplay.jsx';
import PartyFilterSelect from '../../components/parties/PartyFilterSelect.jsx';
import Avatar from "../../components/ui/Avatar.jsx";
import FileUpload from "../../components/form/FileUpload.jsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import ConfirmDialog from "../../components/ui/ConfirmDialog.jsx";
import { api } from "../../lib/api";
// import { useAuth } from "../../lib/auth.jsx";
import { useI18n } from "../../lib/i18n.jsx";
import dayjs, { todayISODate } from "../../lib/dates/datetime";
import {
  getPartyBalanceMeta,
  getStatementRunningBalanceMeta,
  getStatementTypeLabel,
  normalizePartyStatementResponse,
  toAmount,
} from "../../lib/money/partyBalances.js";
import { toPartyLookupOption } from '../../lib/lookups.js';
import { usePartyStore } from "../../stores/parties";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useBusinessSettings } from "../../lib/business/businessSettings.jsx";
import PartyBillModal from "./PartyBillModal.jsx";
import PartyServiceBillModal from "./PartyServiceBillModal.jsx";
import PartyItemsSection from "../../components/accounts/PartyItemsSection.jsx";
import PartyGoldLoansSection from "../../components/goldLoans/PartyGoldLoansSection.jsx";
import {
  Plus,
  Bell,
  Search,
  Filter,
  ChevronDown,
  MessageCircle, Pencil,
  ArrowUp,
  ArrowDown,
  Trash2,
  Eye,
} from "lucide-react";
import { buildPaymentPayload, requiresBankSelection } from "../../lib/money/payments";
import { normalizePaymentType } from "../../lib/money/paymentType";
import { getDueWhatsAppMessage, getWhatsAppLink } from "../../lib/integrations/whatsapp.js";
import { useWhatsAppSender } from "@/hooks/useWhatsAppSender";
import useSubmitOnce from "@/hooks/useSubmitOnce.js";
import useDraftKey from "@/hooks/useDraftKey.js";

const emptyForm = {
  name: "",
  phone: "",
  email: "",
  address: "",
  pan: "",
  type: "customer",
  openingBalance: 0,
  asOfDate: "",
  balanceType: "receive",
  avatarUrl: "",
};

const makeEmptyTx = () => ({
  partyId: "",
  direction: "give",
  amount: "",
  txDate: todayISODate(),
  note: "",
  paymentMethod: "cash",
  bankId: "",
  serviceId: "",
});

const txInitialState = {
  isOpen: false,
  mode: "creating", // creating | editing
  editingTxId: null,
  form: makeEmptyTx(),
  status: { type: "info", message: "" },
  loading: false,
  pendingServices: [],
  pendingServicesLoading: false,
};

function txReducer(state, action) {
  switch (action.type) {
    case "OPEN_CREATE": {
      const { partyId, form } = action.payload || {};
      return {
        ...state,
        isOpen: true,
        mode: "creating",
        editingTxId: null,
        form: {
          ...makeEmptyTx(),
          ...(form || {}),
          partyId: partyId ?? form?.partyId ?? "",
        },
        status: { type: "info", message: "" },
        loading: false,
        pendingServices: [],
        pendingServicesLoading: false,
      };
    }
    case "OPEN_EDIT": {
      const { row, partyId } = action.payload || {};

      // Direction mapping for all editable types
      const directionMap = {
        sale: "receive",
        service: "receive",
        purchase: "give",
        payment_in: "receive",
        payment_out: "give",
      };

      // payment rows store amount; sale/service/purchase store totalAmount
      const isPayment =
        row?.type === "payment_in" || row?.type === "payment_out";
      const resolvedAmount = isPayment ? row?.amount : row?.totalAmount;

      // Normalize payment data from the row (handles both flat and nested paymentType formats)
      const paymentInfo = normalizePaymentType(row);

      return {
        ...state,
        isOpen: true,
        mode: "editing",
        editingTxId: row?.id ?? null,
        form: {
          partyId: partyId ?? "",
          direction: directionMap[row?.type] ?? "give",
          amount: toAmount(resolvedAmount ?? 0),
          txDate: toDateInputValue(row?.date || row?.txDate || row?.createdAt),
          note: row?.note || "",
          paymentMethod: paymentInfo.method || "cash",
          bankId: paymentInfo.bankId || "",
          serviceId: "",
          _rowType: row?.type ?? "",
        },
        status: { type: "info", message: "" },
        loading: false,
        pendingServices: [],
        pendingServicesLoading: false,
      };
    }
    case "CLOSE": {
      return {
        ...state,
        isOpen: false,
        mode: "creating",
        editingTxId: null,
        form: makeEmptyTx(),
        status: { type: "info", message: "" },
        loading: false,
        pendingServices: [],
        pendingServicesLoading: false,
      };
    }
    case "SET_PENDING_SERVICES_LOADING": {
      return { ...state, pendingServicesLoading: action.payload };
    }
    case "LOAD_PENDING_SERVICES_SUCCESS": {
      return { ...state, pendingServices: action.payload || [] };
    }
    case "SET_STATUS": {
      return { ...state, status: action.payload };
    }
    case "SET_LOADING": {
      return { ...state, loading: action.payload };
    }
    case "SET_FORM_FIELD": {
      const { name, value } = action.payload || {};
      return {
        ...state,
        form: {
          ...state.form,
          [name]: value,
        },
      };
    }
    case "PATCH_FORM": {
      return {
        ...state,
        form: {
          ...state.form,
          ...(action.payload || {}),
        },
      };
    }
    default:
      return state;
  }
}

const TX_PAGE_SIZE = 10;
const PARTY_PAGE_SIZE = 20;
const SUCCESS_NOTICE_TIMEOUT_MS = 3000;

// Row types that have a corresponding update API on the backend
const EDITABLE_TX_TYPES = new Set([
  "payment_in",
  "payment_out",
]);

function formatTransactionDate(value) {
  if (!value) return "-";
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  const dateStr = match ? match[0] : value;
  const parsed = dayjs(dateStr);
  return parsed.isValid() ? parsed.format("DD/MM/YYYY") : value;
}

function toDateInputValue(value) {
  if (!value) return todayISODate();
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  const dateStr = match ? match[0] : value;
  const parsed = dayjs(dateStr);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : todayISODate();
}

function isEditableTransactionRow(row) {
  if (row?.note === 'Opening Balance') return false;
  return row?.type === 'payment_in' || row?.type === 'payment_out';
}

function getTransactionViewPath(row) {
  if (!row?.id || row?.note === "Opening Balance") return null;

  switch (row.type) {
    case "sale":
      return `/app/invoice/sales/${row.id}`;
    case "purchase":
    case "expense":
      return `/app/invoice/purchases/${row.id}`;
    case "service":
      return `/app/services`;
    default:
      return null;
  }
}

function getStatementBadgeClass(type) {
  const classes = {
    sale: "bg-emerald-100 text-emerald-700",
    service: "bg-sky-100 text-sky-700",
    purchase: "bg-amber-100 text-amber-700",
    expense: "bg-rose-100 text-rose-700",
    payment_in: "bg-teal-100 text-teal-700",
    payment_out: "bg-red-500 text-white",
  };

  return classes[type] || "bg-secondary-100 text-secondary-700";
}

function getStatementRowTitle(row, t) {
  const reference = row.referenceNo || row.id?.slice(0, 8) || "-";

  switch (row.type) {
    case "sale":
      return `${t("parties.salesInvoice")} `;
    case "service":
      return `${t("parties.serviceOrder")} `;
    case "purchase":
      return `${t("parties.purchaseBill")} `;
    case "expense":
      return `${t("purchases.expense")} `;
    case "payment_in":
      return `Received`;
    case "payment_out":
      return `Given `;
    default:
      return reference;
  }
}

function getStatementAmountFields(row, t) {
  if (row.type === "payment_in" || row.type === "payment_out") {
    return {
      primaryLabel: t("ledger.amount"),
      primaryValue: toAmount(row.amount),
      secondaryLabel: null,
      secondaryValue: null,
      tertiaryLabel: null,
      tertiaryValue: null,
    };
  }

  return {
    primaryLabel: t("common.total"),
    primaryValue: toAmount(row.totalAmount),
    secondaryLabel: t("common.paid"),
    secondaryValue: toAmount(row.paidAmount),
    tertiaryLabel: t("common.due"),
    tertiaryValue: toAmount(row.dueAmount),
  };
}

function mergeUniqueParties(existing = [], incoming = []) {
  const seen = new Set();
  const merged = [];

  [...existing, ...incoming].forEach((party) => {
    if (!party?.id || seen.has(party.id)) return;
    seen.add(party.id);
    merged.push(party);
  });

  return merged;
}

function statementRowKey(row) {
  return `${row?.type || "row"}-${row?.id || ""}`;
}

function mergeUniqueStatementRows(existing = [], incoming = []) {
  const seen = new Set();
  const merged = [];

  [...existing, ...incoming].forEach((row) => {
    const key = statementRowKey(row);
    if (!row?.id || seen.has(key)) return;
    seen.add(key);
    merged.push(row);
  });

  return merged;
}

export default function Parties() {
  // const { canManageFeature } = useAuth();
  const { t } = useI18n();
  const whatsAppSender = useWhatsAppSender();
  const { settings: bizSettings } = useBusinessSettings();
  const canManageParties = true;
  const navigate = useNavigate();

  const money = (value) =>
    t("currency.formatted", {
      symbol: t("currency.symbol"),
      amount: Number(value || 0).toFixed(2),
    });

  const [billView, setBillView] = useState(null);
  const [serviceBill, setServiceBill] = useState(null);
  const {
    upsert: upsertParty,
    remove: removeParty,
    invalidate: invalidateParties,
  } = usePartyStore();

  const [parties, setParties] = useState([]);
  const [loadingParties, setLoadingParties] = useState(false);
  const [listError, setListError] = useState("");
  const [partyReloadKey, setPartyReloadKey] = useState(0);
  const [refreshingParties, setRefreshingParties] = useState(false);
  const [txSortOrder, setTxSortOrder] = useState("desc");

  const [statementData, setStatementData] = useState(() =>
    normalizePartyStatementResponse(),
  );
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementError, setStatementError] = useState("");
  const [statementReloadKey, setStatementReloadKey] = useState(0);

  const [form, setForm] = useState(emptyForm);
  const [status, setStatus] = useState({ type: "info", message: "" });

  useEffect(() => {
    if (status.type !== "success" && status.type !== "error") return;
    const timer = setTimeout(
      () => setStatus({ type: "info", message: "" }),
      3000,
    );
    return () => clearTimeout(timer);
  }, [status]);

  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [filterType, setFilterType] = useState("all");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 300);
  const [selectedId, setSelectedId] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [txState, dispatchTx] = useReducer(txReducer, txInitialState);
  const [selectedTxPartyOption, setSelectedTxPartyOption] = useState(null);
  const [deleteParty, setDeleteParty] = useState(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteTx, setDeleteTx] = useState(null);
  const [deleteTxSubmitting, setDeleteTxSubmitting] = useState(false);
  const [partyTotal, setPartyTotal] = useState(0);
  const [loadingMoreParties, setLoadingMoreParties] = useState(false);
  const [partyHasMore, setPartyHasMore] = useState(false);
  const [loadingMoreTx, setLoadingMoreTx] = useState(false);
  const [txHasMore, setTxHasMore] = useState(false);
  const partyListScrollRef = useRef(null);
  const partyListSentinelRef = useRef(null);
  const partyDetailRef = useRef(null);
  const txSectionRef = useRef(null);
  const txListScrollRef = useRef(null);
  const txListSentinelRef = useRef(null);
  const partyListSessionRef = useRef(0);
  const txListSessionRef = useRef(0);
  const txLoadingMoreRef = useRef(false);
  const submitPartyRequestRef = useRef(false);
  const saveAndNewRef = useRef(false);
  const supportsIntersectionObserver =
    typeof IntersectionObserver !== "undefined";

  useEffect(() => {
    if (status.type !== "success" || !status.message) return undefined;

    const timerId = window.setTimeout(() => {
      setStatus((current) =>
        current.type === "success" && current.message === status.message
          ? { type: "info", message: "" }
          : current,
      );
    }, SUCCESS_NOTICE_TIMEOUT_MS);

    return () => window.clearTimeout(timerId);
  }, [status.message, status.type]);

  const loadPartyPage = useCallback(
    async ({
      offset = 0,
      append = false,
      session = partyListSessionRef.current,
      force = false,
    } = {}) => {
      const search = debouncedQuery.trim();
      const requestParams = {
        limit: PARTY_PAGE_SIZE,
        offset,
        ...(search ? { search } : {}),
        ...(filterType !== "all" ? { type: filterType } : {}),
      };

      if (append) {
        setLoadingMoreParties(true);
      } else {
        setLoadingParties(true);
        setListError("");
      }

      try {
        const data = await api.listParties(requestParams, { force });

        if (session !== partyListSessionRef.current) return;

        const nextItems = data?.items || [];
        const total = Number(data?.total ?? nextItems.length);
        const pageFilled = nextItems.length === PARTY_PAGE_SIZE;

        setListError("");
        setParties((previous) =>
          append ? mergeUniqueParties(previous, nextItems) : nextItems,
        );
        setPartyTotal(total);
        setPartyHasMore(
          nextItems.length > 0 &&
            (offset + nextItems.length < total || pageFilled),
        );

        if (!append && nextItems[0]?.id) {
          setSelectedId(
            (currentSelectedId) => currentSelectedId || nextItems[0].id,
          );
        }
      } catch (err) {
        if (session !== partyListSessionRef.current) return;

        setListError(err.message);
        setPartyHasMore(false);

        if (!append) {
          setParties([]);
          setPartyTotal(0);
        }
      } finally {
        if (session !== partyListSessionRef.current) return;

        if (append) {
          setLoadingMoreParties(false);
        } else {
          setLoadingParties(false);
        }
      }
    },
    [debouncedQuery, filterType],
  );

  const refreshParties = async () => {
    if (refreshingParties) return;

    const session = partyListSessionRef.current + 1;
    partyListSessionRef.current = session;

    setRefreshingParties(true);
    if (partyListScrollRef.current) {
      partyListScrollRef.current.scrollTop = 0;
    }

    setParties([]);
    setPartyTotal(0);
    setPartyHasMore(false);
    setLoadingMoreParties(false);

    try {
      await loadPartyPage({ offset: 0, append: false, session, force: true });
    } finally {
      if (session === partyListSessionRef.current) {
        setRefreshingParties(false);
      }
    }
  };

  useEffect(() => {
    const session = partyListSessionRef.current + 1;
    partyListSessionRef.current = session;
    if (partyListScrollRef.current) {
      partyListScrollRef.current.scrollTop = 0;
    }
    setParties([]);
    setPartyTotal(0);
    setPartyHasMore(false);
    setLoadingMoreParties(false);
    loadPartyPage({ offset: 0, append: false, session });
  }, [debouncedQuery, filterType, partyReloadKey, loadPartyPage]);

  useEffect(() => {
    const root = partyListScrollRef.current;
    const sentinel = partyListSentinelRef.current;

    if (
      !supportsIntersectionObserver ||
      !root ||
      !sentinel ||
      !partyHasMore ||
      loadingParties ||
      loadingMoreParties
    ) {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry?.isIntersecting) return;

        loadPartyPage({
          offset: parties.length,
          append: true,
          session: partyListSessionRef.current,
        });
      },
      {
        root,
        rootMargin: "160px 0px",
        threshold: 0.1,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    loadPartyPage,
    loadingMoreParties,
    loadingParties,
    partyHasMore,
    parties.length,
    supportsIntersectionObserver,
  ]);

  useEffect(() => {
    if (loadingParties && parties.length === 0) {
      return;
    }

    if (!parties.length) {
      setSelectedId(null);
      return;
    }

    if (!selectedId) {
      setSelectedId(parties[0].id);
    } else if (!parties.find((party) => party.id === selectedId)) {
      // If selected party is not in list, keep the selectedId but don't auto-change
    }
  }, [loadingParties, parties, selectedId]);

  const applyStatementParty = useCallback(
    (party) => {
      if (!party?.id) return;

      upsertParty(party);
      setParties((prev) =>
        prev.map((item) => (item.id === party.id ? { ...item, ...party } : item)),
      );
    },
    [upsertParty],
  );

  const loadStatementPage = useCallback(
    async ({
      offset = 0,
      append = false,
      session = txListSessionRef.current,
    } = {}) => {
      if (!selectedId) {
        txLoadingMoreRef.current = false;
        setStatementData(normalizePartyStatementResponse());
        setStatementError("");
        setTxHasMore(false);
        setStatementLoading(false);
        setLoadingMoreTx(false);
        return;
      }

      if (append) {
        if (txLoadingMoreRef.current) return;
        txLoadingMoreRef.current = true;
        setLoadingMoreTx(true);
      } else {
        txLoadingMoreRef.current = false;
        setStatementData(normalizePartyStatementResponse());
        setStatementLoading(true);
        setStatementError("");
        setTxHasMore(false);
      }

      try {
        const data = await api.partyStatement({
          partyId: selectedId,
          limit: TX_PAGE_SIZE,
          offset,
          order: txSortOrder,
        });

        if (session !== txListSessionRef.current) return;

        const normalized = normalizePartyStatementResponse(data);
        const nextItems = normalized.rows;
        const total = Number(normalized.summary.totalRows ?? nextItems.length);

        setStatementError("");
        setStatementData((previous) =>
          append
            ? {
                ...normalized,
                rows: mergeUniqueStatementRows(previous.rows, nextItems),
              }
            : normalized,
        );
        setTxHasMore(offset + nextItems.length < total);
        applyStatementParty(normalized.party);
      } catch (err) {
        if (session !== txListSessionRef.current) return;

        setStatementError(err.message);

        if (!append) {
          setStatementData(normalizePartyStatementResponse());
          setTxHasMore(false);
        }
      } finally {
        if (session !== txListSessionRef.current) return;

        if (append) {
          txLoadingMoreRef.current = false;
          setLoadingMoreTx(false);
        } else {
          setStatementLoading(false);
        }
      }
    },
    [applyStatementParty, selectedId, txSortOrder],
  );

  useEffect(() => {
    const session = txListSessionRef.current + 1;
    txListSessionRef.current = session;

    if (txListScrollRef.current) {
      txListScrollRef.current.scrollTop = 0;
    }

    txLoadingMoreRef.current = false;
    setLoadingMoreTx(false);
    setTxHasMore(false);
    loadStatementPage({ offset: 0, append: false, session });
  }, [loadStatementPage, selectedId, statementReloadKey, txSortOrder]);

  useEffect(() => {
    const root = txListScrollRef.current;
    const sentinel = txListSentinelRef.current;

    if (
      !supportsIntersectionObserver ||
      !root ||
      !sentinel ||
      !txHasMore ||
      statementLoading ||
      loadingMoreTx ||
      statementError
    ) {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry?.isIntersecting) return;

        loadStatementPage({
          offset: statementData.rows.length,
          append: true,
          session: txListSessionRef.current,
        });
      },
      {
        root,
        rootMargin: "120px 0px",
        threshold: 0.1,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    loadStatementPage,
    loadingMoreTx,
    statementData.rows.length,
    statementError,
    statementLoading,
    supportsIntersectionObserver,
    txHasMore,
  ]);


  const selectedParty = useMemo(
    () => parties.find((party) => party.id === selectedId) || null,
    [parties, selectedId],
  );
  const selectedPartyView =
    selectedParty || statementData.party
      ? { ...(selectedParty || {}), ...(statementData.party || {}) }
      : null;
  const selectedBalanceMeta = getPartyBalanceMeta(
    selectedPartyView?.currentAmount,
    t,
  );
  const selectedPartyHasDue = selectedBalanceMeta.absoluteAmount > 0;
  const selectedPartyWhatsAppMessage = getDueWhatsAppMessage(
    selectedPartyView?.name,
    selectedPartyHasDue
      ? t("currency.formatted", {
          symbol: t("currency.symbol"),
          amount: selectedBalanceMeta.absoluteAmount.toFixed(2),
        })
      : "",
    whatsAppSender,
  );
  const selectedPartyWhatsAppLink = getWhatsAppLink(
    selectedPartyView?.phone,
    selectedPartyWhatsAppMessage,
  );
  const partySummaryCards = [
    {
      key: "sales-and-services",
      label: t("dashboard.salesAndServices"),
      total:
        statementData.summary.totalSales + statementData.summary.totalServices,
      due: statementData.summary.salesDue + statementData.summary.servicesDue,
    },
    {
      key: "purchases",
      label: t("ledger.purchase"),
      total: statementData.summary.totalPurchases,
      due: statementData.summary.purchasesDue,
    },
    {
      key: "expenses",
      label: t("purchases.expense"),
      total: statementData.summary.totalExpenses,
      due: statementData.summary.expensesDue,
    },
  ];

  const handleChange = (event) => {
    const { name, value } = event.target;
    const nextValue = name === "phone" ? value.replace(/\D/g, "") : value;
    setForm((prev) => ({ ...prev, [name]: nextValue }));
  };

  const openCreate = () => {
    if (!canManageParties) return;
    setEditingId(null);
    setForm(emptyForm);
    setIsOpen(true);
  };

  const openEdit = (party) => {
    if (!canManageParties) return;
    setStatus({ type: "info", message: "" });
    setEditingId(party.id);
    setForm({
      name: party.name || "",
      phone: party.phone || "",
      email: party.email || "",
      address: party.address || "",
      pan: party.pan || "",
      type: party.type || "customer",
      openingBalance: party.openingBalance || 0,
      asOfDate: party.asOfDate || "",
      balanceType: party.balanceType || "receive",
      avatarUrl: party.avatarUrl || "",
    });
    setIsOpen(true);
  };

  const closeDialog = () => {
    setIsOpen(false);
    setEditingId(null);
    setForm(emptyForm);
  };

  const loadPendingServiceTransactions = async (partyId) => {
    if (!partyId) {
      dispatchTx({
        type: "LOAD_PENDING_SERVICES_SUCCESS",
        payload: [],
      });
      return;
    }

    dispatchTx({ type: "SET_PENDING_SERVICES_LOADING", payload: true });

    try {
      const data = await api.partyStatement({
        partyId,
        type: "service",
        limit: 100,
        offset: 0,
      });
      const normalized = normalizePartyStatementResponse(data);
      dispatchTx({
        type: "LOAD_PENDING_SERVICES_SUCCESS",
        payload: normalized.rows.filter(
          (row) => row.type === "service" && toAmount(row.dueAmount) > 0,
        ),
      });
    } catch (err) {
      dispatchTx({
        type: "SET_STATUS",
        payload: { type: "error", message: err.message },
      });
    } finally {
      dispatchTx({
        type: "SET_PENDING_SERVICES_LOADING",
        payload: false,
      });
    }
  };

  const openTxDialog = async () => {
    if (!canManageParties) return;
    if (txState.pendingServicesLoading) return;
    if (!selectedPartyView?.id) return;

    const nextPartyOption = toPartyLookupOption(selectedPartyView);
    setSelectedTxPartyOption(nextPartyOption);

    dispatchTx({
      type: "OPEN_CREATE",
      payload: { partyId: selectedPartyView.id },
    });

    await loadPendingServiceTransactions(selectedPartyView.id);
  };

  const openEditTransaction = async (row) => {
    if (!EDITABLE_TX_TYPES.has(row?.type) || row?.note === 'Opening Balance') return;

    const nextParty = {
      id: row.partyId || selectedPartyView?.id || "",
      name: row.partyName || selectedPartyView?.name || "",
      phone: row.partyPhone || selectedPartyView?.phone || "",
      type: row.partyType || selectedPartyView?.type || "both",
      currentAmount: row.currentAmount ?? selectedPartyView?.currentAmount ?? null,
    };

    setSelectedTxPartyOption(nextParty.id ? toPartyLookupOption(nextParty) : null);

    dispatchTx({
      type: "OPEN_EDIT",
      payload: {
        row,
        partyId: nextParty.id,
      },
    });

    await loadPendingServiceTransactions(nextParty.id);
  };

  const openEditTxDialog = async (row) => {
    if (!canManageParties) return;
    if (!row?.id || !isEditableTransactionRow(row)) return;

    await openEditTransaction(row);
  };

  const openBill = async (row) => {
    if (!row?.id) return;
    if (row.type === "service") {
      setServiceBill(row);
      return;
    }
    const isSale = row.type === "sale";
    if (!isSale && row.type !== "purchase" && row.type !== "expense") return;
    setBillView(null);
    try {
      const full = isSale
        ? await api.getSale(row.id)
        : await api.getPurchase(row.id);
      setBillView({ record: full, type: isSale ? "sale" : "purchase" });
    } catch {
      setBillView({ record: row, type: isSale ? "sale" : "purchase" });
    }
  };


  const closeTxDialog = () => {
    setSelectedTxPartyOption(null);
    dispatchTx({ type: "CLOSE" });
  };

  const handleTxChange = (event) => {
    const { name, value } = event.target;
    dispatchTx({
      type: "SET_FORM_FIELD",
      payload: { name, value },
    });
  };

  const handleTxPartyChange = (option) => {
    setSelectedTxPartyOption(option || null);
    dispatchTx({
      type: "SET_FORM_FIELD",
      payload: { name: "partyId", value: option?.value || "" },
    });
  };

  const closeDeleteDialog = () => {
    if (deleteSubmitting) return;
    setDeleteParty(null);
  };

  const handleDelete = async () => {
    if (!canManageParties) return;
    if (!deleteParty) return;
    if (deleteSubmitting) return;

    setDeleteSubmitting(true);
    try {
      await api.deleteParty(deleteParty.id);
      removeParty(deleteParty.id);
      invalidateParties();
      setStatus({ type: "success", message: t("parties.messages.deleted") });
      if (selectedId === deleteParty.id) {
        setSelectedId(null);
      }
      setPartyReloadKey((prev) => prev + 1);
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setDeleteSubmitting(false);
      setDeleteParty(null);
    }
  };

  const closeDeleteTxDialog = () => {
    if (deleteTxSubmitting) return;
    setDeleteTx(null);
  };

  const handleDeleteTx = async () => {
    if (!canManageParties) return;
    if (!deleteTx || deleteTx.note === 'Opening Balance') return;
    if (deleteTxSubmitting) return;

    setDeleteTxSubmitting(true);
    try {
      await api.deletePartyTransaction(deleteTx.id);
      invalidateParties();
      setPartyReloadKey((prev) => prev + 1);
      setStatementReloadKey((prev) => prev + 1);
      setStatus({ type: "success", message: t("parties.messages.transactionDeleted") });
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setDeleteTxSubmitting(false);
      setDeleteTx(null);
    }
  };

  const submitParty = async (keepOpen = false) => {
    if (!canManageParties) {
      setStatus({
        type: "error",
        message: t("staffManagement.permissionError"),
      });
      return;
    }
    if (submitPartyRequestRef.current) return;

    const phoneDigits = String(form.phone || "").replace(/\D/g, "");
    if (form.phone && phoneDigits.length < 10) {
      setStatus({ type: "error", message: t("errors.phoneMinDigits") });
      return;
    }

    submitPartyRequestRef.current = true;
    setLoading(true);
    setStatus({ type: "info", message: "" });

    try {
      const saved = editingId
        ? await api.updateParty(editingId, form)
        : await api.createParty(form);

      const resolvedParty = saved?.id ? saved : { ...form, id: editingId };

      if (resolvedParty?.id) {
        upsertParty(resolvedParty);
        setParties((prev) => {
          const index = prev.findIndex((p) => p.id === resolvedParty.id);
          if (index >= 0) {
            const next = [...prev];
            next[index] = { ...next[index], ...resolvedParty };
            return next;
          }
          return [resolvedParty, ...prev];
        });
        setStatementData((prev) => ({
          ...prev,
          party: prev.party ? { ...prev.party, ...resolvedParty } : resolvedParty,
        }));
        setSelectedId(resolvedParty.id);
        setStatementReloadKey((prev) => prev + 1);
      }

      invalidateParties();
      setPartyReloadKey((prev) => prev + 1);
      setStatus({
        type: "success",
        message: editingId
          ? t("parties.messages.updated")
          : t("parties.messages.created"),
      });

      if (keepOpen) {
        setForm(emptyForm);
      } else {
        closeDialog();
      }
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      submitPartyRequestRef.current = false;
      setLoading(false);
    }
  };

  // One save at a time: a double click or a slow connection must never
  // send the same bill twice.
  const [runSaveOnce, saveOnceBusy, isSaveRunning] = useSubmitOnce();
  // One key per bill being entered, so a retry can never save it twice.
  const saveWithDraftKey = useDraftKey();
  const submitTransaction = (...args) => {
    args[0]?.preventDefault?.();
    return runSaveOnce(() => submitTransactionOnce(...args));
  };
  const submitTransactionOnce = async (event) => {
    event.preventDefault();

    if (!canManageParties) {
      dispatchTx({
        type: "SET_STATUS",
        payload: {
          type: "error",
          message: t("staffManagement.permissionError"),
        },
      });
      return;
    }

    if (txState.loading) return;
    if (!txState.form.partyId) return;

    dispatchTx({ type: "SET_LOADING", payload: true });
    dispatchTx({ type: "SET_STATUS", payload: { type: "info", message: "" } });

    try {
      const amount = toAmount(txState.form.amount);

      if (!amount || amount <= 0) {
        dispatchTx({
          type: "SET_STATUS",
          payload: { type: "error", message: "Amount must be greater than 0" },
        });
        dispatchTx({ type: "SET_LOADING", payload: false });
        return;
      }

      if (requiresBankSelection(txState.form, amount)) {
        dispatchTx({
          type: "SET_STATUS",
          payload: { type: "error", message: t("payments.bankRequired") },
        });
        dispatchTx({ type: "SET_LOADING", payload: false });
        return;
      }

      const paymentPayload = buildPaymentPayload(
        {
          paymentMethod: txState.form.paymentMethod,
          bankId: txState.form.bankId,
          paymentNote: txState.form.note,
        },
        {
          noteKey: "note",
          includeEmptyBankId: Boolean(txState.editingTxId),
        },
      );

      const payload = {
        partyId: txState.form.partyId,
        direction: txState.form.direction,
        amount,
        txDate: txState.form.txDate,
        ...paymentPayload,
      };

      let savedTransaction;
      if (txState.editingTxId) {
        const rowType = txState.form._rowType;
        if (rowType === "sale") {
          savedTransaction = await api.updateSale(txState.editingTxId, {
            partyId: payload.partyId,
            saleDate: payload.txDate,
            notes: txState.form.note,
            amountReceived: amount,
            ...paymentPayload,
          });
        } else if (rowType === "service") {
          savedTransaction = await api.updateService(txState.editingTxId, {
            partyId: payload.partyId,
            notes: txState.form.note,
            receivedTotal: amount,
            ...paymentPayload,
          });
        } else if (rowType === "purchase") {
          savedTransaction = await api.updatePurchase(txState.editingTxId, {
            partyId: payload.partyId,
            purchaseDate: payload.txDate,
            notes: txState.form.note,
            amountReceived: amount,
            ...paymentPayload,
          });
        } else if (rowType === "payment_in" || rowType === "payment_out") {
          savedTransaction = await api.updatePartyTransaction(txState.editingTxId, payload);
        } else {
          throw new Error(`Editing "${rowType}" transactions is not supported`);
        }
      } else {
        savedTransaction = await saveWithDraftKey((idempotencyKey) => api.createPartyTransaction(payload, { idempotencyKey }));
      }

      const nextPartyId = String(savedTransaction?.partyId || payload.partyId || '');
      invalidateParties();
      setPartyReloadKey((prev) => prev + 1);

      if (nextPartyId) {
        if (nextPartyId !== selectedId) {
          setSelectedId(nextPartyId);
        } else {
          // Same party — just refresh the statement without changing page or selectedId
          setStatementReloadKey((prev) => prev + 1);
        }
      }

      if (saveAndNewRef.current) {
        dispatchTx({
          type: "PATCH_FORM",
          payload: {
            amount: "",
            note: "",
            bankId: "",
            paymentMethod: "cash",
          },
        });
        dispatchTx({
          type: "SET_STATUS",
          payload: {
            type: "success",
            message: t("parties.messages.transactionSaved"),
          },
        });
      } else {
        setStatus({
          type: "success",
          message: txState.editingTxId
            ? t('parties.messages.transactionUpdated')
            : t("parties.messages.transactionSaved"),
        });
        closeTxDialog();
      }
    } catch (err) {
      dispatchTx({
        type: "SET_STATUS",
        payload: { type: "error", message: err.message },
      });
    } finally {
      dispatchTx({ type: "SET_LOADING", payload: false });
    }
  };

  const goToStatement = () => {
    if (!selectedParty) return;
    navigate(`/app/ledger?partyId=${selectedParty.id}`);
  };

  const showPartyTransactions = (partyId) => {
    if (!partyId) return;
    setSelectedId(partyId);

    const isCompactLayout =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 1023px)").matches;
    if (!isCompactLayout) return;

    window.setTimeout(() => {
      const target = partyDetailRef.current || txSectionRef.current;
      target?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }, selectedId === partyId ? 0 : 80);
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title={t("parties.title")}
        subtitle={t("parties.subtitle")}
        action={
          canManageParties ? (
            <button className="btn-primary" type="button" onClick={openCreate}>
              <Plus size={16} /> {t("parties.addParty")}
            </button>
          ) : null
        }
      />

      {status.message && status.type === "info" ? (
        <Notice title={status.message} tone={status.type} />
      ) : null}
      {listError ? <Notice title={listError} tone="error" /> : null}

      {status.message &&
      (status.type === "success" || status.type === "error") ? (
        <div className="pointer-events-none fixed inset-x-0 top-5 z-[120] flex justify-center px-4">
          <div className="pointer-events-auto w-full max-w-sm">
            <Notice title={status.message} tone={status.type} />
          </div>
        </div>
      ) : null}


      <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="card flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-serif text-2xl text-ink">
              {t("parties.listTitle", { count: partyTotal || parties.length })}
            </h3>
            <div className="flex flex-wrap gap-2">
              <RefreshButton
                refreshing={refreshingParties}
                onClick={refreshParties}
              />
              {canManageParties ? (
                <button
                  className="btn-ghost"
                  type="button"
                  onClick={openCreate}
                >
                  <ChevronDown size={16} /> {t("parties.addParty")}
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-secondary-200 bg-white px-3 py-2 text-sm text-secondary-700 shadow-sm focus-within:border-emerald-300 dark:border-slate-800 dark:bg-slate-950">
              <Search size={16} className="text-secondary-400" />
              <input
                className="w-full bg-transparent outline-none"
                placeholder={t("parties.searchPlaceholder")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <button className="btn-ghost" type="button">
              <Filter size={16} />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {["customer", "supplier", "all"].map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setFilterType(type)}
                className={
                  filterType === type
                    ? "rounded-xl bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-700"
                    : "rounded-xl bg-secondary-100 px-3 py-1 text-sm text-secondary-700"
                }
              >
                {t(`parties.types.${type}`)}
              </button>
            ))}
          </div>

          <div
            ref={partyListScrollRef}
            className="min-h-[360px] max-h-[60vh] space-y-2 overflow-y-auto pr-1 no-scrollbar lg:max-h-[calc(100vh-22rem)]"
          >
            {loadingParties && parties.length === 0 ? (
              <p className="text-sm text-secondary-500">{t("common.loading")}</p>
            ) : parties.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-secondary-500">
                  {t("parties.noParties")}
                </p>
                {listError ? (
                  <button
                    type="button"
                    className="text-sm font-semibold text-rose-600 transition hover:text-rose-700"
                    onClick={() =>
                      loadPartyPage({
                        offset: 0,
                        append: false,
                        session: partyListSessionRef.current,
                      })
                    }
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : (
              parties.map((party) => {
                const balanceMeta = getPartyBalanceMeta(party.currentAmount, t);
                const isSelected = selectedId === party.id;

                return (
                  <button
                    key={party.id}
                    type="button"
                    onClick={() => showPartyTransactions(party.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition-all ${
                      isSelected
                        ? "border-emerald-300 bg-emerald-50 shadow-sm ring-1 ring-emerald-200 dark:border-emerald-700 dark:bg-emerald-900/20 dark:ring-emerald-800"
                        : "border-secondary-200 bg-white hover:border-secondary-300 hover:bg-mist dark:border-slate-700 dark:bg-slate-800/50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Avatar
                        src={party.avatarUrl}
                        name={party.name}
                        size="md"
                        fallbackClassName={isSelected ? "bg-emerald-600 text-white" : "bg-slate-400 text-white"}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold text-ink">
                          {party.name}
                          {balanceMeta.tone !== "settled" && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${balanceMeta.badgeClass}`}
                            >
                              {balanceMeta.label}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-secondary-500">
                          {party.phone || "-"}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`font-semibold ${balanceMeta.textClass}`}>
                          {t("currency.formatted", {
                            symbol: t("currency.symbol"),
                            amount: balanceMeta.absoluteAmount.toFixed(2),
                          })}
                        </p>
                        <p className="text-xs text-secondary-500">
                          {balanceMeta.label}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })
            )}

            <div
              ref={partyListSentinelRef}
              className="h-4"
              aria-hidden="true"
            />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-secondary-200/70 pt-3 text-xs text-secondary-500 dark:border-slate-700/60">
            <span>
              {t("pagination.showing", {
                start: parties.length ? 1 : 0,
                end: parties.length,
                total: partyTotal || parties.length,
              })}
            </span>
            {loadingMoreParties ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500" />
                {t("common.loading")}
              </span>
            ) : listError ? (
              <button
                type="button"
                className="font-semibold text-rose-600 transition hover:text-rose-700"
                onClick={() =>
                  loadPartyPage({
                    offset: parties.length,
                    append: true,
                    session: partyListSessionRef.current,
                  })
                }
              >
                Retry load more
              </button>
            ) : partyHasMore ? (
              supportsIntersectionObserver ? (
                <span>Scroll to load more</span>
              ) : (
                <button
                  type="button"
                  className="font-semibold text-emerald-600 transition hover:text-emerald-700"
                  onClick={() =>
                    loadPartyPage({
                      offset: parties.length,
                      append: true,
                      session: partyListSessionRef.current,
                    })
                  }
                >
                  Load more
                </button>
              )
            ) : (
              <span>All parties loaded</span>
            )}
          </div>
        </div>

        <div ref={partyDetailRef} className="card space-y-4">
          {selectedPartyView ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Avatar
                    src={selectedPartyView.avatarUrl}
                    name={selectedPartyView.name}
                    size="lg"
                    className="rounded-2xl"
                    fallbackClassName="bg-emerald-100 text-emerald-700"
                  />
                  <div>
                    <p className="text-xl font-semibold text-ink">
                      {selectedPartyView.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                      <p className="text-sm text-secondary-500">
                        {selectedPartyView.phone || "-"}
                      </p>
                      {!selectedPartyHasDue && selectedPartyWhatsAppLink ? (
                        <a
                          href={selectedPartyWhatsAppLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-secondary-100 px-2 py-0.5 text-[11px] font-semibold text-secondary-700 shadow-sm ring-1 ring-slate-200 transition hover:bg-secondary-200"
                          aria-label={`Open WhatsApp chat for ${selectedPartyView.phone}`}
                        >
                          <MessageCircle size={12} />
                          WhatsApp
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-xs uppercase text-secondary-400">
                    {selectedBalanceMeta.label}
                  </p>
                  <p
                    className={`text-2xl font-semibold ${selectedBalanceMeta.textClass}`}
                  >
                    {t("currency.formatted", {
                      symbol: t("currency.symbol"),
                      amount: selectedBalanceMeta.absoluteAmount.toFixed(2),
                    })}
                  </p>
                  {selectedPartyHasDue && selectedPartyWhatsAppLink ? (
                    <a
                      href={selectedPartyWhatsAppLink}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 shadow-sm ring-1 ring-emerald-200 transition hover:bg-emerald-50"
                      aria-label={`Open WhatsApp chat for ${selectedPartyView.phone}`}
                    >
                      <MessageCircle size={12} />
                      WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  {canManageParties ? (
                    <button
                      className="btn-ghost"
                      type="button"
                      onClick={() => openEdit(selectedPartyView)}
                    >
                      {t("parties.manageParty")}
                    </button>
                  ) : null}
                  <button
                    className="btn-ghost"
                    type="button"
                    onClick={goToStatement}
                  >
                    {t("parties.statement")}
                  </button>
                </div>
                {canManageParties ? (
                  <div className="flex gap-2">
                    <button
                      className="btn-ghost text-rose-600"
                      type="button"
                      onClick={() => setDeleteParty(selectedPartyView)}
                    >
                      {t("common.delete")}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {partySummaryCards.map((card) => (
                  <div
                    key={card.key}
                    className="rounded-2xl border border-secondary-200/70 bg-mist/70 p-3 dark:border-slate-800/60 dark:bg-slate-900/30"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-secondary-400">
                      {card.label}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-ink">
                      {t("common.total")}:{" "}
                      {t("currency.formatted", {
                        symbol: t("currency.symbol"),
                        amount: card.total.toFixed(2),
                      })}
                    </p>
                    <p className="mt-1 text-xs text-rose-500 dark:text-rose-300">
                      {t("common.due")}:{" "}
                      {t("currency.formatted", {
                        symbol: t("currency.symbol"),
                        amount: card.due.toFixed(2),
                      })}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2" ref={txSectionRef}>
                <div className="flex items-center gap-3">
                  <h4 className="text-lg font-semibold text-ink">
                    {t("parties.transactions", {
                      count: statementData.summary.totalRows,
                    })}
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setTxSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-secondary-200 bg-white text-secondary-700 transition hover:bg-mist hover:text-ink active:scale-95 dark:border-slate-800 dark:bg-slate-950 dark:text-secondary-400 dark:hover:bg-slate-900 dark:hover:text-slate-100"
                    title={txSortOrder === "desc" ? "Newest First" : "Oldest First"}
                  >
                    {txSortOrder === "desc" ? <ArrowDown size={15} /> : <ArrowUp size={15} />}
                  </button>
                </div>
                {canManageParties ? (
                  <button
                    className="btn-primary"
                    type="button"
                    onClick={openTxDialog}
                    disabled={txState.pendingServicesLoading}
                  >
                    <Plus size={16} />{" "}
                    {/* FIX: was referencing undefined `pendingServicesLoading`; use txState */}
                    {txState.pendingServicesLoading
                      ? t("common.loading")
                      : t("parties.addTransaction")}
                  </button>
                ) : null}
              </div>

              {statementError ? (
                <Notice title={statementError} tone="error" />
              ) : null}

              <div
                ref={txListScrollRef}
                className="max-h-[calc((7.5rem*10)+(0.5rem*9))] space-y-2 overflow-y-auto overscroll-contain pr-1"
              >
                {statementLoading ? (
                  <p className="py-3 text-sm text-secondary-500">
                    {t("common.loading")}
                  </p>
                ) : statementData.rows.length === 0 ? (
                  <p className="py-3 text-sm text-secondary-500">
                    {t("parties.noTransactions")}
                  </p>
                ) : (
                  statementData.rows.map((row) => {
                    const amountFields = getStatementAmountFields(row, t);
                    const runningBalanceMeta = getStatementRunningBalanceMeta(row, t);
                    const canEditTransaction = canManageParties && isEditableTransactionRow(row);
                    const viewPath = getTransactionViewPath(row);

                    return (
                      <div
                        key={statementRowKey(row)}
                        className="rounded-2xl border border-secondary-200 bg-white p-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold capitalize ${getStatementBadgeClass(row.type)}`}
                              >
                                {getStatementTypeLabel(row.type, t)}
                              </span>
                              <span className="truncate text-sm font-medium text-ink">
                                {getStatementRowTitle(row, t)}
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap text-black font-medium items-center gap-x-3 gap-y-1 text-xs">
                              <span>
                                <DateDisplay date={row.date || row.createdAt} format="DD/MM/YYYY" />
                              </span>
                              {row.status ? <span>{row.status}</span> : null}
                              {row.note ? (
                                <span className="italic">
                                  Note: {row.note === 'Opening Balance' ? t('parties.openingBalanceNote') : row.note}
                                  {row.note === 'Opening Balance' && (
                                    <span className="ml-1 text-secondary-500 font-normal block sm:inline">
                                      ({t('parties.editProfileToChangeOpeningBalance')})
                                    </span>
                                  )}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-2">
                              <PaymentTypeSummary
                                source={row}
                                className="mt-0"
                                labelClassName="text-xs font-medium"
                                metaClassName="text-[11px]"
                              />
                              {runningBalanceMeta ? (
                                <p className={`mt-1 text-sm font-semibold ${runningBalanceMeta.textClass}`}>
                                  {t("currency.formatted", {
                                    symbol: t("currency.symbol"),
                                    amount: runningBalanceMeta.absoluteAmount.toFixed(2),
                                  })}
                                  {" "}
                                  {runningBalanceMeta.label}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <div className="flex items-center gap-1">
                              {viewPath ? (
                                <button
                                  type="button"
                                  onClick={() => openBill(row)}
                                  className="inline-flex items-center gap-1 rounded-md bg-mist px-2 py-1 text-xs font-semibold text-ink-light transition-all hover:bg-secondary-100 active:scale-95"
                                >
                                  <Eye size={12} />
                                  {t("common.view")}
                                </button>
                              ) : null}
                              {canManageParties &&
                              EDITABLE_TX_TYPES.has(row.type) &&
                              row.note !== 'Opening Balance' ? (
                                <button
                                  type="button"
                                  onClick={() => openEditTransaction(row)}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 transition-all hover:bg-emerald-100 active:scale-95"
                                >
                                  {t("common.edit")}
                                </button>
                              ) : null}
                            </div>
                            <div className="text-right text-sm">
                              <div className="flex items-start justify-end gap-2">
                                <div>
                                  <p className="font-semibold text-ink">
                                    {amountFields.primaryLabel}:{" "}
                                    {t("currency.formatted", {
                                      symbol: t("currency.symbol"),
                                      amount: amountFields.primaryValue.toFixed(2),
                                    })}
                                  </p>
                                  {amountFields.secondaryLabel ? (
                                    <p className="text-secondary-500">
                                      {amountFields.secondaryLabel}:{" "}
                                      {t("currency.formatted", {
                                        symbol: t("currency.symbol"),
                                        amount: amountFields.secondaryValue.toFixed(2),
                                      })}
                                    </p>
                                  ) : null}
                                  {amountFields.tertiaryLabel ? (
                                    <p className="text-rose-500">
                                      {amountFields.tertiaryLabel}:{" "}
                                      {t("currency.formatted", {
                                        symbol: t("currency.symbol"),
                                        amount: amountFields.tertiaryValue.toFixed(2),
                                      })}
                                    </p>
                                  ) : null}
                                </div>
                                {canEditTransaction ? (
                                  <ActionMenu
                                    actions={[
                                      {
                                        label: t("common.edit"),
                                        icon: Pencil,
                                        onClick: () => openEditTxDialog(row),
                                      },
                                      {
                                        label: t("common.delete"),
                                        icon: Trash2,
                                        onClick: () => setDeleteTx(row),
                                        tone: "danger",
                                      },
                                    ]}
                                  />
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {txHasMore ? (
                  <div
                    ref={txListSentinelRef}
                    className="h-4"
                    aria-hidden="true"
                  />
                ) : null}
              </div>

              {!statementLoading && statementData.rows.length > 0 ? (
                <div className="flex items-center justify-between gap-2 pt-2 text-xs text-secondary-500">
                  <span>
                    {t("pagination.showing", {
                      start: 1,
                      end: statementData.rows.length,
                      total:
                        statementData.summary.totalRows ||
                        statementData.rows.length,
                    })}
                  </span>
                  {loadingMoreTx ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-500" />
                      {t("common.loading")}
                    </span>
                  ) : statementError && txHasMore ? (
                    <button
                      type="button"
                      className="font-semibold text-rose-600 transition hover:text-rose-700"
                      onClick={() =>
                        loadStatementPage({
                          offset: statementData.rows.length,
                          append: true,
                          session: txListSessionRef.current,
                        })
                      }
                    >
                      {t("pagination.retryLoadMore")}
                    </button>
                  ) : txHasMore ? (
                    supportsIntersectionObserver ? (
                      <span>{t("pagination.scrollToLoadMore")}</span>
                    ) : (
                      <button
                        type="button"
                        className="font-semibold text-emerald-600 transition hover:text-emerald-700"
                        onClick={() =>
                          loadStatementPage({
                            offset: statementData.rows.length,
                            append: true,
                            session: txListSessionRef.current,
                          })
                        }
                      >
                        {t("pagination.loadMore")}
                      </button>
                    )
                  ) : statementData.summary.totalRows > TX_PAGE_SIZE ? (
                    <span>{t("pagination.allLoaded")}</span>
                  ) : null}
                </div>
              ) : null}

              {/* Items on this party's bills (Item × Party report). Folded by default. */}
              <PartyItemsSection key={selectedPartyView.id} party={selectedPartyView} />

              {/* Gold loans add-on: shows only when it is on. Folded by default. */}
              <PartyGoldLoansSection key={`gold-${selectedPartyView.id}`} party={selectedPartyView} />
            </>
          ) : (
            <p className="text-sm text-secondary-500">{t("parties.noParties")}</p>
          )}
        </div>
      </div>

      <Dialog
        isOpen={isOpen}
        onClose={closeDialog}
        title={editingId ? t("parties.editParty") : t("parties.addParty")}
        size="lg"
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submitParty(false);
          }}
        >
          <FileUpload
            key={editingId || "create"}
            label={t("parties.photo")}
            initialUrl={form.avatarUrl}
            onUpload={(url) => setForm((prev) => ({ ...prev, avatarUrl: url || "" }))}
          />
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="label">{t("parties.partyName")}</label>
              <input
                className="input mt-1"
                name="name"
                value={form.name}
                onChange={handleChange}
                required
              />
            </div>
            <div>
              <label className="label">{t("parties.phone")}</label>
              <input
                className="input mt-1"
                type="tel"
                inputMode="numeric"
                name="phone"
                value={form.phone}
                onChange={handleChange}
                placeholder={t("parties.phonePlaceholder")}
              />
            </div>
          </div>
          <div>
            <label className="label">{t("parties.partyType")}</label>
            <div className="mt-1 flex gap-2">
              {["customer", "supplier"].map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, type }))}
                  className={form.type === type ? "btn-primary" : "btn-ghost"}
                >
                  {t(`parties.types.${type}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2 border-t border-secondary-100 pt-3">
            <div>
              <label className="label">{t("parties.email")}</label>
              <input
                className="input mt-1"
                type="email"
                name="email"
                value={form.email}
                onChange={handleChange}
              />
            </div>
            <div>
              <label className="label">{t("parties.pan")}</label>
              <input
                className="input mt-1"
                name="pan"
                value={form.pan}
                onChange={handleChange}
                placeholder={t("parties.panPlaceholder")}
              />
            </div>
            <div className="md:col-span-2">
              <label className="label">{t("parties.address")}</label>
              <input
                className="input mt-1"
                name="address"
                value={form.address}
                onChange={handleChange}
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              className="btn-secondary"
              type="button"
              onClick={closeDialog}
              disabled={loading}
            >
              {t("common.close")}
            </button>
            {!editingId ? (
              <button
                className="btn-ghost"
                type="button"
                onClick={() => submitParty(true)}
                disabled={loading}
              >
                {loading ? t("common.loading") : t("parties.saveAndNew")}
              </button>
            ) : null}
            <button className="btn-primary" type="submit" disabled={loading}>
              {loading
                ? t("common.loading")
                : editingId
                  ? t("common.update")
                  : t("common.save")}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        isOpen={txState.isOpen}
        onClose={closeTxDialog}
        title={
          txState.mode === "editing"
            ? t("parties.editTransaction")
            : t("parties.addTransaction")
        }
        size="md"
      >
        <form className="space-y-4" onSubmit={submitTransaction}>
          <div>
            <label className="label">{t('ledger.party')}</label>
            <PartyFilterSelect
              className="mt-1"
              value={txState.form.partyId}
              type="both"
              selectedOption={selectedTxPartyOption}
              onChange={handleTxPartyChange}
              placeholder={t('parties.searchPlaceholder')}
              searchPlaceholder={t('parties.searchPlaceholder')}
            />
          </div>
          <div>
            <label className="label">{t('parties.transactionType')}</label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {[
                { value: "receive", label: t("parties.paymentIn") },
                { value: "give", label: t("parties.paymentOut") },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    dispatchTx({
                      type: "SET_FORM_FIELD",
                      payload: { name: "direction", value: opt.value },
                    })
                  }
                  className={
                    txState.form.direction === opt.value
                      ? opt.value === "give"
                        ? "rounded-xl border-2 border-emerald-400 bg-emerald-50 py-2.5 text-sm font-semibold text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300"
                        : "rounded-xl border-2 border-rose-400 bg-rose-50 py-2.5 text-sm font-semibold text-rose-700 dark:bg-rose-900/20 dark:text-rose-300"
                      : "rounded-xl border-2 border-secondary-200 bg-white py-2.5 text-sm font-semibold text-secondary-700 hover:border-secondary-300 dark:border-slate-700 dark:bg-slate-900 dark:text-secondary-300"
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">{t("parties.transactionAmount")}</label>
            <input
              className="input mt-1"
              name="amount"
              type="number"
              step="0.01"
              value={txState.form.amount}
              onChange={handleTxChange}
              required
            />
          </div>

          <div>
            <label className="label">{t("parties.transactionDate")}</label>
            <FlexibleDateInput
              className="input mt-1"
              name="txDate"
              value={txState.form.txDate}
              onChange={handleTxChange}
            />
          </div>

          <PaymentMethodFields
            value={{
              paymentMethod: txState.form.paymentMethod,
              bankId: txState.form.bankId,
              paymentNote: txState.form.note,
            }}
            onChange={(patch) =>
              dispatchTx({
                type: "PATCH_FORM",
                payload: {
                  paymentMethod: patch.paymentMethod,
                  bankId: patch.bankId,
                  note: patch.paymentNote,
                },
              })
            }
            noteLabel={t("parties.transactionNote")}
            showPaymentNote={true}
          />

          {txState.status.message ? (
            <Notice title={txState.status.message} tone={txState.status.type} />
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              className="btn-secondary"
              type="button"
              onClick={closeTxDialog}
            >
              {t("common.close")}
            </button>
            {txState.mode !== "editing" && (
              <button
                className="btn-secondary"
                type="submit"
                disabled={txState.loading || saveOnceBusy}
                onClick={() => {
                  saveAndNewRef.current = true;
                }}
              >
                {txState.loading && saveAndNewRef.current ? t("common.loading") : t("Save & New") || "Save & New"}
              </button>
            )}
            <button
              className="btn-primary"
              type="submit"
              disabled={txState.loading || saveOnceBusy}
              onClick={() => {
                saveAndNewRef.current = false;
              }}
            >
              {txState.loading && !saveAndNewRef.current ? t("common.loading") : txState.mode === "editing" ? t('common.update') : t("common.save")}
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteParty)}
        onClose={closeDeleteDialog}
        onConfirm={handleDelete}
        description={t("parties.confirmDelete")}
        confirming={deleteSubmitting}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTx)}
        onClose={closeDeleteTxDialog}
        onConfirm={handleDeleteTx}
        description={t("parties.messages.confirmDeleteTransaction")}
        confirming={deleteTxSubmitting}
      />

      {billView ? (
        <PartyBillModal
          record={billView.record}
          type={billView.type}
          bizSettings={bizSettings}
          money={money}
          t={t}
          onClose={() => setBillView(null)}
          onRefreshed={(updated) => {
            if (updated) setBillView((cur) => (cur ? { ...cur, record: updated } : cur));
          }}
        />
      ) : null}

      {serviceBill ? (
        <PartyServiceBillModal
          record={serviceBill}
          showPaymentHistory
          onClose={() => setServiceBill(null)}
        />
      ) : null}
    </div>
  );
}
