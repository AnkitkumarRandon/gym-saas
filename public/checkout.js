'use strict';
// Opens Cashfree's subscription checkout (UPI Autopay, card or bank mandate) for the session the server created.
(function () {
  const box = document.querySelector('[data-cf-session]');
  if (!box || typeof window.Cashfree !== 'function') return;
  const cashfree = window.Cashfree({ mode: box.dataset.cfMode });
  const open = () => cashfree.subscriptionsCheckout({ subsSessionId: box.dataset.cfSession, redirectTarget: '_self' })
    .then((result) => {
      if (result && result.error) box.querySelector('[data-cf-error]').textContent = result.error.message;
    });
  box.querySelector('[data-cf-open]').addEventListener('click', open);
  if (box.dataset.cfAuto !== '0') open();
}());
