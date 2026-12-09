export function getWhatsAppLink(phoneNumber, message = '') {
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  if (!digits) return '';

  const text = String(message || '').trim();
  return text
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${digits}`;
}

function clean(value) {
  return String(value || '').trim();
}

// Picks the shop name and the owner's name for the active business.
// Falls back to the logged-in user's name when the business has no owner name.
export function getWhatsAppSender({ business, settings, user } = {}) {
  return {
    shopName: clean(settings?.companyName || business?.name || business?.businessName || settings?.businessName),
    ownerName: clean(business?.ownerName || business?.owner?.name || user?.name),
  };
}

export function getDueWhatsAppMessage(name, dueAmount, sender = {}) {
  const shopName = clean(sender.shopName);
  const ownerName = clean(sender.ownerName);
  const signature = ownerName ? `\n- ${ownerName}${shopName ? `, ${shopName}` : ''}` : '';

  if (!dueAmount) {
    const greeting = shopName ? `Hello, Welcome to ${shopName}` : 'Hello';
    return `${greeting}${signature}`;
  }

  const customer = clean(name) || 'Customer';
  const dueLine = shopName
    ? `Your due amount in ${shopName} is ${dueAmount}`
    : `Your due amount is ${dueAmount}`;
  const thanks = shopName ? `Thank you for choosing ${shopName}` : 'Thank you';
  return `Dear ${customer},\n${dueLine}\n${thanks}${signature}`;
}
