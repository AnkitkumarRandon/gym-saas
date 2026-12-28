'use strict';
// Opens Cashfree's checkout for the session the server created: a one-time payment (data-cf-kind="order")
// or a UPI Autopay / card / bank mandate subscription (data-cf-kind="subscription").
(function () {
  const box = document.querySelector('[data-cf-session]');
  if (!box || typeof window.Cashfree !== 'function') return;
  const cashfree = window.Cashfree({ mode: box.dataset.cfMode });
  const session = box.dataset.cfSession;
  const start = () => (box.dataset.cfKind === 'order'
    ? cashfree.checkout({ paymentSessionId: session, redirectTarget: '_self' })
    : cashfree.subscriptionsCheckout({ subsSessionId: session, redirectTarget: '_self' }));
  const open = () => Promise.resolve(start()).then((result) => {
    if (result && result.error) box.querySelector('[data-cf-error]').textContent = result.error.message;
  });
  box.querySelector('[data-cf-open]').addEventListener('click', open);
  open();
}());
