export const ITEM_PARTY_SIDES = ['sales', 'purchases'];
export const ITEM_PARTY_GROUPS = ['pair', 'item', 'party'];
export const ITEM_PARTY_SORTS = ['amount', 'quantity', 'bills', 'recent', 'name'];
export const ITEM_PARTY_PAGE_SIZE = 50;

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

/** Report filters read from the address bar, with anything unknown dropped. */
export function readItemPartyFilters(searchParams, { allowPurchases = true } = {}) {
  const get = (key) => String(searchParams.get(key) || '').trim();
  const date = (key) => (/^\d{4}-\d{2}-\d{2}$/.test(get(key)) ? get(key) : '');
  const side = pick(get('side'), ITEM_PARTY_SIDES, 'sales');
  return {
    side: side === 'purchases' && !allowPurchases ? 'sales' : side,
    groupBy: pick(get('groupBy'), ITEM_PARTY_GROUPS, 'pair'),
    sort: pick(get('sort'), ITEM_PARTY_SORTS, 'amount'),
    from: date('from'),
    to: date('to'),
    partyId: get('partyId'),
    partyName: get('partyName'),
    productId: get('productId'),
    productName: get('productName'),
    itemKey: get('itemKey'),
    search: get('search'),
    page: Math.max(Number.parseInt(get('page'), 10) || 1, 1),
  };
}

/** The `item-party` request for these filters; empty values are left out. */
export function buildItemPartyParams(filters, { limit = ITEM_PARTY_PAGE_SIZE } = {}) {
  return {
    side: filters.side,
    groupBy: filters.groupBy,
    sort: filters.sort,
    from: filters.from || undefined,
    to: filters.to || undefined,
    partyId: filters.partyId || undefined,
    productId: filters.productId || undefined,
    itemKey: filters.itemKey || undefined,
    search: filters.search || undefined,
    limit,
    offset: (Math.max(filters.page || 1, 1) - 1) * limit,
  };
}

/**
 * The `item-party/lines` request behind one row: the row's own party and
 * item, and the page filters for whatever the row does not pin down.
 * A row whose party has no id is the walk-in bucket, sent as `none`.
 */
export function buildLinesQuery(row, filters, period = {}) {
  const query = {
    side: filters.side,
    from: filters.from || period.from || undefined,
    to: filters.to || period.to || undefined,
  };
  if (row && Object.prototype.hasOwnProperty.call(row, 'party')) {
    query.partyId = row.party?.id ?? 'none';
  } else if (filters.partyId) {
    query.partyId = filters.partyId;
  }
  if (row?.item?.key) {
    query.itemKey = row.item.key;
  } else if (filters.itemKey) {
    query.itemKey = filters.itemKey;
  } else if (filters.productId) {
    query.productId = filters.productId;
  }
  return query;
}
