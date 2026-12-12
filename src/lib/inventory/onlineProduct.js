// Online-selling fields on an item (photos, description, online price, web
// address) and variant groups (one item in several colours or sizes).
//
// Everything here is used only when the business has the Online store
// add-on. Shops that sell only at the counter never see these fields, and
// their item payload stays exactly as it was.

import { hasOnlineStoreAddon } from "../onlineStore/access.js";
import { mediaToFields, readProductMedia } from "./mediaTools.js";

export const MAX_PRODUCT_IMAGES = 8;
export const MAX_VARIANT_OPTIONS = 3;
export const DESCRIPTION_MAX = 5000;
export const VARIANT_TEXT_MAX = 40;
export const SPECS_MAX = 60;
export const SPEC_NAME_MAX = 80;
export const SPEC_VALUE_MAX = 300;
export const TAGS_MAX = 30;
export const TAG_MAX = 40;
export const COMPATIBLE_MAX = 50;
export const COMPATIBLE_TEXT_MAX = 80;
export const SHORT_TEXT_MAX = 120;
export const SEO_TITLE_MAX = 200;
export const SEO_DESCRIPTION_MAX = 500;
export const NAME_NE_MAX = 255;

/** Whether this business has the Online store add-on. */
export function isOnlineSellingEnabled(profile) {
  return hasOnlineStoreAddon(profile);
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
    ...makeEmptyShopWindow(),
  };
}

/** Shop-window fields (brand, was price, search text, Nepali text…). */
export function makeEmptyShopWindow() {
  return {
    brandId: "",
    compareAtPrice: "",
    series: "",
    productType: "",
    compatibleWith: [],
    seoTitle: "",
    seoDescription: "",
    codAllowed: true,
    isFeatured: false,
    optionSwatches: {},
    nameNe: "",
    descriptionNe: "",
    // Saved translations, so other languages survive a save.
    translations: null,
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
    specifications: readSpecifications(product?.specs),
    tags: readTags(product?.tags),
    ...productToShopWindow(product),
  };
}

const plainObject = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null);

export function productToShopWindow(product = {}) {
  const translations = plainObject(product?.translations);
  const swatches = plainObject(product?.optionSwatches) || {};
  return {
    brandId: String(product?.brandId || ""),
    compareAtPrice: numberText(product?.compareAtPrice),
    series: String(product?.series || ""),
    productType: String(product?.productType || ""),
    compatibleWith: readTags(product?.compatibleWith),
    seoTitle: String(product?.seoTitle || ""),
    seoDescription: String(product?.seoDescription || ""),
    codAllowed: product?.codAllowed !== false,
    isFeatured: product?.isFeatured === true,
    optionSwatches: Object.fromEntries(
      Object.entries(swatches)
        .filter(([, values]) => plainObject(values))
        .map(([option, values]) => [option, { ...values }]),
    ),
    nameNe: String(translations?.ne?.name || ""),
    descriptionNe: String(translations?.ne?.description || ""),
    translations,
  };
}

// ── Specifications and tags ───────────────────────────────────────────
// Specifications are rows like Fabric: Cotton or RAM: 8 GB (saved as
// specs: [{ label, value }]) and tags are short words (summer, kurti). They
// let one form describe any kind of product without a column for every
// possible detail.

let specSeed = 0;
export function makeSpecRow(name = "", value = "") {
  specSeed += 1;
  return { key: `spec-row-${specSeed}`, name, value };
}

/** Saved specs as editable rows. */
export function readSpecifications(list) {
  return (Array.isArray(list) ? list : [])
    .filter((entry) => entry && String(entry.label ?? "").trim())
    .map((entry) => makeSpecRow(String(entry.label).trim(), String(entry.value ?? "").trim()));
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
    specifications.push({ label: name, value });
  }
  if (specifications.length > SPECS_MAX) return { specifications, error: "tooMany" };
  return { specifications, error: "" };
}

/**
 * Adds tags typed as "summer, kurti" to the list: trimmed, spaces squeezed,
 * repeats (any case) skipped, at most TAGS_MAX.
 */
export function addTags(tags = [], text = "", { max = TAGS_MAX, maxLength = TAG_MAX } = {}) {
  const next = [...tags];
  const seen = new Set(next.map((tag) => tag.toLowerCase()));
  for (const part of String(text).split(",")) {
    const tag = part.trim().replace(/\s+/g, " ").slice(0, maxLength);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    if (next.length >= max) break;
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

const shortText = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;

/** "#000" or "#000000"; anything else is not a colour. */
export const SWATCH_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Option names that get colour swatches: Colour, Color, रङ. */
export function isColourOption(name) {
  return /colou?r|रङ/i.test(String(name || ""));
}

function cleanSwatches(swatches = {}) {
  const out = {};
  for (const [option, values] of Object.entries(swatches || {})) {
    const kept = Object.fromEntries(
      Object.entries(values || {}).filter(([label, colour]) => String(label).trim() && SWATCH_COLOUR.test(String(colour || ""))),
    );
    if (Object.keys(kept).length) out[option] = kept;
  }
  return Object.keys(out).length ? out : null;
}

/** translations with the Nepali name and description put in; other languages kept. */
function mergeTranslations(saved, nameNe, descriptionNe) {
  const out = { ...(plainObject(saved) || {}) };
  const ne = { ...(plainObject(out.ne) || {}) };
  const name = shortText(nameNe, NAME_NE_MAX);
  const description = String(descriptionNe ?? "").trim().slice(0, DESCRIPTION_MAX);
  if (name) ne.name = name;
  else delete ne.name;
  if (description) ne.description = description;
  else delete ne.description;
  if (Object.keys(ne).length) out.ne = ne;
  else delete out.ne;
  return Object.keys(out).length ? out : null;
}

/** Shop-window fields as the server takes them. */
function shopWindowFields(online) {
  return {
    brandId: String(online.brandId || "") || null,
    compareAtPrice: toPrice(online.compareAtPrice),
    series: shortText(online.series, SHORT_TEXT_MAX),
    productType: shortText(online.productType, SHORT_TEXT_MAX),
    compatibleWith: readTags(online.compatibleWith).slice(0, COMPATIBLE_MAX),
    specs: cleanSpecifications(online.specifications).specifications,
    tags: readTags(online.tags).slice(0, TAGS_MAX),
    seoTitle: shortText(online.seoTitle, SEO_TITLE_MAX),
    seoDescription: shortText(online.seoDescription, SEO_DESCRIPTION_MAX),
    codAllowed: online.codAllowed !== false,
    isFeatured: online.isFeatured === true,
    optionSwatches: cleanSwatches(online.optionSwatches),
    translations: mergeTranslations(online.translations, online.nameNe, online.descriptionNe),
  };
}

const emptyList = (value) => (Array.isArray(value) && !value.length ? null : value);
const sameValue = (a, b) => JSON.stringify(emptyList(a) ?? null) === JSON.stringify(emptyList(b) ?? null);

/**
 * The online fields for a create or update request. Shop-window fields go
 * only when they differ from `initial` (the item as loaded, or an empty
 * form for a new item), so saving an item nobody touched changes nothing.
 */
export function buildOnlineFields(online = makeEmptyOnline(), initial = makeEmptyOnline()) {
  const { images, imageUrl, videos } = mediaToFields(online.media);
  const description = String(online.description || "").trim().slice(0, DESCRIPTION_MAX);
  const fields = {
    showOnline: online.showOnline === true,
    onlinePrice: toPrice(online.onlinePrice),
    description: description || null,
    images,
    imageUrl,
    videos,
    slug: cleanSlugInput(online.slug, { final: true }) || null,
    onlineStockBuffer: toWholeNumber(online.onlineStockBuffer, 0),
    weightGrams: toWholeNumber(online.weightGrams, null),
  };
  const next = shopWindowFields(online);
  const before = shopWindowFields({ ...makeEmptyOnline(), ...initial });
  for (const [key, value] of Object.entries(next)) {
    if (!sameValue(value, before[key])) fields[key] = emptyList(value);
  }
  return fields;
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

/**
 * [{ option: "Colour", values: ["Black", "Red"] }] for a group's colour
 * options, from its saved variants and the rows being added.
 */
export function colourOptionValues(optionNames = [], rows = [], existing = []) {
  const byOption = new Map();
  const add = (option, value) => {
    const name = cleanText(option);
    const text = cleanText(value);
    if (!name || !text || !isColourOption(name)) return;
    const key = name.toLowerCase();
    if (!byOption.has(key)) byOption.set(key, { option: name, values: [] });
    const entry = byOption.get(key);
    if (!entry.values.some((saved) => saved.toLowerCase() === text.toLowerCase())) entry.values.push(text);
  };
  for (const variant of existing) {
    for (const [option, value] of Object.entries(variant?.variantOptions || {})) add(option, value);
  }
  for (const row of rows) {
    optionNames.forEach((option, index) => add(option, row?.values?.[index]));
  }
  return [...byOption.values()];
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
