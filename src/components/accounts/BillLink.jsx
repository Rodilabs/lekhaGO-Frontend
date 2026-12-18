import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBillInvoicePath } from '@/lib/accounts/bills.js';

// Services have no page of their own; they open in the same bill window the
// Parties screen uses. Loaded only when someone opens one.
const PartyServiceBillModal = lazy(() => import('@/pages/parties/PartyServiceBillModal.jsx'));

const LINK_CLASS = 'font-semibold text-primary underline-offset-2 hover:underline';

/** A bill number that opens the bill where the app already shows it. */
export default function BillLink({ type, id, children, className = '' }) {
  const [open, setOpen] = useState(false);
  const label = children || '—';
  const path = getBillInvoicePath(type, id);

  if (path) {
    return <Link to={path} className={`${LINK_CLASS} ${className}`.trim()}>{label}</Link>;
  }
  if (type === 'service' && id) {
    return (
      <>
        <button type="button" className={`${LINK_CLASS} text-left ${className}`.trim()} onClick={() => setOpen(true)}>
          {label}
        </button>
        {open ? (
          <Suspense fallback={null}>
            <PartyServiceBillModal record={{ id }} onClose={() => setOpen(false)} showPaymentHistory />
          </Suspense>
        ) : null}
      </>
    );
  }
  return <span className={className}>{label}</span>;
}
