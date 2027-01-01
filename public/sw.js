'use strict';
// GymDesk service worker. It exists so phones can install the app from the browser.
// It stores nothing: every request still goes to the server, so member lists, logins and payments are
// always live. The only thing it adds is a short "you're offline" page when a page can't load at all.
const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline</title></head>
<body style="font-family:system-ui,sans-serif;padding:32px;text-align:center;color:#121316;background:#f4f3f0">
<h1 style="font-size:22px">You're offline</h1><p>Check your internet connection, then try again.</p>
<p><a href="/dashboard" style="color:#0b6b5f">Try again</a></p></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Only plain page loads. Form posts, uploads, photos, scripts and the payment pages go straight
  // to the network with no service worker involved.
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  event.respondWith(fetch(req).catch(() => new Response(OFFLINE, {
    status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })));
});
