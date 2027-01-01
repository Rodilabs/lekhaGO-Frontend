import {
  clearSession,
  getBusinessId,
  getToken,
  setSessionNotice,
} from "./storage";
import { normalizePopularAnalyticsResponse } from "./inventory/analyticsPopular";
import { normalizeLedgerReportResponse } from "./money/ledger";
import {
  barcodeUnitType,
  cleanBarcode,
  findProductByBarcode,
} from "./inventory/barcode";
import { toQueryKey, toQueryString } from "./queryKey";
import {
  normalizeStaffCollection,
  normalizeStaffMeta,
  normalizeStaffMember,
} from "./business/staff";
import {
  normalizeTaskDetail,
  normalizeTaskListItem,
  normalizeTaskMeta,
  normalizeTaskNotificationSummary,
} from "./tasks";

const DEFAULT_API_BASE = "http://localhost:4000";
const INVALID_TOKEN_REGEX =
  /(invalid|expired|malformed|missing).*(token|jwt|session)|token.*(invalid|expired)|jwt.*(invalid|expired)|session expired|unauthenticated/i;

function normalizeApiBase(value) {
  const apiBase = String(value || "").trim() || DEFAULT_API_BASE;
  return apiBase.replace(/\/+$/, "");
}

export const API_BASE = normalizeApiBase(import.meta.env.VITE_API_BASE_URL);

const INACTIVE_USER_REGEX = /user is inactive/i;
const SESSION_EXPIRED_MESSAGE = "Your session expired. Please log in again.";
const responseCache = new Map();
const inflightRequests = new Map();
// Writes on their way, by method + shop + path + body. The same POST sent
// again before the first answers (a double click, two taps on a slow
// connection) gets the first one's answer instead of saving a second copy.
const inflightWrites = new Map();
const tagIndex = new Map();

const CACHE_TTL = {
  short: 15_000,
  detail: 45_000,
  list: 60_000,
  lookup: 5 * 60_000,
  settings: 5 * 60_000,
  report: 45_000,
};

function uniqueTags(tags = []) {
  return [...new Set(tags.filter(Boolean))];
}

function isApiDebugEnabled() {
  if (import.meta.env.DEV) return true;
  if (typeof window === "undefined") return false;

  try {
    return window.localStorage.getItem("mms_debug_api") === "1";
  } catch {
    return false;
  }
}

function logApiEvent(label, meta = {}) {
  if (!isApiDebugEnabled()) return;

  const details = Object.entries(meta)
    .filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    )
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");

  console.info(`[api] ${label}${details ? ` ${details}` : ""}`);
}

function clonePayload(payload) {
  if (payload === undefined) return payload;
  if (typeof structuredClone === "function") return structuredClone(payload);
  return JSON.parse(JSON.stringify(payload));
}

function readCache(cacheKey, ttlMs) {
  const entry = responseCache.get(cacheKey);
  if (!entry) return null;

  if (Date.now() - entry.timestamp > ttlMs) {
    untrackCacheKey(cacheKey);
    return null;
  }

  return clonePayload(entry.payload);
}

function trackCacheEntry(cacheKey, tags, payload) {
  const normalizedTags = uniqueTags(tags);

  if (responseCache.has(cacheKey)) {
    untrackCacheKey(cacheKey);
  }

  responseCache.set(cacheKey, {
    payload,
    tags: normalizedTags,
    timestamp: Date.now(),
  });

  normalizedTags.forEach((tag) => {
    const existing = tagIndex.get(tag) || new Set();
    existing.add(cacheKey);
    tagIndex.set(tag, existing);
  });
}

function untrackCacheKey(cacheKey) {
  const entry = responseCache.get(cacheKey);
  if (!entry) return;

  entry.tags.forEach((tag) => {
    const keys = tagIndex.get(tag);
    if (!keys) return;
    keys.delete(cacheKey);
    if (keys.size === 0) {
      tagIndex.delete(tag);
    }
  });

  responseCache.delete(cacheKey);
}

export function invalidateApiCache(tags = []) {
  uniqueTags(Array.isArray(tags) ? tags : [tags]).forEach((tag) => {
    const keys = tagIndex.get(tag);
    if (!keys) return;
    [...keys].forEach((cacheKey) => untrackCacheKey(cacheKey));
  });
}

export function clearApiCache() {
  responseCache.clear();
  inflightRequests.clear();
  tagIndex.clear();
}

export function getApiCacheSnapshot() {
  return {
    entries: responseCache.size,
    inflight: inflightRequests.size,
    tags: [...tagIndex.entries()].map(([tag, keys]) => ({
      tag,
      entries: keys.size,
    })),
  };
}

export const SELLER_STORAGE_FAILED = "SELLER_STORAGE_FAILED";
export const SELLER_STORAGE_FAILED_EVENT = "mms:seller-storage-failed";

function notifySellerStorageFailed(message) {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(SELLER_STORAGE_FAILED_EVENT, { detail: { message } }));
  } catch {
    // An old browser without CustomEvent just shows the screen's own message.
  }
}

function handleInactiveUser(message) {
  clearApiCache();
  clearSession();
  setSessionNotice(message);

  if (
    typeof window !== "undefined" &&
    !window.location.pathname.endsWith("/login")
  ) {
    window.location.replace("/login");
  }
}

function isAuthRequestPath(path = "") {
  return String(path).startsWith("/api/auth/");
}

function shouldHandleUnauthorized(path, token) {
  if (isAuthRequestPath(path)) return false;
  if (token) return true;
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/app");
}

function isInvalidTokenMessage(message = "", payload = null) {
  if (INVALID_TOKEN_REGEX.test(String(message || ""))) {
    return true;
  }

  const errorCode = String(
    payload?.code ||
      payload?.errorCode ||
      payload?.error?.code ||
      payload?.error ||
      "",
  )
    .trim()
    .toLowerCase();

  return [
    "invalid_token",
    "token_invalid",
    "token_expired",
    "session_expired",
    "invalid_jwt",
    "jwt_expired",
    "jwt_invalid",
    "unauthenticated",
  ].includes(errorCode);
}

function handleUnauthorizedSession(message) {
  clearApiCache();
  clearSession();
  setSessionNotice(message || SESSION_EXPIRED_MESSAGE);

  if (
    typeof window !== "undefined" &&
    !window.location.pathname.endsWith("/login")
  ) {
    window.location.replace("/login");
  }
}

function buildRequestUrl(path) {
  return `${API_BASE}${path}`;
}

function buildCacheKey(method, path, businessId) {
  return `${method}:${businessId || "default"}:${path}`;
}

function isMissingSalaryEndpoint(err) {
  // The localStorage fallback only exists for builds talking to a backend that
  // predates the salary-records API. Only a genuinely absent route (404/405) or
  // a network failure (no status) counts as "missing"; auth/permission/
  // validation/server errors must propagate so the UI can report them instead
  // of silently pretending a rejected write succeeded.
  if (!err) return true;
  if (!err.status) return true;
  return err.status === 404 || err.status === 405;
}

async function request(path, options = {}, config = {}) {
  const method = (options.method || "GET").toUpperCase();
  const token = getToken();
  const businessId = getBusinessId();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  if (token) headers.Authorization = `Bearer ${token}`;
  if (businessId) headers["x-business-id"] = businessId;
  if (headers["Content-Type"] === "") delete headers["Content-Type"];

  const cacheConfig = {
    enabled: method === "GET",
    ttlMs: 0,
    tags: [],
    mode: "default",
    ...(config.cache || {}),
  };

  const url = buildRequestUrl(path);
  const cacheKey = buildCacheKey(method, path, businessId);
  const startedAt = Date.now();

  if (
    cacheConfig.enabled &&
    cacheConfig.ttlMs > 0 &&
    cacheConfig.mode !== "force"
  ) {
    const cached = readCache(cacheKey, cacheConfig.ttlMs);
    if (cached !== null) {
      logApiEvent("cache-hit", { method, path });
      return cached;
    }
  }

  if (cacheConfig.enabled && inflightRequests.has(cacheKey)) {
    logApiEvent("dedupe", { method, path });
    return inflightRequests.get(cacheKey);
  }

  const writeKey =
    method === "POST" && typeof options.body === "string"
      ? `${cacheKey}:${options.body}`
      : "";
  if (writeKey && inflightWrites.has(writeKey)) {
    logApiEvent("dedupe-write", { method, path });
    return inflightWrites.get(writeKey);
  }

  logApiEvent("request", {
    method,
    path,
    mode: cacheConfig.enabled ? cacheConfig.mode : "network",
  });

  const promise = fetch(url, {
    ...options,
    headers,
  })
    .then(async (res) => {
      const contentType = res.headers.get("content-type") || "";
      const payload = contentType.includes("application/json")
        ? await res.json()
        : null;

      if (!res.ok) {
        const message = payload?.message || "Request failed";
        const error = new Error(message);
        error.status = res.status;
        error.payload = payload;
        error.meta = {
          method,
          path,
          businessId,
        };

        // The shop's own storage bucket refused an upload. The screen still
        // shows the message; this lets the app offer a "Check storage" link.
        if (res.status === 502 && payload?.code === SELLER_STORAGE_FAILED) {
          notifySellerStorageFailed(message);
        }

        if (res.status === 403 && INACTIVE_USER_REGEX.test(message)) {
          error.inactiveUser = true;
          handleInactiveUser(message);
        }

        if (
          res.status === 401 &&
          shouldHandleUnauthorized(path, token) &&
          isInvalidTokenMessage(message, payload)
        ) {
          error.unauthorized = true;
          handleUnauthorizedSession(message);
        }

        throw error;
      }

      if (cacheConfig.enabled && cacheConfig.ttlMs > 0) {
        trackCacheEntry(cacheKey, cacheConfig.tags, clonePayload(payload));
      } else if (config.invalidateTags?.length) {
        invalidateApiCache(config.invalidateTags);
      }

      logApiEvent("response", {
        method,
        path,
        status: res.status,
        durationMs: Date.now() - startedAt,
      });

      return payload;
    })
    .catch((error) => {
      logApiEvent("error", {
        method,
        path,
        status: error?.status || "network",
        durationMs: Date.now() - startedAt,
      });
      throw error;
    })
    .finally(() => {
      inflightRequests.delete(cacheKey);
      if (writeKey) inflightWrites.delete(writeKey);
    });

  if (cacheConfig.enabled) {
    inflightRequests.set(cacheKey, promise);
  }
  if (writeKey) inflightWrites.set(writeKey, promise);

  return promise;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const IN_PROGRESS_RETRIES = 6;
const IN_PROGRESS_WAIT_MS = 1500;

/**
 * POST that creates a bill or a payment. With `idempotencyKey` the server
 * saves it once however often it arrives: a repeat gets the first answer
 * back. While the first is still going through the server answers
 * REQUEST_IN_PROGRESS, so wait and ask again (safe, the key stops a
 * second save).
 */
async function keyedPost(path, data, idempotencyKey, config = {}) {
  const options = {
    method: "POST",
    body: JSON.stringify(data),
    ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
  };
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request(path, options, config);
    } catch (error) {
      const stillRunning =
        idempotencyKey &&
        error?.status === 409 &&
        error?.payload?.code === "REQUEST_IN_PROGRESS";
      if (!stillRunning || attempt >= IN_PROGRESS_RETRIES) throw error;
      await wait(IN_PROGRESS_WAIT_MS);
    }
  }
}

function buildListPath(path, params = {}) {
  const query = toQueryString(params);
  return query ? `${path}?${query}` : path;
}

function listRequest(path, params = {}, config = {}) {
  return request(buildListPath(path, params), {}, config);
}

function pickFirstArray(...values) {
  for (const value of values) {
    if (Array.isArray(value)) return value;
  }
  return [];
}

export function normalizeCollectionResponse(payload, options = {}) {
  const {
    itemKeys = ["items", "rows", "data", "results", "parties"],
    totalFallback,
  } = options;

  if (Array.isArray(payload)) {
    return {
      items: payload,
      total: payload.length,
      limit: payload.length,
      offset: 0,
      totalKnown: false,
    };
  }

  const objectPayload = payload && typeof payload === "object" ? payload : {};
  const items = pickFirstArray(...itemKeys.map((key) => objectPayload?.[key]));
  const totalKnown =
    objectPayload.total != null ||
    objectPayload.count != null ||
    objectPayload.totalCount != null ||
    objectPayload.summary?.totalRows != null;
  const total = Number(
    objectPayload.total ??
      objectPayload.count ??
      objectPayload.totalCount ??
      objectPayload.summary?.totalRows ??
      totalFallback ??
      items.length,
  );
  const limit = Number(
    objectPayload.limit ?? objectPayload.pagination?.limit ?? items.length,
  );
  const offset = Number(
    objectPayload.offset ?? objectPayload.pagination?.offset ?? 0,
  );

  return {
    ...objectPayload,
    items,
    total,
    limit,
    offset,
    totalKnown,
  };
}

export function getCollectionItems(payload, options) {
  return normalizeCollectionResponse(payload, options).items;
}

function collectionRequest(path, params = {}, config = {}, options = {}) {
  return listRequest(path, params, config).then((payload) =>
    normalizeCollectionResponse(payload, options),
  );
}

function detailTags(resource, id) {
  return uniqueTags([resource, `${resource}:${id}`]);
}

function listCache(tags, ttlMs = CACHE_TTL.list, options = {}) {
  if (typeof ttlMs === "object") {
    options = ttlMs;
    ttlMs = CACHE_TTL.list;
  }

  return {
    cache: {
      ttlMs,
      tags,
      ...(options.force ? { mode: "force" } : {}),
    },
  };
}

/** Anything that bills or collects a course fee touches these lists. */
const STUDENT_MONEY_TAGS = [
  "student",
  "students",
  "student-enrollments",
  "student-courses",
  "student-dues",
  "student-roster",
  "services",
  "parties",
  "party-statements",
  "reports",
  "dashboard",
  "banks",
];

/**
 * Every screen that shows where money sits: the Day Book, bank balances and
 * statements, the dashboard's cash and bank cards, each bill's payment list
 * and the balance sheet. One saved payment can move all of them.
 */
export const MONEY_TAGS = [
  "day-book",
  "banks",
  "bank-statement",
  "dashboard",
  "bill-payments",
  "money-position",
  "financial-statements",
];

/**
 * A gold loan given, paid, topped up, renewed, closed or voided: the loan
 * lists, and every screen that shows money (Day Book, banks, dashboard,
 * profit & loss and balance sheet).
 */
const GOLD_LOAN_MONEY_TAGS = [
  "gold-loans",
  "gold-loan-summary",
  "reports",
  ...MONEY_TAGS,
];

// A write tagged with any of these moved money (a bill, a party payment, a
// bank, a salary or a day's opening cash), so the MONEY_TAGS go stale too.
const MONEY_WRITE_TAGS = new Set([
  "sales",
  "purchases",
  "services",
  "party-transactions",
  "banks",
  "salary-records",
  "day-book",
]);

function mutationConfig(...tags) {
  // Callers pass detailTags() arrays inside the list, so flatten all the way down.
  const flat = uniqueTags(tags.flat(Infinity));
  const movesMoney = flat.some((tag) => MONEY_WRITE_TAGS.has(tag));
  return { invalidateTags: movesMoney ? uniqueTags([...flat, ...MONEY_TAGS]) : flat };
}

function unwrapList(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];

  const keys = [
    "data",
    "items",
    "results",
    "rows",
    "list",
    "records",
    "docs",
    "products",
    "sales",
    "purchases",
    "services",
    "parties",
    "staff",
    "transactions",
    "orderAttributes",
    "order_attributes",
  ];

  const findArray = (value, depth) => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== "object") return null;
    if (depth >= 3) return null;
    for (const key of keys) {
      const found = findArray(value[key], depth + 1);
      if (found) return found;
    }
    return null;
  };

  return findArray(payload, 0) || [];
}

// Set once the backend has answered that it has no /api/products/scan yet,
// so later scans go straight to the search fallback.
let productScanEndpointMissing = false;

function toScanResult(product, code, matchedBy = "sku", unitType) {
  if (!product || typeof product !== "object") return null;
  return {
    product,
    matchedBy,
    unitType:
      unitType === "secondary" || unitType === "primary"
        ? unitType
        : barcodeUnitType(product, code),
  };
}

// Finds the one product carrying a scanned code. Uses the backend's exact
// /api/products/scan when it has one; otherwise searches products and keeps
// only an exact item-code match, so a scan never adds the wrong item.
async function scanProductByCode(rawCode) {
  const code = cleanBarcode(rawCode);
  if (!code) return null;

  if (!productScanEndpointMissing) {
    try {
      const payload = await request(
        `/api/products/scan?code=${encodeURIComponent(code)}`,
        { method: "GET" },
        { cache: { enabled: false } },
      );
      const product =
        payload?.product || payload?.data?.product || payload?.item || null;
      return toScanResult(product, code, payload?.matchedBy, payload?.unitType);
    } catch (error) {
      if (error?.unauthorized || error?.inactiveUser) throw error;
      if (!error?.status) throw error;
      if (error.status === 401 || error.status === 403) throw error;
      if (error.payload?.errorCode === "PRODUCT_CODE_NOT_FOUND") return null;
      // Anything else means this backend has no scan endpoint yet.
      productScanEndpointMissing = true;
    }
  }

  const searches = [
    () => collectionRequest("/api/products", { search: code, limit: 25 }, { cache: { enabled: false } }),
    () => collectionRequest("/api/products/lookup", { search: code, limit: 25 }, { cache: { enabled: false } }),
  ];
  for (const search of searches) {
    const response = await search().catch((error) => {
      if (!error?.status || error.status === 401 || error.status === 403) throw error;
      return null;
    });
    const match = findProductByBarcode(response?.items || [], code);
    if (match) return toScanResult(match, code);
  }
  return null;
}

export const api = {
  register: (data) =>
    request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  login: (data) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify(data) }),
  google: (data) =>
    request("/api/auth/google", { method: "POST", body: JSON.stringify(data) }),
  getCurrentUser: () =>
    request(
      "/api/auth/me",
      {},
      listCache(
        ["auth-me", "subscription", "business-profile", "workspaces"],
        CACHE_TTL.short,
      ),
    ),
  listWorkspaces: () =>
    request(
      "/api/auth/businesses",
      {},
      listCache(["workspaces", "auth-me"], CACHE_TTL.short),
    ),
  createWorkspace: (data) =>
    request(
      "/api/auth/businesses",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        "workspaces",
        "auth-me",
        "subscription",
        "business-profile",
        "business-settings",
      ]),
    ),
  updateCurrentUser: (data) =>
    request(
      "/api/auth/me",
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        "auth-me",
        "subscription",
        "business-profile",
        "business-settings",
        "workspaces",
      ]),
    ),
  changePassword: (data) =>
    request("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  requestEmailOtp: (data) =>
    request("/api/auth/request-email-otp", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  verifyEmailOtp: (data) =>
    request("/api/auth/verify-email-otp", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  requestPasswordReset: (data) =>
    request("/api/auth/request-password-reset", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  verifyPasswordResetOtp: (data) =>
    request("/api/auth/verify-password-reset-otp", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  resetPassword: (data) =>
    request("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  changePassword: (data) =>
    request("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getSubscription: () =>
    request(
      "/api/subscription",
      {},
      listCache(["subscription"], CACHE_TTL.short),
    ),
  getSubscriptionPaymentSetup: () =>
    request(
      "/api/subscription/payment-setup",
      {},
      listCache(
        ["subscription", "subscription-payment-setup"],
        CACHE_TTL.short,
      ),
    ),
  updateSubscription: (data) =>
    request(
      "/api/subscription",
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig(["auth-me", "subscription", "subscription-payment-setup"]),
    ),

  cancelSubscription: (data = {}) =>
    request(
      "/api/subscription/cancel",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["auth-me", "subscription", "subscription-payment-setup"]),
    ),

  reactivateSubscription: (data = {}) =>
    request(
      "/api/subscription/reactivate",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["auth-me", "subscription", "subscription-payment-setup"]),
    ),

  getSubscriptionPaymentParams: (data) =>
    request(
      "/api/subscription/payment-params",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["subscription", "subscription-payment-setup"]),
    ),

  verifySubscriptionPayment: (data) =>
    request(
      "/api/subscription/verify-payment",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["auth-me", "subscription", "subscription-payment-setup"]),
    ),

  getStaffMeta: () =>
    request("/api/staff/meta", {}, listCache(["staff"], CACHE_TTL.short)).then(
      normalizeStaffMeta,
    ),

  // GET /api/staff/:membershipId
  getStaffMember: (membershipId) =>
    request(
      `/api/staff/${membershipId}`,
      {},
      listCache(["staff", "member", String(membershipId)], CACHE_TTL.short),
    ).catch((err) => {
      // keep behavior predictable in UI; rethrow so caller's catch can decide what to show
      console.warn("Backend /api/staff/:id endpoint not found.", err);
      throw err;
    }),

  // GET /api/staff/:membershipId/attendance?from=YYYY-MM-DD&to=YYYY-MM-DD
  getStaffAttendance: (membershipId, params = {}, options = {}) =>
    listRequest(
      `/api/staff/${membershipId}/attendance`,
      params,
      listCache(
        ["staff", "attendance", String(membershipId)],
        CACHE_TTL.short,
        options,
      ),
    ).catch((err) => {
      console.warn(
        "Backend /api/staff/:id/attendance endpoint not found.",
        err,
      );
      throw err;
    }),

  listStaff: (options = {}) =>
    request(
      "/api/staff",
      {},
      listCache(["staff"], CACHE_TTL.short, options),
    ).then(normalizeStaffCollection),
  createStaff: (data) =>
    request(
      "/api/staff",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["staff"]),
    ).then((payload) => ({
      ...payload,
      meta: normalizeStaffMeta(payload?.meta),
      member: normalizeStaffMember(payload?.member, payload?.meta),
    })),
  updateStaff: (membershipId, data) =>
    request(
      `/api/staff/${membershipId}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig(["staff"]),
    ).then((payload) => ({
      ...payload,
      meta: normalizeStaffMeta(payload?.meta),
      member: normalizeStaffMember(payload?.member, payload?.meta),
    })),
  deleteStaff: (membershipId) =>
    request(
      `/api/staff/${membershipId}`,
      { method: "DELETE" },
      mutationConfig(["staff"]),
    ),
  punchIn: (coordinates) =>
    request(
      "/api/staff/attendance/punch-in",
      { method: "POST", body: JSON.stringify(coordinates) },
      mutationConfig(["attendance"]),
    ),
  punchOut: (coordinates) =>
    request(
      "/api/staff/attendance/punch-out",
      { method: "POST", body: JSON.stringify(coordinates) },
      mutationConfig(["attendance"]),
    ),
  getTodayAttendance: (options = {}) =>
    request(
      "/api/staff/attendance/today",
      {},
      listCache(["attendance"], CACHE_TTL.short, options),
    ),
  getAttendanceHistory: (params = {}, options = {}) =>
    listRequest(
      "/api/staff/attendance/history",
      params,
      listCache(["attendance"], CACHE_TTL.short, options),
    ),

  getStaffSalaryRecords: (membershipId) =>
    request(
      `/api/staff/${membershipId}/salary-records`,
      {},
      listCache(["staff", "salary-records"], CACHE_TTL.short),
    ).catch((err) => {
      if (!isMissingSalaryEndpoint(err)) throw err;
      console.warn(
        "Backend salary-records endpoint not found. Falling back to local storage.",
        err,
      );
      const key = `mms_mock_salary_${membershipId}`;
      const records = JSON.parse(localStorage.getItem(key) || "[]");
      return { records };
    }),

  addStaffSalaryRecord: (membershipId, data) =>
    request(
      `/api/staff/${membershipId}/salary-records`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["staff", "salary-records"]),
    )
      .then((backendResult) => {
        // Even when backend succeeds, mirror to localStorage for consistency
        const key = `mms_mock_salary_${membershipId}`;
        const existing = JSON.parse(localStorage.getItem(key) || "[]");
        const newRecord = {
          id:
            backendResult?.record?.id ||
            backendResult?.id ||
            Math.random().toString(36).substr(2, 9),
          date: data.date,
          amount: Number(data.amount),
          type: data.type,
          monthYear: data.monthYear,
          note: data.note,
          createdAt: new Date().toISOString(),
        };
        existing.unshift(newRecord);
        localStorage.setItem(key, JSON.stringify(existing));
        return { records: existing, record: newRecord };
      })
      .catch((err) => {
        if (!isMissingSalaryEndpoint(err)) throw err;
        console.warn(
          "Backend salary-records endpoint not found. Falling back to local storage.",
          err,
        );
        invalidateApiCache(["staff", "salary-records"]);
        const key = `mms_mock_salary_${membershipId}`;
        const records = JSON.parse(localStorage.getItem(key) || "[]");
        const newRecord = {
          id: Math.random().toString(36).substr(2, 9),
          date: data.date,
          amount: Number(data.amount),
          type: data.type,
          monthYear: data.monthYear,
          note: data.note,
          createdAt: new Date().toISOString(),
        };
        records.unshift(newRecord);
        localStorage.setItem(key, JSON.stringify(records));
        return { records, record: newRecord };
      }),

  deleteStaffSalaryRecord: (membershipId, recordId) =>
    request(
      `/api/staff/${membershipId}/salary-records/${recordId}`,
      { method: "DELETE" },
      mutationConfig(["staff", "salary-records"]),
    ).catch((err) => {
      if (!isMissingSalaryEndpoint(err)) throw err;
      console.warn(
        "Backend salary-records endpoint not found. Falling back to local storage.",
        err,
      );
      invalidateApiCache(["staff", "salary-records"]);
      const key = `mms_mock_salary_${membershipId}`;
      let recordsInStorage = JSON.parse(localStorage.getItem(key) || "[]");
      recordsInStorage = recordsInStorage.filter((r) => r.id !== recordId);
      localStorage.setItem(key, JSON.stringify(recordsInStorage));
      return { records: recordsInStorage };
    }),

  getTaskMeta: (options = {}) =>
    request(
      "/api/tasks/meta",
      {},
      listCache(["tasks-meta"], CACHE_TTL.lookup, options),
    ).then((payload) => normalizeTaskMeta(payload)),
  listTasks: (params = {}, options = {}) =>
    collectionRequest(
      "/api/tasks",
      params,
      listCache(["tasks", "task-notifications", "dashboard"], options),
      { itemKeys: ["items"] },
    ).then((payload) => ({
      ...payload,
      items: payload.items.map((task) => normalizeTaskListItem(task)),
    })),
  getTask: (id, options = {}) =>
    request(
      `/api/tasks/${id}`,
      {},
      listCache(detailTags("task", id), CACHE_TTL.short, {
        force: options.force !== false,
      }),
    ).then((payload) => normalizeTaskDetail(payload)),
  createTask: (data) =>
    request(
      "/api/tasks",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["tasks", "task-notifications", "dashboard"]),
    ).then((payload) => normalizeTaskDetail(payload)),
  updateTask: (id, data) =>
    request(
      `/api/tasks/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("task", id),
        "tasks",
        "task-notifications",
        "dashboard",
      ]),
    ).then((payload) => normalizeTaskDetail(payload)),
  createTaskComment: (id, data) =>
    request(
      `/api/tasks/${id}/comments`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("task", id),
        "tasks",
        "task-notifications",
        "dashboard",
      ]),
    ),
  getTaskNotificationSummary: (options = {}) =>
    request(
      "/api/tasks/notifications/summary",
      {},
      listCache(
        ["task-notifications", "tasks", "dashboard"],
        CACHE_TTL.short,
        options,
      ),
    ).then((payload) => normalizeTaskNotificationSummary(payload)),
  markTaskNotificationsRead: () =>
    request(
      "/api/tasks/notifications/read",
      { method: "POST" },
      mutationConfig(["task-notifications", "tasks", "dashboard"]),
    ),

  listProducts: (params = {}) =>
    collectionRequest(
      "/api/products",
      { limit: 50, ...params },
      listCache(["products", "reports", "dashboard"]),
    ),
  getProductStats: () =>
    request(
      "/api/products/stats",
      { method: "GET" },
      listCache(["product-stats", "products", "reports", "dashboard"], CACHE_TTL.short, {
        force: true,
      }),
    ),
  /**
   * The product a scanned barcode belongs to, as
   * `{ product, matchedBy, unitType }`, or null when no product has it.
   */
  scanProduct: (code) => scanProductByCode(code),
  // Server-made item code. `format` is "item" (short code) or "ean13".
  // Needs the barcodes=manage permission; otherwise the server answers 403.
  nextProductCode: (format = "item") =>
    request(
      "/api/products/codes/next",
      { method: "POST", body: JSON.stringify({ format }) },
      { cache: { enabled: false } },
    ),
  lookupProducts: (params = {}) =>
    collectionRequest(
      "/api/products/lookup",
      params,
      listCache(["products"], CACHE_TTL.lookup),
    ),
  createProduct: (data) =>
    request(
      "/api/products",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["products", "reports", "dashboard"]),
    ),
  getProduct: (id) =>
    request(
      `/api/products/${id}`,
      { method: "GET" },
      listCache(["products", ...detailTags("product", id)], CACHE_TTL.short),
    ),
  updateProduct: (id, data) =>
    request(
      `/api/products/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("product", id),
        "products",
        "reports",
        "dashboard",
      ]),
    ),
  deleteProduct: (id) =>
    request(
      `/api/products/${id}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("product", id),
        "products",
        "reports",
        "dashboard",
      ]),
    ),
  restockProduct: (id, data) => {
    const body = JSON.stringify(data);
    const config = mutationConfig([
      detailTags("product", id),
      "products",
      "reports",
      "dashboard",
    ]);

    return request(
      `/api/products/${id}/restock`,
      { method: "POST", body },
      config,
    ).catch((error) => {
      if (error?.status !== 404) throw error;
      return request(
        `/api/inventory/${id}/restock`,
        { method: "POST", body },
        config,
      );
    });
  },
  exchangeProductBatch: (productId, batchId, data) =>
    request(
      `/api/products/${productId}/batches/${batchId}/exchange`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("product", productId),
        "products",
        "reports",
        "dashboard",
      ]),
    ),
  destroyProductBatch: (productId, batchId, data = {}) =>
    request(
      `/api/products/${productId}/batches/${batchId}/destroy`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("product", productId),
        "products",
        "reports",
        "dashboard",
      ]),
    ),
  updateProductBatch: (productId, batchId, data) =>
    request(
      `/api/products/${productId}/batches/${batchId}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("product", productId),
        "products",
        "reports",
        "dashboard",
      ]),
    ),
  listCategories: (params = {}) =>
    collectionRequest(
      "/api/categories",
      params,
      listCache(["categories"], CACHE_TTL.settings),
    ),
  createCategory: (data) =>
    request(
      "/api/categories",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["categories", "products"]),
    ),
  getCategory: (id) =>
    request(
      `/api/categories/${id}`,
      {},
      listCache(detailTags("category", id), CACHE_TTL.settings),
    ),
  updateCategory: (id, data) =>
    request(
      `/api/categories/${id}`,
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig([detailTags("category", id), "categories", "products"]),
    ),
  patchCategory: (id, data) =>
    request(
      `/api/categories/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("category", id), "categories", "products"]),
    ),
  deleteCategory: (id) =>
    request(
      `/api/categories/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("category", id), "categories", "products"]),
    ),

  listUnits: (params = {}) =>
    collectionRequest(
      "/api/units",
      params,
      listCache(["units"], CACHE_TTL.settings),
    ),
  createUnit: (data) =>
    request(
      "/api/units",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["units", "products"]),
    ),
  getUnit: (id) =>
    request(
      `/api/units/${id}`,
      {},
      listCache(detailTags("unit", id), CACHE_TTL.settings),
    ),
  updateUnit: (id, data) =>
    request(
      `/api/units/${id}`,
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig([detailTags("unit", id), "units", "products"]),
    ),
  patchUnit: (id, data) =>
    request(
      `/api/units/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("unit", id), "units", "products"]),
    ),
  deleteUnit: (id) =>
    request(
      `/api/units/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("unit", id), "units", "products"]),
    ),

  createPurchase: (data, { idempotencyKey } = {}) =>
    keyedPost(
      "/api/purchases",
      data,
      idempotencyKey,
      mutationConfig([
        "purchases",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  listPurchases: (params = {}, options = {}) =>
    collectionRequest(
      "/api/purchases",
      params,
      listCache(["purchases", "reports", "dashboard"], options),
    ),
  getPurchaseStats: () =>
    request(
      "/api/purchases/stats",
      { method: "GET" },
      listCache(["purchases", "reports", "dashboard"], CACHE_TTL.short),
    ),
  getPurchase: (id) =>
    request(
      `/api/purchases/${id}`,
      {},
      listCache(detailTags("purchase", id), CACHE_TTL.detail),
    ),
  updatePurchase: (id, data) =>
    request(
      `/api/purchases/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("purchase", id),
        "purchases",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  cancelPurchase: (id, data = {}) =>
    request(
      `/api/purchases/${id}/cancel`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("purchase", id),
        "purchases",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  recordPurchaseReprint: (id) =>
    request(
      `/api/purchases/${id}/reprint`,
      { method: "POST" },
      mutationConfig([detailTags("purchase", id), "purchases"]),
    ),
  deletePurchase: (id) =>
    request(
      `/api/purchases/${id}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("purchase", id),
        "purchases",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),

  createSale: (data, { idempotencyKey } = {}) =>
    keyedPost(
      "/api/sales",
      data,
      idempotencyKey,
      mutationConfig([
        "sales",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  listSales: (params = {}, options = {}) =>
    collectionRequest(
      "/api/sales",
      params,
      listCache(["sales", "reports", "dashboard"], options),
    ),
  getSaleStats: () =>
    request(
      "/api/sales/stats",
      { method: "GET" },
      listCache(["sales", "reports", "dashboard"], CACHE_TTL.short),
    ),
  getSale: (id) =>
    request(
      `/api/sales/${id}`,
      {},
      listCache(detailTags("sale", id), CACHE_TTL.detail),
    ),
  updateSale: (id, data) =>
    request(
      `/api/sales/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("sale", id),
        "sales",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  cancelSale: (id, data = {}) =>
    request(
      `/api/sales/${id}/cancel`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("sale", id),
        "sales",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  recordSaleReprint: (id) =>
    request(
      `/api/sales/${id}/reprint`,
      { method: "POST" },
      mutationConfig([detailTags("sale", id), "sales"]),
    ),
  syncSaleCbms: (id) =>
    request(
      `/api/sales/${id}/cbms-sync`,
      { method: "POST" },
      mutationConfig([detailTags("sale", id), "sales", "reports"]),
    ),
  deleteSale: (id) =>
    request(
      `/api/sales/${id}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("sale", id),
        "sales",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),

  createService: (data, { idempotencyKey } = {}) => {
    if (!String(data?.partyId || "").trim()) {
      return Promise.reject(new Error("Select a customer or party before creating a service."));
    }
    return keyedPost(
      "/api/services",
      data,
      idempotencyKey,
      mutationConfig([
        "services",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    );
  },
  getService: (id) =>
    request(
      `/api/services/${id}`,
      {},
      listCache(detailTags("service", id), CACHE_TTL.detail),
    ),
  updateService: (id, data) =>
    request(
      `/api/services/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("service", id),
        "services",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  cancelService: (id, data = {}) =>
    request(
      `/api/services/${id}/cancel`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("service", id),
        "services",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  recordServiceReprint: (id) =>
    request(
      `/api/services/${id}/reprint`,
      { method: "POST" },
      mutationConfig([detailTags("service", id), "services"]),
    ),
  deleteService: (id) =>
    request(
      `/api/services/${id}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("service", id),
        "services",
        "products",
        "reports",
        "dashboard",
        "parties",
        "party-statements",
        "banks",
      ]),
    ),
  listServices: (params = {}, options = {}) =>
    collectionRequest(
      "/api/services",
      params,
      listCache(["services", "reports", "dashboard"], options),
    ),
  getServiceStats: () =>
    request(
      "/api/services/stats",
      { method: "GET" },
      listCache(["services", "reports", "dashboard"], CACHE_TTL.short),
    ),

  lowStock: (params = {}) =>
    collectionRequest(
      "/api/reports/low-stock",
      params,
      listCache(["reports", "dashboard"], CACHE_TTL.report),
    ),
  inventorySummary: (params = {}) =>
    collectionRequest(
      "/api/reports/inventory-summary",
      params,
      listCache(["reports", "dashboard"], CACHE_TTL.report),
    ),
  ledgerReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/ledger",
      params,
      listCache(["reports", "party-statements"], CACHE_TTL.short, options),
    ).then((payload) => normalizeLedgerReportResponse(payload)),
  partyReport: (params = {}) =>
    collectionRequest(
      "/api/reports/party-report",
      params,
      listCache(["reports", "parties"], CACHE_TTL.report),
    ),
  partyStatement: (params = {}) =>
    collectionRequest(
      "/api/reports/party-statement",
      params,
      listCache(["party-statements", "parties"], CACHE_TTL.short),
    ),
  partyDetailReport: (partyId, params = {}) =>
    request(
      buildListPath(`/api/reports/party-detail/${partyId}`, params),
      {},
      listCache(["party-statements", "parties", "reports"], CACHE_TTL.report),
    ),
  salesReport: (params = {}) =>
    collectionRequest(
      "/api/reports/sales-report",
      params,
      listCache(["reports", "sales"], CACHE_TTL.report),
    ),
  serviceReport: (params = {}) =>
    collectionRequest(
      "/api/reports/service-report",
      params,
      listCache(["reports", "services"], CACHE_TTL.report),
    ),
  purchaseReport: (params = {}) =>
    collectionRequest(
      "/api/reports/purchase-report",
      params,
      listCache(["reports", "purchases"], CACHE_TTL.report),
    ),
  dayBookReport: (params = {}, options = {}) =>
    request(
      buildListPath("/api/reports/day-book", params),
      {},
      listCache(["reports", "day-book", "banks"], CACHE_TTL.short, options),
    ),
  // Per-day opening cash choices on the Day Book. Saving or removing one moves
  // cash in hand, so every screen that shows it refetches.
  dayBookCashAdjustments: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/day-book/cash-adjustments",
      params,
      listCache(["reports", "day-book", "day-book-cash-adjustments"], CACHE_TTL.short, options),
    ),
  previewDayBookCashAdjustment: (params = {}) =>
    listRequest("/api/reports/day-book/cash-adjustments/preview", params),
  createDayBookCashAdjustment: (data) =>
    request(
      "/api/reports/day-book/cash-adjustments",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["reports", "day-book", "day-book-cash-adjustments", "financial-statements", "dashboard"]),
    ),
  deleteDayBookCashAdjustment: (id) =>
    request(
      `/api/reports/day-book/cash-adjustments/${encodeURIComponent(id)}`,
      { method: "DELETE" },
      mutationConfig(["reports", "day-book", "day-book-cash-adjustments", "financial-statements", "dashboard"]),
    ),
  stockLedgerReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/stock-ledger",
      params,
      listCache(["reports", "stock-ledger"], CACHE_TTL.short, options),
    ),

  // Accounts reports. All read-only GETs; any bill, payment or stock change
  // already drops the "reports" tag, so these refetch after edits.
  financialStatements: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/financial-statements",
      params,
      listCache(["reports", "financial-statements"], CACHE_TTL.short, options),
    ),
  tradingAccountReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/trading-account",
      params,
      listCache(["reports", "financial-statements"], CACHE_TTL.short, options),
    ),
  profitLossAccountReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/profit-loss-account",
      params,
      listCache(["reports", "financial-statements"], CACHE_TTL.short, options),
    ),
  balanceSheetReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/balance-sheet",
      params,
      listCache(["reports", "financial-statements"], CACHE_TTL.short, options),
    ),
  stockValuationReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/stock-valuation",
      params,
      listCache(["reports", "stock-valuation", "products"], CACHE_TTL.short, options),
    ),
  itemPartyReport: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/item-party",
      params,
      listCache(["reports", "item-party"], CACHE_TTL.short, options),
    ),
  itemPartyLines: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/item-party/lines",
      params,
      listCache(["reports", "item-party"], CACHE_TTL.short, options),
    ),
  billPaymentHistory: (type, id, options = {}) =>
    request(
      `/api/reports/bill-payments/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
      {},
      listCache(["reports", "bill-payments", `bill-payments:${type}:${id}`], CACHE_TTL.short, options),
    ),
  billPaymentRegister: (params = {}, options = {}) =>
    listRequest(
      "/api/reports/bill-payments",
      params,
      listCache(["reports", "bill-payments"], CACHE_TTL.short, options),
    ),

  listParties: (params = {}, options = {}) =>
    collectionRequest(
      "/api/parties",
      { limit: 500, ...params },
      listCache(["parties"], CACHE_TTL.lookup, options),
    ),
  lookupParties: (params = {}) =>
    collectionRequest(
      "/api/parties/lookup",
      params,
      listCache(["parties"], CACHE_TTL.lookup),
    ),
  createParty: (data) =>
    request(
      "/api/parties",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["parties", "party-statements", "reports"]),
    ),
  getParty: (id) =>
    request(
      `/api/parties/${id}`,
      {},
      listCache(detailTags("party", id), CACHE_TTL.detail),
    ),
  updateParty: (id, data) =>
    request(
      `/api/parties/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("party", id),
        "parties",
        "party-statements",
        "reports",
      ]),
    ),
  deleteParty: (id) =>
    request(
      `/api/parties/${id}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("party", id),
        "parties",
        "party-statements",
        "reports",
      ]),
    ),

  listPartyTransactions: (params = {}) =>
    collectionRequest(
      "/api/party-transactions",
      params,
      listCache(["party-transactions", "party-statements"], CACHE_TTL.short),
    ),
  createPartyTransaction: (data, { idempotencyKey } = {}) =>
    keyedPost(
      "/api/party-transactions",
      data,
      idempotencyKey,
      mutationConfig([
        "party-transactions",
        "parties",
        "party-statements",
        "purchases",
        "sales",
        "services",
        "reports",
        "analytics",
        "banks",
      ]),
    ),
  updatePartyTransaction: (id, data) =>
    request(
      `/api/party-transactions/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        "party-transactions",
        "parties",
        "party-statements",
        "purchases",
        "sales",
        "services",
        "reports",
        "analytics",
        "banks",
      ]),
    ),
  deletePartyTransaction: (id) =>
    request(
      `/api/party-transactions/${id}`,
      { method: "DELETE" },
      mutationConfig([
        "party-transactions",
        "parties",
        "party-statements",
        "purchases",
        "sales",
        "services",
        "reports",
        "analytics",
        "banks",
      ]),
    ),

  listBanks: (params = {}) =>
    collectionRequest(
      "/api/banks",
      params,
      listCache(["banks"], CACHE_TTL.short),
    ),
  createBank: (data) =>
    request(
      "/api/banks",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["banks"]),
    ),
  getBank: (id) =>
    request(
      `/api/banks/${id}`,
      {},
      listCache(detailTags("bank", id), CACHE_TTL.detail),
    ),
  updateBank: (id, data) =>
    request(
      `/api/banks/${id}`,
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig([detailTags("bank", id), "banks"]),
    ),
  patchBank: (id, data) =>
    request(
      `/api/banks/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("bank", id), "banks"]),
    ),
  deleteBank: (id) =>
    request(
      `/api/banks/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("bank", id), "banks"]),
    ),
  /**
   * Every amount in and out of one bank with the balance after each, newest
   * first. params: from, to (YYYY-MM-DD, both optional), direction (in|out),
   * limit, offset.
   */
  bankStatement: (id, params = {}, options = {}) =>
    listRequest(
      `/api/banks/${encodeURIComponent(id)}/statement`,
      params,
      listCache(["banks", "bank-statement", `bank-statement:${id}`], CACHE_TTL.short, options),
    ),

  listOrderAttributes: (params = {}) =>
    collectionRequest(
      "/api/order-attributes",
      params,
      listCache(["order-attributes"], CACHE_TTL.settings),
    ),
  createOrderAttribute: (data) =>
    request(
      "/api/order-attributes",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["order-attributes"]),
    ),
  getOrderAttribute: (id) =>
    request(
      `/api/order-attributes/${id}`,
      {},
      listCache(detailTags("order-attribute", id), CACHE_TTL.settings),
    ),
  updateOrderAttribute: (id, data) =>
    request(
      `/api/order-attributes/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("order-attribute", id), "order-attributes"]),
    ),
  deleteOrderAttribute: (id) =>
    request(
      `/api/order-attributes/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("order-attribute", id), "order-attributes"]),
    ),

  getBusinessSettings: () =>
    request(
      "/api/business-settings",
      {},
      listCache(["business-settings"], CACHE_TTL.settings),
    ),
  updateBusinessSettings: (data) =>
    request(
      "/api/business-settings",
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig(["business-settings", "business-profile"]),
    ),

  getBusinessTypes: () =>
    request(
      "/api/meta/business-types",
      {},
      listCache(["business-types"], CACHE_TTL.settings),
    ),
  getBusinessProfile: () =>
    request(
      "/api/meta/business-profile",
      {},
      listCache(["business-profile"], CACHE_TTL.settings),
    ),
  getNextSequences: () =>
    request(
      "/api/meta/next-sequences",
      {},
      listCache(["meta", "sequences"], CACHE_TTL.short),
    ),
  getDashboardSummary: (params = {}) =>
    listRequest(
      "/api/dashboard/summary",
      params,
      listCache(["dashboard"], CACHE_TTL.short),
    ),
  /** Cash in hand and each bank balance at the end of a day, read from the Day Book. */
  getMoneyPosition: (params = {}, options = {}) =>
    listRequest(
      "/api/dashboard/money-position",
      params,
      listCache(["dashboard", "money-position", "day-book"], CACHE_TTL.short, options),
    ),
  getAnalyticsSummary: (params = {}) =>
    listRequest(
      "/api/analytics/summary",
      params,
      listCache(["analytics"], CACHE_TTL.short),
    ),
  getAnalyticsProfitLoss: (params = {}) =>
    listRequest(
      "/api/analytics/profit-loss",
      params,
      listCache(["analytics"], CACHE_TTL.short),
    ),
  getAnalyticsExpenses: (params = {}) =>
    listRequest(
      "/api/analytics/expenses",
      params,
      listCache(["analytics"], CACHE_TTL.short),
    ),
  listBudgets: (params = {}) =>
    collectionRequest(
      "/api/budgets",
      params,
      listCache(["budgets"], CACHE_TTL.short),
    ),
  getBudget: (id) =>
    request(
      `/api/budgets/${id}`,
      {},
      listCache(detailTags("budget", id), CACHE_TTL.short),
    ),
  createBudget: (data) =>
    request(
      "/api/budgets",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["budgets", "dashboard", "analytics"]),
    ),
  updateBudget: (id, data) =>
    request(
      `/api/budgets/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("budget", id), "budgets", "dashboard", "analytics"]),
    ),
  deleteBudget: (id) =>
    request(
      `/api/budgets/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("budget", id), "budgets", "dashboard", "analytics"]),
    ),
  getPopularItemsAnalytics: (params = {}) =>
    listRequest(
      "/api/analytics/popular-items",
      { limit: 10, ...params },
      listCache(["analytics"], CACHE_TTL.short),
    ).then(normalizePopularAnalyticsResponse),
  getPopularCategoriesAnalytics: (params = {}) =>
    listRequest(
      "/api/analytics/popular-categories",
      { limit: 10, ...params },
      listCache(["analytics"], CACHE_TTL.short),
    ).then(normalizePopularAnalyticsResponse),

  uploadAttachment: (file) => {
    const formData = new FormData();
    formData.append("file", file);

    return request("/api/uploads/attachment", {
      method: "POST",
      body: formData,
      headers: {
        "Content-Type": "",
      },
    });
  },
  // A product photo or short video. Videos are made smaller on the server;
  // start / end (seconds) keep part of a video and mute takes the sound out.
  // The text fields go before the file so the server reads them first.
  uploadMedia: (file, { start, end, mute } = {}) => {
    const formData = new FormData();
    if (Number.isFinite(start)) formData.append("start", String(start));
    if (Number.isFinite(end)) formData.append("end", String(end));
    if (mute) formData.append("mute", "true");
    formData.append("file", file);

    return request("/api/uploads/media", {
      method: "POST",
      body: formData,
      headers: {
        "Content-Type": "",
      },
    });
  },
  // ── Online store add-on (/api/online-store): website, payments, brands, orders ──
  getOnlineOrderSummary: () => request("/api/online-store/orders/summary"),
  getOnlineOrders: ({ status = "", q = "", review = false, from = "", to = "", page = 1, limit = 25 } = {}) => {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (q) query.set("q", q);
    if (review) query.set("payment", "review");
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    query.set("page", String(page));
    query.set("limit", String(limit));
    return request(`/api/online-store/orders?${query.toString()}`);
  },
  getOnlineOrder: (orderNumber) => request(`/api/online-store/orders/${orderNumber}`),
  // body: { status, note?, items?: [{ itemId, serialIds }], bankId? }
  changeOnlineOrderStatus: (orderNumber, body) =>
    request(
      `/api/online-store/orders/${orderNumber}/status`,
      { method: "POST", body: JSON.stringify(body) },
      mutationConfig(["sales", "products", "parties"]),
    ),
  updateOnlineOrderNote: (orderNumber, staffNote) =>
    request(`/api/online-store/orders/${orderNumber}`, {
      method: "PATCH",
      body: JSON.stringify({ staffNote }),
    }),
  // action: "approve" | "reject" (reject needs a note the shopper sees)
  reviewOnlineOrderPayment: (orderNumber, action, note = "") =>
    request(
      `/api/online-store/orders/${orderNumber}/payment`,
      { method: "POST", body: JSON.stringify({ action, ...(note ? { note } : {}) }) },
      mutationConfig(["sales", "parties"]),
    ),
  getStorefront: () => request("/api/online-store/storefront"),
  saveStorefront: (body) =>
    request("/api/online-store/storefront", { method: "PUT", body: JSON.stringify(body) }),
  uploadStoreQrImage: (file) => {
    const formData = new FormData();
    formData.append("image", file);
    return request("/api/online-store/storefront/qr-image", {
      method: "POST",
      body: formData,
      headers: { "Content-Type": "" },
    });
  },
  // What the website shows besides products: announcements, highlights,
  // home banners and services. A list sent in the body replaces that list.
  getStorefrontContent: () => request("/api/online-store/storefront/content"),
  saveStorefrontContent: (body) =>
    request("/api/online-store/storefront/content", { method: "PUT", body: JSON.stringify(body) }),
  getStorefrontContentSuggestions: () => request("/api/online-store/storefront/content/suggestions"),
  getStorePaymentAccounts: () => request("/api/online-store/payment-accounts"),
  saveStorePaymentAccount: (provider, body) =>
    request(`/api/online-store/payment-accounts/${provider}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteStorePaymentAccount: (provider) =>
    request(`/api/online-store/payment-accounts/${provider}`, { method: "DELETE" }),
  // The shop's own Cloudflare R2 bucket ("Own storage"). Owner only.
  // Every answer has { storage }; the secret key never comes back.
  getStoreStorage: () => request("/api/online-store/storage"),
  saveStoreStorage: (body) =>
    request("/api/online-store/storage", { method: "PUT", body: JSON.stringify(body) }),
  checkStoreStorage: () =>
    request("/api/online-store/storage/check", { method: "POST", body: JSON.stringify({}) }),
  countStoreStorageUsage: () =>
    request("/api/online-store/storage/usage", { method: "POST", body: JSON.stringify({}) }),
  disconnectStoreStorage: () => request("/api/online-store/storage", { method: "DELETE" }),
  // The same for a platform admin; the business comes from the URL.
  getClientStorage: (clientId) => request(`/api/super-admin/clients/${encodeURIComponent(clientId)}/storage`),
  saveClientStorage: (clientId, body) =>
    request(`/api/super-admin/clients/${encodeURIComponent(clientId)}/storage`, { method: "PUT", body: JSON.stringify(body) }),
  checkClientStorage: (clientId) =>
    request(`/api/super-admin/clients/${encodeURIComponent(clientId)}/storage/check`, { method: "POST", body: JSON.stringify({}) }),
  countClientStorageUsage: (clientId) =>
    request(`/api/super-admin/clients/${encodeURIComponent(clientId)}/storage/usage`, { method: "POST", body: JSON.stringify({}) }),
  disconnectClientStorage: (clientId) =>
    request(`/api/super-admin/clients/${encodeURIComponent(clientId)}/storage`, { method: "DELETE" }),
  getBrands: () => request("/api/online-store/brands"),
  createBrand: (body) => request("/api/online-store/brands", { method: "POST", body: JSON.stringify(body) }),
  updateBrand: (id, body) =>
    request(`/api/online-store/brands/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteBrand: (id) => request(`/api/online-store/brands/${id}`, { method: "DELETE" }),
  brandsFromCompanyNames: () =>
    request("/api/online-store/brands/from-company-names", { method: "POST", body: JSON.stringify({}) }),
  getStoreCategories: () => request("/api/online-store/categories"),
  updateStoreCategory: (id, body) =>
    request(`/api/online-store/categories/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  // Serial numbers in stock for one product (phones and other tracked items).
  getProductSerials: (productId, { status = "in_stock", search = "", limit = 200 } = {}) => {
    const query = new URLSearchParams({ productId, status, limit: String(limit) });
    if (search) query.set("search", search);
    return request(`/api/serials?${query.toString()}`);
  },

  uploadAttachments: (files) => {
    const formData = new FormData();
    Array.from(files || []).forEach((file) => {
      formData.append("files", file);
    });

    return request("/api/uploads/attachments", {
      method: "POST",
      body: formData,
      headers: {
        "Content-Type": "",
      },
    });
  },

  getTables: (params = {}, options = {}) =>
    listRequest(
      "/api/tables",
      params,
      listCache(["tables"], CACHE_TTL.short, options),
    ),
  getTable: (id) =>
    request(
      `/api/tables/${id}`,
      {},
      listCache(detailTags("table", id), CACHE_TTL.short),
    ),
  createTable: (data) =>
    request(
      "/api/tables",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["tables"]),
    ),
  updateTable: (id, data) =>
    request(
      `/api/tables/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("table", id), "tables"]),
    ),
  deleteTable: (id) =>
    request(
      `/api/tables/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("table", id), "tables"]),
    ),

  // Reports whether the backend is accepting event streams. Checked once per
  // session so we never open an EventSource the server will just reject.
  getEventsStatus: () => request("/api/events/status"),

  // Phone as a scanner for a PC (see lib/remoteScanner/relay.js). Never cached.
  sendRemoteScanMessage: (message) =>
    request(
      "/api/remote-scan/messages",
      { method: "POST", body: JSON.stringify(message) },
      { cache: { enabled: false } },
    ),
  getRemoteScanMessages: ({ sessionId, after = 0 }) =>
    request(
      `/api/remote-scan/messages?${new URLSearchParams({ sessionId, after: String(after) })}`,
      { cache: "no-store" },
      { cache: { enabled: false } },
    ),

  // --- Restaurant add-on (only call when hasRestaurantAddon) ---
  getProductRecipe: (productId) =>
    request(
      `/api/products/${productId}/recipe`,
      {},
      listCache(detailTags("product-recipe", productId), CACHE_TTL.short),
    ),
  putProductRecipe: (productId, data) =>
    request(
      `/api/products/${productId}/recipe`,
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("product-recipe", productId),
        detailTags("product", productId),
        "products",
      ]),
    ),

  getRestaurantFloor: (params = {}, options = {}) =>
    listRequest(
      "/api/restaurant/floor",
      params,
      listCache(["restaurant-floor", "restaurant-orders"], CACHE_TTL.short, options),
    ),
  getRestaurantOrders: (params = {}, options = {}) =>
    listRequest(
      "/api/restaurant/orders",
      params,
      listCache(["restaurant-orders"], CACHE_TTL.short, options),
    ),
  getRestaurantOrder: (id, options = {}) =>
    request(
      `/api/restaurant/orders/${id}`,
      {},
      listCache(detailTags("restaurant-order", id), CACHE_TTL.short, options),
    ),
  createRestaurantOrder: (data) =>
    request(
      "/api/restaurant/orders",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["restaurant-floor", "restaurant-orders", "tables"]),
    ),
  updateRestaurantOrder: (id, data) =>
    request(
      `/api/restaurant/orders/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
      ]),
    ),
  addRestaurantOrderItems: (id, data) =>
    request(
      `/api/restaurant/orders/${id}/items`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "restaurant-kitchen",
      ]),
    ),
  updateRestaurantOrderItem: (orderId, itemId, data) =>
    request(
      `/api/restaurant/orders/${orderId}/items/${itemId}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", orderId),
        "restaurant-floor",
        "restaurant-orders",
      ]),
    ),
  deleteRestaurantOrderItem: (orderId, itemId) =>
    request(
      `/api/restaurant/orders/${orderId}/items/${itemId}`,
      { method: "DELETE" },
      mutationConfig([
        detailTags("restaurant-order", orderId),
        "restaurant-floor",
        "restaurant-orders",
      ]),
    ),
  voidRestaurantOrderItem: (orderId, itemId, data) =>
    request(
      `/api/restaurant/orders/${orderId}/items/${itemId}/void`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", orderId),
        "restaurant-floor",
        "restaurant-orders",
        "restaurant-kitchen",
        "products",
      ]),
    ),
  updateRestaurantOrderItemStatus: (orderId, itemId, data) =>
    request(
      `/api/restaurant/orders/${orderId}/items/${itemId}/status`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", orderId),
        "restaurant-kitchen",
        "restaurant-floor",
        "restaurant-orders",
      ]),
    ),
  sendRestaurantKot: (id) =>
    request(
      `/api/restaurant/orders/${id}/kot`,
      { method: "POST", body: JSON.stringify({}) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "restaurant-kitchen",
      ]),
    ),
  getRestaurantKots: (id) =>
    request(
      `/api/restaurant/orders/${id}/kots`,
      {},
      listCache(detailTags("restaurant-kots", id), CACHE_TTL.short),
    ),
  updateRestaurantKotStatus: (orderId, kotNo, data) =>
    request(
      `/api/restaurant/orders/${orderId}/kots/${kotNo}/status`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", orderId),
        "restaurant-kitchen",
        "restaurant-floor",
        "restaurant-orders",
      ]),
    ),
  moveRestaurantOrder: (id, data) =>
    request(
      `/api/restaurant/orders/${id}/move`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "tables",
      ]),
    ),
  mergeRestaurantOrders: (id, data) =>
    request(
      `/api/restaurant/orders/${id}/merge`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "tables",
      ]),
    ),
  cancelRestaurantOrder: (id, data) =>
    request(
      `/api/restaurant/orders/${id}/cancel`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "restaurant-kitchen",
        "tables",
      ]),
    ),
  previewRestaurantBill: (id, data = {}) =>
    request(
      `/api/restaurant/orders/${id}/bill-preview`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  settleRestaurantOrder: (id, data = {}) =>
    request(
      `/api/restaurant/orders/${id}/settle`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("restaurant-order", id),
        "restaurant-floor",
        "restaurant-orders",
        "restaurant-kitchen",
        "sales",
        "tables",
        "dashboard",
        "products",
        "parties",
      ]),
    ),
  getRestaurantKitchen: (params = {}, options = {}) =>
    listRequest(
      "/api/restaurant/kitchen",
      params,
      listCache(["restaurant-kitchen"], CACHE_TTL.short, options),
    ),
  getRestaurantVoidsReport: (params = {}) =>
    request("/api/restaurant/reports/voids", { params }),
  getRestaurantFoodCostReport: (params = {}) =>
    request("/api/restaurant/reports/food-cost", { params }),
  getRestaurantWaitersReport: (params = {}) =>
    request("/api/restaurant/reports/waiters", { params }),

  // --- Hotel business type (only call when isHotelBusiness) ---
  getHotelRoomTypes: (params = {}, options = {}) =>
    listRequest(
      "/api/hotel/room-types",
      params,
      listCache(["hotel-room-types"], CACHE_TTL.short, options),
    ),
  createHotelRoomType: (data) =>
    request(
      "/api/hotel/room-types",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["hotel-room-types"]),
    ),
  updateHotelRoomType: (id, data) =>
    request(
      `/api/hotel/room-types/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("hotel-room-type", id), "hotel-room-types", "hotel-rooms"]),
    ),
  deleteHotelRoomType: (id) =>
    request(
      `/api/hotel/room-types/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("hotel-room-type", id), "hotel-room-types"]),
    ),
  getHotelRooms: (params = {}, options = {}) =>
    listRequest(
      "/api/hotel/rooms",
      params,
      listCache(["hotel-rooms"], CACHE_TTL.short, options),
    ),
  createHotelRoom: (data) =>
    request(
      "/api/hotel/rooms",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["hotel-rooms", "hotel-board"]),
    ),
  updateHotelRoom: (id, data) =>
    request(
      `/api/hotel/rooms/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("hotel-room", id), "hotel-rooms", "hotel-board"]),
    ),
  deleteHotelRoom: (id) =>
    request(
      `/api/hotel/rooms/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("hotel-room", id), "hotel-rooms", "hotel-board"]),
    ),
  updateHotelRoomHousekeeping: (id, data) =>
    request(
      `/api/hotel/rooms/${id}/housekeeping`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-room", id),
        "hotel-rooms",
        "hotel-board",
        "hotel-housekeeping",
      ]),
    ),
  getHotelBoard: (params = {}, options = {}) =>
    listRequest(
      "/api/hotel/board",
      params,
      listCache(["hotel-board", "hotel-stays"], CACHE_TTL.short, options),
    ),
  getHotelAvailability: (params = {}) =>
    request("/api/hotel/availability", { params }),
  getHotelHousekeeping: (params = {}, options = {}) =>
    listRequest(
      "/api/hotel/housekeeping",
      params,
      listCache(["hotel-housekeeping"], CACHE_TTL.short, options),
    ),
  getHotelStays: (params = {}, options = {}) =>
    listRequest(
      "/api/hotel/stays",
      params,
      listCache(["hotel-stays"], CACHE_TTL.short, options),
    ),
  getHotelStay: (id, options = {}) =>
    request(
      `/api/hotel/stays/${id}`,
      {},
      listCache(detailTags("hotel-stay", id), CACHE_TTL.short, options),
    ),
  createHotelStay: (data) =>
    request(
      "/api/hotel/stays",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["hotel-stays", "hotel-board", "hotel-rooms", "parties"]),
    ),
  updateHotelStay: (id, data) =>
    request(
      `/api/hotel/stays/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
      ]),
    ),
  checkInHotelStay: (id, data = {}) =>
    request(
      `/api/hotel/stays/${id}/check-in`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "hotel-rooms",
        "hotel-housekeeping",
      ]),
    ),
  cancelHotelStay: (id, data) =>
    request(
      `/api/hotel/stays/${id}/cancel`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "hotel-rooms",
      ]),
    ),
  noShowHotelStay: (id, data = {}) =>
    request(
      `/api/hotel/stays/${id}/no-show`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "hotel-rooms",
      ]),
    ),
  moveHotelStay: (id, data) =>
    request(
      `/api/hotel/stays/${id}/move`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "hotel-rooms",
        "hotel-housekeeping",
      ]),
    ),
  addHotelStayPayment: (id, data) =>
    request(
      `/api/hotel/stays/${id}/payments`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "parties",
        "dashboard",
        MONEY_TAGS,
      ]),
    ),
  addHotelStayCharges: (id, data) =>
    request(
      `/api/hotel/stays/${id}/charges`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "sales",
        "products",
        "parties",
        "dashboard",
      ]),
    ),
  getHotelStayFolio: (id) =>
    request(
      `/api/hotel/stays/${id}/folio`,
      {},
      listCache(detailTags("hotel-folio", id), CACHE_TTL.short),
    ),
  previewHotelCheckOut: (id, data = {}) =>
    request(
      `/api/hotel/stays/${id}/check-out/preview`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  checkOutHotelStay: (id, data = {}) =>
    request(
      `/api/hotel/stays/${id}/check-out`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("hotel-stay", id),
        "hotel-stays",
        "hotel-board",
        "hotel-rooms",
        "hotel-housekeeping",
        "services",
        "parties",
        "dashboard",
      ]),
    ),
  getHotelGuestRegister: (params = {}) =>
    request("/api/hotel/guest-register", { params }),
  getHotelOccupancyReport: (params = {}) =>
    request("/api/hotel/reports/occupancy", { params }),

  // --- Students & courses add-on (only call when hasStudentsAddon) ---
  listStudents: (params = {}, options = {}) =>
    listRequest(
      "/api/students",
      params,
      listCache(["students"], CACHE_TTL.short, options),
    ),
  getStudent: (id, options = {}) =>
    request(
      `/api/students/${id}`,
      {},
      listCache(detailTags("student", id), CACHE_TTL.short, options),
    ),
  createStudent: (data) =>
    request(
      "/api/students",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([...STUDENT_MONEY_TAGS]),
    ),
  updateStudent: (id, data) =>
    request(
      `/api/students/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("student", id), "students", "parties"]),
    ),
  deleteStudent: (id) =>
    request(
      `/api/students/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("student", id), "students"]),
    ),
  listStudentCourses: (params = {}, options = {}) =>
    listRequest(
      "/api/students/courses",
      params,
      listCache(["student-courses"], CACHE_TTL.short, options),
    ),
  getStudentCourse: (id, options = {}) =>
    request(
      `/api/students/courses/${id}`,
      {},
      listCache(detailTags("student-course", id), CACHE_TTL.short, options),
    ),
  createStudentCourse: (data) =>
    request(
      "/api/students/courses",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["student-courses"]),
    ),
  updateStudentCourse: (id, data) =>
    request(
      `/api/students/courses/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([detailTags("student-course", id), "student-courses"]),
    ),
  deleteStudentCourse: (id) =>
    request(
      `/api/students/courses/${id}`,
      { method: "DELETE" },
      mutationConfig([detailTags("student-course", id), "student-courses"]),
    ),
  listStudentShifts: (params = {}, options = {}) =>
    listRequest(
      "/api/students/shifts",
      params,
      listCache(["student-shifts"], CACHE_TTL.short, options),
    ),
  createStudentShift: (data) =>
    request(
      "/api/students/shifts",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig(["student-shifts"]),
    ),
  updateStudentShift: (id, data) =>
    request(
      `/api/students/shifts/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig(["student-shifts", "student-roster"]),
    ),
  deleteStudentShift: (id) =>
    request(
      `/api/students/shifts/${id}`,
      { method: "DELETE" },
      mutationConfig(["student-shifts"]),
    ),
  listStudentEnrollments: (params = {}, options = {}) =>
    listRequest(
      "/api/students/enrollments",
      params,
      listCache(["student-enrollments"], CACHE_TTL.short, options),
    ),
  getStudentEnrollment: (id, options = {}) =>
    request(
      `/api/students/enrollments/${id}`,
      {},
      listCache(detailTags("student-enrollment", id), CACHE_TTL.short, options),
    ),
  createStudentEnrollment: (data) =>
    request(
      "/api/students/enrollments",
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([...STUDENT_MONEY_TAGS]),
    ),
  updateStudentEnrollment: (id, data) =>
    request(
      `/api/students/enrollments/${id}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig([
        detailTags("student-enrollment", id),
        "student",
        "students",
        "student-enrollments",
        "student-courses",
        "student-roster",
        "student-dues",
      ]),
    ),
  collectStudentFee: (enrollmentId, data) =>
    request(
      `/api/students/enrollments/${enrollmentId}/payments`,
      { method: "POST", body: JSON.stringify(data) },
      mutationConfig([detailTags("student-enrollment", enrollmentId), ...STUDENT_MONEY_TAGS]),
    ),
  getStudentDues: (params = {}, options = {}) =>
    listRequest(
      "/api/students/dues",
      params,
      listCache(["student-dues"], CACHE_TTL.short, options),
    ),
  getStudentRoster: (params = {}) =>
    listRequest("/api/students/attendance/roster", params),
  saveStudentAttendance: (data) =>
    request(
      "/api/students/attendance",
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig(["student", "student-attendance", "student-roster"]),
    ),
  listStudentAttendance: (params = {}) =>
    listRequest("/api/students/attendance", params),

  // --- Gold loans add-on (only call when hasGoldLoansAddon) ---
  // Loan money shows in the Day Book, bank statements, the dashboard and the
  // accounts reports, so every save that moves money makes those stale too.
  listGoldLoans: (params = {}, options = {}) =>
    collectionRequest(
      "/api/gold-loans",
      params,
      listCache(["gold-loans"], CACHE_TTL.short, options),
    ),
  getGoldLoanSummary: (options = {}) =>
    request(
      "/api/gold-loans/summary",
      {},
      listCache(["gold-loans", "gold-loan-summary"], CACHE_TTL.short, options),
    ),
  getGoldLoan: (id, { date } = {}, options = {}) =>
    request(
      buildListPath(`/api/gold-loans/${encodeURIComponent(id)}`, { date }),
      {},
      listCache(["gold-loans", ...detailTags("gold-loan", id)], CACHE_TTL.short, options),
    ),
  // Always fresh: the amount owed grows every day.
  getGoldLoanQuote: (id, { date } = {}) =>
    request(buildListPath(`/api/gold-loans/${encodeURIComponent(id)}/quote`, { date })),
  createGoldLoan: (data, { idempotencyKey } = {}) =>
    keyedPost(
      "/api/gold-loans",
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, "parties"),
    ),
  updateGoldLoan: (id, data) =>
    request(
      `/api/gold-loans/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(data) },
      mutationConfig(["gold-loans", detailTags("gold-loan", id)]),
    ),
  payGoldLoan: (id, data, { idempotencyKey } = {}) =>
    keyedPost(
      `/api/gold-loans/${encodeURIComponent(id)}/payments`,
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, detailTags("gold-loan", id)),
    ),
  topUpGoldLoan: (id, data, { idempotencyKey } = {}) =>
    keyedPost(
      `/api/gold-loans/${encodeURIComponent(id)}/top-ups`,
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, detailTags("gold-loan", id)),
    ),
  renewGoldLoan: (id, data, { idempotencyKey } = {}) =>
    keyedPost(
      `/api/gold-loans/${encodeURIComponent(id)}/renew`,
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, detailTags("gold-loan", id)),
    ),
  closeGoldLoan: (id, data, { idempotencyKey } = {}) =>
    keyedPost(
      `/api/gold-loans/${encodeURIComponent(id)}/close`,
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, detailTags("gold-loan", id)),
    ),
  voidGoldLoanEntry: (id, txId, data, { idempotencyKey } = {}) =>
    keyedPost(
      `/api/gold-loans/${encodeURIComponent(id)}/transactions/${encodeURIComponent(txId)}/void`,
      data,
      idempotencyKey,
      mutationConfig(GOLD_LOAN_MONEY_TAGS, detailTags("gold-loan", id)),
    ),
  getGoldLoanSettings: (options = {}) =>
    request(
      "/api/gold-loans/settings",
      {},
      listCache(["gold-loan-settings"], CACHE_TTL.settings, options),
    ),
  updateGoldLoanSettings: (data) =>
    request(
      "/api/gold-loans/settings",
      { method: "PUT", body: JSON.stringify(data) },
      mutationConfig(["gold-loan-settings"]),
    ),
  getGoldLoanClient: (partyId, options = {}) =>
    request(
      `/api/gold-loans/clients/${encodeURIComponent(partyId)}`,
      {},
      listCache(["gold-loans", `gold-loan-client:${partyId}`], CACHE_TTL.short, options),
    ),
  saveGoldLoanClientKyc: (partyId, kyc) =>
    request(
      `/api/gold-loans/clients/${encodeURIComponent(partyId)}/kyc`,
      { method: "PUT", body: JSON.stringify(kyc) },
      mutationConfig([`gold-loan-client:${partyId}`]),
    ),
};

export { toQueryKey };
