import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Coffee,
  Minus,
  Package2,
  Plus,
  Search,
  ShoppingBag,
  Store,
  UserRound,
  Utensils,
  X,
  Truck,
} from "lucide-react";
import PageHeader from "../../components/layout/PageHeader.jsx";
import Notice from "../../components/ui/Notice.jsx";
import QuickPartySelector from "../../components/parties/QuickPartySelector.jsx";
import QuickActionSuccessDialog from "../../components/orders/QuickActionSuccessDialog.jsx";
import QuickPosCheckoutDialog from "../../components/sales/QuickPosCheckoutDialog.jsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import MobileFormStepper from "../../components/form/MobileFormStepper.jsx";
import BarcodeScanButton from "../../components/inventory/BarcodeScanButton.jsx";
import useBarcodeScanner from "../../hooks/useBarcodeScanner.js";
import useRemoteScanner from "../../hooks/useRemoteScanner.js";
import PhoneScannerButton from "../../components/sales/PhoneScannerButton.jsx";
import {
  barcodeUnitType,
  buildBarcodeIndex,
  findInBarcodeIndex,
} from "../../lib/inventory/barcode.js";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useBusinessSettings } from "../../lib/business/businessSettings.jsx";
import { useI18n } from "../../lib/i18n.jsx";
import { useSnackbar } from "../../lib/snackbar.jsx";
import { formatCurrency } from "../../lib/money/currency";
import { todayISODate } from "../../lib/dates/datetime";
import { normalizeLookupProduct } from "../../lib/lookups.js";
import { buildPaymentPayload, requiresBankSelection } from "../../lib/money/payments";
import { getCurrentCreatorValue } from "../../lib/records";
import { useIsMobile } from "../../hooks/useIsMobile.js";
import { useSSEEvent, SSE_EVENTS } from "../../hooks/useSSE.js";
import { useProductStore } from "../../stores/products";
import { useSaleStore } from "../../stores/sales";
import {
  checkNewAndReadyOrders,
  isCafeOrderFlowEnabled,
  normalizeCafeOrderStatus,
} from "../../lib/business/cafeOrders.js";
import SaleInvoiceModal from "./SaleInvoiceModal.jsx";
import {
  findOverStockedLines,
  getRemainingUnitQuantity,
  getSellableQuantity,
  getStockAvailabilityMessage,
  isAllStockExpired,
  toAvailableUnitQuantity,
  toPrimaryQuantity,
} from "../../lib/inventory/stockAvailability.js";
import useSubmitOnce from "@/hooks/useSubmitOnce.js";
import useDraftKey from "@/hooks/useDraftKey.js";

function getProductCategoryName(product = {}) {
  if (typeof product.categoryName === "string" && product.categoryName.trim())
    return product.categoryName.trim();
  if (
    product.category &&
    typeof product.category === "object" &&
    typeof product.category.name === "string" &&
    product.category.name.trim()
  ) {
    return product.category.name.trim();
  }
  if (typeof product.category === "string" && product.category.trim())
    return product.category.trim();
  return "";
}

function normalizePosProduct(raw = {}) {
  const product = normalizeLookupProduct(raw);

  return {
    ...raw,
    ...product,
    id: product.id || String(raw.id || ""),
    name: product.name || raw.name || "Item",
    categoryName: getProductCategoryName(raw),
    taxRate: Number(raw.taxRate ?? product.taxRate ?? 0),
  };
}

function getItemInitials(name = "") {
  const trimmed = String(name || "").trim();
  if (!trimmed) return "IT";

  return trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((chunk) => chunk[0] || "")
    .join("")
    .toUpperCase();
}

function getLineTaxAmount(item) {
  return (Number(item.lineTotal || 0) * Number(item.taxRate || 0)) / 100;
}

function formatStockLabel(product, unitType = "primary") {
  const quantity = getAvailableStockQuantity(product, unitType).toLocaleString(
    undefined,
    {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    },
  );
  const unitLabel = getUnitShortcut(getProductUnitLabel(product, unitType));

  return `${quantity} ${unitLabel}`.trim();
}

function getAvailableStockQuantity(
  product,
  unitType = "primary",
  fallback = {},
) {
  return toAvailableUnitQuantity(product, unitType, fallback);
}

function getProductUnitLabel(product, unitType) {
  if (!product) return "";
  if (unitType === "secondary")
    return product.secondaryUnit || product.primaryUnit || "";
  return product.primaryUnit || product.secondaryUnit || "";
}

function getUnitShortcut(unit) {
  const value = String(unit || "").trim();
  if (!value) return "";
  const match = value.match(/\(([^)]+)\)/);
  return (match && match[1] ? match[1] : value).trim();
}

function deriveUnitPrice(product, unitType = "primary") {
  if (!product) return 0;
  if (unitType === "secondary") {
    const explicitSecondary = Number(product.secondarySalePrice || 0);
    if (explicitSecondary > 0) return explicitSecondary;
    const conversionRate = Number(product.conversionRate || 0);
    const primaryPrice = Number(product.salePrice || 0);
    if (conversionRate > 0 && primaryPrice > 0) {
      return Number((primaryPrice / conversionRate).toFixed(4));
    }
  }
  return Number(product.salePrice || product.sellingPrice || 0);
}

// Each cart line has its own key, so one product can sit in the cart once per
// unit (for example 1 Box and 3 Pieces of the same item).
let cartLineSeq = 0;
function makeCartLineKey() {
  cartLineSeq += 1;
  return `line-${Date.now().toString(36)}-${cartLineSeq}`;
}

function isSameCartLine(item, productId, unitType = "primary") {
  return (
    String(item?.productId) === String(productId) &&
    (item?.unitType || "primary") === (unitType || "primary")
  );
}

function buildCartItem(product, unitType = "primary") {
  const unitPrice = deriveUnitPrice(product, unitType);
  return {
    _key: makeCartLineKey(),
    productId: product.id,
    name: product.name,
    categoryName: product.categoryName,
    quantity: 1,
    unitType,
    unitPrice,
    taxRate: Number(product.taxRate || 0),
    lineTotal: (1 * unitPrice).toFixed(2),
    primaryUnit: product.primaryUnit || "",
    secondaryUnit: product.secondaryUnit || "",
    conversionRate: Number(product.conversionRate || 0),
    secondarySalePrice: Number(product.secondarySalePrice || 0),
    salePrice: Number(product.salePrice || product.sellingPrice || 0),
    stockOnHand: Number(product.stockOnHand || 0),
  };
}

// After an auto-save, give each cart line the id of its saved row. Lines are
// matched on product and unit, and each saved row is used only once, so two
// lines of the same product never end up sharing one id.
function attachSavedItemIds(cart, savedItems = []) {
  const used = new Set();
  const claim = (match) => {
    const dbItem = savedItems.find((db) => !used.has(db.id) && match(db));
    if (dbItem) used.add(dbItem.id);
    return dbItem;
  };

  // Lines that already have an id keep it.
  cart.forEach((item) => {
    if (item.id) used.add(item.id);
  });

  return cart.map((item) => {
    if (item.id) return item;
    const dbItem =
      claim((db) => isSameCartLine(db, item.productId, item.unitType)) ||
      // Older rows may come back without a unit; fall back to the product.
      claim((db) => String(db.productId) === String(item.productId));
    return dbItem ? { ...item, id: dbItem.id } : item;
  });
}

const emptyCheckoutForm = {
  saleDate: todayISODate(),
  invoiceNo: "",
  notes: "",
  discount: "",
  taxRate: "",
  amountReceived: "0",
  paymentMethod: "cash",
  bankId: "",
  paymentNote: "",
  tableId: "",
};

const MOBILE_PRODUCT_PAGE_SIZE = 9;

export default function QuickPos() {
  const [searchParams] = useSearchParams();
  const queryTableId = searchParams.get("tableId") || "";
  const querySaleId = searchParams.get("saleId") || "";
  const queryRef = searchParams.get("ref") || "";
  const queryCheckout = searchParams.get("checkout") || "";

  const { t } = useI18n();
  const { showError, showSuccess } = useSnackbar();
  const { businessId, user, canViewFeature, canManageFeature } = useAuth();
  const canViewSales = canViewFeature("sales");
  const canManageInventory = canManageFeature("inventory");
  const { businessProfile, settings: bizSettings } = useBusinessSettings();
  const isTablesEnabled = useMemo(() => {
    return businessProfile?.settings?.enabledModules?.includes("tables");
  }, [businessProfile]);
  // Standard (retail) shops bill straight from the cart: no order-type picker,
  // no table map and no kitchen notifications.
  const isCafeOrderFlow = useMemo(
    () => isCafeOrderFlowEnabled(businessProfile),
    [businessProfile],
  );
  const navigate = useNavigate();
  const isMobile = useIsMobile("(max-width: 1023px)");
  const { invalidate: invalidateProducts } = useProductStore();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState({ type: "info", message: "" });
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  // "all": every product. "selected": only items already in the cart, which
  // is where a barcode scan switches to. Typing in search still finds anything.
  const [productView, setProductView] = useState("all");
  const [cart, setCart] = useState([]);
  const [deletedItemIds, setDeletedItemIds] = useState([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [partySelectorOpen, setPartySelectorOpen] = useState(false);
  const [selectedParty, setSelectedParty] = useState(null);
  const [checkoutForm, setCheckoutForm] = useState(emptyCheckoutForm);
  const [allTables, setAllTables] = useState([]);
  const [floors, setFloors] = useState([]);
  const [selectedFloorFilter, setSelectedFloorFilter] = useState("all");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("all");
  const [activeTableId, setActiveTableId] = useState("");
  const [editingId, setEditingId] = useState(null);
  // Status of the saved order in the cart. Auto-save writes amountReceived 0,
  // so it must only ever touch orders that are still due.
  const editingSaleStatusRef = useRef("");
  const [tableSelectorOpen, setTableSelectorOpen] = useState(false);
  const [activeSessionOption, setActiveSessionOption] = useState(() => {
    if (queryTableId) return "dine_in";
    if (querySaleId) return "takeaway";
    return null;
  });
  const [deliveryFormOpen, setDeliveryFormOpen] = useState(false);
  const [deliveryFormState, setDeliveryFormState] = useState({
    customerName: "",
    customerPhone: "",
    location: "",
    notes: "",
  });

  const vacantTables = useMemo(
    () => allTables.filter((t) => t.status === "vacant"),
    [allTables],
  );

  const filteredTablesForSelector = useMemo(() => {
    return allTables.filter((table) => {
      if (selectedFloorFilter !== "all") {
        if (selectedFloorFilter === "unassigned") {
          if (table.categoryId || table.category?.id) return false;
        } else {
          const catId = table.categoryId || table.category?.id;
          if (String(catId) !== String(selectedFloorFilter)) return false;
        }
      }

      if (selectedStatusFilter !== "all") {
        const isOccupied = table.status === "occupied";
        if (selectedStatusFilter === "vacant" && isOccupied) return false;
        if (selectedStatusFilter === "occupied" && !isOccupied) return false;
      }

      return true;
    });
  }, [allTables, selectedFloorFilter, selectedStatusFilter]);
  const [showAmountReceivedInput, setShowAmountReceivedInput] = useState(false);
  const [suggestedInvoiceNo, setSuggestedInvoiceNo] = useState("");
  const [isPaid, setIsPaid] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [successState, setSuccessState] = useState(null);
  const [saleInvoice, setSaleInvoice] = useState(null);
  const [activeAttributes, setActiveAttributes] = useState({});
  const [mobileStep, setMobileStep] = useState("items");
  const [productUnitTypes, setProductUnitTypes] = useState({});
  const [previewImage, setPreviewImage] = useState(null);
  const [visibleProductCount, setVisibleProductCount] = useState(
    MOBILE_PRODUCT_PAGE_SIZE,
  );
  const mobileProductLoadMoreRef = useRef(null);

  const formSteps = [
    { id: "items", label: t("Items") || "Items" },
    { id: "details", label: t("Checkout") || "Details" },
  ];

  const salesTitle =
    businessProfile?.type === "cafe"
      ? businessProfile?.salesFlow?.title || t("quickPos.title")
      : t("quickPos.title");

  const money = (value) =>
    formatCurrency(value, { symbol: t("currency.symbol") });
  const bankRequiredMessage = t("payments.bankRequired");
  const bankAccountError =
    status.type === "error" && status.message === bankRequiredMessage
      ? bankRequiredMessage
      : "";

  const handleCheckoutPaymentChange = (patch) => {
    setCheckoutForm((previous) => ({ ...previous, ...patch }));

    if ((patch.bankId || patch.paymentMethod === "cash") && bankAccountError) {
      setStatus({ type: "info", message: "" });
    }
  };

  const handleReviewBill = () => {
    if (!cart.length) {
      showError(t("sales.addFirstItem"));
      return;
    }

    if (isPaid && !Number(checkoutForm.amountReceived || 0)) {
      setCheckoutForm((prev) => ({
        ...prev,
        amountReceived: totals.grandTotal.toFixed(2),
      }));
    }

    setCheckoutOpen(true);
  };

  useEffect(() => {
    if (!businessId) {
      setProducts([]);
      setAllTables([]);
      setFloors([]);
      setLoading(false);
      return;
    }

    let isActive = true;
    setLoading(true);
    setStatus({ type: "info", message: "" });

    Promise.all([
      api.listProducts({ limit: 1000 }),
      api.getNextSequences().catch(() => null),
    ])
      .then(([productResponse, sequenceResponse]) => {
        if (!isActive) return;
        const normalizedProducts = (productResponse?.items || [])
          .map(normalizePosProduct)
          .filter((product) => product.id);

        setProducts(normalizedProducts);
        setSuggestedInvoiceNo(sequenceResponse?.nextSaleInvoiceNo || "");
      })
      .catch((error) => {
        if (!isActive) return;
        setProducts([]);
        setStatus({ type: "error", message: error.message });
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [businessId]);

  useEffect(() => {
    if (!businessId || !isCafeOrderFlow) {
      setAllTables([]);
      setFloors([]);
      return;
    }

    let isActive = true;

    Promise.all([
      api.getTables({ isActive: "true", limit: 100 }).catch(() => null),
      api.listCategories({ type: "table", limit: 100 }).catch(() => null),
    ]).then(([tablesResponse, categoriesResponse]) => {
      if (!isActive) return;
      setAllTables(tablesResponse?.items || []);
      setFloors(categoriesResponse?.items || []);
    });

    return () => {
      isActive = false;
    };
  }, [businessId, isCafeOrderFlow]);

  const refreshRealtimeData = async () => {
    if (!isCafeOrderFlow) return;

    try {
      const [salesResponse, tablesResponse] = await Promise.all([
        api.listSales({ limit: 120 }).catch(() => ({ items: [] })),
        isTablesEnabled
          ? api.getTables({ isActive: "true", limit: 100 }).catch(() => null)
          : null,
      ]);

      if (salesResponse?.items) {
        checkNewAndReadyOrders(salesResponse.items);
      }

      if (tablesResponse?.items) {
        setAllTables(tablesResponse.items);
      }
    } catch (err) {
      console.error("Failed to refresh real-time updates:", err);
    }
  };

  useSSEEvent(SSE_EVENTS.SALES_CHANGED, () => {
    refreshRealtimeData().catch(() => {});
  });

  useSSEEvent(SSE_EVENTS.TABLES_CHANGED, () => {
    refreshRealtimeData().catch(() => {});
  });

  // Polling for real-time table status and order ready notifications as fallback
  useEffect(() => {
    if (!businessId || !isCafeOrderFlow) return;

    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission();
    }

    const interval = setInterval(async () => {
      await refreshRealtimeData();
    }, 30000);

    return () => clearInterval(interval);
  }, [businessId, isCafeOrderFlow, isTablesEnabled]);

  const handleSelectDelivery = () => {
    setActiveSessionOption("delivery");
    handleTableChange("");
    setTableSelectorOpen(false);
  };

  // Puts a saved order back into the cart so it can be changed and saved again.
  const applySaleToPos = (fullSale, tableId) => {
    if (
      fullSale?.isLocked === true ||
      fullSale?.isLocked === "true" ||
      fullSale?.isLocked === 1
    ) {
      ignoreAutoSaveRef.current = true;
      setCart([]);
      setEditingId(null);
      setDeletedItemIds([]);
      showError(
        "This IRD tax invoice is locked and cannot be edited from POS.",
      );
      return false;
    }
    const saleItems = fullSale?.SaleItems || [];

    const mappedCart = saleItems.map((item) => {
      const product = productsById[String(item.productId)];
      const uPrice = String(item.unitPrice || 0);
      return {
        _key: makeCartLineKey(),
        id: item.id,
        productId: item.productId,
        name: product?.name || item.productName || "Unknown Product",
        categoryName: product?.categoryName || "",
        quantity: Number(item.quantity || 0),
        unitType: item.unitType || "primary",
        unitPrice: uPrice,
        taxRate: Number(item.taxRate || 0),
        lineTotal: Number(item.lineTotal || 0).toFixed(2),
        primaryUnit: product?.primaryUnit || "",
        secondaryUnit: product?.secondaryUnit || "",
        conversionRate: Number(
          item.conversionRate || product?.conversionRate || 0,
        ),
        secondarySalePrice: Number(product?.secondarySalePrice || 0),
        salePrice: Number(product?.salePrice || product?.sellingPrice || 0),
        stockOnHand: Number(product?.stockOnHand || 0),
      };
    });

    ignoreAutoSaveRef.current = true;
    editingSaleStatusRef.current = fullSale.status || "";
    setEditingId(fullSale.id);
    setCart(mappedCart);
    setDeletedItemIds([]);

    setCheckoutForm({
      saleDate: fullSale.saleDate || todayISODate(),
      invoiceNo: fullSale.invoiceNo || "",
      notes: fullSale.notes || "",
      discount: fullSale.discount ? String(fullSale.discount) : "",
      amountReceived: String(fullSale.amountReceived || 0),
      paymentMethod: fullSale.paymentMethod || "cash",
      bankId: fullSale.bankId || "",
      paymentNote: fullSale.paymentNote || "",
      tableId: tableId ? String(tableId) : "",
    });
    setActiveAttributes(fullSale?.attributes || {});
    const party = fullSale?.Party || fullSale?.party;
    setSelectedParty(party?.id ? party : null);
    return true;
  };

  const handleTableChange = async (tableId) => {
    setActiveTableId(tableId);
    setCheckoutForm((prev) => ({ ...prev, tableId }));

    if (!tableId) {
      ignoreAutoSaveRef.current = true;
      setCart([]);
      setEditingId(null);
      setCheckoutForm(emptyCheckoutForm);
      setDeletedItemIds([]);
      return;
    }

    setLoading(true);
    try {
      const activeSales = await api.listSales({ limit: 120 }, { force: true });
      const tableSales = (activeSales?.items || []).filter(
        (sale) => String(sale.tableId) === String(tableId),
      );
      const tableIsOccupied =
        allTables.find((table) => String(table.id) === String(tableId))
          ?.status === "occupied";
      // An unpaid order first. Failing that, an occupied table still shows the
      // order sitting on it, even if it was paid when it was placed.
      const activeOrder =
        tableSales.find((sale) => sale.status === "due") ||
        (tableIsOccupied
          ? tableSales.find(
              (sale) =>
                sale.status !== "cancelled" &&
                normalizeCafeOrderStatus(sale.attributes?.order_status) !==
                  "completed",
            )
          : null);

      if (activeOrder) {
        applySaleToPos(await api.getSale(activeOrder.id), tableId);
      } else {
        // Opening an empty table does not occupy it; the first saved item does.
        ignoreAutoSaveRef.current = true;
        setCart([]);
        setEditingId(null);
        setDeletedItemIds([]);
        setCheckoutForm({
          ...emptyCheckoutForm,
          tableId: String(tableId),
        });
        setActiveAttributes({});
      }
    } catch (err) {
      showError(err.message || "Failed to load table orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (businessProfile) {
      const tablesEnabled =
        businessProfile?.settings?.enabledModules?.includes("tables");
      if (!tablesEnabled) {
        setActiveSessionOption("takeaway");
      }
    }
  }, [businessProfile]);

  // Editing from the cafe orders board: open that exact order, including
  // takeaway and delivery orders that have no table to look it up by.
  useEffect(() => {
    if (!querySaleId || queryTableId || products.length === 0) return;
    let active = true;
    setLoading(true);
    api
      .getSale(querySaleId)
      .then((fullSale) => {
        if (!active || !fullSale?.id) return;
        const tableId = fullSale.tableId ? String(fullSale.tableId) : "";
        setActiveSessionOption(
          tableId ? "dine_in" : fullSale.attributes?.order_type === "delivery" ? "delivery" : "takeaway",
        );
        setActiveTableId(tableId);
        applySaleToPos(fullSale, tableId);
      })
      .catch((err) => showError(err.message || "Failed to load the order."))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [querySaleId, queryTableId, products.length]);

  useEffect(() => {
    if (queryTableId && allTables.length > 0 && products.length > 0) {
      handleTableChange(queryTableId).then(() => {
        if (queryCheckout === "1" || queryCheckout === "true") {
          setCheckoutOpen(true);
        }
      });
    }
  }, [queryTableId, allTables.length, products.length, queryCheckout]);

  const categoryOptions = useMemo(() => {
    const categories = [
      ...new Set(
        products.map((product) => product.categoryName).filter(Boolean),
      ),
    ];
    return ["all", ...categories];
  }, [products]);
  const quickCategoryOptions = useMemo(
    () => categoryOptions.slice(0, 7),
    [categoryOptions],
  );
  const productsById = useMemo(() => {
    const entries = products.map((product) => [String(product.id), product]);
    return Object.fromEntries(entries);
  }, [products]);

  // Products in the cart, in the order they were first added.
  const selectedProducts = useMemo(() => {
    const seen = new Set();
    const list = [];
    cart.forEach((item) => {
      const id = String(item.productId);
      if (seen.has(id)) return;
      seen.add(id);
      const product = productsById[id];
      if (product) list.push(product);
    });
    return list;
  }, [cart, productsById]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (productView === "selected" && !query) return selectedProducts;

    return products.filter((product) => {
      const matchesCategory =
        selectedCategory === "all" || product.categoryName === selectedCategory;
      if (!matchesCategory) return false;
      if (!query) return true;

      const searchText = [
        product.name,
        product.companyName,
        product.categoryName,
        product.primaryUnit,
        product.sku,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return searchText.includes(query);
    });
  }, [products, productView, search, selectedCategory, selectedProducts]);
  const showingSelectedOnly = productView === "selected" && !search.trim();

  useEffect(() => {
    setVisibleProductCount(
      isMobile ? MOBILE_PRODUCT_PAGE_SIZE : filteredProducts.length,
    );
  }, [filteredProducts.length, isMobile, search, selectedCategory, productView]);

  const visibleProducts = useMemo(
    () =>
      isMobile
        ? filteredProducts.slice(0, visibleProductCount)
        : filteredProducts,
    [filteredProducts, isMobile, visibleProductCount],
  );

  const hasMoreMobileProducts =
    isMobile && visibleProductCount < filteredProducts.length;

  const loadMoreMobileProducts = () => {
    setVisibleProductCount((previous) =>
      Math.min(previous + MOBILE_PRODUCT_PAGE_SIZE, filteredProducts.length),
    );
  };

  useEffect(() => {
    if (
      !hasMoreMobileProducts ||
      !mobileProductLoadMoreRef.current ||
      typeof IntersectionObserver === "undefined"
    ) {
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadMoreMobileProducts();
      },
      {
        root: null,
        rootMargin: "160px",
      },
    );

    observer.observe(mobileProductLoadMoreRef.current);
    return () => observer.disconnect();
  }, [filteredProducts.length, hasMoreMobileProducts, visibleProductCount]);

  const totals = useMemo(() => {
    const subTotal = cart.reduce(
      (sum, item) => sum + Number(item.lineTotal || 0),
      0,
    );
    const lineTaxTotal = cart.reduce(
      (sum, item) => sum + getLineTaxAmount(item),
      0,
    );
    const headerTaxRate = Number(checkoutForm.taxRate || 0);
    const headerTaxTotal =
      headerTaxRate > 0 ? (subTotal * headerTaxRate) / 100 : 0;
    const taxTotal = lineTaxTotal + headerTaxTotal;
    const discountTotal = Math.min(
      Math.max(Number(checkoutForm.discount || 0), 0),
      subTotal + taxTotal,
    );
    const grandTotal = Math.max(subTotal + taxTotal - discountTotal, 0);

    return { subTotal, taxTotal, discountTotal, grandTotal };
  }, [cart, checkoutForm.discount, checkoutForm.taxRate]);

  const receivedAmount = useMemo(
    () =>
      isPaid
        ? totals.grandTotal
        : Math.min(Math.max(Number(checkoutForm.amountReceived || 0), 0), totals.grandTotal),
    [isPaid, checkoutForm.amountReceived, totals.grandTotal],
  );
  const dueAmount = Math.max(totals.grandTotal - receivedAmount, 0);

  const changeAmount = useMemo(() => {
    const rawReceived = Number(checkoutForm.amountReceived || 0);
    return Math.max(rawReceived - totals.grandTotal, 0);
  }, [checkoutForm.amountReceived, totals.grandTotal]);

  const quickAmountOptions = useMemo(() => {
    const total = totals.grandTotal;
    const roundTotal = Math.ceil(total);
    const options = [{ label: t("common.exact") || "Exact", value: total }];

    [100, 500, 1000, 2000, 5000].forEach((denom) => {
      if (
        denom >= roundTotal &&
        !options.some((o) => Math.abs(o.value - denom) < 0.01)
      ) {
        options.push({
          label: `${t("currency.symbol") || "Rs"} ${denom}`,
          value: denom,
        });
      }
    });

    if (options.length === 1 && total > 0) {
      const next100 = Math.ceil(total / 100) * 100;
      const next500 = Math.ceil(total / 500) * 500;
      if (next100 > total)
        options.push({
          label: `${t("currency.symbol") || "Rs"} ${next100}`,
          value: next100,
        });
      if (next500 > next100)
        options.push({
          label: `${t("currency.symbol") || "Rs"} ${next500}`,
          value: next500,
        });
    }

    return options;
  }, [totals.grandTotal, t]);

  const cartCount = useMemo(
    () => cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [cart],
  );

  const handleMobileStepChange = (step) => {
    setMobileStep(step);
    if (step === "details") {
      setCheckoutOpen(true);
    }
  };

  const handleCloseCheckout = () => {
    setCheckoutOpen(false);
    setMobileStep("items");
  };

  const goToNextMobileStep = () => {
    handleReviewBill();
  };

  const goToPreviousMobileStep = () => {
    handleCloseCheckout();
  };

  const getProductById = (productId) => productsById[String(productId)] || null;

  const ignoreAutoSaveRef = useRef(false);
  // Table auto-saves run one after another. Two at once could each see "no
  // sale yet" and create two bills for the same table.
  const autoSaveChainRef = useRef(Promise.resolve());
  // The bill lines the last auto-save got back, so Save can reuse their ids.
  const lastAutoSaveRef = useRef({ seq: 0, saleId: null, items: [] });
  const noteAutoSave = (saleId, items) => {
    lastAutoSaveRef.current = {
      seq: lastAutoSaveRef.current.seq + 1,
      saleId,
      items: Array.isArray(items) ? items : [],
    };
  };

  const submittingRef = useRef(submitting);
  const cartRef = useRef(cart);
  const editingIdRef = useRef(editingId);
  const activeTableIdRef = useRef(activeTableId);
  const checkoutFormRef = useRef(checkoutForm);
  const activeAttributesRef = useRef(activeAttributes);
  const selectedPartyRef = useRef(selectedParty);

  useEffect(() => {
    submittingRef.current = submitting;
    cartRef.current = cart;
    editingIdRef.current = editingId;
    activeTableIdRef.current = activeTableId;
    checkoutFormRef.current = checkoutForm;
    activeAttributesRef.current = activeAttributes;
    selectedPartyRef.current = selectedParty;
  });

  useEffect(() => {
    if (!isTablesEnabled || !activeTableId || loading) return;

    if (ignoreAutoSaveRef.current) {
      ignoreAutoSaveRef.current = false;
      return;
    }

    const delayDebounce = setTimeout(() => {
      autoSaveChainRef.current = autoSaveChainRef.current.then(async () => {
      const currentSubmitting = submittingRef.current || isSaveRunning();
      const currentCart = cartRef.current;
      const currentEditingId = editingIdRef.current;
      const currentActiveTableId = activeTableIdRef.current;
      const currentCheckoutForm = checkoutFormRef.current;
      const currentActiveAttributes = activeAttributesRef.current;
      const currentSelectedParty = selectedPartyRef.current;

      if (currentSubmitting || !currentActiveTableId) return;
      if (currentEditingId && editingSaleStatusRef.current !== "due") return;

      try {
        if (currentCart.length === 0) {
          if (currentEditingId) {
            await api.deleteSale(currentEditingId);
            useSaleStore.getState().invalidate();
            setEditingId(null);
            await api
              .updateTable(currentActiveTableId, { status: "vacant" })
              .catch(() => null);
          }
          return;
        }

        const matchedTable = allTables.find(
          (t) => String(t.id) === String(currentActiveTableId),
        );
        const resolvedTableNo = matchedTable ? matchedTable.name : "";

        const subTotal = currentCart.reduce(
          (sum, item) => sum + Number(item.lineTotal || 0),
          0,
        );
        const discountAmount = Math.max(
          Number(currentCheckoutForm.discount || 0),
          0,
        );
        const beforeTax = Math.max(subTotal - discountAmount, 0);
        const taxRate = Number(currentCheckoutForm.taxRate || 0);
        const taxTotal = (beforeTax * taxRate) / 100;
        const grandTotal = beforeTax + taxTotal;

        const payload = {
          saleDate: currentCheckoutForm.saleDate || todayISODate(),
          notes: currentCheckoutForm.notes || "",
          tableId: String(currentActiveTableId),
          status: "due",
          partyId: currentSelectedParty?.id || null,
          amountReceived: 0,
          paymentMethod: "cash",
          subTotal,
          taxTotal,
          discount: discountAmount,
          discountTotal: discountAmount,
          grandTotal,
          attributes: {
            ...(currentActiveAttributes || {}),
            order_status: currentActiveAttributes?.order_status || "new",
            order_type:
              activeSessionOption ||
              currentActiveAttributes?.order_type ||
              "dine_in",
            table_no:
              resolvedTableNo || currentActiveAttributes?.table_no || "",
            customer_name:
              currentSelectedParty?.name ||
              currentActiveAttributes?.customer_name ||
              "",
            customer_phone:
              currentSelectedParty?.phone ||
              currentActiveAttributes?.customer_phone ||
              "",
            customer_address:
              currentSelectedParty?.address ||
              currentActiveAttributes?.customer_address ||
              "",
          },
          items: [
            ...currentCart.map((item) => ({
              id: item.id,
              productId: item.productId,
              quantity: Number(item.quantity || 0),
              unitType: item.unitType || "primary",
              conversionRate: Number(
                item.conversionRate ||
                  getProductById(item.productId)?.conversionRate ||
                  0,
              ),
              unitPrice: Number(item.unitPrice || 0),
              taxRate: Number(item.taxRate || 0),
              lineTotal: Number(item.lineTotal || 0),
            })),
            ...deletedItemIds.map((id) => ({ id, _delete: true })),
          ],
        };

        if (currentEditingId) {
          const res = await api.updateSale(currentEditingId, payload);
          useSaleStore.getState().invalidate();
          noteAutoSave(currentEditingId, res?.SaleItems);
          if (res?.SaleItems) {
            setCart((prevCart) => attachSavedItemIds(prevCart, res.SaleItems));
          }
          setDeletedItemIds([]);
        } else {
          let created;
          try {
            created = await autoSaveWithDraftKey((idempotencyKey) => api.createSale(payload, { idempotencyKey }));
          } catch (err) {
            // An earlier auto-save already made this table's bill but its
            // answer was lost: carry on with that bill instead of a new one.
            const previous = err?.payload?.code === "IDEMPOTENCY_KEY_REUSED" ? err.payload.previous : null;
            if (!previous?.id) throw err;
            created = previous;
          }
          useSaleStore.getState().invalidate();
          if (created?.id) {
            editingSaleStatusRef.current = "due";
            // The next auto-save or Save must update this bill, not make another.
            editingIdRef.current = created.id;
            noteAutoSave(created.id, created.SaleItems);
            setEditingId(created.id);
            await api
              .updateTable(currentActiveTableId, { status: "occupied" })
              .catch(() => null);
            if (created?.SaleItems) {
              setCart((prevCart) =>
                attachSavedItemIds(prevCart, created.SaleItems),
              );
            }
            setDeletedItemIds([]);
          }
        }
      } catch (err) {
        console.error("Auto-save error:", err);
      }
      });
    }, 800);

    return () => clearTimeout(delayDebounce);
  }, [
    cart,
    activeTableId,
    editingId,
    isTablesEnabled,
    checkoutForm,
    selectedParty,
    activeAttributes,
    loading,
    deletedItemIds,
  ]);

  const showStockError = (product, remaining) => {
    showError(
      isAllStockExpired(product)
        ? t("sales.allStockExpiredNamed", { name: product?.name })
        : t("sales.insufficientStock") ||
            `Insufficient stock for ${product?.name}. Available: ${remaining}`,
    );
  };

  // Adds one of the product in the chosen unit. The same product in another
  // unit gets its own line; stock is checked over all lines of that product.
  const addProductToCart = (product, unitType = "primary") => {
    if (!product?.id) return;
    const lineUnit =
      unitType === "secondary" && product.secondaryUnit ? "secondary" : "primary";

    setCart((previous) => {
      const existing = previous.find((item) =>
        isSameCartLine(item, product.id, lineUnit),
      );
      const remaining = getRemainingUnitQuantity(product, previous, {
        unitType: lineUnit,
        skip: (item) => Boolean(existing) && item._key === existing._key,
        fallback: existing || product,
      });

      if (existing) {
        const newQty = Number(existing.quantity || 0) + 1;
        if (newQty > remaining + 1e-6) {
          showStockError(product, remaining);
          return previous;
        }
        return previous.map((item) => {
          if (item._key !== existing._key) return item;
          return {
            ...item,
            quantity: newQty,
            lineTotal: Number(newQty * Number(item.unitPrice || 0)).toFixed(2),
          };
        });
      }

      // A new line starts at 1. It is only refused when the other lines of
      // this product have already used up all of its stock.
      const hasOtherLines = previous.some(
        (item) => String(item.productId) === String(product.id),
      );
      if (hasOtherLines && remaining <= 0) {
        showStockError(product, remaining);
        return previous;
      }

      return [...previous, buildCartItem(product, lineUnit)];
    });
  };

  // ── Barcode scanning ──────────────────────────────────────────────
  // A scan finds the product by its item code among the loaded products, or
  // asks the server (shops with more products than we load), then adds one.
  // `cartRef` (declared above) always holds the latest cart.
  const barcodeIndex = useMemo(() => buildBarcodeIndex(products), [products]);

  const findScannedProduct = async (code) => {
    const local = findInBarcodeIndex(barcodeIndex, code);
    if (local) return { product: local, unitType: barcodeUnitType(local, code) };
    const result = await api.scanProduct(code);
    if (!result?.product) return null;
    const product = normalizePosProduct(result.product);
    if (!product.id) return null;
    setProducts((previous) =>
      previous.some((entry) => String(entry.id) === String(product.id))
        ? previous
        : [...previous, product],
    );
    return { product, unitType: result.unitType };
  };

  const addScannedCode = async (code) => {
    const found = await findScannedProduct(code);
    if (!found) {
      return {
        tone: "error",
        title: t("barcode.notFound"),
        detail: t("barcode.notFoundHint", { code }),
      };
    }

    const { product } = found;
    const lineUnit =
      found.unitType === "secondary" && product.secondaryUnit
        ? "secondary"
        : "primary";
    const current = cartRef.current;
    const existing = current.find((item) =>
      isSameCartLine(item, product.id, lineUnit),
    );
    const remaining = getRemainingUnitQuantity(product, current, {
      unitType: lineUnit,
      skip: (item) => Boolean(existing) && item._key === existing._key,
      fallback: existing || product,
    });
    const nextQty = existing ? Number(existing.quantity || 0) + 1 : 1;
    const hasOtherLines = current.some(
      (item) => String(item.productId) === String(product.id),
    );
    const blocked = existing
      ? nextQty > remaining + 1e-6
      : hasOtherLines && remaining <= 0;

    if (blocked) {
      return {
        tone: "warning",
        title: t("barcode.notEnoughStock"),
        detail: t("barcode.stockLeft", {
          name: product.name,
          available: Math.max(Number(remaining) || 0, 0),
        }),
      };
    }

    addProductToCart(product, lineUnit);
    // After a scan, show only what is being sold.
    setProductView("selected");
    return {
      tone: "success",
      title: product.name,
      detail: `${t("barcode.addedQty", { qty: nextQty })} · ${money(
        lineUnit === "secondary"
          ? product.secondarySalePrice || product.salePrice
          : product.salePrice,
      )}`,
    };
  };

  // A hardware scanner scanning on this screen (or into the search box).
  useBarcodeScanner(
    async (code) => {
      try {
        const outcome = await addScannedCode(code);
        setSearch("");
        if (outcome.tone === "success") return;
        showError(outcome.detail ? `${outcome.title} · ${outcome.detail}` : outcome.title);
      } catch (error) {
        showError(error?.message || t("barcode.lookupFailed"));
      }
    },
    { enabled: !checkoutOpen },
  );

  // A phone paired to this PC scans straight into the cart.
  const remoteScanner = useRemoteScanner({
    screen: "pos",
    canAccept: !checkoutOpen,
    blocked: {
      tone: "warning",
      title: t("remoteScan.checkoutOpen"),
      detail: t("remoteScan.checkoutOpenHint"),
    },
    onScan: async (code) => {
      const outcome = await addScannedCode(code);
      if (outcome.tone !== "success") {
        showError(outcome.detail ? `${outcome.title} · ${outcome.detail}` : outcome.title);
      }
      return outcome;
    },
  });

  const updateCartQuantity = (lineKey, nextQuantity) => {
    if (!lineKey) return;

    const currentItem = cart.find((item) => item._key === lineKey);
    if (!currentItem) return;
    const product = getProductById(currentItem.productId);
    const unitType = currentItem.unitType || "primary";
    const availableStock = getRemainingUnitQuantity(product, cart, {
      unitType,
      skip: (item) => item._key === lineKey,
      fallback: currentItem,
    });
    const requestedQty = Math.max(Number(nextQuantity || 0), 0);

    // Validate stock availability
    if (requestedQty > 0 && requestedQty > availableStock + 1e-6) {
      showStockError(product || currentItem, availableStock);
      return;
    }

    setCart((previous) => {
      const targetItem = previous.find((item) => item._key === lineKey);
      if (targetItem && requestedQty <= 0 && targetItem.id) {
        setDeletedItemIds((current) => [...current, targetItem.id]);
      }
      return previous
        .map((item) => {
          if (item._key !== lineKey) return item;
          const quantity = requestedQty;
          return {
            ...item,
            quantity,
            lineTotal: (quantity * Number(item.unitPrice || 0)).toFixed(2),
          };
        })
        .filter((item) => Number(item.quantity || 0) > 0);
    });
  };

  const updateCartPrice = (lineKey, nextPrice) => {
    if (!lineKey) return;

    setCart((previous) =>
      previous.map((item) => {
        if (item._key !== lineKey) return item;
        const unitPrice = Math.max(Number(nextPrice || 0), 0);
        return {
          ...item,
          unitPrice,
          lineTotal: (Number(item.quantity || 0) * unitPrice).toFixed(2),
        };
      }),
    );
  };

  // Switches a cart line to the other unit. If the product is already in the
  // cart in that unit, the two lines are joined into one.
  const updateCartUnitType = (lineKey, unitType) => {
    if (!lineKey) return;

    setCart((previous) => {
      const line = previous.find((item) => item._key === lineKey);
      if (!line || (line.unitType || "primary") === unitType) return previous;

      const twin = previous.find(
        (item) =>
          item._key !== lineKey &&
          isSameCartLine(item, line.productId, unitType),
      );

      if (twin) {
        if (line.id) {
          setDeletedItemIds((current) => [...current, line.id]);
        }
        return previous
          .filter((item) => item._key !== lineKey)
          .map((item) => {
            if (item._key !== twin._key) return item;
            const quantity =
              Number(item.quantity || 0) + Number(line.quantity || 0);
            return {
              ...item,
              quantity,
              lineTotal: (quantity * Number(item.unitPrice || 0)).toFixed(2),
            };
          });
      }

      return previous.map((item) => {
        if (item._key !== lineKey) return item;
        const product = getProductById(item.productId) || item;
        const unitPrice = deriveUnitPrice(product, unitType);
        return {
          ...item,
          unitType,
          unitPrice,
          conversionRate: Number(
            product.conversionRate || item.conversionRate || 0,
          ),
          secondarySalePrice: Number(
            product.secondarySalePrice || item.secondarySalePrice || 0,
          ),
          salePrice: Number(
            product.salePrice || item.salePrice || item.unitPrice || 0,
          ),
          primaryUnit: product.primaryUnit || item.primaryUnit || "",
          secondaryUnit: product.secondaryUnit || item.secondaryUnit || "",
          lineTotal: (Number(item.quantity || 0) * unitPrice).toFixed(2),
        };
      });
    });
  };

  const resetSaleFlow = () => {
    setCart([]);
    setSelectedParty(null);
    setCheckoutOpen(false);
    setCheckoutForm({
      ...emptyCheckoutForm,
      saleDate: todayISODate(),
      amountReceived: "0",
    });
    setIsPaid(true);
    setStatus({ type: "info", message: "" });
    setActiveTableId("");
    setEditingId(null);
    setActiveAttributes({});
    setDeletedItemIds([]);
    setActiveSessionOption(null);
  };

  const handleSuccessClose = () => {
    setSuccessState(null);
    if (queryRef === "orders") {
      navigate("/app/orders");
    } else if (queryRef === "billing") {
      navigate("/app/billing");
    }
  };

  const openSaleBill = async (saleId, thermal = false, { autoPrint = false } = {}) => {
    try {
      const full = await api.getSale(saleId);
      setSaleInvoice({ sale: full, initialThermal: thermal, autoPrint: thermal && autoPrint });
    } catch {
      setSaleInvoice({ sale: { id: saleId, invoiceNo: successState?.invoiceNo }, initialThermal: thermal });
    }
  };

  // Save & print: load the saved bill and print the thermal receipt at once.
  // If the bill cannot be loaded, the usual "sale recorded" box shows instead.
  const printSavedSale = async (nextSuccessState) => {
    try {
      const full = await api.getSale(nextSuccessState.id);
      setSaleInvoice({ sale: full, initialThermal: true, autoPrint: true });
    } catch {
      setSuccessState(nextSuccessState);
    }
  };

  const handleAutoPrinted = (result) => {
    const printed = saleInvoice?.sale;
    setSaleInvoice(null);
    // Same as closing the "sale recorded" box: back to orders or billing when
    // the sale was started from there.
    handleSuccessClose();
    if (result?.mode === "direct" && printed?.id) {
      showSuccess({
        title: printed.invoiceNo
          ? t("receiptPrinter.sent", { invoice: printed.invoiceNo })
          : t("receiptPrinter.sentNoNumber"),
        action: {
          label: t("receiptPrinter.viewBill"),
          onClick: () => openSaleBill(printed.id, false),
        },
      });
    } else if (result?.error) {
      showError(t("receiptPrinter.fallback"));
    }
  };

  // One save at a time: a double click or a slow connection must never
  // send the same bill twice.
  const [runSaveOnce, saveOnceBusy, isSaveRunning] = useSubmitOnce();
  // One key per bill being entered, so a retry can never save it twice.
  const saveWithDraftKey = useDraftKey();
  const autoSaveWithDraftKey = useDraftKey();
  const handleSubmit = (...args) => {
    args[0]?.preventDefault?.();
    return runSaveOnce(() => handleSubmitOnce(...args));
  };
  const handleSubmitOnce = async (nextAction = "save") => {
    if (submitting) return;
    if (!businessId) {
      setStatus({ type: "error", message: t("errors.businessIdRequired") });
      return;
    }
    if (!cart.length) {
      setStatus({ type: "error", message: t("sales.addFirstItem") });
      return;
    }
    if (
      cart.some(
        (item) =>
          item.unitType === "secondary" &&
          Number(item.conversionRate || 0) <= 0,
      )
    ) {
      setStatus({ type: "error", message: t("errors.conversionRequired") });
      return;
    }

    // Validate stock availability before submission
    // One product may be on several lines (one per unit); all of them count
    // against the same stock.
    const insufficientStockItems = findOverStockedLines(cart, getProductById);

    if (insufficientStockItems.length > 0) {
      const expiredItems = insufficientStockItems.filter((item) =>
        isAllStockExpired(getProductById(item.productId) || item),
      );
      const itemNames = insufficientStockItems
        .map((item) => item.name)
        .join(", ");
      setStatus({
        type: "error",
        message: expiredItems.length
          ? t("sales.allStockExpiredNamed", { name: itemNames })
          : t("sales.insufficientStock") || `Insufficient stock: ${itemNames}`,
      });
      return;
    }

    const isDelivery = activeSessionOption === "delivery";
    const hasDeliveryInfo =
      activeAttributes?.customer_name && activeAttributes?.customer_address;

    if (isDelivery && !hasDeliveryInfo) {
      setDeliveryFormState({
        customerName:
          activeAttributes?.customer_name || selectedParty?.name || "",
        customerPhone:
          activeAttributes?.customer_phone || selectedParty?.phone || "",
        location:
          activeAttributes?.customer_address || selectedParty?.address || "",
        notes: checkoutForm?.notes || "",
      });
      setDeliveryFormOpen(true);
      return;
    }

    const isOneClickQuickSavePaid =
      !isTablesEnabled && !checkoutOpen && isPaid;

    const resolvedReceivedAmount = isOneClickQuickSavePaid
      ? totals.grandTotal
      : isPaid
        ? totals.grandTotal
        : Math.min(Math.max(Number(checkoutForm.amountReceived || 0), 0), totals.grandTotal);

    // Credit is tracked against a customer, so a walk-in sale cannot stay due.
    // Table orders are the exception: they stay open until the billing counter.
    if (
      !selectedParty?.id &&
      !checkoutForm.tableId &&
      resolvedReceivedAmount + 0.009 < totals.grandTotal
    ) {
      setStatus({ type: "error", message: t("quickPos.walkInDueBlocked") });
      return;
    }

    if (requiresBankSelection(checkoutForm, resolvedReceivedAmount)) {
      setStatus({ type: "error", message: bankRequiredMessage });
      return;
    }

    try {
      setSubmitting(true);
      setStatus({ type: "info", message: "" });

      const manualInvoiceNo = String(checkoutForm.invoiceNo || "").trim();
      const { paymentMethod, bankId, paymentNote, discount, ...headerFields } =
        checkoutForm;

      const isPaidBill =
        totals.grandTotal === 0 || resolvedReceivedAmount >= totals.grandTotal;

      const orderStatus = activeAttributes?.order_status || "new";
      const matchedTable = allTables.find(
        (t) => String(t.id) === String(checkoutForm.tableId),
      );
      const resolvedTableNo = matchedTable ? matchedTable.name : "";

      // Only cafe / restaurant bills carry kitchen routing fields. A retail
      // sale that picked them up would show as a new order needing cooking.
      const orderRoutingAttributes = isCafeOrderFlow
        ? {
            order_status: orderStatus,
            order_type:
              activeSessionOption || activeAttributes?.order_type || "dine_in",
            table_no: resolvedTableNo || activeAttributes?.table_no || "",
          }
        : {};

      const payload = {
        ...headerFields,
        tableId: checkoutForm.tableId || null,
        status: isPaidBill ? "paid" : "due",
        partyId: selectedParty?.id || null,
        amountReceived: resolvedReceivedAmount,
        ...(Number(resolvedReceivedAmount || 0) > 0
          ? buildPaymentPayload({ paymentMethod, bankId, paymentNote })
          : { paymentMethod: "cash" }),
        subTotal: totals.subTotal,
        taxTotal: totals.taxTotal,
        discount: totals.discountTotal,
        discountTotal: totals.discountTotal,
        grandTotal: totals.grandTotal,
        attributes: {
          ...(activeAttributes || {}),
          ...orderRoutingAttributes,
          customer_name:
            selectedParty?.name || activeAttributes?.customer_name || "",
          customer_phone:
            selectedParty?.phone || activeAttributes?.customer_phone || "",
          customer_address:
            selectedParty?.address || activeAttributes?.customer_address || "",
        },
        items: [
          ...cart.map((item) => ({
            id: item.id,
            productId: item.productId,
            quantity: Number(item.quantity || 0),
            unitType: item.unitType || "primary",
            conversionRate: Number(
              item.conversionRate ||
                getProductById(item.productId)?.conversionRate ||
                0,
            ),
            unitPrice: Number(item.unitPrice || 0),
            taxRate: Number(item.taxRate || 0),
            lineTotal: Number(item.lineTotal || 0),
          })),
          ...deletedItemIds.map((id) => ({ id, _delete: true })),
        ],
      };

      if (manualInvoiceNo) {
        payload.invoiceNo = manualInvoiceNo;
      } else {
        delete payload.invoiceNo;
      }

      const creatorValue = getCurrentCreatorValue(user);
      const salePayload = creatorValue
        ? { ...payload, createdBy: creatorValue }
        : payload;
      // A table auto-save may have just created this bill; update it instead
      // of creating a second one.
      const autoSaveSeq = lastAutoSaveRef.current.seq;
      await autoSaveChainRef.current.catch(() => null);
      const saleId = editingIdRef.current || editingId;
      const lastAutoSave = lastAutoSaveRef.current;
      if (
        saleId &&
        lastAutoSave.seq !== autoSaveSeq &&
        String(lastAutoSave.saleId) === String(saleId)
      ) {
        // Lines the auto-save just stored get their ids, so they are updated
        // rather than added a second time.
        const synced = attachSavedItemIds(cart, lastAutoSave.items);
        payload.items = payload.items.map((line, index) =>
          index < synced.length && !line.id && synced[index]?.id
            ? { ...line, id: synced[index].id }
            : line,
        );
      }
      let created;
      if (saleId) {
        created = await api.updateSale(saleId, payload);
        useSaleStore.getState().invalidate();
      } else {
        created = await saveWithDraftKey((idempotencyKey) => api.createSale(salePayload, { idempotencyKey }));
        useSaleStore.getState().invalidate();
      }

      // Sync table status in database — a placed order keeps the table
      // occupied until it is manually released; payment alone does not
      // vacate the table.
      if (payload.tableId) {
        await api
          .updateTable(payload.tableId, { status: "occupied" })
          .catch(() => null);
      }

      const nextSequences = await api.getNextSequences().catch(() => null);

      // Update local product stock levels immediately so the UI reflects
      // the correct inventory without requiring a page refresh.
      setProducts((prevProducts) =>
        prevProducts.map((product) => {
          const productLines = cart.filter(
            (item) => String(item.productId) === String(product.id),
          );
          if (!productLines.length) return product;

          // Every line of the product, turned into primary units.
          const stockReduction = productLines.reduce(
            (sum, line) =>
              sum +
              toPrimaryQuantity(
                line.quantity,
                line.unitType || "primary",
                line.conversionRate || product.conversionRate,
              ),
            0,
          );

          return {
            ...product,
            stockOnHand: Math.max(
              0,
              Number(product.stockOnHand || 0) - stockReduction,
            ),
            sellableQuantity: Math.max(
              0,
              getSellableQuantity(product) - stockReduction,
            ),
          };
        }),
      );

      invalidateProducts();
      setSuggestedInvoiceNo(nextSequences?.nextSaleInvoiceNo || "");
      const nextSuccessState = {
        id: created?.id || "",
        invoiceNo:
          created?.invoiceNo || manualInvoiceNo || suggestedInvoiceNo,
        total: totals.grandTotal,
        action: nextAction,
      };
      if (isTablesEnabled && nextAction === "save") {
        setSuccessState(null);
      } else if (nextAction === "print" && nextSuccessState.id) {
        setSuccessState(null);
        printSavedSale(nextSuccessState);
      } else {
        setSuccessState(nextSuccessState);
      }
      resetSaleFlow();
    } catch (error) {
      setStatus({
        type: "error",
        message: getStockAvailabilityMessage(error, t),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const renderUnitOptionButtons = ({
    selectedUnitType,
    options,
    onChange,
    stopPropagation = false,
  }) => (
    <div
      className="ml-auto inline-grid w-auto grid-cols-2 gap-0.5 rounded-full border border-secondary-200 bg-white px-0.5 py-0.5 text-[9px] font-semibold shadow-sm"
      onClick={stopPropagation ? (event) => event.stopPropagation() : undefined}
      onPointerDown={
        stopPropagation ? (event) => event.stopPropagation() : undefined
      }
      aria-label={t("products.unitType")}
    >
      {options.map((option) => {
        const isSelected = option.value === selectedUnitType;

        return (
          <button
            type="button"
            key={option.value}
            className={`min-w-[2.5rem] rounded-full px-1.5 py-0.5 text-center text-[9px] font-bold transition ${
              isSelected
                ? "bg-primary text-white shadow-sm"
                : "text-secondary-500 hover:text-ink"
            } disabled:cursor-not-allowed disabled:text-secondary-300`}
            onClick={() => onChange(option.value)}
            disabled={option.disabled}
          >
            {getUnitShortcut(option.unit)}
          </button>
        );
      })}
    </div>
  );

  const renderUnitSwitcher = (item) => {
    if (!item.secondaryUnit) {
      return (
        <span className="text-xs text-secondary-500">
          /{" "}
          {getUnitShortcut(getProductUnitLabel(item, item.unitType)) ||
            t("products.units.unit")}
        </span>
      );
    }

    const selectedUnitType = item.unitType || "primary";
    const options = [
      {
        value: "primary",
        unit: item.primaryUnit || t("products.primaryUnit"),
        disabled: false,
      },
      {
        value: "secondary",
        unit: item.secondaryUnit,
        disabled: Number(item.conversionRate || 0) <= 0,
      },
    ];

    return renderUnitOptionButtons({
      selectedUnitType,
      options,
      onChange: (nextUnitType) =>
        updateCartUnitType(item._key, nextUnitType),
    });
  };

  // Which unit a product tile is showing. Picking a unit on the tile never
  // changes what is already in the cart; it picks which line the tile adds
  // to, so the same product can be added once per unit.
  const getTileUnitType = (product) => {
    const picked = productUnitTypes[product.id];
    if (picked) return picked;
    const firstLine = cart.find(
      (item) => String(item.productId) === String(product.id),
    );
    return firstLine?.unitType || "primary";
  };

  const renderProductUnitSelect = (product) => {
    if (!product.secondaryUnit) return null;

    const selectedUnitType = getTileUnitType(product);
    const options = [
      {
        value: "primary",
        unit: product.primaryUnit || t("products.primaryUnit"),
        disabled: false,
      },
      {
        value: "secondary",
        unit: product.secondaryUnit,
        disabled: Number(product.conversionRate || 0) <= 0,
      },
    ];

    return renderUnitOptionButtons({
      selectedUnitType,
      options,
      stopPropagation: true,
      onChange: (nextUnitType) => {
        setProductUnitTypes((previous) => ({
          ...previous,
          [product.id]: nextUnitType,
        }));
      },
    });
  };

  const renderFooterBar = ({ compact = false } = {}) => (
    <div className={compact ? "space-y-2.5" : "space-y-4"}>
      <div
        className={`flex flex-col gap-2 rounded-[24px] bg-secondary-100 ${compact ? "p-2.5" : "p-3 sm:p-4"}`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-secondary-500"
                onClick={() => setPartySelectorOpen(true)}
              >
                <UserRound size={12} className="text-primary-600 shrink-0" />
                <span className="truncate">
                  {selectedParty?.name || t("quickPos.walkInCustomer")}
                </span>
              </button>
              {selectedParty ? (
                <button
                  type="button"
                  onClick={() => setSelectedParty(null)}
                  className="flex shrink-0 items-center gap-1 rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[10px] font-bold text-rose-600 transition hover:bg-rose-50"
                  title={t("common.remove")}
                >
                  <X size={10} />
                  {t("common.remove")}
                </button>
              ) : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] font-bold uppercase tracking-widest text-secondary-400">
              {t("sales.grandTotal")}
            </p>
            <p
              className={`font-bold text-ink ${compact ? "text-base" : "text-lg"}`}
            >
              {money(totals.grandTotal)}
            </p>
          </div>
        </div>

        {!compact && isMobile && (
          <div className="flex flex-col gap-1 border-t border-secondary-200/60 pt-2 text-[10px] font-medium text-secondary-500">
            <div className="flex items-center justify-between">
              <span>
                {t("sales.subTotal")}: {money(totals.subTotal)}
              </span>
              {totals.taxTotal > 0 && (
                <span>
                  {t("tax")}: {money(totals.taxTotal)}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-secondary-200/40 pt-1">
              <span>
                {t("services.amountReceived")}:{" "}
                <span className="text-ink font-bold">
                  {money(receivedAmount)}
                </span>
              </span>
              <span>
                {t("services.dueAmount")}:{" "}
                <span
                  className={
                    dueAmount > 0
                      ? "text-rose-600 font-bold"
                      : "text-emerald-600 font-bold"
                  }
                >
                  {money(dueAmount)}
                </span>
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          className="btn-secondary h-11 justify-center rounded-[18px] text-sm font-bold"
          onClick={() => handleSubmit("save")}
          disabled={!cart.length || submitting || saveOnceBusy}
        >
          {submitting || saveOnceBusy
            ? t("common.saving")
            : isTablesEnabled
              ? t("quickPos.confirmOrder") || "Confirm Order"
              : t("quickPos.quickSave")}
        </button>
        <button
          type="button"
          className="btn-primary h-11 justify-center rounded-[18px] text-sm font-bold"
          onClick={handleReviewBill}
        >
          {t("quickPos.checkout")}
        </button>
      </div>
    </div>
  );

  if (loading && !products.length && !allTables.length) {
    return (
      <div className="min-w-0 space-y-5 pb-28 md:pb-0">
        <PageHeader title={salesTitle} subtitle={t("quickPos.subtitle")} />
        <div className="rounded-[32px] border border-dashed border-secondary-200 bg-white/90 p-12 text-center text-secondary-500 max-w-4xl mx-auto flex items-center justify-center h-64">
          <div className="space-y-3">
            <span className="h-6 w-6 rounded-full border-2 border-primary border-t-transparent animate-spin inline-block" />
            <p className="text-sm font-semibold">
              {t("common.loading") || "Loading POS..."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (isCafeOrderFlow && activeSessionOption === null) {
    return (
      <div className="min-w-0 space-y-5 pb-28 md:pb-0">
        <PageHeader
          title={salesTitle}
          subtitle={t("quickPos.subtitle")}
          action={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(queryRef === "orders" || queryRef === "billing") && (
                <button
                  type="button"
                  className="btn-ghost h-11 justify-center rounded-[18px]"
                  onClick={() =>
                    navigate(
                      queryRef === "orders" ? "/app/orders" : "/app/billing",
                    )
                  }
                >
                  ← {queryRef === "orders" ? "Seating Map" : "Billing Counter"}
                </button>
              )}
              {canViewSales ? (
                <Link
                  className="btn-primary h-11 justify-center rounded-[18px]"
                  to="/app/sales"
                >
                  {t("quickPos.detailedSales")}
                </Link>
              ) : null}
            </div>
          }
        />

        {status.message ? (
          <Notice title={status.message} tone={status.type} />
        ) : null}

        <div className="rounded-[28px] border border-secondary-200/80 bg-white/90 p-6 shadow-sm max-w-4xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <h2 className="text-2xl font-bold text-ink">
              Select Order Type & Seating Area
            </h2>
            <p className="text-sm text-secondary-500">
              Choose one of the order options below to start adding items to
              order.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setActiveSessionOption("takeaway");
                setActiveTableId("");
              }}
              className="rounded-3xl border-2 border-secondary-200 bg-white p-6 hover:border-primary hover:bg-primary/5 transition text-left space-y-2 flex flex-col justify-between"
            >
              <div>
                <span className="inline-flex items-center justify-center p-3 rounded-2xl bg-amber-50 text-amber-600 mb-2">
                  <ShoppingBag size={24} />
                </span>
                <h3 className="text-lg font-bold text-ink">
                  Takeaway / Walk-in
                </h3>
                <p className="text-xs text-secondary-500">
                  Dine-out order, ready for direct billing and quick checkout.
                </p>
              </div>
              <span className="text-xs font-bold text-primary flex items-center gap-1 pt-2">
                Start Walk-in Order <ArrowRight size={14} />
              </span>
            </button>

            <button
              type="button"
              onClick={handleSelectDelivery}
              className="rounded-3xl border-2 border-secondary-200 bg-white p-6 hover:border-primary hover:bg-primary/5 transition text-left space-y-2 flex flex-col justify-between"
            >
              <div>
                <span className="inline-flex items-center justify-center p-3 rounded-2xl bg-blue-50 text-blue-600 mb-2">
                  <Package2 size={24} />
                </span>
                <h3 className="text-lg font-bold text-ink">Home Delivery</h3>
                <p className="text-xs text-secondary-500">
                  Delivery order, reference party addresses and track runner
                  details.
                </p>
              </div>
              <span className="text-xs font-bold text-primary flex items-center gap-1 pt-2">
                Start Delivery Order <ArrowRight size={14} />
              </span>
            </button>
          </div>

          <div className="border-t border-secondary-100 pt-6 space-y-4">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold uppercase tracking-wider text-secondary-400">
                  Dine-in Floor Map
                </h3>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-secondary-100 pb-3 dark:border-slate-800">
                {/* Floor Filter Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none max-w-full">
                  <span className="text-[10px] uppercase font-bold text-secondary-400 mr-1 whitespace-nowrap">
                    Floor:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedFloorFilter("all")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                      selectedFloorFilter === "all"
                        ? "bg-primary text-white shadow-sm"
                        : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                    }`}
                  >
                    All Floors
                  </button>
                  {floors.map((floor) => (
                    <button
                      key={floor.id}
                      type="button"
                      onClick={() => setSelectedFloorFilter(floor.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                        selectedFloorFilter === floor.id
                          ? "bg-primary text-white shadow-sm"
                          : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                      }`}
                    >
                      {floor.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSelectedFloorFilter("unassigned")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                      selectedFloorFilter === "unassigned"
                        ? "bg-primary text-white shadow-sm"
                        : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                    }`}
                  >
                    Unassigned
                  </button>
                </div>

                {/* Status Filter Chips */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  <span className="text-[10px] uppercase font-bold text-secondary-400 mr-1 whitespace-nowrap">
                    Status:
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter("all")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                      selectedStatusFilter === "all"
                        ? "bg-primary text-white shadow-sm"
                        : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter("vacant")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                      selectedStatusFilter === "vacant"
                        ? "bg-emerald-600 text-white shadow-sm"
                        : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                    }`}
                  >
                    Vacant
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter("occupied")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition whitespace-nowrap ${
                      selectedStatusFilter === "occupied"
                        ? "bg-amber-600 text-white shadow-sm"
                        : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                    }`}
                  >
                    Occupied
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredTablesForSelector.map((table) => {
                const isOccupied = table.status === "occupied";
                return (
                  <button
                    key={table.id}
                    type="button"
                    onClick={() => {
                      setActiveSessionOption("dine_in");
                      handleTableChange(table.id);
                    }}
                    className={`group relative rounded-2xl border p-4 text-left transition duration-200 hover:scale-[1.02] hover:shadow-md flex flex-col justify-between h-28 ${
                      isOccupied
                        ? "border-amber-200 bg-amber-50/50 hover:bg-amber-100 text-amber-800"
                        : "border-secondary-200 bg-white hover:bg-mist text-ink-light"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span className="text-sm font-bold truncate max-w-[100px]">
                        {table.name}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${
                          isOccupied
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {isOccupied ? "Occupied" : "Vacant"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-1 w-full pt-1.5 border-t border-secondary-100 dark:border-slate-800 mt-2">
                      <span className="text-[10px] text-secondary-400">
                        {table.capacity
                          ? `${table.capacity} seats`
                          : "No limit"}
                      </span>
                      <span className="text-[9px] bg-secondary-100 text-secondary-700 px-1.5 py-0.5 rounded font-medium border border-secondary-200/50 truncate max-w-[70px]">
                        {table.category?.name || "No Floor"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-5 pb-[calc(env(safe-area-inset-bottom)+11.5rem)] md:pb-44 xl:pb-0">
      <PageHeader
        title={salesTitle}
        subtitle={isMobile ? "" : t("quickPos.subtitle")}
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {isTablesEnabled && (
              <button
                type="button"
                className="btn-ghost h-11 justify-center rounded-[18px] text-ink-light hover:text-ink border border-secondary-200/80 bg-white shadow-2xs font-semibold px-4"
                onClick={() =>
                  navigate(
                    queryRef === "orders" ? "/app/orders" : "/app/billing",
                  )
                }
              >
                <ArrowLeft size={16} className="mr-1.5" />
                {queryRef === "orders" ? "Seating Map" : "Billing Counter"}
              </button>
            )}

            {isTablesEnabled && (
              <button
                type="button"
                onClick={() => setTableSelectorOpen(true)}
                className={`btn-secondary h-11 justify-center rounded-[18px] px-4 font-semibold transition ${
                  activeTableId
                    ? "bg-primary/10 text-primary border-primary/30"
                    : "bg-mist text-ink-light border-secondary-200"
                }`}
              >
                {activeTableId ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse mr-2" />
                    Table:{" "}
                    {allTables.find(
                      (t) => String(t.id) === String(activeTableId),
                    )?.name || activeTableId}{" "}
                    {editingId ? " (Editing)" : ""}
                  </>
                ) : activeSessionOption === "takeaway" ? (
                  "Walk-in / Takeaway ▾"
                ) : activeSessionOption === "delivery" ? (
                  "Delivery ▾"
                ) : (
                  "Change Seating ▾"
                )}
              </button>
            )}

            {canViewSales ? (
              <Link
                className="btn-primary h-11 justify-center rounded-[18px]"
                to="/app/sales"
              >
                {t("quickPos.detailedSales")}
              </Link>
            ) : null}
          </div>
        }
      />

      <div className="md:hidden">
        <MobileFormStepper
          steps={formSteps}
          currentStep={checkoutOpen ? "details" : "items"}
          onStepChange={handleMobileStepChange}
          onNext={() => setCheckoutOpen(true)}
          onBack={handleCloseCheckout}
          canProceed={cart.length > 0}
          backLabel={t("common.back")}
          nextLabel={
            checkoutOpen ? t("common.continue") : t("quickPos.checkout")
          }
          showNavigation={false}
        />
      </div>

      {status.message ? (
        <Notice title={status.message} tone={status.type} />
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <div className="rounded-[28px] border border-secondary-200/70 bg-white/90 p-3 shadow-sm sm:rounded-[32px]">
            {businessProfile?.settings?.enabledModules?.includes("tables") && (
              <div className="flex items-center justify-between bg-primary/5 rounded-2xl p-3 mb-3 border border-primary/10 md:hidden">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-primary/80">
                    Active Order Table
                  </p>
                  <p className="text-sm font-bold text-ink">
                    {activeTableId
                      ? `${allTables.find((t) => String(t.id) === String(activeTableId))?.name || activeTableId}${editingId ? " (Active Bill)" : ""}`
                      : "No Table / Takeaway"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        queryRef === "orders" ? "/app/orders" : "/app/billing",
                      )
                    }
                    className="px-2.5 py-1.5 bg-white text-ink-light border border-secondary-200 text-xs font-bold rounded-xl shadow-2xs flex items-center"
                  >
                    <ArrowLeft size={14} className="mr-1" />
                    Billing
                  </button>
                  <button
                    type="button"
                    onClick={() => setTableSelectorOpen(true)}
                    className="px-3 py-1.5 bg-primary text-white text-xs font-bold rounded-xl shadow"
                  >
                    Change Table
                  </button>
                </div>
              </div>
            )}
            <div className="space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  {!search && (
                    <Search
                      className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-secondary-400"
                      size={20}
                    />
                  )}
                  <input
                    data-barcode-input
                    className={`h-12 w-full rounded-2xl border border-secondary-200 bg-mist text-base font-medium text-ink focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/10 transition shadow-2xs ${
                      search ? "px-4 pr-10" : "pl-11 pr-4"
                    }`}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={
                      t("quickPos.searchPlaceholder") ||
                      "Search menu items, code, or category..."
                    }
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-secondary-400 hover:text-ink-light p-1 rounded-full hover:bg-secondary-100 transition"
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <BarcodeScanButton
                    variant="button"
                    continuous
                    className="h-12 rounded-2xl px-4 text-xs font-bold"
                    title={t("barcode.scanItemsTitle")}
                    hint={t("barcode.scanItemsHint")}
                    onDetected={addScannedCode}
                  />
                  <PhoneScannerButton
                    remote={remoteScanner}
                    className="hidden h-12 rounded-2xl px-4 text-xs font-bold md:inline-flex"
                  />
                  {categoryOptions.length > 7 && (
                    <select
                      id="quick-pos-category"
                      className="input h-12 rounded-2xl bg-mist px-3 text-xs font-bold text-ink-light focus:bg-white border-secondary-200 max-w-[150px] truncate"
                      value={selectedCategory}
                      onChange={(event) => {
                        setSelectedCategory(event.target.value);
                        setProductView("all");
                      }}
                    >
                      {categoryOptions.map((category) => (
                        <option key={category} value={category}>
                          {category === "all"
                            ? t("quickPos.allCategories")
                            : category}
                        </option>
                      ))}
                    </select>
                  )}
                  {canManageInventory ? (
                    <Link
                      className="btn-secondary h-12 justify-center rounded-2xl text-xs font-bold px-4 shrink-0"
                      to="/app/inventory"
                    >
                      + {t("quickPos.addNewItem")}
                    </Link>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <div
                  role="group"
                  aria-label={t("quickPos.productViewLabel")}
                  className="mr-1 inline-flex overflow-hidden rounded-xl border border-secondary-200 bg-white"
                >
                  {[
                    { key: "all", label: t("quickPos.showAllProducts") },
                    {
                      key: "selected",
                      label: `${t("quickPos.showSelectedProducts")} (${selectedProducts.length})`,
                    },
                  ].map((option) => {
                    const active = productView === option.key;
                    return (
                      <button
                        key={option.key}
                        id={`quick-pos-view-${option.key}`}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setProductView(option.key)}
                        className={`px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${
                          active
                            ? "bg-primary/10 text-primary"
                            : "text-secondary-700 hover:bg-mist"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
                {quickCategoryOptions.map((category) => {
                  const isActive =
                    !showingSelectedOnly && category === selectedCategory;
                  const label =
                    category === "all" ? t("quickPos.allCategories") : category;

                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(category);
                        setProductView("all");
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                        isActive
                          ? "bg-primary text-white shadow-sm"
                          : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-[32px] border border-dashed border-secondary-200 bg-white/70 px-5 py-12 text-center text-secondary-500">
              {t("common.loading")}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-[32px] border border-dashed border-secondary-200 bg-white/70 px-5 py-12 text-center">
              <Package2 className="mx-auto text-secondary-300" size={34} />
              <p className="mt-4 text-lg font-semibold text-ink-light">
                {showingSelectedOnly
                  ? t("quickPos.noSelectedProducts")
                  : t("quickPos.noProducts")}
              </p>
              <p className="mt-2 text-sm text-secondary-500">
                {showingSelectedOnly
                  ? t("quickPos.noSelectedProductsHint")
                  : t("quickPos.noProductsHint")}
              </p>
              {showingSelectedOnly ? (
                <button
                  type="button"
                  className="btn-secondary mt-4 h-10 rounded-2xl px-4 text-xs font-bold"
                  onClick={() => setProductView("all")}
                >
                  {t("quickPos.showAllProducts")}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="pb-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-3 2xl:grid-cols-4">
                {visibleProducts.map((product) => {
                  // The tile controls the cart line for the unit it shows.
                  const selectedUnitType = getTileUnitType(product);
                  const productLines = cart.filter(
                    (item) => String(item.productId) === String(product.id),
                  );
                  const inCart = productLines.find((item) =>
                    isSameCartLine(item, product.id, selectedUnitType),
                  );
                  const otherUnitLines = productLines.filter(
                    (item) => item !== inCart,
                  );
                  const inCartQty = inCart
                    ? Number(inCart.quantity).toFixed(0)
                    : "0";
                  const selectedUnitPrice = deriveUnitPrice(
                    product,
                    selectedUnitType,
                  );
                  const isExpiredStock = isAllStockExpired(product);
                  const isOutOfStock = getSellableQuantity(product) <= 0;

                  return (
                    <article
                      key={product.id}
                      className={`flex flex-col overflow-hidden rounded-[20px] border bg-white shadow-sm transition-all hover:shadow-md ${
                        isOutOfStock
                          ? "opacity-75 bg-red-50 border-red-200"
                          : productLines.length
                            ? "border-primary ring-1 ring-primary-500 shadow-sm"
                            : "border-secondary-100 hover:border-secondary-300"
                      }`}
                    >
                      <div className="flex flex-1 flex-col p-2.5">
                        <div className="flex items-start gap-2.5">
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              className="h-10 w-10 shrink-0 rounded-lg object-cover border border-secondary-100 dark:border-slate-800 cursor-zoom-in"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewImage(product.imageUrl);
                              }}
                            />
                          ) : null}
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate text-xs font-bold text-ink ${isOutOfStock ? "text-red-900" : ""}`}
                            >
                              {product.name}
                            </p>
                            <p
                              className={`mt-0.5 truncate text-[11px] text-secondary-500 ${isOutOfStock ? "text-red-600" : ""}`}
                            >
                              {product.categoryName ||
                                product.companyName ||
                                t("general")}
                            </p>
                          </div>
                        </div>

                        {product.secondaryUnit && (
                          <div className="mt-2.5 flex items-center gap-1.5">
                            {otherUnitLines.length ? (
                              <span
                                className="truncate rounded-full bg-primary-50 px-2 py-0.5 text-[10px] font-semibold text-primary-700"
                                title={t("quickPos.alsoInBill")}
                              >
                                {otherUnitLines
                                  .map(
                                    (line) =>
                                      `+${Number(line.quantity || 0)} ${getUnitShortcut(
                                        getProductUnitLabel(
                                          line,
                                          line.unitType || "primary",
                                        ),
                                      )}`,
                                  )
                                  .join(" ")}
                              </span>
                            ) : null}
                            {renderProductUnitSelect(product)}
                          </div>
                        )}

                        <div className="mt-auto pt-2">
                          <div className="flex items-end justify-between gap-1">
                            <p
                              className={`text-xs font-bold ${isOutOfStock ? "text-red-700" : "text-primary-700"}`}
                            >
                              {money(
                                inCart?.unitPrice ||
                                  selectedUnitPrice ||
                                  product.sellingPrice ||
                                  product.salePrice ||
                                  0,
                              )}
                            </p>
                            <p
                              className={`text-[11px] font-medium ${isOutOfStock ? "text-red-400" : "text-secondary-400"}`}
                            >
                              {formatStockLabel(product, selectedUnitType)}
                            </p>
                          </div>

                          <div className="mt-2 flex">
                            {isOutOfStock ? (
                              <div className="w-full text-center py-1.5 text-[10px] font-bold text-red-600 uppercase tracking-wider">
                                {isExpiredStock
                                  ? t("sales.allStockExpired") ||
                                    "All stock is expired"
                                  : t("products.outOfStock") || "Out of Stock"}
                              </div>
                            ) : Number(inCartQty) > 0 ? (
                              <div className="flex w-full items-center justify-between rounded-full bg-primary-50 px-1 py-1">
                                <button
                                  type="button"
                                  className="rounded-full bg-white p-1 text-primary shadow-sm"
                                  onClick={() =>
                                    updateCartQuantity(
                                      inCart._key,
                                      Number(inCartQty) - 1,
                                    )
                                  }
                                >
                                  <Minus size={12} />
                                </button>
                                <div className="flex items-center gap-0.5 min-w-0 flex-1 px-1">
                                  <input
                                    className="w-full border-0 bg-transparent p-0 text-center text-xs font-bold text-primary-900 focus:outline-none focus:ring-0"
                                    type="number"
                                    inputMode="decimal"
                                    value={inCartQty}
                                    onChange={(e) =>
                                      updateCartQuantity(
                                        inCart._key,
                                        e.target.value,
                                      )
                                    }
                                  />
                                </div>
                                <button
                                  type="button"
                                  className="rounded-full bg-primary p-1 text-white shadow-sm"
                                  onClick={() =>
                                    updateCartQuantity(
                                      inCart._key,
                                      Number(inCartQty) + 1,
                                    )
                                  }
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn-ghost w-full justify-center rounded-full py-1.5 text-xs"
                                onClick={() =>
                                  addProductToCart(product, selectedUnitType)
                                }
                              >
                                {t("common.add")}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              {hasMoreMobileProducts ? (
                <div
                  ref={mobileProductLoadMoreRef}
                  className="h-8"
                  aria-hidden="true"
                />
              ) : null}
            </div>
          )}
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-6 rounded-[32px] border border-secondary-200/70 bg-white/90 p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-secondary-400">
                  {t("quickPos.currentBill")}
                </p>
                <h3 className="mt-2 font-serif text-2xl text-ink">
                  {suggestedInvoiceNo || t("quickPos.draftBill")}
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn-ghost rounded-full px-3"
                  onClick={() => setPartySelectorOpen(true)}
                >
                  {selectedParty ? t("common.change") : t("quickPos.selectParty")}
                </button>
                {selectedParty ? (
                  <button
                    type="button"
                    aria-label={t("common.remove")}
                    title={t("common.remove")}
                    className="btn-ghost rounded-full px-2 text-rose-600"
                    onClick={() => setSelectedParty(null)}
                  >
                    <X size={14} />
                  </button>
                ) : null}
              </div>
            </div>

            {/* <div className="mt-5 rounded-[24px] border border-secondary-200 bg-mist px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-100 text-primary-700">
                  <UserRound size={18} />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">{selectedParty?.name || t('quickPos.walkInCustomer')}</p>
                  <p className="mt-1 text-sm text-secondary-500">{selectedParty?.phone || t('quickPos.walkInHint')}</p>
                </div>
              </div>
            </div> */}

            {activeSessionOption === "delivery" && (
              <div className="mt-4 rounded-2xl border border-secondary-200 bg-mist/50 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-secondary-500 flex items-center gap-1.5">
                    <Truck size={14} className="text-primary" /> Delivery
                    Details
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDeliveryFormState({
                        customerName:
                          activeAttributes?.customer_name ||
                          selectedParty?.name ||
                          "",
                        customerPhone:
                          activeAttributes?.customer_phone ||
                          selectedParty?.phone ||
                          "",
                        location:
                          activeAttributes?.customer_address ||
                          selectedParty?.address ||
                          "",
                        notes: checkoutForm?.notes || "",
                      });
                      setDeliveryFormOpen(true);
                    }}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <div className="text-xs space-y-1 text-ink-light">
                  <p>
                    <span className="font-semibold text-ink">Name:</span>{" "}
                    {activeAttributes?.customer_name || "-"}
                  </p>
                  <p>
                    <span className="font-semibold text-ink">Phone:</span>{" "}
                    {activeAttributes?.customer_phone || "-"}
                  </p>
                  <p>
                    <span className="font-semibold text-ink">Location:</span>{" "}
                    {activeAttributes?.customer_address || "-"}
                  </p>
                  {checkoutForm?.notes && (
                    <p>
                      <span className="font-semibold text-ink">Notes:</span>{" "}
                      {checkoutForm.notes}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="mt-5 max-h-[340px] space-y-3 overflow-y-auto pr-1">
              {cart.length === 0 ? (
                <div className="rounded-[24px] border border-dashed border-secondary-200 bg-mist px-4 py-8 text-center">
                  <ShoppingBag
                    className="mx-auto text-secondary-300"
                    size={28}
                  />
                  <p className="mt-3 text-sm font-semibold text-ink-light">
                    {t("quickPos.emptyCart")}
                  </p>
                  <p className="mt-1 text-xs text-secondary-500">
                    {t("quickPos.emptyCartHint")}
                  </p>
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={item._key}
                    className="rounded-[24px] border border-secondary-200 bg-mist px-4 py-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">
                          {item.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <span className="text-xs text-secondary-500">
                            {t("currency.symbol")}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            className="w-20 border-0 bg-transparent p-0 text-xs font-medium text-secondary-700 focus:outline-none focus:ring-0"
                            value={item.unitPrice}
                            onChange={(e) =>
                              updateCartPrice(item._key, e.target.value)
                            }
                          />
                          {renderUnitSwitcher(item)}
                        </div>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-primary-700">
                        {money(item.lineTotal)}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[18px] bg-white px-3 py-1">
                      <div className="flex items-center gap-2 rounded-full border border-primary-100 bg-white px-1">
                        <button
                          type="button"
                          className="rounded-full bg-secondary-100 p-2 text-secondary-700"
                          onClick={() =>
                            updateCartQuantity(
                              item._key,
                              Number(item.quantity) - 1,
                            )
                          }
                        >
                          <Minus size={14} />
                        </button>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            className="w-12 border-0 bg-transparent p-0 text-center text-sm font-semibold text-ink focus:outline-none focus:ring-0"
                            value={item.quantity || ""}
                            placeholder="0"
                            onChange={(e) =>
                              updateCartQuantity(item._key, e.target.value)
                            }
                          />
                          <span className="text-xs text-secondary-500">
                            {getUnitShortcut(
                              getProductUnitLabel(item, item.unitType),
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="rounded-full bg-primary p-2 text-white"
                          onClick={() =>
                            updateCartQuantity(
                              item._key,
                              Number(item.quantity) + 1,
                            )
                          }
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="rounded-full border border-rose-100 bg-white p-2 text-rose-500 transition hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => updateCartQuantity(item._key, 0)}
                        aria-label={t("common.delete")}
                        title={t("common.delete")}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-5 border-t border-secondary-200 pt-4 space-y-3">
              <div className="flex items-center justify-between text-sm text-secondary-500">
                <span>{t("sales.subTotal")}</span>
                <span>{money(totals.subTotal)}</span>
              </div>

              <label className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary-500">
                <span className="min-w-0 max-w-full">
                  <span className="block">{t("Tax") || "VAT"}</span>
                  <span className="block text-[11px] font-semibold text-primary-700">
                    {Number(checkoutForm.taxRate || 0) > 0
                      ? money(totals.taxTotal)
                      : `+ ${t("sales.addTax")}`}
                  </span>
                </span>
                <div className="min-w-[7rem] w-full max-w-[8rem] shrink-0 sm:w-auto">
                  <div className="relative">
                    <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-secondary-400">
                      %
                    </div>
                    <input
                      className="input h-8 w-full rounded-lg border-primary/20 pl-7 text-right text-xs font-bold focus:border-primary focus:ring-primary/10"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={checkoutForm.taxRate || ""}
                      onChange={(event) =>
                        setCheckoutForm((previous) => ({
                          ...previous,
                          taxRate: event.target.value,
                        }))
                      }
                      placeholder="0"
                    />
                  </div>
                </div>
              </label>

              <label className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary-500">
                <span className="min-w-0 max-w-full">
                  <span className="block">{t("quickPos.discount")}</span>
                  <span className="block text-[11px] font-semibold text-primary-700">
                    {Number(checkoutForm.discount || 0) > 0
                      ? `- ${money(totals.discountTotal)}`
                      : `+ ${t("sales.addDiscount")}`}
                  </span>
                </span>
                <div className="min-w-[7rem] w-full max-w-[8rem] shrink-0 sm:w-auto">
                  <div className="relative">
                    <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-secondary-400">
                      {t("currency.symbol")}
                    </div>
                    <input
                      className="input h-8 w-full rounded-lg border-primary/20 pl-8 text-right text-xs font-bold focus:border-primary focus:ring-primary/10"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={checkoutForm.discount || ""}
                      onChange={(event) =>
                        setCheckoutForm((previous) => ({
                          ...previous,
                          discount: event.target.value,
                        }))
                      }
                      placeholder="0"
                    />
                  </div>
                </div>
              </label>

              {selectedParty && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary-500">
                  <span>{t("services.amountReceived")}</span>
                  {showAmountReceivedInput && !isPaid ? (
                    <div className="min-w-[7rem] w-full max-w-[8rem] shrink-0 sm:w-auto">
                      <div className="relative">
                        <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-secondary-400">
                          {t("currency.symbol")}
                        </div>
                        <input
                          autoFocus
                          className="input h-8 rounded-lg pl-8 text-right font-bold w-full border-primary/20 focus:border-primary focus:ring-primary/10 text-xs"
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={checkoutForm.amountReceived}
                          onChange={(event) => {
                            const val = event.target.value;
                            setCheckoutForm((previous) => ({
                              ...previous,
                              amountReceived: val,
                            }));
                            const numVal = Number(val || 0);
                            setIsPaid(numVal >= totals.grandTotal && totals.grandTotal > 0);
                          }}
                          onBlur={() => setShowAmountReceivedInput(false)}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          if (isPaid) {
                            setIsPaid(false);
                            setCheckoutForm((previous) => ({
                              ...previous,
                              amountReceived: "0",
                            }));
                          }
                          setShowAmountReceivedInput(true);
                        }}
                        className="hover:text-primary-600 transition-colors font-medium"
                      >
                        {isPaid
                          ? money(totals.grandTotal)
                          : Number(checkoutForm.amountReceived || 0) > 0
                            ? money(checkoutForm.amountReceived)
                            : `+ ${t("sales.addReceived")}`}
                      </button>
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded accent-primary-600 cursor-pointer"
                        checked={isPaid}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIsPaid(checked);
                          if (checked) {
                            setCheckoutForm((prev) => ({
                              ...prev,
                              amountReceived: totals.grandTotal.toFixed(2),
                            }));
                          } else {
                            setCheckoutForm((prev) => ({
                              ...prev,
                              amountReceived: "0",
                            }));
                          }
                        }}
                        title={t("quickPos.fullyPaid")}
                      />
                    </div>
                  )}
                </div>
              )}

              {selectedParty && dueAmount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-amber-600">
                  <span>{t("sales.dueAmount")}</span>
                  <span>{money(dueAmount)}</span>
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-secondary-100 pt-3 text-lg font-bold text-ink">
                <span>{t("sales.grandTotal")}</span>
                <span>{money(totals.grandTotal)}</span>
              </div>
            </div>

            <div className="mt-5">{renderFooterBar()}</div>
          </div>
        </aside>
      </div>

      {!checkoutOpen && !successState ? (
        <div className="fixed inset-x-0 z-30 border-t border-secondary-200/80 bg-white/95 px-4 py-3 shadow-[0_-12px_40px_rgba(15,23,42,0.12)] backdrop-blur xl:hidden bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] md:bottom-0 md:left-64">
          {renderFooterBar({ compact: true })}
        </div>
      ) : null}

      <QuickPosCheckoutDialog
        isOpen={checkoutOpen}
        onClose={handleCloseCheckout}
        t={t}
        money={money}
        status={status}
        cart={cart}
        cartCount={cartCount}
        totals={totals}
        checkoutForm={checkoutForm}
        setCheckoutForm={setCheckoutForm}
        onPaymentChange={handleCheckoutPaymentChange}
        bankAccountError={bankAccountError}
        selectedParty={selectedParty}
        onSelectParty={() => setPartySelectorOpen(true)}
        onRemoveParty={() => setSelectedParty(null)}
        isPaid={isPaid}
        setIsPaid={setIsPaid}
        showTables={Boolean(businessProfile?.settings?.enabledModules?.includes("tables"))}
        vacantTables={vacantTables}
        isTablesEnabled={isTablesEnabled}
        activeSessionOption={activeSessionOption}
        activeAttributes={activeAttributes}
        onEditDelivery={() => {
          setDeliveryFormState({
            customerName:
              activeAttributes?.customer_name || selectedParty?.name || "",
            customerPhone:
              activeAttributes?.customer_phone || selectedParty?.phone || "",
            location:
              activeAttributes?.customer_address || selectedParty?.address || "",
            notes: checkoutForm?.notes || "",
          });
          setDeliveryFormOpen(true);
        }}
        suggestedInvoiceNo={suggestedInvoiceNo}
        quickAmountOptions={quickAmountOptions}
        changeAmount={changeAmount}
        dueAmount={dueAmount}
        submitting={submitting || saveOnceBusy}
        onSubmit={handleSubmit}
        onEditItems={handleCloseCheckout}
      />

      <QuickPartySelector
        isOpen={partySelectorOpen}
        onClose={() => setPartySelectorOpen(false)}
        onSelect={setSelectedParty}
        selectedParty={selectedParty}
        type="customer"
        includeWalkIn
        walkInLabel={t("quickPos.walkInCustomer")}
        walkInDescription={t("quickPos.walkInHint")}
        title={t("quickPos.selectPartyTitle")}
      />

      <QuickActionSuccessDialog
        isOpen={Boolean(successState)}
        onClose={handleSuccessClose}
        closeLabel={t("common.close")}
        title={t("quickPos.saleRecorded")}
        description={
          successState
            ? t("quickPos.saleRecordedDescription", {
                invoice: successState.invoiceNo || t("quickPos.draftBill"),
                amount: money(successState.total),
              })
            : ""
        }
        primaryAction={
          successState?.id ? (
            <button
              type="button"
              className="btn-primary h-14 w-full justify-center rounded-[22px] text-base"
              onClick={() => {
                setSuccessState(null);
                openSaleBill(successState.id, false);
              }}
            >
              {successState?.action === "print"
                ? t("quickPos.openPrintPreview")
                : t("quickPos.viewInvoice")}
            </button>
          ) : null
        }
        secondaryAction={
          successState?.id ? (
            <div className="flex flex-col gap-2.5 w-full">
              <button
                type="button"
                className="btn-secondary h-14 w-full justify-center rounded-[22px] text-base bg-secondary-100 text-secondary-900 hover:bg-secondary-200"
                onClick={() => {
                  setSuccessState(null);
                  openSaleBill(successState.id, true, { autoPrint: true });
                }}
              >
                Print Thermal Receipt
              </button>
              <button
                type="button"
                className="btn-ghost h-14 w-full justify-center rounded-[22px] text-base"
                onClick={handleSuccessClose}
              >
                {t("quickPos.newSale")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn-ghost h-14 w-full justify-center rounded-[22px] text-base"
              onClick={handleSuccessClose}
            >
              {t("quickPos.newSale")}
            </button>
          )
        }
      />

      {saleInvoice ? (
        <SaleInvoiceModal
          sale={saleInvoice.sale}
          bizSettings={bizSettings}
          money={money}
          t={t}
          initialThermal={saleInvoice.initialThermal}
          autoPrint={Boolean(saleInvoice.autoPrint)}
          onAutoPrinted={saleInvoice.autoPrint ? handleAutoPrinted : undefined}
          autoPrintNotify={false}
          onClose={() => setSaleInvoice(null)}
          onReprinted={(updated) => {
            if (updated) setSaleInvoice((cur) => (cur ? { ...cur, sale: updated } : cur));
          }}
        />
      ) : null}

      {/* Table Selector Modal */}
      <Dialog
        isOpen={tableSelectorOpen}
        onClose={() => setTableSelectorOpen(false)}
        title="Select Table Plan"
        size="lg"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-secondary-100 pb-3 dark:border-slate-800">
            <p className="text-xs text-secondary-400 font-semibold uppercase tracking-wider">
              Choose Table or Seating Area
            </p>
            <button
              type="button"
              onClick={() => {
                setTableSelectorOpen(false);
                navigate("/app/billing");
              }}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
            >
              Billing Counter Grid →
            </button>
          </div>

          <div className="flex flex-col gap-3 border-b border-secondary-100 pb-3 dark:border-slate-800">
            {/* Floor Filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase font-bold text-secondary-400 mr-1 whitespace-nowrap shrink-0">
                Floor:
              </span>
              <button
                type="button"
                onClick={() => setSelectedFloorFilter("all")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  selectedFloorFilter === "all"
                    ? "bg-primary text-white shadow-sm"
                    : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                }`}
              >
                All Floors
              </button>
              {floors.map((floor) => (
                <button
                  key={floor.id}
                  type="button"
                  onClick={() => setSelectedFloorFilter(floor.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                    selectedFloorFilter === floor.id
                      ? "bg-primary text-white shadow-sm"
                      : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                  }`}
                >
                  {floor.name}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedFloorFilter("unassigned")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  selectedFloorFilter === "unassigned"
                    ? "bg-primary text-white shadow-sm"
                    : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                }`}
              >
                Unassigned
              </button>
            </div>

            {/* Status Filters */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-secondary-100/60 pt-2.5">
              <span className="text-[10px] uppercase font-bold text-secondary-400 mr-1 whitespace-nowrap shrink-0">
                Status:
              </span>
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("all")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  selectedStatusFilter === "all"
                    ? "bg-primary text-white shadow-sm"
                    : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("vacant")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  selectedStatusFilter === "vacant"
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                }`}
              >
                Vacant
              </button>
              <button
                type="button"
                onClick={() => setSelectedStatusFilter("occupied")}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition ${
                  selectedStatusFilter === "occupied"
                    ? "bg-amber-600 text-white shadow-sm"
                    : "bg-white text-secondary-700 hover:bg-mist border border-secondary-200"
                }`}
              >
                Occupied
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setActiveSessionOption("takeaway");
                handleTableChange("");
                setTableSelectorOpen(false);
              }}
              className={`rounded-2xl border p-4 text-center transition flex flex-col justify-center items-center h-28 ${
                activeSessionOption === "takeaway" && !activeTableId
                  ? "border-primary bg-primary/5 font-bold text-primary"
                  : "border-secondary-200 bg-white hover:bg-mist text-ink-light"
              }`}
            >
              <span className="text-sm font-semibold">Walk-in / Takeaway</span>
              <span className="text-[10px] text-secondary-400 mt-1">
                No table reference
              </span>
            </button>

            <button
              type="button"
              onClick={handleSelectDelivery}
              className={`rounded-2xl border p-4 text-center transition flex flex-col justify-center items-center h-28 ${
                activeSessionOption === "delivery" && !activeTableId
                  ? "border-primary bg-primary/5 font-bold text-primary"
                  : "border-secondary-200 bg-white hover:bg-mist text-ink-light"
              }`}
            >
              <span className="text-sm font-semibold">Home Delivery</span>
              <span className="text-[10px] text-secondary-400 mt-1">
                No table reference
              </span>
            </button>

            {filteredTablesForSelector.map((table) => {
              const isSelected = String(table.id) === String(activeTableId);
              const isOccupied = table.status === "occupied";

              return (
                <button
                  key={table.id}
                  type="button"
                  onClick={() => {
                    setActiveSessionOption("dine_in");
                    handleTableChange(table.id);
                    setTableSelectorOpen(false);
                  }}
                  className={`group relative rounded-2xl border p-4 text-left transition duration-200 hover:scale-[1.02] hover:shadow-md flex flex-col justify-between h-28 ${
                    isSelected
                      ? "border-primary bg-primary/10 font-bold text-primary shadow-sm"
                      : isOccupied
                        ? "border-amber-200 bg-amber-50/50 hover:bg-amber-100 text-amber-800"
                        : "border-secondary-200 bg-white hover:bg-mist text-ink-light"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-sm font-bold truncate max-w-[90px]">
                      {table.name}
                    </span>
                    <span
                      className={`px-1 py-0.5 rounded text-[7px] font-bold uppercase tracking-wider ${isOccupied ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}
                    >
                      {isOccupied ? "Occupied" : "Vacant"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 w-full pt-1.5 border-t border-secondary-100 dark:border-slate-800 mt-2">
                    <span className="text-[10px] text-secondary-400">
                      {table.capacity ? `${table.capacity} seats` : "No limit"}
                    </span>
                    <span className="text-[9px] bg-secondary-100 text-secondary-700 px-1.5 py-0.5 rounded font-medium border border-secondary-200/50 truncate max-w-[70px]">
                      {table.category?.name || "No Floor"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex justify-end pt-2 border-t border-secondary-100">
            <button
              type="button"
              onClick={() => setTableSelectorOpen(false)}
              className="btn-secondary rounded-xl py-2 px-4 text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      </Dialog>

      {/* Image Preview Dialog */}
      <Dialog
        isOpen={previewImage !== null}
        onClose={() => setPreviewImage(null)}
        title={t("common.preview") || "Image Preview"}
        size="lg"
      >
        <div className="flex justify-center items-center p-2 bg-mist rounded-2xl overflow-hidden">
          <img
            src={previewImage}
            alt="Preview"
            className="max-w-full max-h-[70vh] rounded-xl object-contain"
          />
        </div>
      </Dialog>

      {/* Delivery Information Dialog */}
      <Dialog
        isOpen={deliveryFormOpen}
        onClose={() => setDeliveryFormOpen(false)}
        title="Delivery Information"
        size="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setCheckoutForm((prev) => ({
              ...prev,
              notes: deliveryFormState.notes,
            }));
            setActiveAttributes((prev) => ({
              ...prev,
              customer_name: deliveryFormState.customerName,
              customer_phone: deliveryFormState.customerPhone,
              customer_address: deliveryFormState.location,
            }));
            setDeliveryFormOpen(false);
          }}
          className="space-y-4"
        >
          <div>
            <label className="label text-ink-light font-semibold text-xs">
              Customer Name
            </label>
            <input
              type="text"
              required
              className="input mt-1.5 w-full rounded-xl border border-secondary-200 text-sm focus:border-primary"
              placeholder="Enter customer name"
              value={deliveryFormState.customerName}
              onChange={(e) =>
                setDeliveryFormState((prev) => ({
                  ...prev,
                  customerName: e.target.value,
                }))
              }
            />
          </div>
          <div>
            <label className="label text-ink-light font-semibold text-xs">
              Phone Number (Optional)
            </label>
            <input
              type="tel"
              className="input mt-1.5 w-full rounded-xl border border-secondary-200 text-sm focus:border-primary"
              placeholder="Enter phone number"
              value={deliveryFormState.customerPhone}
              onChange={(e) =>
                setDeliveryFormState((prev) => ({
                  ...prev,
                  customerPhone: e.target.value,
                }))
              }
            />
          </div>
          <div>
            <label className="label text-ink-light font-semibold text-xs">
              Location / Address
            </label>
            <textarea
              required
              className="input mt-1.5 w-full rounded-xl border border-secondary-200 text-sm min-h-[70px] resize-none focus:border-primary"
              placeholder="Enter delivery address"
              value={deliveryFormState.location}
              onChange={(e) =>
                setDeliveryFormState((prev) => ({
                  ...prev,
                  location: e.target.value,
                }))
              }
            />
          </div>
          <div>
            <label className="label text-ink-light font-semibold text-xs">
              Notes / Special Instructions
            </label>
            <textarea
              className="input mt-1.5 w-full rounded-xl border border-secondary-200 text-sm min-h-[70px] resize-none focus:border-primary"
              placeholder="Special instructions for delivery"
              value={deliveryFormState.notes}
              onChange={(e) =>
                setDeliveryFormState((prev) => ({
                  ...prev,
                  notes: e.target.value,
                }))
              }
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-secondary-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setDeliveryFormOpen(false)}
              className="btn-secondary rounded-xl py-2 px-4 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary rounded-xl py-2 px-4 text-xs font-semibold"
            >
              Save Delivery Info
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
