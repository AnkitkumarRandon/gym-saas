'use strict';
// Small page helpers. No inline scripts are allowed (Content-Security-Policy), so behaviour lives here.
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-confirm]');
  if (form && !window.confirm(form.dataset.confirm)) e.preventDefault();
  // Prevent double submits (e.g. a slow connection and a second tap).
  if (!e.defaultPrevented) {
    const btn = e.target.querySelector('button:not(.link)');
    if (btn) setTimeout(() => { btn.disabled = true; }, 0);
  }
});

// Show the chosen photo before saving.
document.addEventListener('change', (e) => {
  const input = e.target.closest('[data-photo-input]');
  if (!input || !input.files || !input.files[0]) return;
  const box = input.closest('.photo-pick');
  const old = box.querySelector('.avatar');
  const img = document.createElement('img');
  img.className = 'avatar lg';
  img.alt = '';
  img.src = URL.createObjectURL(input.files[0]);
  if (old) old.replaceWith(img); else box.prepend(img);
});
