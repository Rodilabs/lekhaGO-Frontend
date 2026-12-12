// The item form's starting values and the create/update request it sends.
// Moved out of the Inventory page unchanged so a test can pin the request
// that shops without "Sell online" send.

export const makeEmptyItem = () => ({
  name: "",
  companyName: "",
  categoryId: "",
  unitId: "",
  itemCode: "",
  itemType: "goods",
  metalType: "",
  purity: "",
  openingStock: "",
  primaryUnit: "",
  secondaryUnit: "",
  conversionRate: "0",
  salePrice: "0",
  purchasePrice: "0",
  secondarySalePrice: "0",
  mrpPrice: "0",
  wholesalePrice: "0",
  minWholesaleQuantity: "",
  lowStockAlert: true,
  imageUrl: "",
  expiryDate: "",
  batchNumber: "",
  stockMode: "self",
});

export const parseNumber = (value) => {
  const cleaned = String(value ?? "")
    .replace(/,/g, "")
    .replace(/[^0-9.-]/g, "")
    .trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const toDateInputValue = (value) => {
  if (!value) return "";
  const match = String(value).match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : "";
};

export const buildProductPayload = (
  form,
  {
    includePurchasePrice = true,
    includeLotFields = true,
    includeIsActive = false,
    includeStockMode = false,
  } = {},
) => ({
  name: form.name,
  companyName: String(form.companyName || "").trim() || null,
  sku: form.itemCode.trim(),
  itemType: form.itemType,
  metalType: form.metalType,
  purity: form.purity,
  ...(form.categoryId ? { categoryId: form.categoryId } : {}),
  unitId: form.unitId || null,
  primaryUnit: form.primaryUnit,
  secondaryUnit: form.secondaryUnit,
  conversionRate: parseNumber(form.conversionRate),
  salePrice: parseNumber(form.salePrice),
  ...(includePurchasePrice
    ? { purchasePrice: parseNumber(form.purchasePrice) }
    : {}),
  secondarySalePrice: parseNumber(form.secondarySalePrice),
  mrpPrice: parseNumber(form.mrpPrice),
  wholesalePrice: parseNumber(form.wholesalePrice),
  minWholesaleQuantity: parseNumber(form.minWholesaleQuantity),
  openingStock: parseNumber(form.openingStock),
  lowStockAlert: form.lowStockAlert,
  imageUrl: form.imageUrl || null,
  // Old backends default missing isActive to false — always send true on create.
  ...(includeIsActive ? { isActive: true } : {}),
  ...(includeStockMode && form.stockMode
    ? { stockMode: form.stockMode }
    : {}),
  ...(includeLotFields
    ? {
        expiryDate: form.expiryDate || null,
        ...(form.batchNumber
          ? { batchNumber: String(form.batchNumber).trim() }
          : {}),
      }
    : {}),
});
