'use strict';
// Small page helpers. No inline scripts are allowed (Content-Security-Policy), so behaviour lives here.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-print]')) window.print();
});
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
  const msg = box.querySelector('[data-camera-msg]');
  if (msg && e.isTrusted) msg.textContent = '';
  const img = document.createElement('img');
  img.className = 'avatar lg';
  img.alt = '';
  img.src = URL.createObjectURL(input.files[0]);
  if (old) old.replaceWith(img); else box.prepend(img);
});

// Take a photo with the camera: the laptop webcam or the phone camera, through getUserMedia.
// The picture is cropped to a square, put into the normal photo field, and the server compresses it
// exactly like an uploaded one (WebP, 800px). Where the camera can't be used, the person is told why
// and the Upload photo button still works.
(() => {
  const dlg = document.querySelector('[data-camera]');
  const box = document.querySelector('[data-photo-box]');
  if (!dlg || !box) return;
  const $ = (sel) => dlg.querySelector(sel);
  const video = $('[data-camera-video]');
  const shot = $('[data-camera-shot]');
  const note = $('[data-camera-note]');
  const snap = $('[data-camera-snap]');
  const flip = $('[data-camera-flip]');
  const retake = $('[data-camera-retake]');
  const use = $('[data-camera-use]');
  const input = box.querySelector('[data-photo-input]');
  const fallback = box.querySelector('[data-camera-fallback]');
  const msg = box.querySelector('[data-camera-msg]');
  const SIDE = 1080; // the server shrinks it to 800px; a bit more here keeps it sharp
  let stream = null;
  let facing = 'user';
  let blob = null;

  const say = (key) => { note.textContent = dlg.dataset[key] || ''; };
  const stop = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
  const show = (live) => {
    video.hidden = !live; shot.hidden = live;
    snap.hidden = !live; flip.hidden = !live || !flip.dataset.many;
    retake.hidden = live; use.hidden = live;
  };
  const close = () => { stop(); if (dlg.open) dlg.close(); };

  async function start() {
    stop();
    show(true);
    say('msgReady');
    snap.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false,
      });
    } catch (err) {
      close();
      const key = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'msgDenied'
        : err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') ? 'msgNone' : 'msgFailed';
      msg.textContent = dlg.dataset[key];
      return;
    }
    video.srcObject = stream;
    const track = stream.getVideoTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    // Mirror the front camera, like a mirror, so moving left moves left on screen.
    dlg.classList.toggle('mirror', (settings.facingMode || facing) !== 'environment');
    try {
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      if (cams.length > 1) flip.dataset.many = '1';
    } catch (_) { /* not important */ }
    flip.hidden = !flip.dataset.many;
    await video.play().catch(() => {});
    snap.disabled = false;
  }

  box.querySelector('[data-camera-open]').addEventListener('click', () => {
    msg.textContent = '';
    msg.classList.add('error-text');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof dlg.showModal !== 'function') {
      // Older browsers: the phone's own camera app through the file field, if there is one.
      fallback.click();
      return;
    }
    dlg.showModal();
    start();
  });

  // Phone camera app fallback: copy its file into the real photo field.
  fallback.addEventListener('change', () => {
    if (!fallback.files || !fallback.files[0]) return;
    put(fallback.files[0]);
  });

  snap.addEventListener('click', () => {
    const w = video.videoWidth; const h = video.videoHeight;
    if (!w || !h) return;
    const side = Math.min(w, h);
    const out = Math.min(side, SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = out; canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (dlg.classList.contains('mirror')) { ctx.translate(out, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, out, out);
    canvas.toBlob((b) => {
      if (!b) { say('msgFailed'); return; }
      blob = b;
      if (shot.src) URL.revokeObjectURL(shot.src);
      shot.src = URL.createObjectURL(b);
      show(false);
      say('msgCheck');
      stop();
    }, 'image/jpeg', 0.92);
  });

  retake.addEventListener('click', () => { blob = null; start(); });
  flip.addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; start(); });
  use.addEventListener('click', () => {
    if (!blob) return;
    put(new File([blob], 'camera.jpg', { type: 'image/jpeg' }));
    close();
  });
  $('[data-camera-close]').addEventListener('click', close);
  dlg.addEventListener('close', stop);
  dlg.addEventListener('cancel', stop);

  function put(file) {
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      msg.textContent = dlg.dataset.msgAdded;
      msg.classList.remove('error-text');
    } catch (_) {
      msg.textContent = dlg.dataset.msgFailed;
    }
  }
})();

// Install app. Android and desktop Chrome fire beforeinstallprompt once the app can be installed; the button
// then opens the browser's own install prompt. iPhone and iPad have no prompt, so the button shows the
// Share > Add to Home Screen steps. Nothing shows when the app is already open from the home screen.
(() => {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  }
  if (standalone) return;
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const card = document.querySelector('[data-install-card]');
  const row = document.querySelector('[data-install-row]');
  const help = document.querySelector('[data-install-ios]');
  const LATER = 'gymdesk-install-later';
  let deferred = null;

  const later = () => { try { return Number(localStorage.getItem(LATER) || 0) > Date.now(); } catch { return false; } };
  const show = () => {
    if (row) row.hidden = false;
    if (card && !later()) card.hidden = false;
  };
  const hide = () => {
    if (row) row.hidden = true;
    if (card) card.hidden = true;
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    show();
  });
  window.addEventListener('appinstalled', () => { deferred = null; hide(); });
  if (ios && help) show();

  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-install-btn]')) {
      if (deferred) {
        const prompt = deferred;
        deferred = null;
        prompt.prompt();
        const choice = await prompt.userChoice.catch(() => null);
        if (choice && choice.outcome === 'accepted') hide();
      } else if (ios && help && help.showModal) {
        help.showModal();
      }
    } else if (e.target.closest('[data-install-later]')) {
      // Hide the Home card for a week; the Install app row stays in More.
      try { localStorage.setItem(LATER, String(Date.now() + 7 * 24 * 3600 * 1000)); } catch { /* private mode */ }
      if (card) card.hidden = true;
    } else if (e.target.closest('[data-install-close]') && help) {
      help.close();
    }
  });
})();
