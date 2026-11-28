import { describe, expect, it } from 'vitest';
import { getDueWhatsAppMessage, getWhatsAppSender } from './whatsapp.js';

const sender = { shopName: 'Hamro Pasal', ownerName: 'Sita Sharma' };

describe('getDueWhatsAppMessage', () => {
  it('uses the current shop and owner name for a due reminder', () => {
    expect(getDueWhatsAppMessage('Ram', 'Rs 500.00', sender)).toBe(
      'Dear Ram,\nYour due amount in Hamro Pasal is Rs 500.00\nThank you for choosing Hamro Pasal\n- Sita Sharma, Hamro Pasal',
    );
  });

  it('uses the current shop and owner name for a greeting with no due', () => {
    expect(getDueWhatsAppMessage('Ram', '', sender)).toBe(
      'Hello, Welcome to Hamro Pasal\n- Sita Sharma, Hamro Pasal',
    );
  });

  it('never mentions another shop when names are missing', () => {
    const message = getDueWhatsAppMessage('', 'Rs 10.00');
    expect(message).toBe('Dear Customer,\nYour due amount is Rs 10.00\nThank you');
    expect(message).not.toMatch(/rose/i);
  });
});

describe('getWhatsAppSender', () => {
  it('prefers the company name from settings and the business owner name', () => {
    expect(
      getWhatsAppSender({
        business: { name: 'Biz', ownerName: 'Owner' },
        settings: { companyName: 'Company' },
        user: { name: 'Staff' },
      }),
    ).toEqual({ shopName: 'Company', ownerName: 'Owner' });
  });

  it('falls back to the business name and the logged-in user', () => {
    expect(getWhatsAppSender({ business: { name: 'Biz' }, settings: {}, user: { name: 'Sita' } })).toEqual({
      shopName: 'Biz',
      ownerName: 'Sita',
    });
  });
});
