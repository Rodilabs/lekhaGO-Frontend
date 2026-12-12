import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import OnlineStoreSection from './OnlineStoreSection.jsx';
import { renderWithProviders } from '../../test/renderWithProviders.jsx';
import { makeEmptyOnline } from '@/lib/inventory/onlineProduct.js';

let latest = null;
function OnlineHarness({ onlineAvailable }) {
  const [online, setOnline] = useState(makeEmptyOnline);
  latest = online;
  return (
    <OnlineStoreSection
      value={online}
      onChange={(patch) => setOnline((previous) => ({ ...previous, ...patch }))}
      itemName="Cotton Kurta"
      salePrice="1200"
      onlineAvailable={onlineAvailable}
    />
  );
}

describe('OnlineStoreSection', () => {
  it('shows the switch with its wording and turns showing online on', async () => {
    const user = userEvent.setup();
    renderWithProviders(<OnlineHarness onlineAvailable={3} />);

    const toggle = screen.getByRole('switch', { name: 'Show in online store' });
    expect(screen.getByText('Off keeps the item in the shop only.')).toBeTruthy();

    await user.click(toggle);

    expect(latest.showOnline).toBe(true);
    expect(screen.getByRole('switch', { name: 'Show in online store' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText(/inventory\.online\./)).toBeNull();
  });

  it('suggests a web address from the item name', () => {
    renderWithProviders(<OnlineHarness />);
    expect(screen.getByLabelText('Web address').getAttribute('placeholder')).toBe('cotton-kurta');
  });
});
