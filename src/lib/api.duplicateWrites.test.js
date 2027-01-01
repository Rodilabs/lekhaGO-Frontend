import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, clearApiCache } from "./api";
import { setBusinessId, setToken } from "./storage";

function jsonResponse(body, status = 200) {
  return {
    ok: true,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  };
}

describe("the same save sent twice while the first is on its way", () => {
  beforeEach(() => {
    clearApiCache();
    localStorage.clear();
    setToken("t");
    setBusinessId("b");
  });

  it("creates one service, not two", async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    globalThis.fetch = vi.fn(async () => {
      await gate;
      return jsonResponse({ id: "s1" });
    });

    const body = { partyId: "p1", grandTotal: 500, items: [] };
    const first = api.createService(body);
    const second = api.createService({ ...body });
    release();

    expect(await first).toEqual({ id: "s1" });
    expect(await second).toEqual({ id: "s1" });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("still sends a different bill", async () => {
    globalThis.fetch = vi.fn(async (url, options) =>
      jsonResponse({ id: JSON.parse(options.body).grandTotal }),
    );
    await Promise.all([
      api.createSale({ grandTotal: 100 }),
      api.createSale({ grandTotal: 200 }),
    ]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it("sends the same bill again once the first has answered", async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ ok: true }));
    await api.createPurchase({ grandTotal: 50 });
    await api.createPurchase({ grandTotal: 50 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("saves marked with an Idempotency-Key", () => {
  beforeEach(() => {
    clearApiCache();
    localStorage.clear();
    setToken("t");
    setBusinessId("b");
    vi.useRealTimers();
  });

  it("sends the key as a header", async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ id: "s1" }));
    await api.createService({ partyId: "p1", grandTotal: 1 }, { idempotencyKey: "key-12345678" });
    expect(globalThis.fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe("key-12345678");
  });

  it("sends no key header when none is given", async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse({ id: "s1" }));
    await api.createSale({ grandTotal: 1 });
    expect(globalThis.fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBeUndefined();
  });

  it("waits and asks again while the first save is still going through", async () => {
    vi.useFakeTimers();
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 409,
          headers: { get: () => "application/json" },
          json: async () => ({ code: "REQUEST_IN_PROGRESS", message: "wait" }),
        };
      }
      return jsonResponse({ id: "sale-1" });
    });
    const pending = api.createSale({ grandTotal: 5 }, { idempotencyKey: "key-abcdefgh" });
    await vi.advanceTimersByTimeAsync(1600);
    await expect(pending).resolves.toEqual({ id: "sale-1" });
    expect(calls).toBe(2);
    vi.useRealTimers();
  });

  it("shows the server's message when the key was used for a different bill", async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 409,
      headers: { get: () => "application/json" },
      json: async () => ({
        code: "IDEMPOTENCY_KEY_REUSED",
        message: "This was already saved. Check the list before saving it again.",
        previous: { id: "sale-1" },
      }),
    }));
    const error = await api.createPurchase({ grandTotal: 9 }, { idempotencyKey: "key-zzzzzzzz" }).catch((e) => e);
    expect(error.message).toMatch(/already saved/);
    expect(error.payload.previous.id).toBe("sale-1");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});
