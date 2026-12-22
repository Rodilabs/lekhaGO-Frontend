import { describe, expect, it } from 'vitest';
import {
  bannerStatus,
  changedLists,
  contentToForm,
  fieldIdCandidates,
  fieldTarget,
  formToBody,
  imageIsSmall,
  isValidLink,
  joinDateTime,
  messageFor,
  moveItem,
  splitDateTime,
  withoutEmptyLines,
} from './content.js';

const answer = {
  announcements: [{ text: 'Free delivery inside Kathmandu valley', textNe: null, link: null }],
  highlights: [{ icon: 'truck', title: 'Fast delivery', titleNe: null, text: 'Same day in the valley', textNe: null }],
  banners: [{
    id: 'b-1',
    eyebrow: null,
    eyebrowNe: null,
    title: 'Dashain sale',
    titleNe: 'दशैं सेल',
    subtitle: null,
    subtitleNe: null,
    image: { url: 'https://cdn/x.jpg', width: 1600, height: 800 },
    mobileImage: null,
    link: '/category/shoes',
    buttonLabel: null,
    buttonLabelNe: null,
    startsAt: '2026-10-01',
    endsAt: '2026-10-15T18:30',
    sortOrder: 0,
    active: true,
    status: 'scheduled',
  }],
  services: [{
    title: 'Repairs',
    titleNe: null,
    text: 'Same day',
    textNe: null,
    items: ['Screen replacement', 'Battery'],
    itemsNe: null,
    image: null,
    contact: 'whatsapp',
    link: null,
    buttonLabel: null,
    buttonLabelNe: null,
  }],
};

describe('storefront content form', () => {
  it('sends back what it loaded, unchanged', () => {
    const form = contentToForm(answer);
    const body = formToBody(form);
    expect(body.announcements).toEqual([{ text: 'Free delivery inside Kathmandu valley', textNe: null, link: null }]);
    expect(body.banners[0]).toMatchObject({
      id: 'b-1',
      title: 'Dashain sale',
      titleNe: 'दशैं सेल',
      startsAt: '2026-10-01',
      endsAt: '2026-10-15T18:30',
      sortOrder: 0,
      active: true,
      image: { url: 'https://cdn/x.jpg', width: 1600, height: 800 },
    });
    expect(body.banners[0]).not.toHaveProperty('status');
    expect(body.services[0]).toMatchObject({ items: ['Screen replacement', 'Battery'], itemsNe: null, contact: 'whatsapp', link: null });
  });

  it('finds only the lists that changed', () => {
    const saved = contentToForm(answer);
    expect(changedLists(saved, saved)).toEqual([]);
    const form = { ...saved, highlights: [] };
    expect(changedLists(form, saved)).toEqual(['highlights']);
    expect(Object.keys(formToBody(form, ['highlights']))).toEqual(['highlights']);
  });

  it('numbers banners in the order shown and leaves new ones without an id', () => {
    const form = contentToForm({ banners: [answer.banners[0], { title: 'New', image: { url: 'https://cdn/y.jpg' } }] });
    const body = formToBody({ ...form, banners: moveItem(form.banners, 1, 0) }, ['banners']);
    expect(body.banners.map((banner) => banner.sortOrder)).toEqual([0, 1]);
    expect(body.banners[0]).not.toHaveProperty('id');
    expect(body.banners[1].id).toBe('b-1');
  });

  it('sends Nepali service lines next to the English ones', () => {
    const form = contentToForm(answer);
    form.services[0].lines[1].textNe = 'ब्याट्री';
    expect(formToBody(form, ['services']).services[0].itemsNe).toEqual([null, 'ब्याट्री']);
  });

  it('drops empty service lines before saving', () => {
    const form = contentToForm(answer);
    form.services[0].lines.splice(1, 0, { key: 'x', text: '  ', textNe: '' });
    expect(withoutEmptyLines(form).services[0].lines.map((line) => line.text)).toEqual(['Screen replacement', 'Battery']);
  });

  it('sends a link only for the Link contact', () => {
    const form = contentToForm(answer);
    form.services[0].link = 'https://example.com/book';
    expect(formToBody(form, ['services']).services[0].link).toBeNull();
    form.services[0].contact = 'link';
    expect(formToBody(form, ['services']).services[0].link).toBe('https://example.com/book');
  });
});

describe('dates', () => {
  it('splits and joins dates with an optional time', () => {
    expect(splitDateTime('2026-10-15T18:30')).toEqual({ date: '2026-10-15', time: '18:30' });
    expect(splitDateTime('2026-10-15')).toEqual({ date: '2026-10-15', time: '' });
    expect(joinDateTime('2026-10-15', '')).toBe('2026-10-15');
    expect(joinDateTime('2026-10-15', '09:05')).toBe('2026-10-15T09:05');
    expect(joinDateTime('', '09:05')).toBeNull();
  });

  it('works out a banner status in the shop\'s time', () => {
    // 2026-10-15 12:00 UTC is 17:45 in Nepal.
    const now = new Date('2026-10-15T12:00:00Z');
    const opts = { timeZone: 'Asia/Kathmandu', now };
    expect(bannerStatus({ active: false }, opts)).toBe('off');
    expect(bannerStatus({ active: true }, opts)).toBe('live');
    expect(bannerStatus({ active: true, startDate: '2026-10-16' }, opts)).toBe('scheduled');
    expect(bannerStatus({ active: true, startDate: '2026-10-15', startTime: '18:00' }, opts)).toBe('scheduled');
    expect(bannerStatus({ active: true, startDate: '2026-10-15', startTime: '17:00' }, opts)).toBe('live');
    // A date-only end keeps the banner on all that day.
    expect(bannerStatus({ active: true, endDate: '2026-10-15' }, opts)).toBe('live');
    expect(bannerStatus({ active: true, endDate: '2026-10-14' }, opts)).toBe('ended');
    expect(bannerStatus({ active: true, endDate: '2026-10-15', endTime: '17:00' }, opts)).toBe('ended');
  });
});

describe('field messages', () => {
  it('turns a server field into the box id and card', () => {
    expect(fieldTarget('banners[1].title')).toEqual({ list: 'banners', index: 1, id: 'sc-banners-1-title' });
    expect(fieldTarget('services[0].items[2]')).toEqual({ list: 'services', index: 0, id: 'sc-services-0-items-2' });
    expect(fieldTarget('banners')).toEqual({ list: 'banners', index: null, id: 'sc-banners' });
    expect(fieldTarget('other')).toBeNull();
    expect(fieldIdCandidates('banners[0].image.url')).toEqual(['sc-banners-0-image-url', 'sc-banners-0-image', 'sc-banners-0']);
  });

  it('finds the message for a box or something inside it', () => {
    const messages = { 'banners[0].image.url': 'Banner 1: the picture link is broken.' };
    expect(messageFor(messages, 'banners[0].image')).toBe('Banner 1: the picture link is broken.');
    expect(messageFor(messages, 'banners[0].title')).toBe('');
  });
});

describe('links and pictures', () => {
  it('accepts a page on the site or a full https address', () => {
    expect(isValidLink('')).toBe(true);
    expect(isValidLink('/category/shoes')).toBe(true);
    expect(isValidLink('https://example.com/x')).toBe(true);
    expect(isValidLink('http://example.com')).toBe(false);
    expect(isValidLink('//evil.com')).toBe(false);
    expect(isValidLink('category/shoes')).toBe(false);
  });

  it('notes a picture much smaller than recommended', () => {
    const recommended = { width: 1600, height: 800 };
    expect(imageIsSmall({ url: 'x', width: 800, height: 400 }, recommended)).toBe(true);
    expect(imageIsSmall({ url: 'x', width: 1500, height: 750 }, recommended)).toBe(false);
    expect(imageIsSmall({ url: 'x' }, recommended)).toBe(false);
  });
});
