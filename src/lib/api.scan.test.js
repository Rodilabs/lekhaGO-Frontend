import { beforeEach, describe, expect, it, vi } from "vitest";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  };
}

// Each test gets a fresh api module, so the "backend has no scan endpoint"
// memory from one test doesn't leak into the next.
async function loadApi() {
  vi.resetModules();
  const storage = await import("./storage");
  localStorage.clear();
  storage.setToken("t");
  storage.setBusinessId("b");
  const { api } = await import("./api");
  return api;
}

describe("api.scanProduct", () => {
  beforeEach(() => {
    globalThis.fetch = undefined;
  });

  it("uses the backend scan endpoint when it exists", async () => {
    const api = await loadApi();
    globalThis.fetch = vi.fn(async (url) => {
      expect(url).toContain("/api/products/scan?code=8901234567892");
      return jsonResponse({
        matchedBy: "barcode",
        unitType: "secondary",
        product: { id: "p1", name: "Tyre", sku: "TYRE" },
      });
    });
    const result = await api.scanProduct(" 8901234567892\n");
    expect(result).toEqual({
      product: { id: "p1", name: "Tyre", sku: "TYRE" },
      matchedBy: "barcode",
      unitType: "secondary",
    });
  });

  it("returns null when the backend says no product has the code", async () => {
    const api = await loadApi();
    globalThis.fetch = vi.fn(async () =>
      jsonResponse({ message: "No product with this code", errorCode: "PRODUCT_CODE_NOT_FOUND" }, 404),
    );
    expect(await api.scanProduct("NOPE")).toBeNull();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to an exact item-code match when the backend has no scan endpoint", async () => {
    const api = await loadApi();
    const calls = [];
    globalThis.fetch = vi.fn(async (url) => {
      calls.push(url);
      if (url.includes("/api/products/scan")) {
        return jsonResponse({ message: "Product not found" }, 404);
      }
      return jsonResponse({
        items: [
          { id: "a", name: "Brake pad set", sku: "ITEM-0012" },
          { id: "b", name: "Brake pad", sku: "item-001" },
        ],
      });
    });

    const first = await api.scanProduct("ITEM-001");
    expect(first.product.id).toBe("b");
    expect(first.unitType).toBe("primary");

    // The missing endpoint is remembered: the next scan goes straight to search.
    await api.scanProduct("ITEM-001");
    expect(calls.filter((url) => url.includes("/api/products/scan"))).toHaveLength(1);
  });

  it("never adds a product whose code only partly matches", async () => {
    const api = await loadApi();
    globalThis.fetch = vi.fn(async (url) => {
      if (url.includes("/api/products/scan")) return jsonResponse({ message: "Not found" }, 404);
      return jsonResponse({ items: [{ id: "a", name: "Brake pad set", sku: "ITEM-0012" }] });
    });
    expect(await api.scanProduct("ITEM-001")).toBeNull();
  });
});
