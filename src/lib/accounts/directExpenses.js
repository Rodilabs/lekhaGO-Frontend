/**
 * Expense categories the owner counts as "direct" (freight in, carriage,
 * factory labour, customs). The backend keeps nothing: the list lives in this
 * browser per business and goes out with every statements request.
 */
export function directExpensesKey(businessId) {
  return `fs-direct-expenses:${businessId || 'default'}`;
}

export function normalizeDirectExpenseNames(names = []) {
  const seen = new Set();
  return (Array.isArray(names) ? names : [])
    .map((name) => String(name ?? '').trim())
    .filter((name) => {
      const key = name.toLowerCase();
      if (!name || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function loadDirectExpenses(businessId) {
  try {
    const raw = window.localStorage.getItem(directExpensesKey(businessId));
    if (!raw) return [];
    return normalizeDirectExpenseNames(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveDirectExpenses(businessId, names) {
  const normalized = normalizeDirectExpenseNames(names);
  try {
    if (normalized.length) {
      window.localStorage.setItem(directExpensesKey(businessId), JSON.stringify(normalized));
    } else {
      window.localStorage.removeItem(directExpensesKey(businessId));
    }
  } catch {
    // Private mode or a full disk: the choice still applies until reload.
  }
  return normalized;
}

/** The query value: `freight,labour`, or undefined so the param is left out. */
export function toDirectExpensesParam(names = []) {
  // A comma inside a name would split it in two on the server, so drop it.
  const list = normalizeDirectExpenseNames(names).map((name) => name.replace(/,/g, ' ').trim()).filter(Boolean);
  return list.length ? list.join(',') : undefined;
}
