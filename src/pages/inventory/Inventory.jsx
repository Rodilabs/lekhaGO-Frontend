import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import PageHeader from "../../components/layout/PageHeader";
import Notice from "../../components/ui/Notice";
import Pagination from "../../components/ui/Pagination";
import FormSectionCard from "../../components/ui/FormSectionCard.jsx";
import CategorySearchCreateField from "../../components/inventory/CategorySearchCreateField.jsx";
import UnitQuickCreate from "../../components/inventory/UnitQuickCreate.jsx";
import { Dialog } from "../../components/ui/Dialog.tsx";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth.jsx";
import { useI18n } from "../../lib/i18n.jsx";
import {
  getPurityOptionsForMetal,
  METAL_TYPE_OPTIONS,
} from "../../lib/business/jewellery.js";
import { useBusinessSettings } from "../../lib/business/businessSettings.jsx";
import {
  buildSettingsTabPath,
  UNITS_SETTINGS_TAB,
} from "../../lib/business/settingsTabs.js";
import { useShallow } from "zustand/react/shallow";
import { useProductStore } from "../../stores/products";
import {
  Pencil,
  Plus,
  History,
  AlertTriangle,
  Clock,
  TrendingUp,
  TrendingDown,
  Trash2,
  Eye,
  Layers,
  Barcode,
  ChevronRight,
} from "lucide-react";
import ImageCropperModal from "../../components/form/ImageCropperModal.jsx";
import StatsCard, { STATS_GRID_CLASS } from "../../components/ui/StatsCard.jsx";
import ConfirmDialog from "../../components/ui/ConfirmDialog.jsx";
import ActionMenu from "../../components/ui/ActionMenu.jsx";
import FlexibleDateInput from "../../components/form/FlexibleDateInput.jsx";
import DateDisplay from "../../components/form/DateDisplay.jsx";
import ProductDetailDialog from "../../components/inventory/ProductDetailDialog.jsx";
import BarcodeScanButton from "../../components/inventory/BarcodeScanButton.jsx";
import BarcodeLabelsDialog from "../../components/inventory/BarcodeLabelsDialog.jsx";
import useBarcodeScanner from "../../hooks/useBarcodeScanner.js";
import { barcodeKey, findProductByBarcode } from "../../lib/inventory/barcode.js";
import {
  codeGeneratorDenial,
  generateUniqueItemCode,
  isDuplicateItemCodeError,
  resolveNewItemCode,
} from "../../lib/inventory/itemCode.js";
import RecipeEditor from "../../components/inventory/RecipeEditor.jsx";
import ProductPhotosField from "../../components/inventory/ProductPhotosField.jsx";
import OnlineStoreSection from "../../components/inventory/OnlineStoreSection.jsx";
import VariantsEditor from "../../components/inventory/VariantsEditor.jsx";
import VariantQuickList from "../../components/inventory/VariantQuickList.jsx";
import ProductGroupPage from "../../components/inventory/ProductGroupPage.jsx";
import { readVariants } from "../../lib/inventory/variantGroup.js";
import {
  MAX_PRODUCT_IMAGES,
  buildOnlineFields,
  isOnlineSellingEnabled,
  makeEmptyOnline,
  makeVariantRow,
  optionNamesFromVariants,
  productToOnline,
  validateVariantDraft,
  variantLabel,
} from "../../lib/inventory/onlineProduct.js";
import { saveVariantRows } from "../../lib/inventory/variantSave.js";
import {
  buildProductPayload,
  makeEmptyItem,
  parseNumber,
  toDateInputValue,
} from "../../lib/inventory/productPayload.js";
import { formatDateBoth } from "../../lib/dates/nepaliDate.js";
import { hasRestaurantAddon } from "../../lib/business/hospitality.js";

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

function getProductBrandName(product = {}) {
  if (typeof product.companyName === "string" && product.companyName.trim())
    return product.companyName.trim();
  if (typeof product.brand === "string" && product.brand.trim())
    return product.brand.trim();
  return "";
}

function productToForm(product = {}) {
  return {
    name: product.name || "",
    companyName: getProductBrandName(product),
    categoryId: String(product.categoryId ?? product.category?.id ?? ""),
    unitId: String(product.unitId ?? product.unit?.id ?? ""),
    itemCode: product.sku || "",
    itemType: product.itemType || "goods",
    metalType: product.metalType || "",
    purity: product.purity || "",
    openingStock: String(product.openingStock ?? product.stockOnHand ?? ""),
    primaryUnit: product.primaryUnit || "",
    secondaryUnit: product.secondaryUnit || "",
    conversionRate: String(product.conversionRate ?? "0"),
    salePrice: String(product.salePrice ?? "0"),
    purchasePrice: String(product.purchasePrice ?? "0"),
    secondarySalePrice: String(product.secondarySalePrice ?? "0"),
    mrpPrice: String(product.mrpPrice ?? "0"),
    wholesalePrice: String(product.wholesalePrice ?? "0"),
    minWholesaleQuantity: String(product.minWholesaleQuantity ?? ""),
    lowStockAlert: Boolean(product.lowStockAlert),
    imageUrl: product.imageUrl || "",
    stockMode: String(product.stockMode || "self").toLowerCase(),
    expiryDate: toDateInputValue(product.expiryDate),
    batchNumber: product.batchNumber || "",
  };
}

function getCurrentStock(product = {}) {
  return Number(product.stockOnHand ?? product.openingStock ?? 0);
}

function getUnitText(unit = {}) {
  if (typeof unit === "string" || typeof unit === "number") {
    return cleanUnitLabel(unit);
  }
  if (!unit || typeof unit !== "object") return "";
  return cleanUnitLabel(unit.name || unit.symbol || unit.displayName || "");
}

function cleanUnitLabel(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = text.match(/^(.+?)\s*\([^)]*\)\s*$/);
  return (match ? match[1] : text).trim();
}

function getUnitOptionLabel(unit = {}) {
  const name = String(unit?.name || "").trim();
  const symbol = String(unit?.symbol || "").trim();
  if (name && symbol && name.toLowerCase() !== symbol.toLowerCase()) {
    return `${name} (${symbol})`;
  }
  return name || symbol;
}

function getExpiryDateColorClass(expiryDateStr) {
  if (!expiryDateStr) return "";
  const expiryDate = new Date(expiryDateStr);
  const today = new Date();

  expiryDate.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);

  const diffTime = expiryDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays <= 10) {
    return "text-rose-600 dark:text-rose-400 font-semibold";
  } else if (diffDays <= 20) {
    return "text-amber-600 dark:text-amber-400 font-semibold";
  } else {
    return "text-emerald-600 dark:text-emerald-400 font-semibold";
  }
}

function getExpiryRemainingDaysText(expiryDateStr, t) {
  if (!expiryDateStr) return "";
  const expiryDate = new Date(expiryDateStr);
  const today = new Date();

  expiryDate.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);

  const diffTime = expiryDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return t("inventory.expired") || "Expired";
  } else if (diffDays === 0) {
    return t("inventory.expiresToday") || "Expires today";
  } else {
    return (
      t("inventory.daysRemaining", { count: diffDays }) ||
      `${diffDays} days remaining`
    );
  }
}

function isRestockableProduct(product = {}) {
  // A variant group holds no stock; its variants are restocked one by one.
  if (product.isVariantGroup === true) return false;
  return String(product.itemType || "").toLowerCase() !== "service";
}

function formatQuantity(value) {
  return Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

const getInventoryItemRowId = (itemId) => `inventory-item-row-${itemId}`;
const getInventoryItemCardId = (itemId) => `inventory-item-card-${itemId}`;
const getInventoryItemActionId = (action, itemId) =>
  `inventory-item-${action}-${itemId}`;

function getItemTypeLabel(itemType, itemTypeOptions, t) {
  const match = itemTypeOptions.find((option) => option.value === itemType);
  if (match?.label) return match.label;
  if (itemType === "service") return t("products.service");
  if (itemType === "part") return t("products.part");
  return t("products.goods");
}

export default function Inventory() {
  const { t } = useI18n();
  const { canManageFeature, canViewFeature, businessId } = useAuth();
  const { businessProfile, settings: businessSettings } = useBusinessSettings();
  // "Sell online" in Settings. Off for every shop until it is switched on;
  // while off, the item form and what it sends stay exactly as before.
  const onlineSelling = isOnlineSellingEnabled(businessSettings);
  const canManageInventory = canManageFeature("inventory");
  const canViewPurchasePrice = canViewFeature("purchasePrice");
  const canManagePurchasePrice = canManageFeature("purchasePrice");
  // Barcode generator: "view" prints labels, "manage" also generates new codes.
  // Owners always pass. Typing or scanning a code needs only inventory manage.
  const canGenerateCodes = canManageFeature("barcodes");
  const canPrintLabels = canViewFeature("barcodes");
  // Selecting only what this page renders. Subscribing to the whole store also
  // subscribed to its internal `lists` cache, so every fetch for any query
  // re-rendered the entire page.
  const {
    products,
    total: productsTotal,
    loading: productsLoading,
    error: productsError,
    fetch: fetchProducts,
    invalidate: invalidateProducts,
    patchProduct,
  } = useProductStore(
    useShallow((state) => ({
      products: state.products,
      total: state.total,
      loading: state.loading,
      error: state.error,
      fetch: state.fetch,
      invalidate: state.invalidate,
      patchProduct: state.patchProduct,
    })),
  );

  // ── Items with variants ───────────────────────────────────────────
  // The list shows each item with variants once. Its row opens to show the
  // variants, and its page (?item=<id>) shows everything about it. The page
  // lives here so it shares the list's Edit, Restock and Label dialogs.
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const groupPageId = searchParams.get("item") || "";
  const [expandedGroups, setExpandedGroups] = useState(() => new Set());
  // groupId -> { loading, error, variants }
  const [listGroupVariants, setListGroupVariants] = useState({});
  // Bumped after a save, restock or delete so open variant lists reload.
  const [variantsVersion, setVariantsVersion] = useState(0);
  const [groupPageDetail, setGroupPageDetail] = useState(null);
  const refreshVariantViews = useCallback(
    () => setVariantsVersion((value) => value + 1),
    [],
  );

  const loadListGroup = useCallback(async (groupId) => {
    setListGroupVariants((current) => ({
      ...current,
      [groupId]: { ...(current[groupId] || {}), loading: true, error: "" },
    }));
    try {
      const detail = await api.getProduct(groupId);
      setListGroupVariants((current) => ({
        ...current,
        [groupId]: { loading: false, error: "", variants: readVariants(detail) },
      }));
    } catch (err) {
      setListGroupVariants((current) => ({
        ...current,
        [groupId]: {
          ...(current[groupId] || {}),
          loading: false,
          error: err?.message || t("inventory.group.loadFailed"),
        },
      }));
    }
  }, [t]);

  const toggleGroupRow = (groupId) => {
    const id = String(groupId);
    const opening = !expandedGroups.has(id);
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (opening) next.add(id);
      else next.delete(id);
      return next;
    });
    if (opening) loadListGroup(id);
  };

  // Reload the open variant lists after anything changed stock or prices.
  useEffect(() => {
    if (!variantsVersion) return;
    expandedGroups.forEach((id) => loadListGroup(id));
    // Only a version bump should trigger this; opening a row loads on its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantsVersion]);

  const openGroupPage = (groupId) => {
    if (!groupId) return;
    navigate(
      { search: `?item=${encodeURIComponent(String(groupId))}` },
      { state: { fromInventoryList: true } },
    );
  };

  const closeGroupPage = () => {
    if (location.state?.fromInventoryList) {
      navigate(-1);
    } else {
      navigate({ search: "" }, { replace: true });
    }
  };

  useEffect(() => {
    if (groupPageId) window.scrollTo({ top: 0 });
  }, [groupPageId]);

  const inventoryProfile = businessProfile?.inventory || {};
  const itemTypeOptions =
    Array.isArray(inventoryProfile.itemTypes) &&
    inventoryProfile.itemTypes.length
      ? inventoryProfile.itemTypes
      : [
          { value: "goods", label: t("products.goods") },
          { value: "service", label: t("products.service") },
        ];
  const showJewelleryFields = inventoryProfile.showJewelleryFields === true;
  const inventoryTitle = inventoryProfile.title || t("inventory.itemsTitle");
  const inventorySubtitle =
    inventoryProfile.subtitle || t("inventory.itemsSubtitle");

  const [status, setStatus] = useState({ type: "info", message: "" });
  const [previewImage, setPreviewImage] = useState(null);

  useEffect(() => {
    if (status.type !== "success" && status.type !== "error") return;
    const timer = setTimeout(
      () => setStatus({ type: "info", message: "" }),
      3000,
    );
    return () => clearTimeout(timer);
  }, [status]);

  const [toast, setToast] = useState({ type: "", message: "" });
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortKey, setSortKey] = useState("name");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    if (!canViewPurchasePrice && sortKey === "purchasePrice") {
      setSortKey("name");
    }
  }, [canViewPurchasePrice, sortKey]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const listParams = useMemo(
    () => ({
      limit: pageSize,
      offset: (page - 1) * pageSize,
      sort: sortKey,
      ...(debouncedQuery ? { search: debouncedQuery } : {}),
      ...(typeFilter !== "all" ? { itemType: typeFilter } : {}),
      ...(categoryFilter !== "all" ? { category: categoryFilter } : {}),
      ...(stockFilter !== "all" ? { stock: stockFilter } : {}),
      // One row per product: an item with variants is listed once and opens
      // into its variants. Shops without "Sell online" have no variants, so
      // their request stays exactly as before.
      ...(onlineSelling ? { topLevel: true } : {}),
    }),
    [
      page,
      pageSize,
      sortKey,
      debouncedQuery,
      typeFilter,
      categoryFilter,
      stockFilter,
      onlineSelling,
    ],
  );
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState(makeEmptyItem());
  const [saving, setSaving] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [cropperImageSrc, setCropperImageSrc] = useState(null);
  // Online store fields and variant groups (only used with "Sell online").
  const [online, setOnline] = useState(makeEmptyOnline);
  const [itemMode, setItemMode] = useState("single"); // 'single' | 'group'
  const [variantNames, setVariantNames] = useState([""]);
  const [variantRows, setVariantRows] = useState([]);
  const [variantRowErrors, setVariantRowErrors] = useState({});
  const [variantFormError, setVariantFormError] = useState("");
  const [groupVariants, setGroupVariants] = useState([]);
  const [groupVariantsLoading, setGroupVariantsLoading] = useState(false);
  // The option values of the variant being edited, e.g. { Colour: "Red" }.
  const [variantOptionsDraft, setVariantOptionsDraft] = useState(null);
  const savedVariantOptions = useRef(null);
  const [editingOnlineAvailable, setEditingOnlineAvailable] = useState(undefined);
  const isGroupForm = itemMode === "group";

  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const fetchStats = useCallback(async () => {
    if (!businessId) return;
    try {
      setStatsLoading(true);
      // /api/products/stats applies the same in-stock threshold and 20-day
      // expiry window as the `stock=low` and `stock=nearexpiry` list filters.
      // Its lowStockCount only covers items with 0 < stock <= threshold, so we
      // also count the `stock=out` list to include items with stock 0 (out of
      // stock) in the low-stock card.
      // With "Sell online" the list shows one row per product, so the cards
      // count the same way: an item with variants is one item.
      const topLevelParam = onlineSelling ? { topLevel: true } : {};
      const [statsRes, allProductsRes, lowRes, outRes, popularRes, salesRes, servicesRes] = await Promise.all([
        api.getProductStats().catch(() => null),
        api.listProducts({ limit: 1000 }).catch((err) => {
          console.error("Failed to fetch products", err);
          return null;
        }),
        api.listProducts({ limit: 1, stock: "low", ...topLevelParam }).catch((err) => {
          console.error("Failed to fetch low-stock count", err);
          return null;
        }),
        api.listProducts({ limit: 1, stock: "out", ...topLevelParam }).catch((err) => {
          console.error("Failed to fetch out-of-stock count", err);
          return null;
        }),
        api.getPopularItemsAnalytics({ limit: 1000 }).catch(() => null),
        api.listSales({ limit: 1000 }).catch(() => null),
        api.listServices({ limit: 1000 }).catch(() => null),
      ]);

      const everyProduct = Array.isArray(allProductsRes?.items)
        ? allProductsRes.items
        : Array.isArray(allProductsRes?.data)
          ? allProductsRes.data
          : Array.isArray(allProductsRes?.products)
            ? allProductsRes.products
            : Array.isArray(allProductsRes)
              ? allProductsRes
              : [];

      // Variants are read too, so their sales can count for their item below.
      const allProducts = onlineSelling
        ? everyProduct.filter((p) => !p?.parentProductId)
        : everyProduct;

      const totalAll = Number(
        (onlineSelling ? allProducts.length : allProductsRes?.total) ||
        allProducts.length ||
        statsRes?.totalCount ||
        statsRes?.allCount ||
        statsRes?.total ||
        0,
      );

      const soldQuantities = new Map();

      (popularRes?.items || []).forEach((item) => {
        const pid = String(item?.productId || item?.id || "");
        if (pid) {
          const qty = Number(item.totalQuantity || item.saleQuantity || item.orderCount || 0);
          soldQuantities.set(pid, Math.max(soldQuantities.get(pid) || 0, qty));
        }
      });

      const salesList = Array.isArray(salesRes?.items)
        ? salesRes.items
        : Array.isArray(salesRes)
          ? salesRes
          : [];
      salesList.forEach((sale) => {
        const saleItems = Array.isArray(sale?.SaleItems)
          ? sale.SaleItems
          : Array.isArray(sale?.items)
            ? sale.items
            : Array.isArray(sale?.saleItems)
              ? sale.saleItems
              : [];
        saleItems.forEach((item) => {
          const pid = String(item?.productId || item?.ProductId || item?.product?.id || item?.Product?.id || "");
          if (pid) {
            const qty = Number(item?.quantity || 1);
            soldQuantities.set(pid, (soldQuantities.get(pid) || 0) + qty);
          }
        });
      });

      const servicesList = Array.isArray(servicesRes?.items)
        ? servicesRes.items
        : Array.isArray(servicesRes)
          ? servicesRes
          : [];
      servicesList.forEach((srv) => {
        const srvItems = Array.isArray(srv?.ServiceItems)
          ? srv.ServiceItems
          : Array.isArray(srv?.items)
            ? srv.items
            : Array.isArray(srv?.serviceItems)
              ? srv.serviceItems
              : [];
        srvItems.forEach((item) => {
          const pid = String(item?.productId || item?.ProductId || item?.product?.id || item?.Product?.id || "");
          if (pid) {
            const qty = Number(item?.quantity || 1);
            soldQuantities.set(pid, (soldQuantities.get(pid) || 0) + qty);
          }
        });
      });

      // An item with variants has sold whatever its variants sold.
      if (onlineSelling) {
        everyProduct.forEach((p) => {
          if (!p?.parentProductId) return;
          const sold = soldQuantities.get(String(p.id || p._id || "")) || 0;
          const parentId = String(p.parentProductId);
          if (sold) soldQuantities.set(parentId, (soldQuantities.get(parentId) || 0) + sold);
        });
      }

      // Find unsold products (0 sold quantity)
      const unsoldProducts = allProducts.filter((p) => {
        const pid = String(p.id || p._id || "");
        return (soldQuantities.get(pid) || 0) === 0;
      });

      let leastPopularCount = unsoldProducts.length;
      if (leastPopularCount === 0 && allProducts.length > 0 && soldQuantities.size > 0) {
        // If all products have at least 1 sale, count the items with lowest sales
        const quantities = allProducts.map((p) => soldQuantities.get(String(p.id || p._id || "")) || 0);
        const minQty = Math.min(...quantities);
        leastPopularCount = allProducts.filter(
          (p) => (soldQuantities.get(String(p.id || p._id || "")) || 0) <= minQty,
        ).length;
      } else if (leastPopularCount === 0 && totalAll > 0 && soldQuantities.size === 0) {
        leastPopularCount = totalAll;
      }

      const backendLeastPopular =
        statsRes?.leastPopularCount ?? statsRes?.unsoldCount ?? statsRes?.unsoldProductsCount;
      // The server counts each variant on its own; with "Sell online" the
      // list shows one row per product, so count the same rows it does.
      const resolvedLeastPopular =
        !onlineSelling && backendLeastPopular != null && Number(backendLeastPopular) > 0
          ? Number(backendLeastPopular)
          : leastPopularCount;

      setStats({
        lowStockCount:
          Number(lowRes?.total ?? statsRes?.lowStockCount ?? 0) +
          Number(outRes?.total ?? 0),
        nearExpiryCount: Number(statsRes?.nearExpiryCount || 0),
        allCount: totalAll,
        popularCount: Number(statsRes?.popularCount || soldQuantities.size),
        leastPopularCount: resolvedLeastPopular,
      });
    } catch (err) {
      console.error("Failed to fetch product stats", err);
      setStats({
        lowStockCount: 0,
        nearExpiryCount: 0,
        allCount: 0,
        popularCount: 0,
        leastPopularCount: 0,
      });
    } finally {
      setStatsLoading(false);
    }
  }, [businessId, onlineSelling]);

  // Depending on `products` here refetched the stats on every list load,
  // because the store returns a new array identity each time. The mutation
  // handlers below refresh the stats themselves, which is the only time the
  // numbers can actually change.
  useEffect(() => {
    if (businessId) {
      fetchStats();
    }
  }, [businessId, fetchStats]);
  const [isCropperOpen, setIsCropperOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  // The code we filled in. If the person types their own, we do not replace it.
  const suggestedItemCode = useRef("");
  const [deleteProduct, setDeleteProduct] = useState(null);
  const [deletingProductId, setDeletingProductId] = useState("");
  const [isRestockOpen, setIsRestockOpen] = useState(false);
  const [restockProduct, setRestockProduct] = useState(null);
  const [restockQuantity, setRestockQuantity] = useState("");
  const [restockExpiryDate, setRestockExpiryDate] = useState("");
  const [restockBatchNumber, setRestockBatchNumber] = useState("");
  const [restockAction, setRestockAction] = useState("add"); // 'add' | 'remove'
  const [restockSaving, setRestockSaving] = useState(false);
  const [editBatches, setEditBatches] = useState([]);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  // Print barcode labels: open, and which items start ticked.
  const [labelDialog, setLabelDialog] = useState({ open: false, productIds: [] });
  const openLabelDialog = (productIds = []) => {
    if (!canPrintLabels) return;
    setLabelDialog({ open: true, productIds: productIds.map(String) });
  };
  // Which code the item form is asking the server for: "item", "ean13" or "".
  const [generatingCode, setGeneratingCode] = useState("");
  const [detailProductId, setDetailProductId] = useState("");
  const [detailProductHint, setDetailProductHint] = useState(null);
  const [detailInitialTab, setDetailInitialTab] = useState("overview");
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);
  const [categoriesError, setCategoriesError] = useState("");
  const [unitOptions, setUnitOptions] = useState([]);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState("");

  const closeDeleteDialog = () => {
    if (deleteProduct && deletingProductId === deleteProduct.id) return;
    setDeleteProduct(null);
  };

  const handleDeleteProduct = async () => {
    if (!deleteProduct) return;
    if (deletingProductId === deleteProduct.id) return;

    setDeletingProductId(deleteProduct.id);
    setStatus({ type: "info", message: "" });

    try {
      await api.deleteProduct(deleteProduct.id);
      // Deleting the item whose page is open goes back to the list.
      if (groupPageId && String(deleteProduct.id) === groupPageId) closeGroupPage();
      setStatus({
        type: "success",
        message:
          t("inventory.messages.deleted") || "Product deleted successfully",
      });
      invalidateProducts(listParams);
      await fetchProducts(listParams, true);
      refreshVariantViews();
      fetchStats();
    } catch (err) {
      setStatus({
        type: "error",
        message:
          err.message ||
          t("inventory.messages.deleteFailed") ||
          "Failed to delete product",
      });
    } finally {
      setDeletingProductId("");
      setDeleteProduct(null);
    }
  };

  useEffect(() => {
    fetchProducts(listParams).catch(() => {});
  }, [fetchProducts, listParams]);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);

    try {
      const response = await api.listCategories({
        type: "product",
        limit: 50,
        offset: 0,
      });

      const nextCategories = (response.items || [])
        .filter((category) => category?.id && category?.name)
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));

      setCategoryOptions(nextCategories);
      setCategoriesError("");
    } catch (error) {
      setCategoryOptions([]);
      setCategoriesError(error.message);
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const loadUnits = useCallback(async () => {
    setUnitsLoading(true);

    try {
      const response = await api.listUnits({
        limit: 200,
        offset: 0,
      });

      const nextUnits = (response.items || [])
        .filter((unit) => unit?.id && unit?.name)
        .sort((a, b) =>
          String(a.name || "").localeCompare(String(b.name || "")),
        );

      setUnitOptions(nextUnits);
      setUnitsError("");
    } catch (error) {
      setUnitOptions([]);
      setUnitsError(error.message);
    } finally {
      setUnitsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUnits();
  }, [loadUnits]);

  useEffect(() => {
    if (!itemTypeOptions.some((option) => option.value === form.itemType)) {
      setForm((previous) => ({
        ...previous,
        itemType: itemTypeOptions[0]?.value || "goods",
      }));
    }
  }, [form.itemType, itemTypeOptions]);

  useEffect(() => {
    if (productsError) setStatus({ type: "error", message: productsError });
  }, [productsError]);

  useEffect(() => {
    if (!toast.message) return undefined;
    const timeoutId = window.setTimeout(
      () => setToast({ type: "", message: "" }),
      3200,
    );
    return () => window.clearTimeout(timeoutId);
  }, [toast.message]);

  const items = useMemo(() => {
    return products.map((product) => ({
      id: product.id,
      name: product.name,
      brand: getProductBrandName(product),
      companyName: getProductBrandName(product),
      imageUrl: product.imageUrl || "",
      itemType: product.itemType || "goods",
      metalType: product.metalType || "",
      purity: product.purity || "",
      category: getProductCategoryName(product) || "-",
      itemCode: product.sku || "-",
      salePrice: Number(product.salePrice ?? 0),
      purchasePrice: Number(product.purchasePrice ?? 0),
      // A variant group has no stock of its own; it shows its variants' total.
      quantity: product.isVariantGroup === true
        ? Number(product.sellableStock ?? 0)
        : Number(product.stockOnHand ?? product.openingStock ?? 0),
      isVariantGroup: product.isVariantGroup === true,
      variantCount: Number(product.variantCount ?? product.variants?.length ?? 0),
      variantText: product.parentProductId ? variantLabel(product.variantOptions) : "",
      showOnline: product.showOnline === true,
      unit: cleanUnitLabel(
        product.primaryUnit || getUnitText(product.unit) || "",
      ),
      batchCount: Number(product.batchCount || product.batches?.length || 0),
      expiryDate: toDateInputValue(product.expiryDate),
      expiredQuantity: Number(product.expiredQuantity || 0),
      sellableQuantity: Number(
        product.sellableQuantity ?? product.stockOnHand ?? product.openingStock ?? 0,
      ),
      hasExpiredStock: Boolean(product.hasExpiredStock) || Number(product.expiredQuantity || 0) > 0,
      stockMode: String(product.stockMode || 'self').toLowerCase(),
    }));
  }, [products]);

  // Stats are now fetched directly from the backend API (stats.lowStockCount, stats.nearExpiryCount, etc.)

  const categories = useMemo(() => {
    const unique = new Set([
      ...categoryOptions.map((category) => category.name).filter(Boolean),
      ...items
        .map((item) => item.category)
        .filter((value) => value && value !== "-"),
    ]);
    return Array.from(unique).sort();
  }, [categoryOptions, items]);

  const selectedCategory = useMemo(
    () =>
      categoryOptions.find(
        (category) => String(category.id) === String(form.categoryId),
      ),
    [categoryOptions, form.categoryId],
  );
  const unitOptionsById = useMemo(
    () => new Map(unitOptions.map((unit) => [String(unit.id), unit])),
    [unitOptions],
  );
  const purityOptions = useMemo(
    () => getPurityOptionsForMetal(form.metalType),
    [form.metalType],
  );
  const primaryUnitChoices = useMemo(() => {
    const choices = unitOptions.map((unit) => ({
      value: `id:${unit.id}`,
      label: getUnitOptionLabel(unit),
      text: getUnitText(unit),
    }));
    const current = String(form.primaryUnit || "").trim();
    const hasManagedSelection =
      form.unitId && unitOptionsById.has(String(form.unitId));
    const matchesExisting = current
      ? unitOptions.some(
          (unit) => getUnitText(unit).toLowerCase() === current.toLowerCase(),
        )
      : true;

    if (current && !hasManagedSelection && !matchesExisting) {
      choices.unshift({
        value: `legacy:${current}`,
        label: `${current} (${t("unitsManagement.legacyValue")})`,
        text: current,
      });
    }

    return choices;
  }, [form.primaryUnit, form.unitId, t, unitOptions, unitOptionsById]);
  const secondaryUnitChoices = useMemo(() => {
    const choices = unitOptions.map((unit) => ({
      value: `id:${unit.id}`,
      label: getUnitOptionLabel(unit),
      text: getUnitText(unit),
    }));
    const current = String(form.secondaryUnit || "").trim();
    const matchesExisting = current
      ? unitOptions.some(
          (unit) => getUnitText(unit).toLowerCase() === current.toLowerCase(),
        )
      : true;

    if (current && !matchesExisting) {
      choices.unshift({
        value: `legacy:${current}`,
        label: `${current} (${t("unitsManagement.legacyValue")})`,
        text: current,
      });
    }

    return choices;
  }, [form.secondaryUnit, t, unitOptions]);
  const primaryUnitSelectValue = useMemo(() => {
    if (form.unitId && unitOptionsById.has(String(form.unitId))) {
      return `id:${form.unitId}`;
    }

    const current = String(form.primaryUnit || "").trim();
    return current ? `legacy:${current}` : "";
  }, [form.primaryUnit, form.unitId, unitOptionsById]);
  const secondaryUnitSelectValue = useMemo(() => {
    const current = String(form.secondaryUnit || "").trim();
    if (!current) return "";

    const match = unitOptions.find(
      (unit) => getUnitText(unit).toLowerCase() === current.toLowerCase(),
    );
    return match ? `id:${match.id}` : `legacy:${current}`;
  }, [form.secondaryUnit, unitOptions]);
  const hasPrimaryUnitSelected = Boolean(
    String(form.primaryUnit || "").trim() || form.unitId,
  );

  useEffect(() => {
    setPage(1);
  }, [debouncedQuery, categoryFilter, stockFilter, typeFilter, sortKey]);

  // Server already filters/sorts/paginates; items is the current page.
  const totalItems = Number(productsTotal || 0);
  const pagedItems = items;

  useEffect(() => {
    const totalPages = Math.max(Math.ceil(totalItems / pageSize) || 1, 1);
    if (page > totalPages) setPage(totalPages);
  }, [totalItems, pageSize, page]);

  const handleFormChange = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((prev) => {
      const nextValue = type === "checkbox" ? checked : value;
      if (name !== "metalType") {
        return { ...prev, [name]: nextValue };
      }

      const nextPurityOptions = getPurityOptionsForMetal(nextValue);
      return {
        ...prev,
        metalType: nextValue,
        purity:
          nextPurityOptions.length > 0 &&
          !nextPurityOptions.includes(prev.purity)
            ? ""
            : prev.purity,
      };
    });
  };

  const handleImageUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setStatus({ type: "error", message: "Only image files are allowed." });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setStatus({
        type: "error",
        message: "Image size must be less than 10MB.",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setCropperImageSrc(reader.result);
      setIsCropperOpen(true);
    };
    reader.readAsDataURL(file);

    // Clear input value to allow uploading the same file again
    event.target.value = "";
  };

  const handleCropComplete = async (croppedFile) => {
    setIsCropperOpen(false);
    setImageUploading(true);
    setStatus({ type: "info", message: "" });
    try {
      const response = await api.uploadAttachment(croppedFile);
      if (response && response.url) {
        if (onlineSelling) {
          setOnline((prev) => ({
            ...prev,
            images: [...prev.images.filter((url) => url !== response.url), response.url]
              .slice(0, MAX_PRODUCT_IMAGES),
          }));
        } else {
          setForm((prev) => ({ ...prev, imageUrl: response.url }));
        }
        setStatus({ type: "success", message: "Image uploaded successfully." });
      } else {
        throw new Error("No URL returned from server.");
      }
    } catch (err) {
      console.error("Failed to upload image", err);
      setStatus({
        type: "error",
        message: err.message || "Failed to upload image.",
      });
    } finally {
      setImageUploading(false);
    }
  };

  const handleRemoveImage = () => {
    setForm((prev) => ({ ...prev, imageUrl: "" }));
  };

  const handlePrimaryUnitChange = (event) => {
    const { value } = event.target;

    if (!value) {
      setForm((previous) => ({
        ...previous,
        unitId: "",
        primaryUnit: "",
        secondaryUnit: "",
      }));
      return;
    }

    if (value.startsWith("id:")) {
      const unit = unitOptionsById.get(value.slice(3));
      setForm((previous) => ({
        ...previous,
        unitId: unit?.id ? String(unit.id) : "",
        primaryUnit: cleanUnitLabel(unit?.name || unit?.symbol || ""),
      }));
      return;
    }

    setForm((previous) => ({
      ...previous,
      unitId: "",
      primaryUnit: cleanUnitLabel(value.slice("legacy:".length)),
    }));
  };

  // A unit added from the form joins the list and is picked straight away.
  const handleUnitCreated = (unit, slot) => {
    if (!unit?.id) return;
    setUnitOptions((previous) =>
      [...previous.filter((option) => String(option.id) !== String(unit.id)), unit].sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || "")),
      ),
    );
    setUnitsError("");
    setForm((previous) =>
      slot === "secondary"
        ? { ...previous, secondaryUnit: getUnitText(unit) }
        : {
            ...previous,
            unitId: String(unit.id),
            primaryUnit: cleanUnitLabel(unit.name || unit.symbol || ""),
          },
    );
  };

  const handleSecondaryUnitChange = (event) => {
    const { value } = event.target;

    if (!value) {
      setForm((previous) => ({
        ...previous,
        secondaryUnit: "",
      }));
      return;
    }

    if (value.startsWith("id:")) {
      const unit = unitOptionsById.get(value.slice(3));
      setForm((previous) => ({
        ...previous,
        secondaryUnit: getUnitText(unit),
      }));
      return;
    }

    setForm((previous) => ({
      ...previous,
      secondaryUnit: value.slice("legacy:".length),
    }));
  };

  // `presetCode` is the scanned barcode when an unknown item was scanned.
  const openCreateDialog = (presetCode) => {
    if (!canManageInventory) return;
    const scanned = typeof presetCode === "string" ? presetCode.trim() : "";
    // Only people with Barcode generator (manage) get a code filled in.
    // Everyone else types or scans one, or leaves it empty.
    const code = scanned
      || (canGenerateCodes ? generateUniqueItemCode(products.map((product) => product.sku)) : "");
    suggestedItemCode.current = scanned ? "" : code;
    setEditingId(null);
    setForm({
      ...makeEmptyItem(),
      itemCode: code,
      itemType: itemTypeOptions[0]?.value || "goods",
    });
    resetOnlineState();
    setIsOpen(true);
  };

  const resetOnlineState = () => {
    setOnline(makeEmptyOnline());
    setItemMode("single");
    setVariantNames([""]);
    setVariantRows([]);
    setVariantRowErrors({});
    setVariantFormError("");
    setGroupVariants([]);
    setGroupVariantsLoading(false);
    setVariantOptionsDraft(null);
    setEditingOnlineAvailable(undefined);
  };

  // One item or an item with variants. Only offered when adding an item with
  // "Sell online" on. A group has no item code of its own.
  const changeItemMode = (mode) => {
    if (mode === itemMode) return;
    setItemMode(mode);
    setVariantRowErrors({});
    setVariantFormError("");
    if (mode === "group") {
      setForm((previous) => ({ ...previous, itemCode: "" }));
      setVariantRows((previous) =>
        previous.length
          ? previous
          : [makeVariantRow({ salePrice: form.salePrice === "0" ? "" : form.salePrice })],
      );
    } else {
      setForm((previous) => ({
        ...previous,
        itemCode: previous.itemCode || suggestedItemCode.current,
      }));
    }
  };

  // The online and variant parts of the form for a saved item. Variant
  // details (stock per variant) come with the item's detail.
  const applyOnlineProduct = (product, { detail = false } = {}) => {
    setOnline(productToOnline(product));
    setEditingOnlineAvailable(
      product.onlineAvailable === undefined ? undefined : product.onlineAvailable,
    );
    const options = product.parentProductId && product.variantOptions
      ? { ...product.variantOptions }
      : null;
    savedVariantOptions.current = options;
    setVariantOptionsDraft(options);
    if (product.isVariantGroup === true) {
      setItemMode("group");
      if (detail || Array.isArray(product.variants)) {
        const variants = Array.isArray(product.variants) ? product.variants : [];
        setGroupVariants(variants);
        const names = optionNamesFromVariants(variants);
        setVariantNames(names.length ? names : [""]);
        setGroupVariantsLoading(false);
      } else {
        setGroupVariantsLoading(true);
      }
    } else {
      setItemMode("single");
    }
  };

  const openEditDialog = async (itemId) => {
    if (!canManageInventory) return;
    let product = products.find(
      (entry) => String(entry.id) === String(itemId),
    );
    // A variant opened from its group may not be on this page of the list.
    if (!product) {
      try {
        product = await api.getProduct(itemId);
      } catch {
        product = null;
      }
    }

    if (!product) {
      setStatus({ type: "error", message: t("common.noData") });
      return;
    }

    resetOnlineState();
    setEditingId(product.id);
    setForm(productToForm(product));
    setEditBatches(Array.isArray(product.batches) ? product.batches : []);
    applyOnlineProduct(product);
    setIsOpen(true);

    try {
      const detail = await api.getProduct(product.id);
      if (detail) {
        setForm(productToForm(detail));
        setEditBatches(Array.isArray(detail.batches) ? detail.batches : []);
        applyOnlineProduct(detail, { detail: true });
        patchProduct(product.id, detail);
      }
    } catch {
      // List data is enough if detail fetch fails.
      setGroupVariantsLoading(false);
    }
  };

  const openRestockDialog = async (itemId) => {
    if (!canManageInventory) return;
    let product = products.find(
      (entry) => String(entry.id) === String(itemId),
    );
    // A variant is not a row of its own in the list; fetch it.
    if (!product && itemId) {
      try {
        product = await api.getProduct(itemId);
      } catch {
        product = null;
      }
    }
    if (!product) {
      setStatus({ type: "error", message: t("common.noData") });
      return;
    }

    if (!isRestockableProduct(product)) {
      setStatus({
        type: "error",
        message: t("inventory.messages.serviceNoRestock"),
      });
      return;
    }

    setRestockProduct(product);
    setRestockQuantity("");
    setRestockExpiryDate("");
    setRestockBatchNumber("");
    setRestockAction("add");
    setIsRestockOpen(true);
  };

  const closeDialog = () => {
    setIsOpen(false);
    setForm(makeEmptyItem());
    setEditingId(null);
    setEditBatches([]);
    resetOnlineState();
  };

  const closeRestockDialog = () => {
    setIsRestockOpen(false);
    setRestockProduct(null);
    setRestockQuantity("");
    setRestockExpiryDate("");
    setRestockBatchNumber("");
    setRestockAction("add");
  };

  // ── Barcode scanning ──────────────────────────────────────────────
  const findProductForCode = async (code) => {
    const local = findProductByBarcode(products, code);
    if (local) return local;
    const result = await api.scanProduct(code);
    return result?.product || null;
  };

  // From the list: open the scanned item, or offer to create it.
  const findScannedItem = async (code) => {
    const product = await findProductForCode(code);
    if (product?.id) {
      window.setTimeout(() => openDetailDialog(product.id), 0);
      return { tone: "success", title: product.name, detail: t("barcode.itemFound"), close: true };
    }
    if (canManageInventory) {
      window.setTimeout(() => openCreateDialog(code), 0);
      return {
        tone: "warning",
        title: t("barcode.notFound"),
        detail: t("barcode.notFoundCreateHint", { code }),
        close: true,
      };
    }
    return { tone: "error", title: t("barcode.notFound"), detail: code };
  };

  // In the item form: ask the server for a new code (short item code or EAN-13).
  const generateItemCode = async (format) => {
    if (!canGenerateCodes || generatingCode) return;
    setGeneratingCode(format);
    try {
      const response = await api.nextProductCode(format);
      const code = String(response?.code || response?.data?.code || "").trim();
      if (!code) throw new Error(t("barcode.generateFailed"));
      // The server gave out this code, so treat it like one the person typed.
      suggestedItemCode.current = "";
      setForm((previous) => ({ ...previous, itemCode: code }));
    } catch (error) {
      const denial = codeGeneratorDenial(error);
      if (denial) {
        suggestedItemCode.current = "";
        setForm((previous) => ({ ...previous, itemCode: "" }));
      }
      setToast({
        type: "error",
        message:
          denial === "noAccess"
            ? t("barcode.askOwnerForAccess")
            : denial === "featureDisabled"
              ? error?.payload?.message || error?.message || t("barcode.generateFailed")
              : t("barcode.generateFailed"),
      });
    } finally {
      setGeneratingCode("");
    }
  };

  // In the item form: put the scanned code in the item code field, unless
  // another item already uses it.
  const fillScannedItemCode = async (code) => {
    const owner = await findProductForCode(code).catch(() => null);
    if (owner?.id && String(owner.id) !== String(editingId || "")) {
      return {
        tone: "warning",
        title: t("barcode.codeTakenBy", { name: owner.name }),
        detail: code,
      };
    }
    setForm((previous) => ({ ...previous, itemCode: code }));
    return { tone: "success", title: code, detail: t("barcode.codeFilled") };
  };

  useBarcodeScanner(
    async (code) => {
      try {
        const outcome = isOpen
          ? await fillScannedItemCode(code)
          : await findScannedItem(code);
        if (isOpen) {
          // The scanner may have typed into the field already; keep only the code.
          if (outcome.tone === "success") return;
          setForm((previous) =>
            previous.itemCode.endsWith(code)
              ? { ...previous, itemCode: previous.itemCode.slice(0, -code.length) }
              : previous,
          );
        } else {
          setQuery("");
        }
        if (outcome.tone !== "success") {
          setStatus({ type: "error", message: `${outcome.title} · ${outcome.detail}` });
        }
      } catch (error) {
        setStatus({ type: "error", message: error?.message || t("barcode.lookupFailed") });
      }
    },
    { enabled: !isDetailOpen },
  );

  const openDetailDialog = (itemId, tab = "overview") => {
    const product = products.find(
      (entry) => String(entry.id) === String(itemId),
    );
    if (!itemId) {
      setStatus({ type: "error", message: t("common.noData") });
      return;
    }
    setDetailProductId(String(itemId));
    setDetailProductHint(product || null);
    setDetailInitialTab(tab);
    setIsDetailOpen(true);
  };

  // An item with variants opens its own page; any other item its details.
  const openItem = (item, tab = "overview") => {
    if (item?.isVariantGroup) openGroupPage(item.id);
    else openDetailDialog(item.id, tab);
  };

  const closeDetailDialog = () => {
    setIsDetailOpen(false);
    setDetailProductId("");
    setDetailProductHint(null);
    setDetailInitialTab("overview");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canManageInventory) {
      setStatus({
        type: "error",
        message: t("staffManagement.permissionError"),
      });
      return;
    }
    if (isGroupForm) {
      await handleGroupSubmit();
      return;
    }
    setSaving(true);
    setStatus({ type: "info", message: "" });

    try {
      let payload = buildProductPayload(form, {
        includePurchasePrice: canManagePurchasePrice,
        includeLotFields: !editingId,
        includeIsActive: !editingId,
        includeStockMode: hasRestaurantAddon(businessProfile),
      });
      // Shops that do not sell online send exactly what they always sent.
      if (onlineSelling) {
        payload = { ...payload, ...buildOnlineFields(online) };
      }
      if (variantOptionsDraft) {
        const options = Object.fromEntries(
          Object.entries(variantOptionsDraft)
            .map(([key, value]) => [key, String(value || "").trim()]),
        );
        if (Object.values(options).some((value) => !value)) {
          setStatus({ type: "error", message: t("inventory.variants.errors.missingValue") });
          setSaving(false);
          return;
        }
        payload = { ...payload, variantOptions: options };
        // "Yadea G5 - Black" follows a change to "Matte Black", unless the
        // name was typed differently.
        const oldLabel = variantLabel(savedVariantOptions.current);
        const newLabel = variantLabel(options);
        const name = String(payload.name || "");
        if (oldLabel && newLabel && oldLabel !== newLabel && name.endsWith(oldLabel)) {
          payload = { ...payload, name: `${name.slice(0, -oldLabel.length)}${newLabel}` };
        }
      }
      const optimisticCategory = selectedCategory
        ? {
            id: selectedCategory.id,
            name: selectedCategory.name,
            type: selectedCategory.type || "product",
          }
        : null;
      const optimisticProduct = {
        id: editingId,
        ...payload,
        categoryId: payload.categoryId || null,
        category: optimisticCategory,
        categoryName: optimisticCategory?.name || "",
      };

      if (editingId) {
        const updatedProduct = await api.updateProduct(editingId, payload);
        patchProduct(editingId, updatedProduct || optimisticProduct);
        fetchStats();
        // An edited variant changes what its item's open lists show.
        if ((updatedProduct || optimisticProduct)?.parentProductId) refreshVariantViews();
        setStatus({
          type: "success",
          message: t("inventory.messages.itemUpdated"),
        });
      } else {
        const typedCode = String(payload.sku || "").trim();
        // Without Barcode generator (manage) an empty code stays empty.
        const mayFillCode = canGenerateCodes;
        const stillSuggested = Boolean(
          suggestedItemCode.current
          && barcodeKey(typedCode) === barcodeKey(suggestedItemCode.current),
        );
        const lookupTaken = async (code) => {
          try {
            const found = await api.scanProduct(code);
            return found?.product || null;
          } catch (error) {
            if (error?.unauthorized || error?.inactiveUser || error?.status === 401 || error?.status === 403) {
              throw error;
            }
            return null;
          }
        };
        let resolved = !typedCode && !mayFillCode
          ? { code: "", replaced: false }
          : await resolveNewItemCode(typedCode, {
            taken: products.map((product) => product.sku),
            suggested: mayFillCode && (stillSuggested || !typedCode),
            isTaken: lookupTaken,
          });
        if (resolved.conflict) {
          setStatus({
            type: "error",
            message: t("barcode.codeTakenBy", { name: resolved.ownerName || resolved.code }),
          });
          return;
        }
        payload = { ...payload, sku: resolved.code };
        if (resolved.replaced) {
          suggestedItemCode.current = resolved.code;
          setForm((previous) => ({ ...previous, itemCode: resolved.code }));
        }

        let created = false;
        for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
          try {
            await api.createProduct(payload);
            created = true;
          } catch (error) {
            const canRetry = attempt < 2
              && mayFillCode
              && (stillSuggested || !typedCode || resolved.replaced)
              && isDuplicateItemCodeError(error);
            if (!canRetry) throw error;
            resolved = await resolveNewItemCode("", {
              taken: [...products.map((product) => product.sku), payload.sku],
              suggested: true,
              isTaken: lookupTaken,
            });
            payload = { ...payload, sku: resolved.code };
            suggestedItemCode.current = resolved.code;
            setForm((previous) => ({ ...previous, itemCode: resolved.code }));
          }
        }
        invalidateProducts(listParams);
        await fetchProducts(listParams, true);
        refreshVariantViews();
        fetchStats();
        setStatus({
          type: "success",
          message: t("inventory.messages.itemCreated"),
        });
      }

      closeDialog();
    } catch (err) {
      const categoryMissing =
        err?.status === 404 &&
        /categor/i.test(err?.message || err?.payload?.message || "");
      if (categoryMissing) {
        await loadCategories();
        setForm((previous) => ({ ...previous, categoryId: "" }));
        setStatus({
          type: "error",
          message: t("categories.messages.reselect"),
        });
      } else {
        setStatus({ type: "error", message: err.message });
      }
    } finally {
      setSaving(false);
    }
  };

  // Saves a variant group: the group first (shared details, photos, online
  // fields), then one item per new row. Rows that fail stay in the form with
  // the server's message; rows that saved are not sent again.
  const handleGroupSubmit = async () => {
    const check = validateVariantDraft({
      optionNames: variantNames,
      rows: variantRows,
      existing: groupVariants,
    });
    if (!check.ok) {
      setVariantRowErrors(
        Object.fromEntries(
          Object.entries(check.rowErrors).map(([key, error]) => [
            key,
            t(`inventory.variants.errors.${error}`),
          ]),
        ),
      );
      setVariantFormError(
        check.formError ? t(`inventory.variants.errors.${check.formError}`) : "",
      );
      setStatus({ type: "error", message: t("inventory.variants.errors.fixRows") });
      return;
    }
    setVariantRowErrors({});
    setVariantFormError("");
    setSaving(true);
    setStatus({ type: "info", message: "" });

    const includeStockMode = hasRestaurantAddon(businessProfile);
    const groupName = String(form.name || "").trim();
    let groupId = editingId;
    try {
      const shared = buildProductPayload(form, {
        includePurchasePrice: false,
        includeLotFields: false,
        includeIsActive: !editingId,
        includeStockMode,
      });
      const {
        openingStock: _openingStock,
        salePrice: _salePrice,
        secondarySalePrice: _secondarySalePrice,
        mrpPrice: _mrpPrice,
        wholesalePrice: _wholesalePrice,
        minWholesaleQuantity: _minWholesaleQuantity,
        ...groupBase
      } = shared;
      const groupPayload = {
        ...groupBase,
        name: groupName,
        sku: editingId ? String(form.itemCode || "").trim() : "",
        ...(onlineSelling ? buildOnlineFields(online) : {}),
        ...(editingId ? {} : { isVariantGroup: true, openingStock: 0 }),
      };

      if (editingId) {
        const updated = await api.updateProduct(editingId, groupPayload);
        if (updated) patchProduct(editingId, updated);
      } else {
        const created = await api.createProduct(groupPayload);
        groupId = created?.id || created?.product?.id || null;
        if (!groupId) throw new Error(t("inventory.variants.errors.groupNoId"));
        // A server without variants support drops isVariantGroup and saves a
        // plain item; its variants would then be loose items too. Remove the
        // item just made and stop before any variant is created.
        const createdProduct = created?.product || created;
        if (createdProduct?.isVariantGroup !== true) {
          await api.deleteProduct(groupId).catch(() => {});
          groupId = null;
          // Shown inside the form too, since the dialog covers the page notice.
          setVariantFormError(t("inventory.variants.errors.notSupported"));
          throw new Error(t("inventory.variants.errors.notSupported"));
        }
        // From here on the form edits the saved group, so pressing Save
        // again never creates a second group.
        setEditingId(groupId);
      }

      let failed = [];
      let savedCount = 0;
      if (variantRows.length) {
        const variantShared = buildProductPayload(form, {
          includePurchasePrice: false,
          includeLotFields: false,
          includeIsActive: false,
          includeStockMode,
        });
        const result = await saveVariantRows({
          createProduct: api.createProduct,
          groupId,
          groupName,
          shared: variantShared,
          optionNames: check.optionNames,
          rows: variantRows,
          includePurchasePrice: canManagePurchasePrice,
          makeCode: canGenerateCodes
            ? (taken) => generateUniqueItemCode([
              ...products.map((product) => product.sku),
              ...taken,
            ])
            : () => "",
          isDuplicateCodeError: isDuplicateItemCodeError,
        });
        failed = result.failed;
        savedCount = result.saved.length;
      }

      invalidateProducts(listParams);
      await fetchProducts(listParams, true);
      refreshVariantViews();
      fetchStats();

      if (failed.length) {
        const messages = new Map(failed.map((entry) => [entry.rowKey, entry]));
        setVariantRows((rows) =>
          rows
            .filter((row) => messages.has(row.key))
            .map((row) => ({
              ...row,
              error:
                messages.get(row.key).code === "VARIANT_EXISTS"
                  ? t("inventory.variants.errors.duplicate")
                  : messages.get(row.key).message || t("inventory.variants.errors.saveFailed"),
            })),
        );
        try {
          const detail = await api.getProduct(groupId);
          if (detail) applyOnlineProduct(detail, { detail: true });
        } catch {
          // The list refresh above still shows what was saved.
        }
        setStatus({
          type: "error",
          message: t("inventory.variants.partlySaved", {
            saved: savedCount,
            total: savedCount + failed.length,
          }),
        });
        return;
      }

      setStatus({
        type: "success",
        message: editingId && editingId === groupId
          ? t("inventory.messages.itemUpdated")
          : t("inventory.variants.created", { count: savedCount }),
      });
      closeDialog();
    } catch (err) {
      const categoryMissing =
        err?.status === 404 &&
        /categor/i.test(err?.message || err?.payload?.message || "");
      if (categoryMissing) {
        await loadCategories();
        setForm((previous) => ({ ...previous, categoryId: "" }));
        setStatus({ type: "error", message: t("categories.messages.reselect") });
      } else {
        setStatus({ type: "error", message: err?.payload?.message || err.message });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRestockSubmit = async (event) => {
    event.preventDefault();
    if (!canManageInventory) {
      setStatus({
        type: "error",
        message: t("staffManagement.permissionError"),
      });
      return;
    }

    if (!restockProduct) return;

    const quantityValue = parseNumber(restockQuantity);
    if (quantityValue <= 0) {
      setStatus({
        type: "error",
        message: t("inventory.messages.restockQuantityRequired"),
      });
      return;
    }

    const isRemove = restockAction === "remove";
    const currentStock = getCurrentStock(restockProduct);
    if (isRemove && quantityValue > currentStock) {
      setStatus({
        type: "error",
        message: t("inventory.messages.restockExceedsStock", {
          stock: `${formatQuantity(currentStock)}${restockProduct.primaryUnit ? ` ${restockProduct.primaryUnit}` : ""}`,
        }),
      });
      return;
    }

    const quantityChange = isRemove ? -quantityValue : quantityValue;

    setRestockSaving(true);
    setStatus({ type: "info", message: "" });

    try {
      const response = await api.restockProduct(restockProduct.id, {
        quantity: quantityValue,
        action: isRemove ? "remove" : "add",
        ...(isRemove || !restockExpiryDate
          ? {}
          : { expiryDate: restockExpiryDate }),
        ...(isRemove || !restockBatchNumber.trim()
          ? {}
          : { batchNumber: restockBatchNumber.trim() }),
      });
      const updatedProduct = response?.product || response;
      const fallbackStock = currentStock + quantityChange;

      patchProduct(
        restockProduct.id,
        updatedProduct || {
          ...restockProduct,
          stockOnHand: fallbackStock,
        },
      );
      // Stock moved, so the low-stock and near-expiry cards need recounting.
      fetchStats();
      // A variant's stock also changes its item's total in the list.
      if (restockProduct.parentProductId) {
        invalidateProducts(listParams);
        fetchProducts(listParams, true).catch(() => {});
        refreshVariantViews();
      }

      const quantityLabel = `${formatQuantity(quantityValue)}${restockProduct.primaryUnit ? ` ${restockProduct.primaryUnit}` : ""}`;
      closeRestockDialog();
      setToast({
        type: "success",
        message:
          response?.message ||
          t(
            isRemove
              ? "inventory.messages.itemStockReduced"
              : "inventory.messages.itemRestocked",
            {
              name: restockProduct.name,
              quantity: quantityLabel,
            },
          ),
      });
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setRestockSaving(false);
    }
  };

  const handleCategorySelect = useCallback((category) => {
    setForm((previous) => ({
      ...previous,
      categoryId: category?.id ? String(category.id) : "",
    }));
  }, []);

  const handleCategoryCreated = useCallback((category) => {
    if (!category?.id) return;

    setCategoryOptions((previous) => {
      const next = previous.filter(
        (entry) => String(entry.id) !== String(category.id),
      );
      next.push(category);
      next.sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || "")),
      );
      return next;
    });

    setForm((previous) => ({ ...previous, categoryId: String(category.id) }));
  }, []);

  const currentRestockStock = restockProduct
    ? getCurrentStock(restockProduct)
    : 0;
  const restockQuantityValue = parseNumber(restockQuantity);
  const restockSignedDelta =
    restockAction === "remove" ? -restockQuantityValue : restockQuantityValue;
  const nextRestockStock = currentRestockStock + restockSignedDelta;
  const restockUnitSuffix = restockProduct?.primaryUnit
    ? ` ${restockProduct.primaryUnit}`
    : "";
  const isRestockRemove = restockAction === "remove";
  useEffect(() => {
    if (status.type !== "success" && status.type !== "error") return;
    const timer = setTimeout(
      () => setStatus({ type: "info", message: "" }),
      3000,
    );
    return () => clearTimeout(timer);
  }, [status]);

  const anyGroupOnPage = pagedItems.some((item) => item.isVariantGroup);
  // What the open item page knows before (and after) it loads.
  const groupPageHint = groupPageId
    ? groupPageDetail?.id === groupPageId
      ? groupPageDetail
      : products.find((entry) => String(entry.id) === groupPageId) || null
    : null;

  const renderVariantQuickList = (item, place) => {
    const entry = listGroupVariants[String(item.id)] || {};
    return (
      <VariantQuickList
        id={`inventory-variants-${item.id}-${place}`}
        variants={entry.variants || []}
        loading={entry.loading !== false}
        error={entry.error || ""}
        onRetry={() => loadListGroup(String(item.id))}
        unit={item.unit}
        canManage={canManageInventory}
        canPrintLabels={canPrintLabels}
        onRestock={(id) => openRestockDialog(id)}
        onEdit={(id) => openEditDialog(id)}
        onPrintLabel={(id) => openLabelDialog([id])}
        onHistory={(id) => openDetailDialog(id, "history")}
        onOpenPage={() => openGroupPage(item.id)}
      />
    );
  };

  return (
    <div id="inventory-page" className="space-y-8">
      {toast.message ? (
        <div className="fixed top-[calc(env(safe-area-inset-top)+5.5rem)] left-auto right-4 z-[1010] w-full max-w-sm sm:right-6">
          <Notice title={toast.message} tone={toast.type || "success"} />
        </div>
      ) : null}

      {groupPageId ? (
        <>
          {status.message ? (
            <Notice title={status.message} tone={status.type} />
          ) : null}
          <ProductGroupPage
            groupId={groupPageId}
            hint={groupPageHint}
            categoryName={groupPageHint ? getProductCategoryName(groupPageHint) : ""}
            unit={groupPageHint ? cleanUnitLabel(groupPageHint.primaryUnit || getUnitText(groupPageHint.unit) || "") : ""}
            onlineSelling={onlineSelling}
            canManage={canManageInventory}
            canPrintLabels={canPrintLabels}
            refreshKey={variantsVersion}
            onBack={closeGroupPage}
            onEditGroup={() => openEditDialog(groupPageId)}
            onEditVariant={(id) => openEditDialog(id)}
            onRestock={(id) => openRestockDialog(id)}
            onPrintLabels={(ids) => openLabelDialog(ids)}
            onHistory={(id) => openDetailDialog(id, "history")}
            onLots={(id) => openDetailDialog(id, "lots")}
            onDelete={(product) => setDeleteProduct(product)}
            onLoaded={setGroupPageDetail}
          />
        </>
      ) : (
      <>
      <PageHeader
        id="inventory-page-header"
        title={inventoryTitle}
        subtitle={inventorySubtitle}
        action={
          <div className="flex flex-wrap gap-2">
            {canPrintLabels ? (
              <button
                id="inventory-print-barcodes"
                className="btn-secondary w-full gap-2 sm:w-auto"
                type="button"
                onClick={() => openLabelDialog()}
              >
                <Barcode size={16} /> {t("barcode.labels.button")}
              </button>
            ) : null}
            {/*<button className="btn-secondary w-full sm:w-auto" type="button">*/}
            {/*  <Upload size={16} /> {t('inventory.importItems')}*/}
            {/*</button>*/}
            {canManageInventory ? (
              <button
                id="inventory-add-new-item"
                className="btn-primary w-full sm:w-auto"
                type="button"
                onClick={openCreateDialog}
              >
                <Plus size={16} /> {t("inventory.addNewItem")}
              </button>
            ) : null}
          </div>
        }
      />

      {status.message ? (
        <Notice title={status.message} tone={status.type} />
      ) : null}

      {/* Inventory Stats Cards */}
      <div id="inventory-stats-grid" className={STATS_GRID_CLASS}>
        <StatsCard
          title={t("inventory.lowStockItems") || "Low Stock Items"}
          value={stats?.lowStockCount ?? 0}
          icon={AlertTriangle}
          tone="danger"
          loading={statsLoading}
          onClick={() => {
            setStockFilter("low");
            setPage(1);
          }}
          isActive={stockFilter === "low"}
        />
        <StatsCard
          title={t("inventory.nearExpiryItems") || "Near Expiry"}
          value={stats?.nearExpiryCount ?? 0}
          icon={Clock}
          tone="warning"
          loading={statsLoading}
          onClick={() => {
            setStockFilter("nearexpiry");
            setSortKey("expiryDate");
            setPage(1);
          }}
          isActive={stockFilter === "nearexpiry"}
        />
        <StatsCard
          title={t("inventory.allItems") || "All Items"}
          value={stats?.allCount ?? 0}
          icon={Layers}
          tone="info"
          loading={statsLoading}
          size="sm"
          onClick={() => {
            setStockFilter("all");
            setSortKey("");
            setPage(1);
          }}
          isActive={stockFilter === "all"}
        />
        <StatsCard
          title={t("inventory.leastPopularItems") || "Least Popular (Unsold)"}
          value={stats?.leastPopularCount ?? 0}
          icon={TrendingDown}
          tone="default"
          loading={statsLoading}
          size="sm"
          onClick={() => {
            setStockFilter("unsold");
            setSortKey("leastPopular");
            setPage(1);
          }}
          isActive={stockFilter === "unsold" || sortKey === "leastPopular"}
        />
      </div>

      <div id="inventory-items-card" className="card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3
            className="font-serif text-xl text-ink sm:text-2xl animate-fade-in"
            key={stockFilter}
          >
            {stockFilter === "low"
              ? t("inventory.lowStockItems") || "Low Stock Items"
              : stockFilter === "nearexpiry"
                ? t("inventory.nearExpiryItems") || "Near Expiry"
                : stockFilter === "expired"
                  ? t("inventory.expiredStock") || "Expired stock"
                  : stockFilter === "unsold"
                    ? t("inventory.leastPopularItems") || "Least Popular (Unsold)"
                    : stockFilter === "in"
                      ? t("inventory.inStock") || "In stock"
                      : stockFilter === "out"
                        ? t("inventory.outStock") || "Out of stock"
                        : t("inventory.allItems") || "All items"}{" "}
            ({totalItems})
          </h3>
        </div>

        <div className="mt-4 grid gap-2.5 grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.8fr)_repeat(3,minmax(0,1fr))] sm:gap-3">
          <div className="flex min-w-0 items-center gap-2 rounded-xl border border-secondary-200 bg-white text-sm text-secondary-700 shadow-sm focus-within:border-emerald-300 dark:border-slate-800 dark:bg-slate-950 sm:col-span-2 xl:col-span-1">
            <span className="pl-3 text-secondary-400">🔍</span>
            <input
              id="inventory-search-input"
              data-barcode-input
              className="w-full bg-transparent focus:border-none focus:ring-0 border-none"
              placeholder={t("inventory.searchItems")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <BarcodeScanButton
              className="mr-1 h-9 w-9 rounded-lg border-none shadow-none"
              title={t("barcode.findItemTitle")}
              hint={t("barcode.scanCodeHint")}
              onDetected={findScannedItem}
            />
          </div>
          <select
            id="inventory-category-filter"
            className="input border-none w-full"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
          >
            <option value="all">{t("inventory.allCategories")}</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
          <select
            id="inventory-stock-filter"
            className="input w-full"
            value={stockFilter}
            onChange={(event) => setStockFilter(event.target.value)}
          >
            <option value="all">{t("inventory.allStock")}</option>
            <option value="in">{t("inventory.inStock")}</option>
            <option value="low">{t("inventory.lowStock")}</option>
            <option value="out">{t("inventory.outStock")}</option>
            <option value="nearexpiry">
              {t("inventory.nearExpiryItems") || "Near Expiry"}
            </option>
            <option value="expired">
              {t("inventory.expiredStock") || "Expired stock"}
            </option>
            <option value="unsold">
              {t("inventory.leastPopularItems") || "Least Popular (Unsold)"}
            </option>
          </select>

          <select
            id="inventory-sort-filter"
            className="input w-full"
            value={sortKey}
            onChange={(event) => setSortKey(event.target.value)}
          >
            <option value="name">
              {t("inventory.sortByName") || "Sort by Name"}
            </option>
            <option value="quantity">
              {t("inventory.sortByQuantity") || "Sort by Stock"}
            </option>
            <option value="salePrice">
              {t("inventory.sortBySalePrice") || "Sort by Sale Price"}
            </option>
            {canViewPurchasePrice ? (
              <option value="purchasePrice">
                {t("inventory.sortByPurchasePrice") || "Sort by Purchase Price"}
              </option>
            ) : null}
            <option value="expiryDate">
              {t("inventory.sortByExpiryDate") || "Sort by Expiry Date"}
            </option>
            <option value="leastPopular">
              {t("inventory.leastPopularItems") || "Least Popular (Unsold)"}
            </option>
          </select>
        </div>

        {/* Mobile card view */}
        <div id="inventory-mobile-list" className="mt-4 md:hidden space-y-3">
          {productsLoading && products.length === 0 ? (
            <p className="py-3 text-sm text-secondary-500">
              {t("common.loading")}
            </p>
          ) : pagedItems.length === 0 ? (
            <p className="py-3 text-sm text-secondary-500">
              {t("inventory.noItems")}
            </p>
          ) : (
            pagedItems.map((item) => (
              <div
                key={item.id}
                id={getInventoryItemCardId(item.id)}
                className="rounded-2xl border border-secondary-200/70 bg-white/80 p-3.5 text-sm dark:border-slate-800/60 dark:bg-slate-900/60"
              >
                <div
                  role="button"
                  tabIndex={0}
                  className="flex w-full cursor-pointer items-center gap-3 text-left"
                  onClick={() => openItem(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openItem(item);
                    }
                  }}
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-11 w-11 shrink-0 rounded-xl object-cover border border-secondary-200 dark:border-slate-800"
                      onClick={(event) => {
                        event.stopPropagation();
                        setPreviewImage(item.imageUrl);
                      }}
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-sm font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      {item.name?.slice(0, 1) || "I"}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-ink truncate">
                      {item.name}
                      {item.stockMode === "recipe" ? (
                        <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                          {t("inventory.recipe.tag") || "Recipe"}
                        </span>
                      ) : null}
                      {item.isVariantGroup ? (
                        <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                          {item.variantCount
                            ? t("inventory.group.variantCount", { count: item.variantCount })
                            : t("inventory.variants.groupTag")}
                        </span>
                      ) : null}
                      {item.variantText ? (
                        <span className="ml-2 rounded-full bg-secondary-100 px-2 py-0.5 text-[10px] font-semibold text-secondary-700 dark:bg-slate-800 dark:text-secondary-300">
                          {t("inventory.variants.variantTag")}
                        </span>
                      ) : null}
                      {onlineSelling && item.showOnline ? (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          {t("inventory.online.onlineTag")}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-secondary-500 truncate">
                      {[
                        item.brand,
                        item.category !== "-" ? item.category : null,
                        showJewelleryFields
                          ? item.metalType && item.purity
                            ? `${item.metalType} ${item.purity}`
                            : item.metalType || item.purity
                          : null,
                        item.unit || t("inventory.noUnit"),
                        item.batchCount > 1
                          ? `${item.batchCount} ${t("inventory.lots") || "lots"}`
                          : null,
                        item.hasExpiredStock
                          ? t("inventory.expiredLot") || "Expired lot"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {item.stockMode === "recipe" || item.stockMode === "none" ? (
                      <p className="text-xs font-semibold rounded-full px-2 py-0.5 bg-secondary-100 text-secondary-600">
                        {item.stockMode === "recipe"
                          ? (t("inventory.recipe.tag") || "Recipe")
                          : (t("inventory.recipe.modeNone") || "No stock")}
                      </p>
                    ) : (
                      <p
                        className={`text-xs font-semibold rounded-full px-2 py-0.5 ${item.quantity <= 0 ? "bg-rose-100 text-rose-700" : item.quantity <= 5 ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}
                      >
                        {item.quantity.toFixed(2)} {item.unit || ""}
                      </p>
                    )}
                  </div>
                </div>
                {item.expiryDate && (
                  <div className="mt-2 text-xs text-secondary-500 px-0.5">
                    <span>{t("inventory.expiryDate") || "Expiry Date"}:</span>
                    <div
                      className={`mt-0.5 text-sm font-extrabold tracking-wide ${getExpiryDateColorClass(item.expiryDate)}`}
                    >
                      <DateDisplay date={item.expiryDate} />
                    </div>
                    <div className="text-xs font-bold mt-0.5">
                      {getExpiryRemainingDaysText(item.expiryDate, t)}
                    </div>
                  </div>
                )}
                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-secondary-500 border-t border-secondary-100 pt-2.5 dark:border-slate-800">
                  {item.isVariantGroup ? (
                    <span className="min-w-0 truncate">{t("inventory.variants.groupPriceNote")}</span>
                  ) : (
                  <>
                  <span className="min-w-0 truncate">
                    {t("products.salePrice")}:{" "}
                    <strong className="text-ink-light dark:text-secondary-300">
                      {t("currency.formatted", {
                        symbol: t("currency.symbol"),
                        amount: item.salePrice.toFixed(2),
                      })}
                    </strong>
                  </span>
                  {canViewPurchasePrice ? (
                    <span className="min-w-0 truncate text-right">
                      {t("products.purchasePrice")}:{" "}
                      <strong className="text-ink-light dark:text-secondary-300">
                        {t("currency.formatted", {
                          symbol: t("currency.symbol"),
                          amount: Number(item.purchasePrice || 0).toFixed(2),
                        })}
                      </strong>
                    </span>
                  ) : null}
                  </>
                  )}
                </div>
                <div className="mt-2.5 flex items-center gap-2 border-t border-secondary-100 pt-2.5 dark:border-slate-800">
                  <button
                    id={getInventoryItemActionId("view", item.id)}
                    className="btn-secondary min-h-10 min-w-0 flex-1 justify-center gap-1.5 px-2.5 text-center text-xs leading-tight"
                    type="button"
                    onClick={() => openItem(item)}
                  >
                    <Eye size={15} className="shrink-0" />
                    <span className="truncate">
                      {item.isVariantGroup
                        ? t("inventory.group.open")
                        : t("inventory.viewDetails") || "View"}
                    </span>
                  </button>
                  {item.isVariantGroup ? (
                    <button
                      id={getInventoryItemActionId("variants", item.id)}
                      className="btn-ghost min-h-10 min-w-0 flex-1 justify-center gap-1.5 px-2.5 text-center text-xs leading-tight"
                      type="button"
                      aria-expanded={expandedGroups.has(String(item.id))}
                      aria-controls={`inventory-variants-${item.id}-mobile`}
                      onClick={() => toggleGroupRow(item.id)}
                    >
                      <ChevronRight
                        size={15}
                        aria-hidden="true"
                        className={`shrink-0 transition-transform ${expandedGroups.has(String(item.id)) ? "rotate-90" : ""}`}
                      />
                      <span className="truncate">{t("inventory.variants.title")}</span>
                    </button>
                  ) : null}
                  {canManageInventory && isRestockableProduct(item) ? (
                    <button
                      id={getInventoryItemActionId("restock", item.id)}
                      className="btn-ghost min-h-10 min-w-0 flex-1 justify-center gap-1.5 px-2.5 text-center text-xs leading-tight"
                      type="button"
                      onClick={() => openRestockDialog(item.id)}
                    >
                      <Plus size={15} className="shrink-0" />
                      <span className="truncate">{t("inventory.restock")}</span>
                    </button>
                  ) : null}
                  <ActionMenu
                    actions={[
                      ...(canManageInventory
                        ? [
                            {
                              label: t("common.edit"),
                              icon: Pencil,
                              onClick: () => openEditDialog(item.id),
                            },
                          ]
                        : []),
                      ...(item.isVariantGroup
                        ? []
                        : [
                            {
                              label: t("inventory.detail.history") || "History",
                              icon: History,
                              onClick: () => openDetailDialog(item.id, "history"),
                            },
                            {
                              label: t("inventory.detail.lots") || "Stock lots",
                              icon: Layers,
                              onClick: () => openDetailDialog(item.id, "lots"),
                            },
                          ]),
                      ...(canPrintLabels && !item.isVariantGroup
                        ? [
                            {
                              label: t("barcode.labels.rowAction"),
                              icon: Barcode,
                              onClick: () => openLabelDialog([item.id]),
                            },
                          ]
                        : []),
                      ...(canManageInventory
                        ? [
                            {
                              label: t("common.delete"),
                              icon: Trash2,
                              tone: "danger",
                              disabled: deletingProductId === item.id,
                              onClick: () => setDeleteProduct(item),
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>
                {item.isVariantGroup && expandedGroups.has(String(item.id)) ? (
                  <div className="mt-2.5">
                    {renderVariantQuickList(item, "mobile")}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
        {/* Desktop table */}
        <div
          id="inventory-desktop-table"
          className="mt-4 overflow-x-auto hidden md:block"
        >
          <table className="w-full text-sm text-secondary-700">
            <thead className="text-xs uppercase text-ink">
              <tr>
                <th className="py-2 text-left">{t("inventory.itemName")}</th>
                <th className="py-2 text-left">{t("inventory.brand")}</th>
                <th className="py-2 text-left">
                  {t("inventory.itemCategory")}
                </th>
                <th className="py-2 text-left">{t("inventory.itemCode")}</th>
                <th className="py-2 text-left">
                  {t("inventory.expiryDate") || "Expiry Date"}
                </th>
                <th className="py-2 text-right">{t("products.salePrice")}</th>
                {canViewPurchasePrice ? (
                  <th className="py-2 text-right">
                    {t("products.purchasePrice")}
                  </th>
                ) : null}
                <th className="py-2 text-right">{t("inventory.quantity")}</th>
                <th className="py-2 text-right">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {productsLoading && products.length === 0 ? (
                <tr>
                  <td
                    colSpan={canViewPurchasePrice ? 10 : 9}
                    className="py-3 text-secondary-500"
                  >
                    {t("common.loading")}
                  </td>
                </tr>
              ) : pagedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={canViewPurchasePrice ? 10 : 9}
                    className="py-3 text-secondary-500"
                  >
                    {t("inventory.noItems")}
                  </td>
                </tr>
              ) : (
                pagedItems.map((item) => (
                  <Fragment key={item.id}>
                  <tr
                    id={getInventoryItemRowId(item.id)}
                    className="border-t border-secondary-200/70"
                  >
                    <td className="py-3">
                      <div className="flex items-center gap-3">
                        {anyGroupOnPage ? (
                          item.isVariantGroup ? (
                            <button
                              id={getInventoryItemActionId("variants", item.id)}
                              type="button"
                              className="btn-ghost -ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg !p-0"
                              aria-expanded={expandedGroups.has(String(item.id))}
                              aria-controls={`inventory-variants-${item.id}-desktop`}
                              aria-label={`${expandedGroups.has(String(item.id)) ? t("inventory.group.hideVariants") : t("inventory.group.showVariants")}: ${item.name}`}
                              title={expandedGroups.has(String(item.id)) ? t("inventory.group.hideVariants") : t("inventory.group.showVariants")}
                              onClick={() => toggleGroupRow(item.id)}
                            >
                              <ChevronRight
                                size={16}
                                aria-hidden="true"
                                className={`shrink-0 transition-transform ${expandedGroups.has(String(item.id)) ? "rotate-90" : ""}`}
                              />
                            </button>
                          ) : (
                            <span className="-ml-1 h-9 w-9 shrink-0" aria-hidden="true" />
                          )
                        ) : null}
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-10 w-10 shrink-0 rounded-xl object-cover border border-secondary-200 dark:border-slate-800 cursor-zoom-in"
                            onClick={() => setPreviewImage(item.imageUrl)}
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-sm font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                            {item.name?.slice(0, 1) || "I"}
                          </div>
                        )}
                        <div>
                          <button
                            type="button"
                            className="text-left"
                            onClick={() => openItem(item)}
                          >
                            <p className="font-semibold text-ink hover:text-primary dark:text-white">
                              {item.name}
                              {item.isVariantGroup ? (
                                <span className="ml-2 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                                  {item.variantCount
                            ? t("inventory.group.variantCount", { count: item.variantCount })
                            : t("inventory.variants.groupTag")}
                                </span>
                              ) : null}
                              {item.variantText ? (
                                <span className="ml-2 rounded-full bg-secondary-100 px-2 py-0.5 text-[10px] font-semibold text-secondary-700 dark:bg-slate-800 dark:text-secondary-300">
                                  {t("inventory.variants.variantTag")}
                                </span>
                              ) : null}
                              {onlineSelling && item.showOnline ? (
                                <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                  {t("inventory.online.onlineTag")}
                                </span>
                              ) : null}
                            </p>
                          </button>
                          <p className="text-xs text-secondary-500">
                            {[
                              showJewelleryFields
                                ? item.metalType && item.purity
                                  ? `${item.metalType} ${item.purity}`
                                  : item.metalType || item.purity
                                : null,
                              item.unit || t("inventory.noUnit"),
                              item.batchCount > 1
                                ? `${item.batchCount} ${t("inventory.lots") || "lots"}`
                                : null,
                              item.hasExpiredStock
                                ? t("inventory.expiredLot") || "Expired lot"
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3">{item.brand || "—"}</td>
                    <td className="py-3">{item.category}</td>
                    <td className="py-3">{item.itemCode}</td>
                    <td className="py-3 text-left">
                      {item.expiryDate ? (
                        <div
                          className={`leading-snug ${getExpiryDateColorClass(item.expiryDate) || "text-secondary-500"}`}
                        >
                          <div className="text-sm font-extrabold tracking-wide">
                            <DateDisplay date={item.expiryDate} />
                          </div>
                          <div className="text-xs font-bold mt-0.5">
                            {getExpiryRemainingDaysText(item.expiryDate, t)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-secondary-400">—</span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {item.isVariantGroup ? (
                        <span className="text-secondary-400">—</span>
                      ) : t("currency.formatted", {
                        symbol: t("currency.symbol"),
                        amount: item.salePrice.toFixed(2),
                      })}
                    </td>
                    {canViewPurchasePrice ? (
                      <td className="py-3 text-right">
                        {item.isVariantGroup ? (
                          <span className="text-secondary-400">—</span>
                        ) : t("currency.formatted", {
                          symbol: t("currency.symbol"),
                          amount: Number(item.purchasePrice || 0).toFixed(2),
                        })}
                      </td>
                    ) : null}
                    <td className="py-3 text-right">
                      {item.quantity.toFixed(2)} {item.unit || ""}
                      {item.isVariantGroup && item.variantCount ? (
                        <span className="block text-[11px] text-secondary-500">
                          {t("inventory.group.inVariants", { count: item.variantCount })}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <ActionMenu
                          actions={[
                            {
                              label:
                                t("inventory.viewDetails") || "View details",
                              icon: Eye,
                              onClick: () => openItem(item),
                            },
                            ...(item.isVariantGroup
                              ? []
                              : [
                                  {
                                    label: t("inventory.detail.lots") || "Stock lots",
                                    icon: Layers,
                                    onClick: () => openDetailDialog(item.id, "lots"),
                                  },
                                ]),
                            ...(canPrintLabels && !item.isVariantGroup
                              ? [
                                  {
                                    label: t("barcode.labels.rowAction"),
                                    icon: Barcode,
                                    onClick: () => openLabelDialog([item.id]),
                                  },
                                ]
                              : []),
                            ...(item.isVariantGroup
                              ? []
                              : [
                                  {
                                    label: t("inventory.detail.history") || "History",
                                    icon: History,
                                    onClick: () =>
                                      openDetailDialog(item.id, "history"),
                                  },
                                ]),
                            ...(canManageInventory && isRestockableProduct(item)
                              ? [
                                  {
                                    label: t("inventory.restock"),
                                    icon: Plus,
                                    onClick: () => openRestockDialog(item.id),
                                  },
                                ]
                              : []),
                            ...(canManageInventory
                              ? [
                                  {
                                    label: t("common.edit"),
                                    icon: Pencil,
                                    onClick: () => openEditDialog(item.id),
                                  },
                                ]
                              : []),
                            ...(canManageInventory
                              ? [
                                  {
                                    label: t("common.delete"),
                                    icon: Trash2,
                                    tone: "danger",
                                    disabled: deletingProductId === item.id,
                                    onClick: () => setDeleteProduct(item),
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                  {item.isVariantGroup && expandedGroups.has(String(item.id)) ? (
                    <tr>
                      <td colSpan={canViewPurchasePrice ? 9 : 8} className="pb-3 pl-12 pr-1">
                        {renderVariantQuickList(item, "desktop")}
                      </td>
                    </tr>
                  ) : null}
                  </Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div id="inventory-pagination">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={totalItems}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      </div>
      </>
      )}

      <Dialog
        isOpen={isRestockOpen}
        onClose={closeRestockDialog}
        title={t("inventory.restockItem")}
        size="lg"
      >
        <form
          id="inventory-restock-form"
          className="space-y-4 sm:space-y-6"
          onSubmit={handleRestockSubmit}
        >
          <FormSectionCard
            hint={t("inventory.restockHelp")}
            className="p-3 sm:p-4"
          >
            <div className="space-y-3 sm:space-y-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-secondary-400">
                  {t("inventory.itemName")}
                </p>
                <p
                  id="inventory-restock-item-name"
                  className="mt-1 break-words text-base font-semibold text-ink sm:text-lg"
                >
                  {restockProduct?.name || "-"}
                </p>
                <p
                  id="inventory-restock-item-unit"
                  className="text-sm text-secondary-500"
                >
                  {restockProduct?.primaryUnit || t("inventory.noUnit")}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  id="inventory-restock-action-add"
                  type="button"
                  className={`min-h-11 min-w-0 rounded-xl border px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition sm:rounded-2xl sm:px-3 sm:py-2.5 sm:text-sm ${
                    !isRestockRemove
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : "border-secondary-200 bg-white text-secondary-700 hover:bg-mist dark:border-slate-800 dark:bg-slate-950 dark:text-secondary-300"
                  }`}
                  onClick={() => setRestockAction("add")}
                >
                  <span className="block min-w-0 break-words">
                    {t("inventory.restockAdd")}
                  </span>
                </button>
                <button
                  id="inventory-restock-action-remove"
                  type="button"
                  className={`min-h-11 min-w-0 rounded-xl border px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition sm:rounded-2xl sm:px-3 sm:py-2.5 sm:text-sm ${
                    isRestockRemove
                      ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200"
                      : "border-secondary-200 bg-white text-secondary-700 hover:bg-mist dark:border-slate-800 dark:bg-slate-950 dark:text-secondary-300"
                  }`}
                  onClick={() => setRestockAction("remove")}
                >
                  <span className="block min-w-0 break-words">
                    {t("inventory.restockRemove")}
                  </span>
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                <div>
                  <label className="label">
                    {t("inventory.quantityOnHand")}
                  </label>
                  <div
                    id="inventory-restock-current-stock"
                    className="mt-1 rounded-xl border border-secondary-200/70 bg-mist px-3 py-2.5 text-sm font-medium text-ink-light dark:border-slate-800/70 dark:bg-slate-900/50 dark:text-slate-200 sm:rounded-2xl sm:px-4 sm:py-3"
                  >
                    {formatQuantity(currentRestockStock)}
                    {restockUnitSuffix}
                  </div>
                </div>
                <div>
                  <label className="label">
                    {isRestockRemove
                      ? t("inventory.restockQuantityRemove")
                      : t("inventory.restockQuantityAdd")}
                  </label>
                  <input
                    id="inventory-restock-quantity"
                    className="input mt-1"
                    type="number"
                    min="0"
                    step="0.01"
                    max={isRestockRemove ? currentRestockStock : undefined}
                    value={restockQuantity}
                    onChange={(event) => setRestockQuantity(event.target.value)}
                    placeholder="0"
                    autoFocus
                    required
                  />
                </div>
              </div>

              {!isRestockRemove ? (
                <div className="space-y-3 rounded-xl border border-secondary-200/70 bg-mist/70 p-3 dark:border-slate-800/70 dark:bg-slate-900/40 sm:rounded-2xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
                    {t("inventory.stockLots") || "Stock lot"}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-[1.1fr_1fr] sm:items-end sm:gap-4">
                    <div>
                      <label className="label block">
                        {t("inventory.expiryDateOptional") ||
                          "Expiry Date (Optional)"}
                      </label>
                      <div className="mt-1">
                        <FlexibleDateInput
                          id="inventory-restock-expiry-date"
                          name="restockExpiryDate"
                          value={restockExpiryDate}
                          onChange={(event) =>
                            setRestockExpiryDate(event.target.value || "")
                          }
                          className="input-compact w-full"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="label block">
                        {t("inventory.batchNumberOptional") ||
                          "Batch No. (Optional)"}
                      </label>
                      <input
                        id="inventory-restock-batch-number"
                        className="input-compact mt-1 h-11 w-full"
                        value={restockBatchNumber}
                        onChange={(event) =>
                          setRestockBatchNumber(event.target.value)
                        }
                        placeholder={
                          t("inventory.batchNumberPlaceholder") || "Eg. LOT-A12"
                        }
                      />
                    </div>
                  </div>
                  <p className="text-xs text-secondary-500">
                    {t("inventory.restockExpiryHelp") ||
                      "If this stock has a new expiry/batch, add it here. Older stock keeps its own lot."}
                  </p>
                </div>
              ) : null}

              <div
                className={`rounded-xl border px-3 py-2.5 sm:rounded-2xl sm:px-4 sm:py-3 ${
                  isRestockRemove
                    ? "border-rose-200 bg-rose-50 dark:border-rose-900/40 dark:bg-rose-950/20"
                    : "border-emerald-200 bg-emerald-50 dark:border-emerald-900/40 dark:bg-emerald-950/20"
                }`}
              >
                <p
                  className={`text-xs uppercase tracking-[0.2em] ${
                    isRestockRemove
                      ? "text-rose-700 dark:text-rose-300"
                      : "text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {t("inventory.newStockLevel")}
                </p>
                <p
                  id="inventory-restock-new-stock"
                  className={`mt-1 text-lg font-semibold ${
                    isRestockRemove
                      ? "text-rose-900 dark:text-rose-200"
                      : "text-emerald-900 dark:text-emerald-200"
                  }`}
                >
                  {formatQuantity(Math.max(nextRestockStock, 0))}
                  {restockUnitSuffix}
                </p>
                <p
                  className={`mt-2 text-xs ${
                    isRestockRemove
                      ? "text-rose-700 dark:text-rose-300"
                      : "text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {t("inventory.restockEditHint")}
                </p>
              </div>

              {status.message ? (
                <Notice title={status.message} tone={status.type} />
              ) : null}
            </div>
          </FormSectionCard>

          <div className="mobile-sticky-actions sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-col-reverse gap-2 border-t border-secondary-200/70 bg-white/95 px-4 py-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 sm:static sm:mx-0 sm:mb-0 sm:flex-row sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
            <button
              id="inventory-restock-close"
              className="btn-secondary w-full whitespace-normal text-center leading-tight sm:w-auto"
              type="button"
              onClick={closeRestockDialog}
            >
              <span className="min-w-0 break-words">{t("common.close")}</span>
            </button>
            <button
              id="inventory-restock-submit"
              className="btn-primary w-full whitespace-normal text-center leading-tight sm:w-auto"
              type="submit"
              disabled={restockSaving}
            >
              <span className="min-w-0 break-words">
                {restockSaving
                  ? t("common.loading")
                  : isRestockRemove
                    ? t("inventory.restockRemove")
                    : t("inventory.restockAdd")}
              </span>
            </button>
          </div>
        </form>
      </Dialog>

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

      <Dialog
        isOpen={isOpen}
        onClose={closeDialog}
        title={
          editingId
            ? `${t("common.edit")} ${t("inventory.itemName").toLowerCase()}`
            : t("inventory.addNewItem")
        }
        size="wide"
      >
        <form
          id="inventory-item-form"
          className="space-y-5"
          onSubmit={handleSubmit}
        >
          {onlineSelling && !editingId ? (
            <div
              role="radiogroup"
              aria-label={t("inventory.variants.typeLabel")}
              className="grid gap-2 sm:grid-cols-2"
            >
              {[
                { mode: "single", title: t("inventory.variants.typeSingle"), hint: t("inventory.variants.typeSingleHint") },
                { mode: "group", title: t("inventory.variants.typeGroup"), hint: t("inventory.variants.typeGroupHint") },
              ].map((option) => (
                <button
                  key={option.mode}
                  id={`inventory-item-type-${option.mode}`}
                  type="button"
                  role="radio"
                  aria-checked={itemMode === option.mode}
                  onClick={() => changeItemMode(option.mode)}
                  className={`rounded-2xl border px-4 py-3 text-left transition ${
                    itemMode === option.mode
                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                      : "border-secondary-200 hover:border-primary/60 dark:border-slate-800"
                  }`}
                >
                  <span className="block text-sm font-semibold text-ink">{option.title}</span>
                  <span className="mt-0.5 block text-xs text-secondary-500">{option.hint}</span>
                </button>
              ))}
            </div>
          ) : null}
          {editingId && isGroupForm ? (
            <p className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-ink-light">
              {t("inventory.variants.editingGroup")}
            </p>
          ) : null}
          <FormSectionCard
            title={t("inventory.basicInfo")}
            hint={t("inventory.help")}
          >
            <div className="space-y-4">
              <div className="flex flex-col gap-4 md:flex-row md:items-start">
                {/* Image Upload Zone */}
                <div className="w-full md:w-1/3">
                  {onlineSelling ? (
                    <ProductPhotosField
                      images={online.images}
                      onChange={(images) => setOnline((previous) => ({ ...previous, images }))}
                      onAdd={() => document.getElementById("inventory-image-input")?.click()}
                      onPreview={(url) => setPreviewImage(url)}
                      uploading={imageUploading}
                    />
                  ) : (
                  <>
                  <label className="label mb-1.5 block">Product Image</label>
                  {form.imageUrl ? (
                    <div className="relative group rounded-2xl overflow-hidden border border-secondary-200 dark:border-slate-800 aspect-square w-full bg-mist flex items-center justify-center">
                      <img
                        src={form.imageUrl}
                        alt="Product"
                        className="object-cover w-full h-full cursor-zoom-in"
                        onClick={() => setPreviewImage(form.imageUrl)}
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <button
                          type="button"
                          className="bg-white/90 hover:bg-white text-ink hover:text-ink text-xs font-semibold px-3 py-1.5 rounded-full shadow-sm transition"
                          onClick={() =>
                            document
                              .getElementById("inventory-image-input")
                              .click()
                          }
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          className="bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold px-3 py-1.5 rounded-full shadow-sm transition"
                          onClick={handleRemoveImage}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-primary-500 rounded-2xl p-4 flex flex-col items-center justify-center text-center cursor-pointer aspect-square bg-mist/50 hover:bg-mist/20 dark:hover:bg-slate-900/40 transition group"
                      onClick={() =>
                        document.getElementById("inventory-image-input").click()
                      }
                    >
                      {imageUploading ? (
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                          <span className="text-xs text-secondary-500">
                            Uploading...
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center gap-2">
                          <div className="p-3 bg-white dark:bg-slate-800 rounded-full shadow-sm border border-secondary-100 dark:border-slate-700 group-hover:scale-105 transition-transform">
                            <Plus className="w-5 h-5 text-secondary-500" />
                          </div>
                          <span className="text-xs font-semibold text-ink-light dark:text-secondary-300">
                            Upload image
                          </span>
                          <span className="text-[10px] text-secondary-400">
                            JPG, PNG, WEBP (Max 5MB)
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                  </>
                  )}
                  <input
                    id="inventory-image-input"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageUpload}
                    disabled={imageUploading}
                  />
                </div>

                {/* Name and other primary fields */}
                <div className="flex-1 space-y-4 min-w-0">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="label">{t("inventory.itemName")}</label>
                      <input
                        id="inventory-item-name"
                        className="input mt-1"
                        name="name"
                        value={form.name}
                        onChange={handleFormChange}
                        placeholder={t("inventory.itemNamePlaceholder")}
                        required
                      />
                    </div>

                    <div>
                      <label className="label">{t("inventory.brand")}</label>
                      <input
                        id="inventory-item-brand"
                        className="input mt-1"
                        name="companyName"
                        value={form.companyName}
                        onChange={handleFormChange}
                        placeholder={t("inventory.brandPlaceholder")}
                      />
                    </div>

                    {!isGroupForm ? (
                    <div>
                      <label className="label">
                        {t("inventory.itemCode")}
                        <span className="ml-1 text-[10px] text-secondary-400 font-normal">
                          (barcode)
                        </span>
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          id="inventory-item-code"
                          data-barcode-input
                          className="input min-w-0 flex-1"
                          name="itemCode"
                          value={form.itemCode}
                          onChange={handleFormChange}
                          placeholder={t("inventory.itemCodePlaceholder")}
                          autoComplete="off"
                        />
                        <BarcodeScanButton
                          label={t("barcode.scanIntoCode")}
                          title={t("barcode.scanCodeTitle")}
                          hint={t("barcode.scanCodeHint")}
                          onDetected={fillScannedItemCode}
                        />
                      </div>
                      {canGenerateCodes ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            id="inventory-item-generate-code"
                            type="button"
                            className="btn-ghost h-8 gap-1.5 rounded-xl border border-secondary-200 px-3 text-xs font-semibold"
                            onClick={() => generateItemCode("item")}
                            disabled={Boolean(generatingCode)}
                          >
                            <Barcode size={14} />
                            {generatingCode === "item"
                              ? t("barcode.generating")
                              : t("barcode.generateCode")}
                          </button>
                          <button
                            id="inventory-item-generate-ean13"
                            type="button"
                            className="btn-ghost h-8 gap-1.5 rounded-xl border border-secondary-200 px-3 text-xs font-semibold"
                            onClick={() => generateItemCode("ean13")}
                            disabled={Boolean(generatingCode)}
                          >
                            <Barcode size={14} />
                            {generatingCode === "ean13"
                              ? t("barcode.generating")
                              : t("barcode.generateEan13")}
                          </button>
                        </div>
                      ) : null}
                      <p className="mt-1 text-xs text-secondary-500">
                        {t(canGenerateCodes ? "inventory.itemCodeHint" : "inventory.itemCodeHintManual")}
                      </p>
                    </div>
                    ) : null}

                    {showJewelleryFields ? (
                      <div>
                        <label className="label">Metal type</label>
                        <select
                          id="inventory-metal-type"
                          className="input mt-1"
                          name="metalType"
                          value={form.metalType}
                          onChange={handleFormChange}
                        >
                          <option value="">Select metal</option>
                          {METAL_TYPE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    <div className="sm:col-span-2">
                      <label className="label">
                        {t("inventory.itemCategory")}
                      </label>
                      <div className="mt-1">
                        <CategorySearchCreateField
                          id="inventory-item-category"
                          inputId="inventory-item-category-search"
                          clearButtonId="inventory-item-category-clear"
                          searchClearButtonId="inventory-item-category-search-clear"
                          createButtonId="inventory-item-category-create"
                          selectedCategory={selectedCategory}
                          options={categoryOptions}
                          onSelect={handleCategorySelect}
                          onCreated={handleCategoryCreated}
                          placeholder={t("categories.selectCategory")}
                          searchPlaceholder={t("categories.searchPlaceholder")}
                        />
                      </div>
                      {categoriesError ? (
                        <p className="mt-2 text-xs text-rose-600">
                          {categoriesError}
                        </p>
                      ) : categoriesLoading && !selectedCategory ? (
                        <p className="mt-2 text-xs text-secondary-500">
                          {t("common.loading")}
                        </p>
                      ) : null}
                    </div>

                    {variantOptionsDraft ? (
                      <div className="sm:col-span-2 rounded-xl border border-secondary-200/80 p-3 dark:border-slate-800">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
                          {t("inventory.variants.thisVariant")}
                        </p>
                        <div className="mt-2 grid gap-2 sm:grid-cols-3">
                          {Object.keys(variantOptionsDraft).map((key, index) => (
                            <div key={key}>
                              <label className="label" htmlFor={`inventory-variant-option-value-${index}`}>{key}</label>
                              <input
                                id={`inventory-variant-option-value-${index}`}
                                className="input-compact mt-1 w-full"
                                value={variantOptionsDraft[key] ?? ""}
                                maxLength={40}
                                onChange={(event) =>
                                  setVariantOptionsDraft((previous) => ({
                                    ...previous,
                                    [key]: event.target.value,
                                  }))
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {!isGroupForm ? (
              <div className="rounded-2xl border border-secondary-200/70 bg-mist/60 p-3 dark:border-slate-800/70 dark:bg-slate-900/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
                      {t("inventory.stockLots") || "Stock lots"}
                    </p>
                    <p className="mt-1 text-sm text-secondary-700">
                      {editingId
                        ? t("inventory.stockLotsEditHint") ||
                          "Product details stay the same. Stock is tracked in lots below."
                        : t("inventory.stockLotsCreateHint") ||
                          "Optional opening lot. Later restock/purchase can add more lots."}
                    </p>
                  </div>
                  {editingId ? (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        className="btn-ghost text-sm"
                        onClick={() => {
                          const productId = editingId;
                          closeDialog();
                          openDetailDialog(productId, "lots");
                        }}
                      >
                        <Layers size={14} className="mr-1.5 inline" />
                        {t("inventory.manageLots") || "Manage lots"}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost text-sm"
                        onClick={() => {
                          const productId = editingId;
                          closeDialog();
                          openRestockDialog(productId);
                        }}
                      >
                        <Plus size={14} className="mr-1.5 inline" />
                        {t("inventory.restockAdd") || "Add stock"}
                      </button>
                    </div>
                  ) : null}
                </div>

                {!editingId ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">
                        {t("inventory.expiryDateOptional") ||
                          "Expiry Date (Optional)"}
                      </label>
                      <div className="mt-1">
                        <FlexibleDateInput
                          id="inventory-expiry-date"
                          name="expiryDate"
                          value={form.expiryDate}
                          onChange={handleFormChange}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="label" htmlFor="inventory-batch-number">
                        {t("inventory.batchNumber") || "Batch No."}
                      </label>
                      <input
                        id="inventory-batch-number"
                        name="batchNumber"
                        className="input-compact mt-1 h-11 w-full"
                        value={form.batchNumber}
                        onChange={handleFormChange}
                        placeholder={
                          t("inventory.batchNumberPlaceholder") || "Eg. LOT-A12"
                        }
                      />
                      <p className="mt-1 text-xs text-secondary-500">
                        {t("inventory.batchOpeningStockHint") ||
                          `This opening lot holds the full opening stock (${form.openingStock || 0}).`}
                      </p>
                    </div>
                  </div>
                ) : null}

                {editingId && (
                  <div className="mt-4 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-secondary-400">
                      {t("inventory.existingLots") || "Existing open lots"}
                    </p>
                    {editBatches.length > 0 ? (
                      editBatches.map((batch, batchIndex) => {
                        const batchExpiry =
                          toDateInputValue(batch.expiryDate) || "";
                        return (
                          <div
                            key={batch.id || `batch-${batchIndex}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary-200/80 bg-white px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950/50"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-ink-light">
                                {batch.batchNumber
                                  ? `${t("inventory.batchNumber") || "Batch"}: ${batch.batchNumber}`
                                  : t("inventory.noBatchNumber") ||
                                    "No batch no."}
                              </div>
                              <div
                                className={
                                  batchExpiry
                                    ? getExpiryDateColorClass(batchExpiry)
                                    : "text-secondary-500"
                                }
                              >
                                {batchExpiry
                                  ? formatDateBoth(batchExpiry)
                                  : t("inventory.noExpiry") || "No expiry"}
                              </div>
                            </div>
                            <span className="font-semibold text-ink-light">
                              {formatQuantity(batch.quantityOnHand || 0)}
                              {form.primaryUnit ? ` ${form.primaryUnit}` : ""}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <p className="text-xs text-secondary-500">
                        {t("inventory.noBatches") || "No open lots yet."}
                      </p>
                    )}
                  </div>
                )}
              </div>
              ) : null}
            </div>
          </FormSectionCard>

          <FormSectionCard>
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
              <h3 className="sm:col-span-2 text-sm font-bold uppercase tracking-wide text-secondary-700">
                {t("inventory.stockDetails")}
              </h3>
              <h3 className="sm:col-span-2 text-sm font-bold uppercase tracking-wide text-secondary-700 lg:border-l lg:border-secondary-200 lg:pl-6 dark:border-slate-800">
                {t("inventory.otherDetails")}
              </h3>

              {!isGroupForm ? (
              <div>
                <label className="label">{t("inventory.openingStock")}</label>
                <input
                  id="inventory-opening-stock"
                  className="input-compact mt-1 w-full"
                  name="openingStock"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.openingStock}
                  onChange={handleFormChange}
                />
              </div>
              ) : null}
              <div>
                <label className="label">
                  {t("inventory.measuringUnit")}
                </label>
                <select
                  id="inventory-measuring-unit"
                  className="input-compact mt-1 w-full"
                  value={primaryUnitSelectValue}
                  onChange={handlePrimaryUnitChange}
                >
                  <option value="">
                    {t("unitsManagement.selectPrimary")}
                  </option>
                  {primaryUnitChoices.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <UnitQuickCreate
                  idPrefix="inventory-primary-unit-new"
                  onCreated={(unit) => handleUnitCreated(unit, "primary")}
                />
                {unitsError ? (
                  <p className="mt-2 text-xs text-rose-600">{unitsError}</p>
                ) : null}
                {!unitsError && unitsLoading ? (
                  <p className="mt-2 text-xs text-secondary-500">
                    {t("common.loading")}
                  </p>
                ) : null}
                {!unitsError && !unitsLoading && unitOptions.length === 0 ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-secondary-500">
                    <span>{t("unitsManagement.manageHint")}</span>
                    <Link
                      className="font-semibold text-emerald-600 hover:text-emerald-700"
                      to={buildSettingsTabPath(UNITS_SETTINGS_TAB)}
                    >
                      {t("unitsManagement.manageCta")}
                    </Link>
                  </div>
                ) : null}
              </div>
              <div className="lg:col-start-3 lg:border-l lg:border-secondary-200 lg:pl-6 dark:border-slate-800">
                <label className="label">{t("products.secondaryUnit")}</label>
                <select
                  id="inventory-secondary-unit"
                  className="input-compact mt-1 w-full"
                  value={secondaryUnitSelectValue}
                  onChange={handleSecondaryUnitChange}
                  disabled={!hasPrimaryUnitSelected}
                >
                  <option value="">
                    {t("unitsManagement.selectSecondary")}
                  </option>
                  {secondaryUnitChoices.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {!hasPrimaryUnitSelected ? (
                  <p className="mt-2 text-xs text-secondary-500">
                    Add a primary unit first.
                  </p>
                ) : (
                  <UnitQuickCreate
                    idPrefix="inventory-secondary-unit-new"
                    onCreated={(unit) => handleUnitCreated(unit, "secondary")}
                  />
                )}
              </div>
              <div>
                <label className="label">
                  {t("products.conversionRate")}
                </label>
                <input
                  id="inventory-conversion-rate"
                  className="input-compact mt-1 w-full"
                  name="conversionRate"
                  type="number"
                  step="1"
                  value={form.conversionRate}
                  onChange={handleFormChange}
                />
              </div>
              {!isGroupForm ? (
              <>
              <div>
                <label className="label">{t("products.salePrice")}</label>
                <input
                  id="inventory-sale-price"
                  className="input-compact mt-1 w-full"
                  name="salePrice"
                  type="number"
                  step="0.1"
                  value={form.salePrice}
                  onChange={handleFormChange}
                />
              </div>
              {canViewPurchasePrice ? (
                <div>
                  <label className="label">
                    {t("products.purchasePrice")}
                  </label>
                  <input
                    id="inventory-purchase-price"
                    className="input-compact mt-1 w-full"
                    name="purchasePrice"
                    type="number"
                    step="0.1"
                    value={form.purchasePrice}
                    onChange={handleFormChange}
                    readOnly={!canManagePurchasePrice}
                    disabled={!canManagePurchasePrice}
                  />
                </div>
              ) : null}
              <div className="lg:col-start-3 lg:border-l lg:border-secondary-200 lg:pl-6 dark:border-slate-800">
                <label className="label">
                  {t("products.secondaryPrice")}
                </label>
                <input
                  id="inventory-secondary-sale-price"
                  className="input-compact mt-1 w-full"
                  name="secondarySalePrice"
                  type="number"
                  step="0.01"
                  value={form.secondarySalePrice}
                  onChange={handleFormChange}
                />
              </div>
              </>
              ) : null}
              <div className="flex flex-col justify-end">
                <div className="flex items-center justify-between rounded-xl border border-secondary-200 bg-secondary-50/20 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                  <span className="text-sm font-semibold text-secondary-700 dark:text-secondary-300">
                    {t("inventory.lowStockAlert")}
                  </span>
                  <label className="relative inline-flex cursor-pointer items-center text-xs">
                    <input
                      id="inventory-low-stock-alert"
                      type="checkbox"
                      className="peer sr-only"
                      name="lowStockAlert"
                      checked={form.lowStockAlert}
                      onChange={handleFormChange}
                    />
                    <div className="peer h-6 w-11 rounded-full bg-secondary-200 after:absolute after:left-[2px] after:top-[2px] after:h-5 after:w-5 after:rounded-full after:border after:border-secondary-300 after:bg-white after:transition-all after:content-[''] peer-checked:bg-primary peer-checked:after:translate-x-full peer-checked:after:border-white peer-focus:outline-none dark:bg-slate-700"></div>
                  </label>
                </div>
              </div>
              {showJewelleryFields ? (
                <div className="sm:col-span-2">
                  <label className="label">Purity</label>
                  {purityOptions.length > 0 ? (
                    <select
                      id="inventory-purity"
                      className="input-compact mt-1 w-full"
                      name="purity"
                      value={form.purity}
                      onChange={handleFormChange}
                    >
                      <option value="">Select purity</option>
                      {purityOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="inventory-purity"
                      className="input-compact mt-1 w-full"
                      name="purity"
                      value={form.purity}
                      onChange={handleFormChange}
                      placeholder="e.g. 22K or 925"
                    />
                  )}
                </div>
              ) : null}
            </div>
          </FormSectionCard>

          {isGroupForm ? (
            <VariantsEditor
              optionNames={variantNames}
              onOptionNamesChange={setVariantNames}
              rows={variantRows}
              onRowsChange={(rows) => {
                setVariantRows(rows);
                setVariantRowErrors({});
                setVariantFormError("");
              }}
              rowErrors={variantRowErrors}
              formError={variantFormError}
              existing={groupVariants}
              existingLoading={groupVariantsLoading}
              onEditVariant={(variantId) => {
                closeDialog();
                openEditDialog(variantId);
              }}
              unit={cleanUnitLabel(form.primaryUnit)}
              canViewPurchasePrice={canViewPurchasePrice}
              canManagePurchasePrice={canManagePurchasePrice}
              canGenerateCodes={canGenerateCodes}
              defaults={{
                salePrice: variantRows[variantRows.length - 1]?.salePrice ?? "",
                purchasePrice: variantRows[variantRows.length - 1]?.purchasePrice ?? "",
              }}
            />
          ) : null}

          {onlineSelling ? (
            <OnlineStoreSection
              value={online}
              onChange={(patch) => setOnline((previous) => ({ ...previous, ...patch }))}
              itemName={form.name}
              salePrice={form.salePrice === "0" ? "" : form.salePrice}
              isVariantGroup={isGroupForm}
              onlineAvailable={editingId ? editingOnlineAvailable : undefined}
            />
          ) : null}

          {hasRestaurantAddon(businessProfile) && editingId && !isGroupForm ? (
            <FormSectionCard
              title={t("inventory.recipe.title") || "Recipe"}
              hint={t("inventory.recipe.hint") || "Ingredients used when this menu item is sold."}
            >
              <RecipeEditor
                productId={editingId}
                salePrice={parseNumber(form.salePrice)}
                canViewCost={canViewPurchasePrice}
                canManage={canManageInventory}
                onRecipeSaved={(result) => {
                  if (result?.stockMode) {
                    setForm((previous) => ({
                      ...previous,
                      stockMode: String(result.stockMode),
                    }));
                  }
                  patchProduct(editingId, {
                    stockMode: result?.stockMode,
                  });
                }}
              />
            </FormSectionCard>
          ) : null}

          <div className="mobile-sticky-actions flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              id="inventory-item-close"
              className="btn-secondary w-full sm:w-auto"
              type="button"
              onClick={closeDialog}
            >
              {t("common.close")}
            </button>
            <button
              id="inventory-item-save"
              className="btn-primary w-full sm:w-auto"
              type="submit"
              disabled={saving}
            >
              {saving
                ? t("common.loading")
                : editingId
                  ? t("common.update")
                  : isGroupForm
                    ? t("inventory.variants.saveGroup")
                    : t("inventory.addItem")}
            </button>
          </div>
        </form>
      </Dialog>

      <BarcodeLabelsDialog
        isOpen={labelDialog.open}
        onClose={() => setLabelDialog({ open: false, productIds: [] })}
        initialProductIds={labelDialog.productIds}
      />

      <ProductDetailDialog
        isOpen={isDetailOpen}
        onClose={closeDetailDialog}
        productId={detailProductId}
        productHint={detailProductHint}
        initialTab={detailInitialTab}
        canManageInventory={canManageInventory}
        showJewelleryFields={showJewelleryFields}
        onEdit={
          canManageInventory
            ? () => {
                const id = detailProductId;
                closeDetailDialog();
                openEditDialog(id);
              }
            : undefined
        }
        onRestock={
          canManageInventory
            ? () => {
                const id = detailProductId;
                closeDetailDialog();
                openRestockDialog(id);
              }
            : undefined
        }
        onProductUpdated={(updated) => {
          if (!updated?.id) return;
          useProductStore.getState().patchProduct(updated.id, updated);
          setDetailProductHint(updated);
          // Lot changes (exchange, destroy, expiry) move the expired and
          // sellable counts the list shows, so read the list again.
          invalidateProducts(listParams);
          fetchProducts(listParams, true).catch(() => {});
          fetchStats();
          if (updated.parentProductId) refreshVariantViews();
        }}
      />

      <ImageCropperModal
        isOpen={isCropperOpen}
        imageSrc={cropperImageSrc}
        onClose={() => setIsCropperOpen(false)}
        onCrop={handleCropComplete}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteProduct)}
        onClose={closeDeleteDialog}
        onConfirm={handleDeleteProduct}
        description={
          deleteProduct
            ? `Are you sure you want to delete "${deleteProduct.name}"?`
            : t("common.confirmDelete")
        }
        confirming={
          Boolean(deleteProduct) && deletingProductId === deleteProduct.id
        }
      />
    </div>
  );
}
