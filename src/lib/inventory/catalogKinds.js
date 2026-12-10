// What a shop sells online decides which details the item form suggests:
// a clothes shop gets Colour and Size variants and a Fabric spec, a phone
// shop gets Storage and RAM variants and a Warranty spec. The suggestions are
// only a starting point: every name can be typed freely, so the same form
// works for any kind of shop.
//
// Suggested names are product data (they show on the shop's website), so
// they stay as plain English words the shop can rename.

export const CATALOG_KINDS = Object.freeze([
  {
    id: "general",
    photoShape: "original",
    variantOptions: ["Colour", "Size"],
    specs: ["Material", "Model", "Warranty", "Made in"],
  },
  {
    id: "clothing",
    photoShape: "portrait",
    variantOptions: ["Colour", "Size"],
    specs: ["Fabric", "Fit", "Sleeve", "Pattern", "Occasion", "Wash care", "Made in"],
  },
  {
    id: "footwear",
    photoShape: "square",
    variantOptions: ["Colour", "Size"],
    specs: ["Upper material", "Sole", "Closure", "Occasion", "Made in"],
  },
  {
    id: "phones",
    photoShape: "square",
    variantOptions: ["Colour", "Storage", "RAM"],
    specs: ["Model", "Display", "Processor", "Camera", "Battery", "Condition", "Warranty"],
  },
  {
    id: "electronics",
    photoShape: "square",
    variantOptions: ["Colour", "Model"],
    specs: ["Model", "Power", "Connectivity", "In the box", "Warranty"],
  },
  {
    id: "beauty",
    photoShape: "square",
    variantOptions: ["Shade", "Size"],
    specs: ["Skin type", "Volume", "Key ingredients", "How to use"],
  },
  {
    id: "jewellery",
    photoShape: "square",
    variantOptions: ["Size", "Metal"],
    specs: ["Metal", "Purity", "Weight", "Stone"],
  },
  {
    // Phone covers, chargers, earphones: one cover comes for many phones.
    id: "accessories",
    photoShape: "square",
    variantOptions: ["Phone model", "Colour"],
    specs: ["Compatible with", "Material", "Brand", "Warranty"],
  },
  {
    id: "bags",
    photoShape: "square",
    variantOptions: ["Colour", "Size"],
    specs: ["Material", "Dimensions", "Compartments", "Strap"],
  },
  {
    id: "home",
    photoShape: "original",
    variantOptions: ["Colour", "Size"],
    specs: ["Material", "Dimensions", "Capacity", "Care"],
  },
  {
    id: "grocery",
    photoShape: "square",
    variantOptions: ["Weight", "Flavour"],
    specs: ["Net weight", "Ingredients", "Shelf life", "Storage"],
  },
  {
    id: "books",
    photoShape: "portrait",
    variantOptions: ["Format", "Edition"],
    specs: ["Author", "Publisher", "Language", "Pages"],
  },
]);

export const DEFAULT_CATALOG_KIND = "general";

/** The shop's catalog kind from its settings, "general" when unset or unknown. */
export function readCatalogKind(settings) {
  const id = String(settings?.uiPreferences?.onlineCatalogKind || "").trim();
  return CATALOG_KINDS.some((kind) => kind.id === id) ? id : DEFAULT_CATALOG_KIND;
}

export function getCatalogKind(id) {
  return (
    CATALOG_KINDS.find((kind) => kind.id === id) ||
    CATALOG_KINDS.find((kind) => kind.id === DEFAULT_CATALOG_KIND)
  );
}

const lower = (value) => String(value ?? "").trim().toLowerCase();

/** Suggested names not used yet (any case), in the kind's order. */
export function unusedSuggestions(suggested = [], used = []) {
  const taken = new Set(used.map(lower).filter(Boolean));
  return suggested.filter((name) => !taken.has(lower(name)));
}
