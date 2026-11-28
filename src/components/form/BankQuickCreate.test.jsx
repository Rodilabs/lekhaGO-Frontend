import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import PaymentMethodFields from './PaymentMethodFields.jsx';

vi.mock('@/lib/api', () => ({
  api: {
    listBanks: vi.fn(),
    getBank: vi.fn(),
    createBank: vi.fn(),
  },
}));

vi.mock('@/lib/i18n.jsx', () => {
  const t = (key) => key;
  return { useI18n: () => ({ t }) };
});

describe('adding a bank from the payment fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listBanks.mockResolvedValue({ items: [] });
  });

  it('creates the bank and selects it for the payment', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    api.createBank.mockResolvedValue({ id: 'bank-1', name: 'NIC Asia', currentBalance: 500 });

    render(
      <PaymentMethodFields
        value={{ paymentMethod: 'bank', bankId: '' }}
        onChange={onChange}
      />
    );

    expect(await screen.findByText('payments.noBanks')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'banks.addBank' }));
    await user.type(screen.getByPlaceholderText('banks.name'), 'NIC Asia');
    await user.type(screen.getByPlaceholderText('banks.accountNumber'), '0012');
    await user.type(screen.getByPlaceholderText('banks.openingBalance'), '500{Enter}');

    expect(api.createBank).toHaveBeenCalledWith({
      name: 'NIC Asia',
      accountNumber: '0012',
      openingBalance: 500,
      currentBalance: 500,
      isActive: true,
    });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ paymentMethod: 'bank', bankId: 'bank-1' })
    );
  });

  it('asks for a bank name before saving', async () => {
    const user = userEvent.setup();
    render(<PaymentMethodFields value={{ paymentMethod: 'bank', bankId: '' }} onChange={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'banks.addBank' }));
    await user.click(screen.getAllByRole('button', { name: 'banks.addBank' }).at(-1));

    expect(screen.getByText('banks.validation.nameRequired')).toBeInTheDocument();
    expect(api.createBank).not.toHaveBeenCalled();
  });
});
