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

/**
 * After any save that moves money, every screen that shows where money sits
 * must ask the server again: Day Book, banks, bank statement, dashboard
 * cards and each bill's payment list.
 */
describe("money caches after a save", () => {
  let gets;

  beforeEach(() => {
    clearApiCache();
    localStorage.clear();
    setToken("t");
    setBusinessId("b");
    gets = {};
    globalThis.fetch = vi.fn(async (url, options = {}) => {
      const method = (options.method || "GET").toUpperCase();
      if (method !== "GET") return jsonResponse({ id: "x" });
      const path = String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
      gets[path] = (gets[path] || 0) + 1;
      return jsonResponse({ ok: true });
    });
  });

  async function readAll() {
    await api.dayBookReport({ from: "2026-12-30", to: "2026-12-30" });
    await api.bankStatement("bank-1", { limit: 1 });
    await api.getMoneyPosition();
    await api.billPaymentHistory("purchase", "p-1");
    await api.listBanks();
  }

  const PATHS = [
    "/api/reports/day-book",
    "/api/banks/bank-1/statement",
    "/api/dashboard/money-position",
    "/api/reports/bill-payments/purchase/p-1",
    "/api/banks",
  ];

  const SAVES = {
    "a purchase payment": () => api.updatePurchase("p-1", { amountReceived: 700 }),
    "a sale": () => api.createSale({ grandTotal: 10 }),
    "a service payment": () => api.updateService("s-1", { receivedTotal: 10 }),
    "a party payment": () => api.createPartyTransaction({ amount: 200 }),
    "a bank edit": () => api.updateBank("bank-1", { name: "NIC" }),
    "a staff salary": () => api.addStaffSalaryRecord("m-1", { amount: 250, type: "salary", date: "2026-12-30" }),
  };

  for (const [name, save] of Object.entries(SAVES)) {
    it(`reads every money screen again after ${name}`, async () => {
      await readAll();
      PATHS.forEach((path) => expect(gets[path]).toBe(1));

      // Cached: a second read does not reach the server.
      await readAll();
      PATHS.forEach((path) => expect(gets[path]).toBe(1));

      await save();
      await readAll();
      PATHS.forEach((path) => expect(gets[path], path).toBe(2));
    });
  }

  it("leaves money screens cached after a save that moves no money", async () => {
    await readAll();
    await api.createParty({ name: "New supplier" });
    await readAll();
    expect(gets["/api/banks/bank-1/statement"]).toBe(1);
    expect(gets["/api/dashboard/money-position"]).toBe(1);
  });
});
