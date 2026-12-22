/**
 * Storefront content: what the shop's website shows besides products
 * (backend: GET/PUT /api/online-store/storefront/content).
 *
 * The server owns the rules and the limits on how many of each part a shop
 * may have (`limits`), the icon names and the picture sizes. These helpers
 * only turn the answer into form fields and back.
 */

export const CONTENT_LISTS = Object.freeze(['announcements', 'highlights', 'banners', 'services']);
export const SERVICE_CONTACTS = Object.freeze(['whatsapp', 'call', 'link']);

/** Character limits for the counters next to each box (the server checks them too). */
export const TEXT_LIMITS = Object.freeze({
  announcements: { text: 80 },
  highlights: { title: 40, text: 120 },
  banners: { eyebrow: 30, title: 60, subtitle: 140, buttonLabel: 20 },
  services: { title: 60, text: 200, item: 40, buttonLabel: 24 },
});

/** Texts with a Nepali twin (`<field>Ne`). */
export const NE_FIELDS = Object.freeze({
  announcements: ['text'],
  highlights: ['title', 'text'],
  banners: ['eyebrow', 'title', 'subtitle', 'buttonLabel'],
  services: ['title', 'text', 'buttonLabel'],
});

let keySeed = 0;
/** A key for React and drag-and-drop; never sent to the server. */
export const newKey = (prefix = 'item') => {
  keySeed += 1;
  return `${prefix}-${keySeed}`;
};

const text = (value) => (value === null || value === undefined ? '' : String(value));
const orNull = (value) => {
  const out = String(value ?? '').trim();
  return out || null;
};

const readImage = (image) => {
  if (!image || typeof image !== 'object' || !text(image.url).trim()) return null;
  const width = Number(image.width);
  const height = Number(image.height);
  return {
    url: text(image.url).trim(),
    ...(Number.isFinite(width) && width > 0 ? { width } : {}),
    ...(Number.isFinite(height) && height > 0 ? { height } : {}),
  };
};

/** "2026-10-01T09:30" → { date: "2026-10-01", time: "09:30" }. */
export function splitDateTime(value) {
  const raw = text(value).trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (!match) return { date: '', time: '' };
  return { date: match[1], time: match[2] || '' };
}

/** { date, time } → "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" or null. */
export function joinDateTime(date, time) {
  const day = text(date).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const clock = text(time).trim();
  return /^\d{2}:\d{2}$/.test(clock) ? `${day}T${clock}` : day;
}

const withNe = (source, fields) => Object.fromEntries(
  fields.flatMap((field) => [[field, text(source?.[field])], [`${field}Ne`, text(source?.[`${field}Ne`])]]),
);

export function announcementToForm(item = {}) {
  return { key: newKey('announcement'), ...withNe(item, NE_FIELDS.announcements), link: text(item.link) };
}

export function highlightToForm(item = {}) {
  return { key: newKey('highlight'), icon: text(item.icon), ...withNe(item, NE_FIELDS.highlights) };
}

export function bannerToForm(item = {}) {
  const starts = splitDateTime(item.startsAt);
  const ends = splitDateTime(item.endsAt);
  return {
    key: newKey('banner'),
    id: text(item.id),
    ...withNe(item, NE_FIELDS.banners),
    image: readImage(item.image),
    mobileImage: readImage(item.mobileImage),
    link: text(item.link),
    startDate: starts.date,
    startTime: starts.time,
    endDate: ends.date,
    endTime: ends.time,
    active: item.active !== false,
    status: text(item.status),
  };
}

export function serviceToForm(item = {}) {
  const items = Array.isArray(item.items) ? item.items.map(text) : [];
  const itemsNe = Array.isArray(item.itemsNe) ? item.itemsNe.map(text) : [];
  return {
    key: newKey('service'),
    ...withNe(item, NE_FIELDS.services),
    lines: items.map((line, index) => ({ key: newKey('line'), text: line, textNe: itemsNe[index] || '' })),
    image: readImage(item.image),
    contact: SERVICE_CONTACTS.includes(item.contact) ? item.contact : 'whatsapp',
    link: text(item.link),
  };
}

const TO_FORM = {
  announcements: announcementToForm,
  highlights: highlightToForm,
  banners: bannerToForm,
  services: serviceToForm,
};

/** A blank item for the Add button. */
export function emptyItem(list, { icon = '' } = {}) {
  if (list === 'highlights') return highlightToForm({ icon });
  if (list === 'banners') return bannerToForm({ active: true });
  if (list === 'services') return serviceToForm({ contact: 'whatsapp', items: [] });
  return announcementToForm({});
}

export function listToForm(list, items) {
  return (Array.isArray(items) ? items : []).map((item) => TO_FORM[list](item));
}

/** The content the server returns, as the page's form. */
export function contentToForm(content = {}) {
  return Object.fromEntries(CONTENT_LISTS.map((list) => [list, listToForm(list, content?.[list])]));
}

const neOut = (item, fields) => Object.fromEntries(
  fields.flatMap((field) => [[field, orNull(item[field])], [`${field}Ne`, orNull(item[`${field}Ne`])]]),
);

export function announcementToBody(item) {
  const out = neOut(item, NE_FIELDS.announcements);
  return { ...out, text: String(item.text ?? '').trim(), link: orNull(item.link) };
}

export function highlightToBody(item) {
  const out = neOut(item, NE_FIELDS.highlights);
  return {
    icon: String(item.icon || ''),
    ...out,
    title: String(item.title ?? '').trim(),
    text: String(item.text ?? '').trim(),
  };
}

export function bannerToBody(item, index) {
  const out = neOut(item, NE_FIELDS.banners);
  return {
    ...(item.id ? { id: item.id } : {}),
    ...out,
    title: String(item.title ?? '').trim(),
    image: item.image ? { ...item.image } : null,
    mobileImage: item.mobileImage ? { ...item.mobileImage } : null,
    link: orNull(item.link),
    startsAt: joinDateTime(item.startDate, item.startTime),
    endsAt: joinDateTime(item.endDate, item.endTime),
    sortOrder: index,
    active: item.active !== false,
  };
}

export function serviceToBody(item) {
  const out = neOut(item, NE_FIELDS.services);
  const lines = (item.lines || []).map((line) => ({
    text: String(line.text ?? '').trim(),
    textNe: String(line.textNe ?? '').trim(),
  }));
  const hasNe = lines.some((line) => line.textNe);
  return {
    ...out,
    title: String(item.title ?? '').trim(),
    text: String(item.text ?? '').trim(),
    items: lines.map((line) => line.text),
    itemsNe: hasNe ? lines.map((line) => line.textNe || null) : null,
    image: item.image ? { ...item.image } : null,
    contact: SERVICE_CONTACTS.includes(item.contact) ? item.contact : 'whatsapp',
    link: item.contact === 'link' ? orNull(item.link) : null,
  };
}

const TO_BODY = {
  announcements: (items) => items.map(announcementToBody),
  highlights: (items) => items.map(highlightToBody),
  banners: (items) => items.map(bannerToBody),
  services: (items) => items.map(serviceToBody),
};

/**
 * Service lines left completely empty are dropped before saving, so the
 * line numbers in the server's messages match what is on screen.
 */
export function withoutEmptyLines(form) {
  return {
    ...form,
    services: (form.services || []).map((service) => ({
      ...service,
      lines: (service.lines || []).filter((line) => String(line.text || '').trim() || String(line.textNe || '').trim()),
    })),
  };
}

/** The lists that differ from what was loaded. */
export function changedLists(form, saved) {
  if (!form || !saved) return [];
  return CONTENT_LISTS.filter((list) => listSignature(list, form[list]) !== listSignature(list, saved[list]));
}

function listSignature(list, items = []) {
  return JSON.stringify(TO_BODY[list](items || []));
}

/** The PUT body: only the lists given (a sent list replaces the saved one). */
export function formToBody(form, lists = CONTENT_LISTS) {
  return Object.fromEntries(lists.map((list) => [list, TO_BODY[list](form[list] || [])]));
}

/** Pages on the shop's own site ("/category/shoes") or a full https:// address. */
export function isValidLink(value) {
  const link = String(value || '').trim();
  if (!link) return true;
  if (link.startsWith('/')) return !link.startsWith('//') && !/\s/.test(link);
  return /^https:\/\/[^\s/]+\.[^\s]+$/i.test(link);
}

/**
 * "banners[1].title" → "sc-banners-1-title": the id of the box for a field
 * the server named. Also gives the list and card it belongs to.
 */
export function fieldTarget(field) {
  const path = String(field || '');
  const match = path.match(/^(announcements|highlights|banners|services)(?:\[(\d+)\])?/);
  if (!match) return null;
  return {
    list: match[1],
    index: match[2] === undefined ? null : Number(match[2]),
    id: `sc-${path.replace(/\[(\d+)\]/g, '-$1').replace(/\./g, '-')}`,
  };
}

/** The input ids to try for a field, most exact first ("…-image-url", "…-image"). */
export function fieldIdCandidates(field) {
  const target = fieldTarget(field);
  if (!target) return [];
  const parts = target.id.split('-');
  const out = [];
  for (let end = parts.length; end >= 3; end -= 1) out.push(parts.slice(0, end).join('-'));
  return out;
}

/** The message for a box: an exact match, or one about something inside it. */
export function messageFor(messages, path) {
  if (!messages) return '';
  if (messages[path]) return messages[path];
  const key = Object.keys(messages).find((field) => field.startsWith(`${path}.`) || field.startsWith(`${path}[`));
  return key ? messages[key] : '';
}

/** "YYYY-MM-DDTHH:mm" for now in the shop's time zone. */
export function nowInZone(timeZone, now = new Date()) {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: timeZone || 'Asia/Kathmandu',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(now).map((part) => [part.type, part.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  } catch {
    return now.toISOString().slice(0, 16);
  }
}

/**
 * live | scheduled | ended | off for a banner being edited. Saved, unchanged
 * banners use the server's `status`; this covers changes not yet saved.
 */
export function bannerStatus(banner, { timeZone, now = new Date() } = {}) {
  if (banner?.active === false) return 'off';
  const current = nowInZone(timeZone, now);
  const start = joinDateTime(banner?.startDate, banner?.startTime);
  const end = joinDateTime(banner?.endDate, banner?.endTime);
  if (start && current < start) return 'scheduled';
  if (end) {
    // A date-only end keeps the banner on for that whole day.
    if (end.length === 10 ? current.slice(0, 10) > end : current >= end) return 'ended';
  }
  return 'live';
}

/** True when the picture is well below the recommended size (under 75% either way). */
export function imageIsSmall(image, recommended) {
  if (!image || !recommended) return false;
  const width = Number(image.width);
  const height = Number(image.height);
  if (!(width > 0) || !(height > 0)) return false;
  return width < Number(recommended.width) * 0.75 || height < Number(recommended.height) * 0.75;
}

/** Move one item in a list. */
export function moveItem(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The error codes that mean the shop cannot use this page at all. */
export const CONTENT_HIDDEN_CODES = Object.freeze(['ADDON_REQUIRED', 'FEATURE_DISABLED']);

export function contentIsUnavailable(err) {
  const code = err?.payload?.code || err?.code;
  return err?.status === 403 && CONTENT_HIDDEN_CODES.includes(code);
}
