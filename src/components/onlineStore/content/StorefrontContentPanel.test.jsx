import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StorefrontContentPanel from './StorefrontContentPanel.jsx';
import { renderWithProviders } from '../../../test/renderWithProviders.jsx';
import { api } from '@/lib/api';

const answer = (overrides = {}) => ({
  content: {
    announcements: [{ text: 'Free delivery inside Kathmandu valley', textNe: null, link: null }],
    highlights: [],
    banners: [{
      id: 'b-1', eyebrow: null, eyebrowNe: null, title: 'Dashain sale', titleNe: null, subtitle: null, subtitleNe: null,
      image: { url: 'https://cdn/x.jpg', width: 1600, height: 800 }, mobileImage: null, link: null,
      buttonLabel: null, buttonLabelNe: null, startsAt: null, endsAt: null, sortOrder: 0, active: true, status: 'live',
    }],
    services: [],
  },
  warnings: [],
  timeZone: 'Asia/Kathmandu',
  limits: { announcements: 1, highlights: 4, banners: 8, services: 2, serviceItems: 6 },
  icons: ['truck', 'cash'],
  recommendedSizes: { bannerImage: { width: 1600, height: 800 }, bannerMobileImage: { width: 800, height: 1000 } },
  saved: true,
  ...overrides,
});

const original = {};
beforeEach(() => {
  for (const key of ['getStorefrontContent', 'saveStorefrontContent', 'getStorefrontContentSuggestions']) original[key] = api[key];
});
afterEach(() => {
  Object.assign(api, original);
});

describe('StorefrontContentPanel', () => {
  it('shows the four parts with counters from the server and stops Add at the limit', async () => {
    api.getStorefrontContent = vi.fn(async () => answer());
    renderWithProviders(<StorefrontContentPanel canManage />);

    expect(await screen.findByText('Free delivery inside Kathmandu valley')).toBeTruthy();
    for (const title of ['Announcements', 'Highlights', 'Banners', 'Services']) expect(screen.getByText(title)).toBeTruthy();
    expect(document.getElementById('sc-announcements-count').textContent).toBe('1 of 1');
    expect(document.getElementById('sc-announcements-add').disabled).toBe(true);
    expect(document.getElementById('sc-highlights-add').disabled).toBe(false);
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.queryByText(/storefrontContent\./)).toBeNull();
  });

  it('hides itself when the add-on is off', async () => {
    const onUnavailable = vi.fn();
    api.getStorefrontContent = vi.fn(async () => {
      const err = new Error('no');
      err.status = 403;
      err.payload = { code: 'ADDON_REQUIRED', message: 'no' };
      throw err;
    });
    renderWithProviders(<StorefrontContentPanel canManage onUnavailable={onUnavailable} />);
    await waitFor(() => expect(onUnavailable).toHaveBeenCalled());
  });

  it('is read-only until the online store settings are saved', async () => {
    api.getStorefrontContent = vi.fn(async () => answer({ saved: false }));
    renderWithProviders(<StorefrontContentPanel canManage onOpenWebsite={() => {}} />);
    expect(await screen.findByText('Save the online store settings first.')).toBeTruthy();
    expect(document.getElementById('sc-save')).toBeNull();
    expect(document.getElementById('sc-highlights-add')).toBeNull();
  });

  it('hides Save without manage permission', async () => {
    api.getStorefrontContent = vi.fn(async () => answer());
    renderWithProviders(<StorefrontContentPanel canManage={false} />);
    expect(await screen.findByText('You can see this page but not change it.')).toBeTruthy();
    expect(document.getElementById('sc-save')).toBeNull();
  });

  it('sends only the changed list and shows the server message on the field', async () => {
    const user = userEvent.setup();
    api.getStorefrontContent = vi.fn(async () => answer());
    api.saveStorefrontContent = vi.fn(async () => {
      const err = new Error('bad');
      err.status = 400;
      err.payload = {
        code: 'VALIDATION_ERROR',
        message: 'Banner 1: title must be 60 characters or fewer (now 64)',
        details: { field: 'banners[0].title' },
      };
      throw err;
    });
    renderWithProviders(<StorefrontContentPanel canManage />);

    await user.click(await screen.findByRole('button', { name: /Dashain sale/, expanded: false }));
    const title = document.getElementById('sc-banners-0-title');
    await user.clear(title);
    await user.type(title, 'x'.repeat(64));
    // Close the card: a save error opens it again.
    await user.click(screen.getByRole('button', { name: /xxxx/, expanded: true }));
    expect(document.getElementById('sc-banners-0-title')).toBeNull();
    await user.click(document.getElementById('sc-save'));

    await waitFor(() => expect(api.saveStorefrontContent).toHaveBeenCalled());
    const body = api.saveStorefrontContent.mock.calls[0][0];
    expect(Object.keys(body)).toEqual(['banners']);
    expect(body.banners[0]).toMatchObject({ id: 'b-1', sortOrder: 0 });
    expect(body.banners[0]).not.toHaveProperty('status');
    expect(await screen.findByText('Banner 1: title must be 60 characters or fewer (now 64)')).toBeTruthy();
    expect(document.getElementById('sc-banners-0-title')).toBeTruthy();
  });
});
