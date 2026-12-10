// Saving the variant rows of a group, one request per row.
//
// Rows are saved one after another so a failure stops nothing else: rows that
// saved are reported back, and rows that failed keep their message so the
// shop can fix them and press Save again without creating anything twice.
import { buildVariantOptions, variantProductName } from "./onlineProduct.js";

const toNumber = (value) => {
  const cleaned = String(value ?? "").replace(/,/g, "").trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
};

/**
 * The create request for one variant row.
 * `shared` is the group's own item payload (brand, category, unit, ...); the
 * group's photos, online fields and group flag are never copied.
 */
export function buildVariantPayload({
  shared = {},
  groupId,
  groupName,
  optionNames = [],
  row,
  sku = "",
  includePurchasePrice = true,
}) {
  const {
    imageUrl: _imageUrl,
    images: _images,
    videos: _videos,
    showOnline: _showOnline,
    onlinePrice: _onlinePrice,
    description: _description,
    slug: _slug,
    onlineStockBuffer: _buffer,
    weightGrams: _weight,
    specifications: _specifications,
    tags: _tags,
    isVariantGroup: _group,
    batchNumber: _batch,
    purchasePrice: _purchase,
    ...base
  } = shared;
  const variantOptions = buildVariantOptions(optionNames, row.values);
  return {
    ...base,
    name: variantProductName(groupName, variantOptions),
    sku,
    salePrice: toNumber(row.salePrice),
    ...(includePurchasePrice ? { purchasePrice: toNumber(row.purchasePrice) } : {}),
    openingStock: toNumber(row.openingStock),
    expiryDate: null,
    isActive: true,
    parentProductId: groupId,
    variantOptions,
  };
}

/**
 * Creates each row as a variant of `groupId`.
 * - makeCode(takenCodes) gives a new item code, or "" when the person may not
 *   generate codes (then an empty code stays empty).
 * - A duplicate auto-made code gets one retry with a fresh code.
 * Returns { saved: [{ rowKey, product }], failed: [{ rowKey, message, code }] }.
 */
export async function saveVariantRows({
  createProduct,
  groupId,
  groupName,
  shared,
  optionNames,
  rows = [],
  includePurchasePrice = true,
  makeCode = () => "",
  takenCodes = [],
  isDuplicateCodeError = () => false,
}) {
  const saved = [];
  const failed = [];
  const taken = [...takenCodes];

  for (const row of rows) {
    const typed = String(row.itemCode || "").trim();
    let sku = typed || makeCode(taken) || "";
    const autoCode = !typed && Boolean(sku);
    let attempts = 0;
    for (;;) {
      attempts += 1;
      try {
        const product = await createProduct(
          buildVariantPayload({
            shared,
            groupId,
            groupName,
            optionNames,
            row,
            sku,
            includePurchasePrice,
          }),
        );
        if (sku) taken.push(sku);
        saved.push({ rowKey: row.key, product: product || null, sku });
        break;
      } catch (error) {
        if (autoCode && attempts < 2 && isDuplicateCodeError(error)) {
          taken.push(sku);
          sku = makeCode(taken) || "";
          continue;
        }
        failed.push({
          rowKey: row.key,
          message: error?.payload?.message || error?.message || "",
          code: error?.payload?.errorCode || error?.payload?.code || "",
        });
        break;
      }
    }
  }
  return { saved, failed };
}
