// Online-selling fields on an item (photos, description, online price, web
// address) and variant groups (one item in several colours or sizes).
//
// Everything here is used only when the business has switched on
// "Sell online" in Settings. Shops that sell only at the counter never see
// these fields, and their item payload stays exactly as it was.

import { mediaToFields, readProductMedia } from "./mediaTools.js";

export const MAX_PRODUCT_IMAGES = 8;
export const MAX_VARIANT_OPTIONS = 3;
export const DESCRIPTION_MAX = 5000;
export const VARIANT_TEXT_MAX = 40;
export const SPECS_MAX = 30;
export const SPEC_NAME_MAX = 60;
export const SPEC_VALUE_MAX = 200;
export const TAGS_MAX = 20;
export const TAG_MAX = 40;

/** Whether this business has switched on "Sell online" in Settings. */
export function isOnlineSellingEnabled(settings) {
  return settings?.uiPreferences?.onlineSelling === true;
}

export function makeEmptyOnline() {
  return {
    showOnline: false,
    onlinePrice: "",
    description: "",
    // Photos and videos in gallery order: [{ type, url, posterUrl }].
    media: [],
    slug: "",
    onlineStockBuffer: "0",
    weightGrams: "",
    specifications: [],
    tags: [],
  };
}

const cleanUrl = (value) => String(value ?? "").trim();

/** The item's photo URLs in order; the first is the main photo (imageUrl). */
export function readProductImages(product = {}) {
  const list = Array.isArray(product?.images) ? product.images : [];
  const urls = list
    .map((entry, index) => ({
      url: cleanUrl(typeof entry === "string" ? entry : entry?.url),
      sortOrder: Number.isFinite(Number(entry?.sortOrder)) ? Number(entry.sortOrder) : index,
      index,
    }))
    .filter((entry) => entry.url)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.index - b.index)
    .map((entry) => entry.url);
  const main = cleanUrl(product?.imageUrl);
  if (!urls.length && main) return [main];
  return [...new Set(urls)].slice(0, MAX_PRODUCT_IMAGES);
}

const numberText = (value, fallback = "") =>
  value === null || value === undefined || value === "" ? fallback : String(value);

export function productToOnline(product = {}) {
  return {
    showOnline: product?.showOnline === true,
    onlinePrice: numberText(product?.onlinePrice),
    description: String(product?.description || ""),
    media: readProductMedia(product),
    slug: String(product?.slug || ""),
    onlineStockBuffer: numberText(product?.onlineStockBuffer, "0"),
    weightGrams: numberText(product?.weightGrams),
    specifications: readSpecifications(product?.specifications),
    tags: readTags(product?.tags),
  };
}

// ── Specifications and tags ───────────────────────────────────────────
// Specifications are { name, value } rows (Fabric: Cotton, RAM: 8 GB) and
// tags are short words (summer, kurti). They let one form describe any kind
// of product without a column for every possible detail.

let specSeed = 0;
export function makeSpecRow(name = "", value = "") {
  specSeed += 1;
  return { key: `spec-row-${specSeed}`, name, value };
}

/** Saved specifications as editable rows. */
export function readSpecifications(list) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => entry && String(entry.name ?? "").trim())
    .map((entry) => makeSpecRow(String(entry.name).trim(), String(entry.value ?? "").trim()));
}

/** Saved tags, trimmed, without blanks. */
export function readTags(list) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => typeof entry === "string" && entry.trim())
    .map((entry) => entry.trim());
}

/**
 * Rows ready to send: blank rows dropped, text trimmed, a name kept once.
 * Returns { specifications, error } where error is an i18n key under
 * inventory.specs.errors ("" when fine).
 */
export function cleanSpecifications(rows = []) {
  const specifications = [];
  const seen = new Set();
  for (const row of rows) {
    const name = String(row?.name ?? "").trim().slice(0, SPEC_NAME_MAX);
    const value = String(row?.value ?? "").trim().slice(0, SPEC_VALUE_MAX);
    if (!name && !value) continue;
    if (!name || !value) return { specifications, error: "incomplete" };
    if (seen.has(name.toLowerCase())) return { specifications, error: "duplicate" };
    seen.add(name.toLowerCase());
    specifications.push({ name, value });
  }
  if (specifications.length > SPECS_MAX) return { specifications, error: "tooMany" };
  return { specifications, error: "" };
}

/**
 * Adds tags typed as "summer, kurti" to the list: trimmed, spaces squeezed,
 * repeats (any case) skipped, at most TAGS_MAX.
 */
export function addTags(tags = [], text = "") {
  const next = [...tags];
  const seen = new Set(next.map((tag) => tag.toLowerCase()));
  for (const part of String(text).split(",")) {
    const tag = part.trim().replace(/\s+/g, " ").slice(0, TAG_MAX);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    if (next.length >= TAGS_MAX) break;
    seen.add(tag.toLowerCase());
    next.push(tag);
  }
  return next;
}

const toWholeNumber = (value, fallback) => {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return fallback;
  const num = Math.trunc(Number(text));
  return Number.isFinite(num) && num >= 0 ? num : fallback;
};

const toPrice = (value) => {
  const text = String(value ?? "").replace(/,/g, "").trim();
  if (!text) return null;
  const num = Number(text);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
};

/**
 * Lowercase letters, digits and single hyphens. While typing, a trailing
 * hyphen is kept so "red-" can become "red-scooter".
 */
export function cleanSlugInput(value, { final = false } = {}) {
  const slug = String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 150);
  return final ? slug.replace(/-+$/, "") : slug;
}

/** What the server will make the web address from, shown as a hint. */
export function slugFromName(name) {
  return cleanSlugInput(name, { final: true });
}

/** The online fields for a create or update request. */
export function buildOnlineFields(online = makeEmptyOnline()) {
  const { images, imageUrl, videos } = mediaToFields(online.media);
  const description = String(online.description || "").trim().slice(0, DESCRIPTION_MAX);
  return {
    showOnline: online.showOnline === true,
    onlinePrice: toPrice(online.onlinePrice),
    description: description || null,
    images,
    imageUrl,
    videos,
    slug: cleanSlugInput(online.slug, { final: true }) || null,
    onlineStockBuffer: toWholeNumber(online.onlineStockBuffer, 0),
    weightGrams: toWholeNumber(online.weightGrams, null),
    specifications: cleanSpecifications(online.specifications).specifications,
    tags: readTags(online.tags).slice(0, TAGS_MAX),
  };
}

/** Moves the photo at `from` to `to`; the first photo is the main one. */
export function moveImage(images = [], from, to) {
  const list = [...images];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const [picked] = list.splice(from, 1);
  list.splice(to, 0, picked);
  return list;
}

// ── Variants ──────────────────────────────────────────────────────────

const cleanText = (value) => String(value ?? "").trim().slice(0, VARIANT_TEXT_MAX);

/** Option names that are filled in, without repeats (case does not matter). */
export function cleanOptionNames(names = []) {
  const seen = new Set();
  const result = [];
  for (const name of names) {
    const text = cleanText(name);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    result.push(text);
    if (result.length === MAX_VARIANT_OPTIONS) break;
  }
  return result;
}

/** {"Colour":"Red","Size":"L"} from the option names and one row's values. */
export function buildVariantOptions(names = [], values = []) {
  const options = {};
  names.forEach((rawName, index) => {
    const name = cleanText(rawName);
    const value = cleanText(values[index]);
    if (name && value) options[name] = value;
  });
  return options;
}

/** "Red / L" */
export function variantLabel(options) {
  if (!options || typeof options !== "object") return "";
  return Object.values(options)
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join(" / ");
}

/** "Yadea G5 - Red / L": the name the variant gets on bills and in lists. */
export function variantProductName(groupName, options) {
  const base = String(groupName || "").trim();
  const label = variantLabel(options);
  if (!label) return base;
  return base ? `${base} - ${label}` : label;
}

/** "Colour: Red, Size: L" and "size: l, colour: red" are the same variant. */
export function variantKey(options) {
  if (!options || typeof options !== "object") return "";
  return Object.entries(options)
    .map(([key, value]) => [String(key).trim().toLowerCase(), String(value).trim().toLowerCase()])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("|");
}

let rowSeed = 0;
export function makeVariantRow(defaults = {}) {
  rowSeed += 1;
  return {
    key: `variant-row-${rowSeed}`,
    values: [],
    itemCode: "",
    salePrice: defaults.salePrice ?? "",
    purchasePrice: defaults.purchasePrice ?? "",
    openingStock: "",
    error: "",
  };
}

/**
 * Checks new variant rows before anything is saved.
 * Returns { ok, optionNames, rowErrors: { [rowKey]: errorKey }, formError }
 * where the keys are i18n keys under inventory.variants.errors.
 */
export function validateVariantDraft({ optionNames = [], rows = [], existing = [] } = {}) {
  const names = cleanOptionNames(optionNames);
  const rowErrors = {};
  if (!names.length) return { ok: false, optionNames: names, rowErrors, formError: "needOptionName" };
  if (!rows.length && !existing.length) {
    return { ok: false, optionNames: names, rowErrors, formError: "needVariant" };
  }

  const seen = new Set(
    existing.map((variant) => variantKey(variant?.variantOptions)).filter(Boolean),
  );
  for (const row of rows) {
    const options = buildVariantOptions(names, row.values);
    if (Object.keys(options).length !== names.length) {
      rowErrors[row.key] = "missingValue";
      continue;
    }
    const key = variantKey(options);
    if (seen.has(key)) {
      rowErrors[row.key] = "duplicate";
      continue;
    }
    seen.add(key);
  }
  return { ok: Object.keys(rowErrors).length === 0, optionNames: names, rowErrors, formError: "" };
}

/** Option names already used by a group's variants, in first-seen order. */
export function optionNamesFromVariants(variants = []) {
  const names = [];
  for (const variant of variants) {
    for (const key of Object.keys(variant?.variantOptions || {})) {
      if (!names.some((name) => name.toLowerCase() === key.toLowerCase())) names.push(key);
    }
  }
  return names.slice(0, MAX_VARIANT_OPTIONS);
}
