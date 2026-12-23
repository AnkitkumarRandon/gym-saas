'use strict';
// Server-rendered pages. Every value goes through html`` which escapes it. `L` is the page language (always 'en').
// Mobile-first: every screen is designed for a phone at the front desk first, then widened for laptops
// (sidebar from 1024px). Colours, type and spacing live in public/style.css.

const fs = require('node:fs');
const path = require('node:path');
const {
  html, raw, fmtDate, fmtDateTime, fmtPhone, inr, addDays,
} = require('./util');
const { memberState, daysLeft } = require('./members');
const { memberText } = require('./reminders');
const { t, monthsText } = require('./i18n');

// Click-to-chat link that opens WhatsApp on the owner's own phone with the renewal reminder already typed.
// Works today with no WhatsApp Business setup and costs nothing per message.
function waRemindLink(gym, m, today) {
  return `https://wa.me/${m.phone}?text=${encodeURIComponent(memberText(gym, m, daysLeft(m, today), today))}`;
}

const brandName = () => process.env.BRAND_NAME || 'GymDesk';

// Member fee autopay: the WhatsApp message with the member's own link to approve autopay.
function autopayLinkText(gym, m, sub, base) {
  const every = sub.months === 1 ? 'every month' : `every ${sub.months} months`;
  return `Hi ${m.name}, you can now pay your ${gym.name} fee by autopay: ${inr(sub.amount)} ${every}, first on ${fmtDate(sub.first_charge)}. `
    + `Approve it once in your UPI app here: ${base}/pay/${sub.link_token} . You can stop it any time from your UPI app.`;
}
const autopayEvery = (sub) => (sub.months === 1 ? 'every month' : `every ${sub.months} months`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// "25 Dec" in the current year, "25 Dec 2027" otherwise: short enough for a phone row.
function shortDate(s, today) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return today && String(y) === today.slice(0, 4) ? `${d} ${MONTHS[m - 1]}` : `${d} ${MONTHS[m - 1]} ${y}`;
}
function dayLabel(today) {
  const [y, m, d] = today.split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MONTHS[m - 1]}`;
}

// Image spots on the public pages. Drop a file at public/photos/<name>.jpg (or .jpeg, .png, .webp) and it
// shows up. Until then visitors see designed artwork; open the page with ?slots=1 to see a labelled box
// at the right size where each photo goes. Listed in README "Images".
const PHOTO_DIR = path.join(__dirname, '..', 'public', 'photos');
const SLOTS = {
  hero: { w: 1200, h: 800, ratio: 'r3x2', what: 'Gym owner at the front desk with a phone, members training behind' },
  'feature-members': { w: 800, h: 600, ratio: 'r4x3', what: 'Taking a new member\'s photo with a phone at reception' },
  'feature-reminders': { w: 800, h: 600, ratio: 'r4x3', what: 'Phone showing a WhatsApp renewal reminder' },
  'feature-desk': { w: 800, h: 600, ratio: 'r4x3', what: 'Laptop on the reception desk with the member list open' },
  login: { w: 900, h: 1200, ratio: 'r3x4', what: 'Gym floor with racks and weights, warm light (shown on laptops beside log in and sign up)' },
};
function photoFile(name) {
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    try {
      const st = fs.statSync(path.join(PHOTO_DIR, `${name}.${ext}`));
      return { ext, v: Math.round(st.mtimeMs) };
    } catch { /* not there yet */ }
  }
  return null;
}
function slot(name, alt = '', { fallback = '', showSlots = false } = {}) {
  const s = SLOTS[name];
  const f = photoFile(name);
  if (f) {
    return html`<img class="photo-slot ${s.ratio}" src="/static/photos/${name}.${f.ext}?v=${f.v}" alt="${alt}" width="${s.w}" height="${s.h}" loading="lazy">`;
  }
  if (showSlots || !fallback) {
    return html`<div class="photo-slot empty-slot ${s.ratio}" role="img" aria-label="${alt}">
    <span><b>IMAGE: ${s.what}</b><br>${s.w} × ${s.h} · public/photos/${name}.jpg</span></div>`;
  }
  return fallback;
}

const ICONS = `<svg xmlns="http://www.w3.org/2000/svg" class="sprite" aria-hidden="true">
<symbol id="i-home" viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-members" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14.5c2.4 0 4 1.5 4.5 4"/></g></symbol>
<symbol id="i-checkin" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="m8 12 3 3 5-6"/></g></symbol>
<symbol id="i-broadcast" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M3.5 10v4h3l8 5V5l-8 5z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5"/></g></symbol>
<symbol id="i-more" viewBox="0 0 24 24"><g fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g></symbol>
<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></symbol>
<symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-wa" viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.8 8.2c.3-.5.7-.5 1-.5h.4c.2 0 .4.1.5.4l.7 1.7c.1.2 0 .5-.1.6l-.5.6c-.1.1-.2.3 0 .5.6 1 1.4 1.8 2.5 2.4.2.1.4.1.5 0l.6-.7c.2-.2.4-.2.6-.1l1.6.8c.2.1.4.3.3.5 0 .9-.7 1.7-1.6 1.8-.8.1-1.8 0-3.6-1.1-1.6-1-2.7-2.6-3.1-3.4-.5-1-.4-2.2.2-3.5z" fill="currentColor"/></symbol>
<symbol id="i-phone" viewBox="0 0 24 24"><path d="M6.6 3.5h2.6l1.4 4-2 1.4a11 11 0 0 0 6.5 6.5l1.4-2 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-camera" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h3l1.6-2.2h5.8L16.5 7h3A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><circle cx="12" cy="13.3" r="3.6"/></g></symbol>
<symbol id="i-upload" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></g></symbol>
<symbol id="i-flip" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/></g></symbol>
<symbol id="i-pause" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6v12M15 6v12"/></g></symbol>
<symbol id="i-play" viewBox="0 0 24 24"><path d="M8 5.5v13l10-6.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-edit" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></g></symbol>
<symbol id="i-back" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-next" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
<symbol id="i-search" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></g></symbol>
<symbol id="i-bolt" viewBox="0 0 24 24"><path d="M13.5 2.5 4.5 14h6l-1 7.5 9-11.5h-6z" fill="currentColor"/></symbol>
<symbol id="i-renew" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20.5V16h-4.5"/></g></symbol>
<symbol id="i-card" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></g></symbol>
<symbol id="i-download" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></g></symbol>
<symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-logout" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14"/><path d="M10 8l-4 4 4 4M6 12h10"/></g></symbol>
<symbol id="i-qr" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1"/></g><g fill="currentColor"><rect x="14" y="14" width="3" height="3"/><rect x="17.5" y="17.5" width="3" height="3"/><rect x="14" y="18.5" width="2" height="2"/><rect x="18.5" y="14" width="2" height="2"/></g></symbol>
<symbol id="i-gift" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5V20h14v-7.5M12 8.5V20"/><path d="M12 8.5C10.5 5 7 4.5 7 6.8 7 8.5 12 8.5 12 8.5zM12 8.5c1.5-3.5 5-4 5-1.7 0 1.7-5 1.7-5 1.7z"/></g></symbol>
<symbol id="i-sleep" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z"/><path d="M15 4h4l-4 4h4"/></g></symbol>
<symbol id="i-inbox" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 13.5 6.5 5h11l2.5 8.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/></g></symbol>
<symbol id="i-print" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="1.5"/><path d="M7 14h10v6.5H7z"/></g></symbol>
<symbol id="i-dumbbell" viewBox="0 0 24 24"><g fill="currentColor"><rect x="1.5" y="9" width="2.5" height="6" rx="1"/><rect x="20" y="9" width="2.5" height="6" rx="1"/><rect x="4.5" y="6.5" width="3.5" height="11" rx="1.2"/><rect x="16" y="6.5" width="3.5" height="11" rx="1.2"/><rect x="8" y="10.8" width="8" height="2.4" rx=".8"/></g></symbol>
</svg>`;
const icon = (name, cls = 'ic') => raw(`<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`);

function layout({
  L, title, gym, csrf, flash, body, waLive, description, active = '', bill = null, headExtra = '', admin = null, bare = false,
}) {
  if (bare) gym = null; // public join page: a member's view, never the owner's menus
  const tab = (href, key, ic, name) => html`<a href="${href}" class="tab-link ${active === name ? 'on' : ''}" ${active === name ? raw('aria-current="page"') : ''}>${icon(ic)}<span>${t(L, key)}</span></a>`;
  const trial = bill && (bill.state === 'trial' || bill.state === 'grace') && active !== 'billing';
  return html`<!doctype html>
<html lang="${L}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#121316">
<meta name="description" content="${description || t(L, 'hero_sub')}">
<title>${title ? `${title} · ` : ''}${gym ? gym.name : brandName()}</title>
<link rel="manifest" href="/static/manifest.webmanifest">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/icon-192.png">
<link rel="preload" href="/static/fonts/mukta-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/teko-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css?v=22">
<script src="/static/app.js?v=9" defer></script>
${headExtra}
</head>
<body class="${gym ? 'app' : 'site'}">
${raw(ICONS)}
<header class="top">
  ${admin ? html`<a class="brand" href="/admin"><span class="brand-mark">${icon('dumbbell')}</span><span class="brand-name">${brandName()} Admin</span></a>
  <nav class="top-nav"><form method="post" action="/admin/logout" class="inline"><input type="hidden" name="_csrf" value="${csrf}"><button class="top-link link">${t(L, 'logout')}</button></form></nav>`
    : html`<a class="brand" href="${gym ? '/dashboard' : '/'}">${gym ? '' : html`<span class="brand-mark">${icon('dumbbell')}</span>`}<span class="brand-name">${gym ? gym.name : brandName()}</span></a>
  ${gym || bare ? '' : html`<nav class="top-nav"><a class="top-link" href="/login">${t(L, 'cta_login')}</a><a class="btn small top-cta" href="/signup">${t(L, 'cta_signup_short')}</a></nav>`}`}
</header>
${trial ? html`<a class="trial-bar ${bill.state}" href="/billing">${icon('bolt')}<span>${bill.state === 'trial' ? t(L, 'bill_banner_trial', { n: bill.daysLeft }) : t(L, 'bill_banner_grace')} <u>${t(L, 'bill_banner_cta')}</u></span></a>` : ''}
<main>
${flash ? html`<div class="flash ${flash.type}" role="status">${flash.text}</div>` : ''}
${body}
</main>
${gym ? html`
<nav class="tabbar" aria-label="Main">
  <a class="side-brand" href="/dashboard"><span class="brand-mark">${icon('dumbbell')}</span><span>${gym.name}</span></a>
  ${tab('/dashboard', 'nav_home', 'home', 'home')}
  ${tab('/members', 'nav_members', 'members', 'members')}
  <a class="tab-add" href="/members/new" aria-label="${t(L, 'add_title')}"><span class="tab-add-btn">${icon('plus')}</span><span>${t(L, 'tab_add')}</span></a>
  ${tab('/checkin', 'nav_checkin', 'checkin', 'checkin')}
  ${tab('/settings', 'nav_more', 'more', 'more')}
  <a class="btn side-add" href="/members/new">${icon('plus')}<span>${t(L, 'add_title')}</span></a>
  ${trial ? html`<a class="side-trial" href="/billing"><b>${bill.state === 'trial' ? t(L, 'side_trial', { n: bill.daysLeft }) : t(L, 'bill_banner_grace')}</b><span>${t(L, 'bill_banner_cta')}</span></a>` : ''}
</nav>` : bare ? html`<footer class="foot bare-foot"><span>${t(L, 'join_powered', { brand: brandName() })}</span></footer>` : html`
<footer class="foot">
  <a class="brand foot-brand" href="/"><span class="brand-mark">${icon('dumbbell')}</span><span class="brand-name">${brandName()}</span></a>
  <nav>
  <a href="/terms">${t(L, 'footer_terms')}</a>
  <a href="/privacy">${t(L, 'footer_privacy')}</a>
  ${process.env.CONTACT_EMAIL ? html`<a href="mailto:${process.env.CONTACT_EMAIL}">${t(L, 'footer_contact')}</a>` : ''}
  </nav>
  <span>© ${new Date().getFullYear()} ${brandName()}</span>
</footer>`}
</body>
</html>`;
}

// Artwork used on the public pages until real photos are added: a phone showing the app, drawn in HTML.
function phoneArt(L) {
  const row = (name, line, cls, btn) => html`<div class="pa-row"><span class="pa-av ${cls}">${name.charAt(0)}</span><span class="pa-txt"><b>${name}</b><i class="${cls}">${line}</i></span><span class="pa-btn ${btn === 'Remind' ? 'wa' : ''}">${btn}</span></div>`;
  return html`<div class="phone-art" aria-hidden="true">
    <div class="pa-screen">
      <div class="pa-top"><b>Iron Den Fitness</b></div>
      <div class="pa-card"><span>Money due</span><b>₹8,400</b><em>from 7 members</em></div>
      <div class="pa-stats"><div><b>142</b><span>Active</span></div><div class="w"><b>9</b><span>Ending</span></div><div class="x"><b>4</b><span>Expired</span></div></div>
      <div class="pa-list">
        ${row('Rahul Sharma', 'Last day today', 'w', 'Renew')}
        ${row('Priya Verma', 'Ends in 2 days', 'w', 'Remind')}
        ${row('Arjun Mehta', 'Ended 3 days ago', 'x', 'Renew')}
      </div>
    </div>
    <div class="pa-toast">${raw('&#10003;')} ${t(L, 'art_toast')}</div>
  </div>`;
}
function featureArt(kind) {
  const art = {
    'feature-members': html`<div class="feat-art fa-members" aria-hidden="true"><span class="fa-ring"><span class="fa-face"></span></span><span class="fa-cam">${icon('camera')}</span></div>`,
    'feature-reminders': html`<div class="feat-art fa-wa" aria-hidden="true"><span class="fa-bubble">Hi Rahul, your membership ends in 2 days. Renew today to keep training! 💪</span><span class="fa-bubble me">Paid ₹800 by UPI ✓</span></div>`,
    'feature-desk': html`<div class="feat-art fa-desk" aria-hidden="true"><span class="fa-laptop"><i></i><i></i><i></i><i></i></span><span class="fa-phone"><i></i><i></i></span></div>`,
  };
  return art[kind];
}

function landing(L, { price = 699, trialDays = 14, showSlots = false } = {}) {
  const feat = (img, n, alt) => html`<li class="feature">${slot(img, alt, { fallback: featureArt(img), showSlots })}<div class="feature-text"><h3>${t(L, `f${n}_t`)}</h3><p>${t(L, `f${n}_d`)}</p></div></li>`;
  return html`
  <section class="hero">
    <div class="hero-in">
      <div class="hero-text">
        <p class="kicker">${icon('bolt')}<span>${t(L, 'hero_kicker')}</span></p>
        <h1>${t(L, 'hero_title')}</h1>
        <p class="lead">${t(L, 'hero_sub')}</p>
        <div class="hero-cta"><a class="btn big" href="/signup">${t(L, 'cta_start', { n: trialDays })}</a><a class="btn big ghost-light" href="/login">${t(L, 'cta_login')}</a></div>
        <p class="hero-note">${t(L, 'hero_note', { price: inr(price) })}</p>
      </div>
      <div class="hero-art">${slot('hero', t(L, 'alt_hero'), { fallback: phoneArt(L), showSlots })}</div>
    </div>
  </section>
  <section class="proof">
    <div><b>30 sec</b><span>${t(L, 'proof_add')}</span></div>
    <div><b>1 tap</b><span>${t(L, 'proof_renew')}</span></div>
    <div><b>0</b><span>${t(L, 'proof_install')}</span></div>
  </section>
  <section class="band">
    <h2 class="band-title">${t(L, 'features_title')}</h2>
    <ul class="features">
      ${feat('feature-members', 1, t(L, 'alt_members'))}
      ${feat('feature-reminders', 2, t(L, 'alt_reminders'))}
      ${feat('feature-desk', 7, t(L, 'alt_desk'))}
    </ul>
  </section>
  <section class="band steps-band">
    <h2 class="band-title">${t(L, 'how_title')}</h2>
    <ol class="steps">${[1, 2, 3].map((n) => html`<li><b>${n}</b><span>${t(L, `how${n}`)}</span></li>`)}</ol>
    <p class="muted also">${t(L, 'also_title')}: ${t(L, 'also_list')}</p>
  </section>
  <section class="band price-band">
    <div class="price-box">
      <p class="kicker">${t(L, 'price_kicker')}</p>
      <div class="price">${inr(price)}<span>/month</span></div>
      <p>${t(L, 'price_line', { n: trialDays })}</p>
      <a class="btn big" href="/signup">${t(L, 'cta_start', { n: trialDays })}</a>
    </div>
  </section>
  <section class="band">
    <h2 class="band-title">${t(L, 'faq_title')}</h2>
    <div class="faq-list">${[1, 2, 3].map((n) => html`<details class="faq"><summary>${t(L, `faq${n}_q`)}</summary><p>${t(L, `faq${n}_a`)}</p></details>`)}</div>
  </section>
  <section class="band end">
    <h2>${t(L, 'end_title')}</h2>
    <a class="btn big" href="/signup">${t(L, 'cta_start', { n: trialDays })}</a>
  </section>`;
}

const errBox = (error) => (error ? html`<div class="flash error" role="alert">${error}</div>` : '');
const authArt = (L) => html`<div class="auth-slogan" aria-hidden="true"><span class="brand-mark">${icon('dumbbell')}</span><p>${t(L, 'slogan_1')}<br>${t(L, 'slogan_2')}<br><em>${t(L, 'slogan_3')}</em></p></div>`;
const authShell = (L, inner) => html`<div class="auth"><div class="auth-form">${inner}</div><div class="auth-art">${slot('login', '', { fallback: authArt(L) })}</div></div>`;

function signupPage({
  L, csrf, values = {}, error,
}) {
  const link = (href, key) => `<a href="${href}">${t(L, key)}</a>`;
  return authShell(L, html`
  <p class="kicker">${icon('bolt')}<span>${t(L, 'signup_kicker')}</span></p>
  <h1>${t(L, 'signup_title')}</h1>
  <p class="muted">${t(L, 'signup_sub')}</p>
  ${errBox(error)}
  <form method="post" action="/signup" class="form">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'gym_name')}<input name="gym_name" required maxlength="80" autocomplete="organization" value="${values.gym_name}"></label>
    <label>${t(L, 'your_name')}<input name="owner_name" required maxlength="60" autocomplete="name" value="${values.owner_name}"></label>
    <label>${t(L, 'your_whatsapp')}<input name="owner_phone" required inputmode="tel" autocomplete="tel" placeholder="98765 43210" value="${values.owner_phone}"></label>
    <label>${t(L, 'email')}<input name="email" type="email" required maxlength="120" autocomplete="email" value="${values.email}"></label>
    <label>${t(L, 'password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <input type="hidden" name="city" value="${values.city}">
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn big">${t(L, 'cta_create')}</button>
    <p class="muted small">${raw(t(L, 'agree_terms', { terms: link('/terms', 'footer_terms'), privacy: link('/privacy', 'footer_privacy') }))}</p>
  </form>
  <p class="switch">${t(L, 'have_account')} <a href="/login">${t(L, 'cta_login')}</a></p>`);
}

function loginPage({
  L, csrf, email, error,
}) {
  return authShell(L, html`
  <h1>${t(L, 'login_title')}</h1>
  <p class="muted">${t(L, 'login_sub')}</p>
  ${errBox(error)}
  <form method="post" action="/login" class="form">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'email')}<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>${t(L, 'password')}<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn big">${t(L, 'cta_login')}</button>
    <a class="small forgot" href="/forgot">${t(L, 'forgot_link')}</a>
  </form>
  <p class="switch">${t(L, 'new_here')} <a href="/signup">${t(L, 'cta_create')}</a></p>`);
}

function forgotPage({
  L, csrf, sent, error,
}) {
  return html`
  <div class="narrow center-page">
  <h1 class="page-title">${t(L, 'forgot_title')}</h1>
  ${errBox(error)}
  ${sent ? html`<div class="flash ok">${t(L, 'forgot_sent')}</div>` : html`
  <form method="post" action="/forgot" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <p class="muted">${t(L, 'forgot_sub')}</p>
    <label>${t(L, 'email')}<input name="email" type="email" required autocomplete="email"></label>
    <button class="btn big">${t(L, 'send_link')}</button>
  </form>`}
  <p class="spaced"><a href="/login">${t(L, 'cta_login')}</a></p>
  </div>`;
}

function resetPage({
  L, csrf, token, error, bad,
}) {
  return html`
  <div class="narrow center-page">
  <h1 class="page-title">${t(L, 'reset_title')}</h1>
  ${bad ? html`<div class="flash error">${t(L, 'reset_bad')}</div><p><a class="btn" href="/forgot">${t(L, 'send_link')}</a></p>` : html`
  ${errBox(error)}
  <form method="post" action="/reset/${token}" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'new_password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <button class="btn big">${t(L, 'save_password')}</button>
  </form>`}
  </div>`;
}

function avatar(m, size = 'sm', st = '') {
  return m.photo
    ? html`<img class="avatar ${size} ${st}" src="/photos/${m.id}?v=${m.photo.slice(0, 6)}" alt="" loading="lazy">`
    : html`<span class="avatar ${size} ${st} empty" aria-hidden="true">${(m.name || '?').trim().charAt(0).toUpperCase()}</span>`;
}

function stateChip(L, st) {
  return html`<span class="chip ${st}">${t(L, `state_${st}`)}</span>`;
}

// One short line per member for lists: fits a 360px phone next to two buttons.
function shortLine(L, m, today, days) {
  const st = memberState(m, today, days);
  const n = daysLeft(m, today);
  if (st === 'paused') return t(L, 'line_paused', { date: shortDate(m.paused_on, today) });
  if (st === 'expired') return n === -1 ? t(L, 'line_ended_yesterday') : t(L, 'line_ended_ago', { n: -n });
  if (n === 0) return t(L, 'line_last_day');
  if (st === 'ending') return n === 1 ? t(L, 'line_ends_tomorrow') : t(L, 'line_ends_in', { n });
  return t(L, 'line_till', { date: shortDate(m.end_date, today) });
}

// The plan a one-tap renew uses: the member's own plan, else one of the same length, else the first plan.
function renewPlan(m, plans) {
  return plans.find((p) => p.id === m.plan_id) || plans.find((p) => p.months === m.plan_months) || plans[0] || null;
}

function quickRenew(L, m, plans, csrf, cls = 'btn small', withIcon = false) {
  const p = renewPlan(m, plans);
  if (!p) return '';
  return html`<form method="post" action="/members/${m.id}/renew" class="inline quick" data-confirm="${t(L, 'renew_confirm', { name: m.name, plan: monthsText(L, p.months), price: inr(p.price) })}">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="plan_id" value="${p.id}">
    <button class="${cls}">${withIcon ? icon('renew') : ''}<span>${t(L, 'renew')}</span></button></form>`;
}

function memberRow(L, m, today, days, extra = '', subText = '') {
  const st = memberState(m, today, days);
  return html`
  <li class="member">
    ${avatar(m, 'sm', st)}
    <div class="grow">
      <a class="name stretched" href="/members/${m.id}">${m.name}</a>
      <div class="sub ${st}">${subText || shortLine(L, m, today, days)}</div>
    </div>
    ${extra || stateChip(L, st)}
  </li>`;
}

const searchBox = (L, { action, q = '', hidden = '', autofocus = false }) => html`
  <form class="search" method="get" action="${action}" role="search">
    ${hidden}
    ${icon('search')}
    <input name="q" type="search" placeholder="${t(L, 'search')}" value="${q}" aria-label="${t(L, 'search')}" enterkeyhint="search" autocomplete="off" ${autofocus ? raw('autofocus') : ''}>
  </form>`;

// Home: plans ending soon, grouped the way owners plan their calls (ended, today, this week, next two weeks).
function renewalsPanel(L, {
  buckets, due, today, days, plans, csrf, remind,
}) {
  const all = buckets[due] || [];
  const list = all.slice(0, 30); // the rest are one tap away in Members
  const total = Object.values(buckets).reduce((a, b) => a + b.length, 0);
  const chip = (key) => html`<a class="due-chip due-${key} ${due === key ? 'on' : ''}" href="/dashboard?due=${key}#renewals" ${due === key ? raw('aria-current="true"') : ''}><span>${t(L, `due_${key}`)}</span><b>${buckets[key].length}</b></a>`;
  return html`<section class="panel dash-main" id="renewals">
    <div class="panel-head"><h2>${t(L, 'renewals_title')}</h2>${total ? html`<span class="count">${total}</span>` : ''}</div>
    <nav class="due-chips" aria-label="${t(L, 'renewals_title')}">${['ended', 'today', 'd3', 'd7', 'd15'].map(chip)}</nav>
    ${list.length
    ? html`<ul class="list">${list.map((m) => memberRow(L, m, today, days, m.autopay === 'on'
      // Autopay will renew this member by itself: no Renew button, so nobody pays twice by mistake.
      ? html`<span class="chip active">Autopay</span>`
      : html`<span class="row-actions">${remind(m)}${quickRenew(L, m, plans, csrf)}</span>`))}</ul>
      ${all.length > list.length ? html`<a class="see-all" href="/members?state=${due === 'ended' ? 'expired' : 'ending'}">${t(L, 'due_see_all', { n: all.length })}</a>` : ''}`
    : html`<p class="empty all-good">${t(L, total ? `due_none_${due}` : 'attention_none')}</p>`}
  </section>`;
}

function dashboard({
  L, gym, today, stats, ending, expired, checkedIn, plans, csrf, total, dues = { amount: 0, count: 0 }, waLive = false,
  buckets = null, due = 'd3', away = null, requests = 0, autopayFailed = [],
}) {
  const days = gym.reminder_days;
  if (!total) {
    return html`
    <section class="welcome">
      <span class="welcome-mark">${icon('dumbbell')}</span>
      <h1>${t(L, 'welcome_title', { name: gym.owner_name })}</h1>
      <p class="muted">${t(L, 'welcome_sub')}</p>
      <a class="btn big" href="/members/new">${icon('plus')}<span>${t(L, 'members_empty_cta')}</span></a>
      <a class="btn big ghost" href="/members/import">${t(L, 'import_cta')}</a>
      <ol class="steps small-steps">
        <li><b>1</b><span><a href="/settings#plans">${t(L, 'welcome_plans')}</a></span></li>
        <li><b>2</b><span>${t(L, 'setup2')}</span></li>
        <li><b>3</b><span>${t(L, 'welcome_step3')}</span></li>
      </ol>
    </section>`;
  }
  const attention = [...expired, ...ending];
  const stat = (key, n, label) => html`<a class="stat ${key}" href="/members?state=${key}"><b>${n}</b><span>${label}</span></a>`;
  const remind = (m) => (waLive ? '' : html`<a class="btn small wa icon-only" href="${waRemindLink(gym, m, today)}" target="_blank" rel="noopener" aria-label="${t(L, 'wa_remind')}: ${m.name}" title="${t(L, 'wa_remind')}">${icon('wa')}</a>`);
  return html`
  <div class="hello">
    <div><p class="eyebrow">${dayLabel(today)}</p><h1 class="page-title">${t(L, 'hello', { name: gym.owner_name })}</h1></div>
    <a class="btn small dark" href="/checkin">${icon('checkin')}<span>${t(L, 'quick_checkin')}</span></a>
  </div>
  <div class="dash">
  <div class="dash-side">
    ${searchBox(L, { action: '/members' })}
    <section class="power-card">
      <div class="pc-main">
        <span class="pc-label">${icon('bolt')}${t(L, 'pc_collect_label')}</span>
        ${dues.count ? html`<a class="dues" href="/members?state=ending"><b>${inr(dues.amount)}</b> <span>${t(L, dues.count === 1 ? 'dues_line_one' : 'dues_line', { n: dues.count })}</span></a>`
    : html`<p class="dues none"><b>${inr(0)}</b> <span>${t(L, 'dues_none')}</span></p>`}
      </div>
      <div class="pc-row">
        <a href="/checkin"><b>${checkedIn}</b><span>${t(L, 'pc_checked')}</span></a>
        <div><b>${inr(stats.collected)}</b><span>${t(L, 'pc_collected')}</span></div>
      </div>
    </section>
    <div class="stats">
      ${stat('active', stats.active, t(L, 'stat_active'))}
      ${stat('ending', stats.ending, t(L, 'state_ending'))}
      ${stat('expired', stats.expired, t(L, 'stat_expired'))}
    </div>
  </div>
  ${buckets ? renewalsPanel(L, {
    buckets, due, today, days, plans, csrf, remind,
  }) : html`<section class="panel dash-main">
    <div class="panel-head"><h2>${t(L, 'attention_title')}</h2>${attention.length ? html`<span class="count">${attention.length}</span>` : ''}</div>
    ${attention.length
    ? html`<ul class="list">${attention.map((m) => memberRow(L, m, today, days, m.autopay === 'on'
      // Autopay will renew this member by itself: no Renew button, so nobody pays twice by mistake.
      ? html`<span class="chip active">Autopay</span>`
      : html`<span class="row-actions">${remind(m)}${quickRenew(L, m, plans, csrf)}</span>`))}</ul>`
    : html`<p class="empty all-good">${t(L, 'attention_none')}</p>`}
  </section>`}
  ${autopayFailed.length ? html`<section class="panel dash-main autopay-failed">
    <div class="panel-head"><h2>Autopay failed</h2><span class="count">${autopayFailed.length}</span></div>
    <ul class="list">${autopayFailed.map(({ m, sub }) => memberRow(L, m, today, days, html`<span class="row-actions">${remind(m)}</span>`,
    `${shortDate(sub.failed_on, today)}: ${sub.fail_reason || 'Charge failed'}`))}</ul>
  </section>` : ''}
  <div class="dash-extra">
    ${requests ? html`<a class="nudge req" href="/members/requests">${icon('inbox')}<span><b>${t(L, requests === 1 ? 'req_nudge_one' : 'req_nudge', { n: requests })}</b><em>${t(L, 'req_nudge_sub')}</em></span>${icon('next')}</a>` : ''}
    ${away && away.length ? html`<a class="nudge away" href="/members?state=away">${icon('sleep')}<span><b>${t(L, away.length === 1 ? 'away_nudge_one' : 'away_nudge', { n: away.length })}</b><em>${t(L, 'away_nudge_sub')}</em></span>${icon('next')}</a>` : ''}
    ${waLive ? '' : html`<a class="notice" href="/settings#whatsapp">${icon('wa')}<span>${t(L, 'test_mode_short')}</span></a>`}
    <a class="link-card" href="/settings/poster">${icon('qr')}<span>${t(L, 'poster_link')}</span>${icon('next')}</a>
    <a class="link-card" href="/broadcast">${icon('broadcast')}<span>${t(L, 'broadcast_link')}</span>${icon('next')}</a>
  </div>
  </div>`;
}

// "Not seen" rows: last visit and a WhatsApp nudge typed in the owner's words, sent from their own phone.
function awayRow(L, gym, { m, last, since }, today) {
  const text = t(L, 'away_wa', {
    name: m.name.split(' ')[0], gym: gym.name, n: since,
  });
  return html`<li class="member">
    ${avatar(m, 'sm', 'active')}
    <div class="grow">
      <a class="name stretched" href="/members/${m.id}">${m.name}</a>
      <div class="sub away">${last ? t(L, 'away_line', { n: since }) : t(L, 'away_never')}</div>
    </div>
    <span class="row-actions"><a class="btn small wa icon-only" href="https://wa.me/${m.phone}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener" aria-label="${t(L, 'away_wa_label')}: ${m.name}" title="${t(L, 'away_wa_label')}">${icon('wa')}</a></span>
  </li>`;
}

function membersPage({
  L, gym, members, today, state, q, counts, total, away = null, showAway = false,
}) {
  const tab = (key, label) => html`<a class="tab ${key} ${state === key ? 'on' : ''}" href="/members?state=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}" ${state === key ? raw('aria-current="true"') : ''}>${label} <span>${counts[key]}</span></a>`;
  return html`
  <div class="head-row"><h1 class="page-title">${t(L, 'members_title')} <span class="title-count">${total}</span></h1><a class="btn small ghost" href="/members/import">${icon('upload')}<span>${t(L, 'import_short')}</span></a></div>
  <div class="sticky-tools">
  ${searchBox(L, { action: '/members', q, hidden: html`<input type="hidden" name="state" value="${state}">` })}
  <div class="tabs">
    ${tab('all', t(L, 'tab_all'))}${tab('active', t(L, 'state_active'))}${tab('ending', t(L, 'state_ending'))}${tab('expired', t(L, 'state_expired'))}${tab('paused', t(L, 'state_paused'))}${showAway ? tab('away', t(L, 'tab_away')) : ''}
  </div>
  </div>
  ${state === 'away' ? html`<p class="muted small">${t(L, 'away_hint')}</p>${away && away.length ? html`<ul class="list cards">${away.map((a) => awayRow(L, gym, a, today))}</ul>` : html`<p class="empty all-good">${t(L, 'away_none')}</p>`}`
    : members.length ? html`<ul class="list cards">${members.map((m) => memberRow(L, m, today, gym.reminder_days))}</ul>`
    : total ? html`<p class="empty">${t(L, 'members_none_match')}</p>`
      : html`<div class="empty-art"><span class="welcome-mark">${icon('members')}</span><p>${t(L, 'members_empty')}</p><a class="btn" href="/members/new">${t(L, 'members_empty_cta')}</a></div>`}`;
}

function planOption(L, p, selected) {
  return html`<option value="${p.id}" ${selected ? raw('selected') : ''}>${p.name}: ${monthsText(L, p.months)}, ${inr(p.price)}</option>`;
}

function photoPicker(L, member) {
  return html`
    <div class="photo-pick" data-photo-box>
      ${member ? avatar(member, 'lg') : html`<span class="avatar lg empty" aria-hidden="true">${icon('camera')}</span>`}
      <div class="photo-btns">
        <button type="button" class="btn" data-camera-open>${icon('camera')}<span>${t(L, 'take_photo')}</span></button>
        <label class="btn ghost file-btn">${icon('upload')}<span>${t(L, 'upload_photo')}</span><input type="file" name="photo" accept="image/*" data-photo-input></label>
      </div>
      <span class="small error-text" data-camera-msg role="status"></span>
      <input type="file" accept="image/*" capture="user" class="camera-fallback" tabindex="-1" aria-hidden="true" data-camera-fallback>
    </div>
    <dialog class="camera" data-camera aria-label="${t(L, 'take_photo')}"
      data-msg-ready="${t(L, 'camera_ready')}" data-msg-check="${t(L, 'camera_check')}" data-msg-denied="${t(L, 'camera_denied')}"
      data-msg-none="${t(L, 'camera_none')}" data-msg-failed="${t(L, 'camera_failed')}" data-msg-added="${t(L, 'camera_added')}">
      <div class="camera-view">
        <video data-camera-video playsinline muted autoplay></video>
        <img data-camera-shot alt="" hidden>
        <span class="camera-frame" aria-hidden="true"></span>
      </div>
      <p class="camera-note small" data-camera-note>${t(L, 'camera_starting')}</p>
      <div class="camera-bar">
        <button type="button" class="btn ghost-light small" data-camera-close>${t(L, 'cancel')}</button>
        <button type="button" class="shutter" data-camera-snap aria-label="${t(L, 'capture')}"></button>
        <button type="button" class="btn ghost-light small" data-camera-flip hidden>${icon('flip')}<span>${t(L, 'switch_camera')}</span></button>
        <button type="button" class="btn ghost-light small" data-camera-retake hidden>${t(L, 'retake')}</button>
        <button type="button" class="btn small" data-camera-use hidden>${t(L, 'use_photo')}</button>
      </div>
    </dialog>`;
}

function memberForm({
  L, csrf, plans, member, values = {}, error, today,
}) {
  const v = { join_date: today, ...member, ...values };
  const editing = Boolean(member);
  const chosen = String(v.plan_id || (plans[0] && plans[0].id));
  return html`
  <div class="narrow">
  <a class="back" href="${editing ? `/members/${member.id}` : '/members'}">${icon('back')}<span>${editing ? member.name : t(L, 'members_title')}</span></a>
  <h1 class="page-title">${editing ? t(L, 'edit_title', { name: member.name }) : t(L, 'add_title')}</h1>
  ${errBox(error)}
  <form method="post" enctype="multipart/form-data" class="form member-form"
        action="${editing ? `/members/${member.id}/edit` : '/members'}?_csrf=${encodeURIComponent(csrf)}">
    <section class="form-card photo-card">${photoPicker(L, member)}</section>
    <section class="form-card">
      <label>${t(L, 'full_name')}<input name="name" required maxlength="80" autocomplete="off" autocapitalize="words" value="${v.name}"></label>
      <label>${t(L, 'whatsapp_no')}<input name="phone" required inputmode="tel" placeholder="98765 43210" value="${v.phone ? fmtPhone(v.phone) : v.phone_raw}"></label>
      ${editing ? html`<label>${t(L, 'valid_till_label')}<input name="end_date" type="date" required value="${v.end_date}"></label>
      <label>${t(L, 'notes')}<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>` : ''}
    </section>
    ${editing ? '' : html`
    <section class="form-card">
    <fieldset class="plans">
      <legend>${t(L, 'plan')}</legend>
      ${plans.map((p) => html`<label class="plan-pick"><input type="radio" name="plan_id" value="${p.id}" ${String(p.id) === chosen ? raw('checked') : ''} required>
        <span><b>${monthsText(L, p.months)}</b><em>${inr(p.price)}</em></span></label>`)}
    </fieldset>
    <details class="more" ${values.fee_raw || values.notes || (values.join_date && values.join_date !== today) ? raw('open') : ''}>
      <summary>${t(L, 'more_options')}</summary>
      <label>${t(L, 'join_date')}<input name="join_date" type="date" required value="${v.join_date}"></label>
      <label>${t(L, 'fee_paid')}<input name="fee" type="number" inputmode="numeric" min="0" max="1000000" step="1" placeholder="${t(L, 'fee_hint')}" value="${v.fee_raw}"></label>
      <label>${t(L, 'notes')}<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>
    </details>
    </section>`}
    <div class="form-actions"><button class="btn big">${editing ? t(L, 'save_changes') : t(L, 'add_title')}</button></div>
  </form>
  </div>`;
}

function autopayCard(L, gym, m, plans, csrf, { sub, ready, base, firstCharge }) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const running = sub && ['ACTIVE', 'BANK_APPROVAL_PENDING', 'ON_HOLD', 'INITIALIZED'].includes(sub.status);
  const failed = running && sub.failed_on && (!sub.last_paid_on || sub.failed_on >= sub.last_paid_on);
  const stop = html`<form method="post" action="/members/${m.id}/autopay/cancel" class="inline" data-confirm="Stop autopay for ${m.name}? No more charges will be taken.">${hidden}<button class="link danger">Stop autopay</button></form>`;
  const check = html`<form method="post" action="/members/${m.id}/autopay/check" class="inline">${hidden}<button class="btn small ghost">Check now</button></form>`;
  if (running && (sub.status === 'INITIALIZED' || sub.status === 'BANK_APPROVAL_PENDING')) {
    const link = `${base}/pay/${sub.link_token}`;
    return html`<section class="card autopay pending" id="autopay">
      <h3>${icon('card')}<span>Autopay: waiting for ${m.name}</span></h3>
      <p class="small">${inr(sub.amount)} ${autopayEvery(sub)}, first charge on ${fmtDate(sub.first_charge)}. ${m.name} has to approve it once in their UPI app.</p>
      <a class="btn wa wide" href="https://wa.me/${m.phone}?text=${encodeURIComponent(autopayLinkText(gym, m, sub, base))}" target="_blank" rel="noopener">${icon('wa')}<span>Send link on WhatsApp</span></a>
      <p class="muted small copy-line">Link: <span>${link}</span></p>
      <div class="row-actions">${check}${stop}</div>
    </section>`;
  }
  if (running) {
    return html`<section class="card autopay ${failed ? 'failed' : 'on'}" id="autopay">
      <h3>${icon('card')}<span>${failed ? 'Autopay: last charge failed' : 'Autopay on'}</span></h3>
      <p class="small">${inr(sub.amount)} ${autopayEvery(sub)}. ${sub.status === 'ON_HOLD' ? 'Cashfree has put it on hold.' : `Next charge around ${fmtDate(addDays(m.end_date, 1))}.`}</p>
      ${failed ? html`<p class="small error-text">${fmtDate(sub.failed_on)}: ${sub.fail_reason || 'Charge failed'}. Cashfree may try again; collect by hand if it doesn't.</p>` : ''}
      ${sub.last_paid_on ? html`<p class="muted small">Last paid by autopay on ${fmtDate(sub.last_paid_on)}.</p>` : ''}
      <div class="row-actions">${check}${stop}</div>
    </section>`;
  }
  if (!ready) return '';
  if (m.status === 'paused') return '';
  const p = renewPlan(m, plans);
  return html`<details class="more autopay-setup" id="autopay">
    <summary>Set up autopay</summary>
    <form method="post" action="/members/${m.id}/autopay" class="form">
      ${hidden}
      <label>Plan<select name="plan_id">${plans.filter((x) => x.price > 0).map((x) => planOption(L, x, p && x.id === p.id))}</select></label>
      <label>Member's email (optional)<input name="email" type="email" maxlength="120" placeholder="Cashfree sends payment notices here"></label>
      <p class="muted small">First charge on ${fmtDate(firstCharge)}, then again each time the plan ends. Money goes to your own Cashfree account. If you leave the email empty, your email is used.</p>
      <button class="btn">Make autopay link</button>
    </form>
  </details>`;
}

function memberPage({
  L, gym, m, today, csrf, payments, plans, checkins, waLive = false, autopay = null,
}) {
  const st = memberState(m, today, gym.reminder_days);
  const left = daysLeft(m, today);
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const p = renewPlan(m, plans);
  const post = (action, label, cls = 'btn ghost') => html`<form method="post" action="/members/${m.id}/${action}" class="inline">${hidden}<button class="${cls}">${label}</button></form>`;
  let status = '';
  if (st === 'paused') status = t(L, 'paused_since', { date: fmtDate(m.paused_on) });
  else if (st === 'expired') status = t(L, 'expired_on', { date: fmtDate(m.end_date) });
  else status = `${t(L, 'valid_till_label')} ${fmtDate(m.end_date)}`;
  // The big number on the profile card.
  let big = ''; let bigLabel = '';
  if (st === 'paused') { big = '||'; bigLabel = t(L, 'state_paused'); } else if (left < 0) { big = String(-left); bigLabel = t(L, -left === 1 ? 'big_day_ago' : 'big_days_ago'); } else if (left === 0) { big = '0'; bigLabel = t(L, 'last_day'); } else { big = String(left); bigLabel = t(L, left === 1 ? 'big_day_left' : 'big_days_left'); }
  let main = '';
  if (st === 'paused') main = post('resume', html`${icon('play')}<span>${t(L, 'resume')}</span>`, 'btn big');
  else if (st === 'expired' || st === 'ending') main = p ? quickRenew(L, m, plans, csrf, 'btn big', true) : '';
  const apSub = autopay && autopay.sub;
  const apRunning = Boolean(apSub && ['ACTIVE', 'BANK_APPROVAL_PENDING', 'ON_HOLD', 'INITIALIZED'].includes(apSub.status));
  const apOn = apRunning && apSub.status === 'ACTIVE' && !(apSub.failed_on && (!apSub.last_paid_on || apSub.failed_on >= apSub.last_paid_on));
  if (apOn && st === 'ending') main = html`<p class="done-badge">${icon('card')}<span>Autopay renews on ${fmtDate(addDays(m.end_date, 1))}</span></p>`;
  const visitedToday = checkins.some((c) => c.day === today);
  if (st === 'active') {
    main = visitedToday ? html`<p class="done-badge">${icon('checkin')}<span>${t(L, 'visited_today')}</span></p>`
      : post('checkin', html`${icon('checkin')}<span>${t(L, 'checkin_today')}</span>`, 'btn big');
  }
  return html`
  <a class="back" href="/members">${icon('back')}<span>${t(L, 'members_title')}</span></a>
  <div class="split">
  <div class="split-main">
    <section class="profile ${st}">
      ${avatar(m, 'lg', st)}
      <div class="profile-text">
        <h1>${m.name}</h1>
        <p class="status">${stateChip(L, st)} <span>${status}</span></p>
      </div>
      <div class="profile-big"><b>${big}</b><span>${bigLabel}</span></div>
    </section>
    <div class="primary">${main}
      ${p && !apOn && (st === 'expired' || st === 'ending') ? html`<p class="muted small">${t(L, 'renew_will', { plan: monthsText(L, p.months), price: inr(p.price) })}</p>` : ''}
      ${st === 'paused' ? html`<p class="muted small">${t(L, 'resume_hint')}</p>` : ''}
    </div>
    <div class="quick-actions">
      ${(st === 'ending' || st === 'expired') && !waLive && !apOn
    ? html`<a class="qa wa" href="${waRemindLink(gym, m, today)}" target="_blank" rel="noopener">${icon('wa')}<span>${t(L, 'wa_remind')}</span></a>`
    : html`<a class="qa wa" href="https://wa.me/${m.phone}" target="_blank" rel="noopener">${icon('wa')}<span>${t(L, 'whatsapp')}</span></a>`}
      ${(st === 'ending' || st === 'expired') && waLive && !apOn ? html`<form method="post" action="/members/${m.id}/remind" class="inline">${hidden}<button class="qa">${icon('broadcast')}<span>${t(L, 'remind_short')}</span></button></form>` : ''}
      <a class="qa" href="tel:+${m.phone}">${icon('phone')}<span>${t(L, 'call')}</span></a>
      ${(st === 'active' || st === 'ending') && !apRunning ? html`<form method="post" action="/members/${m.id}/pause" class="inline">${hidden}<button class="qa">${icon('pause')}<span>${t(L, 'pause_short')}</span></button></form>` : ''}
      <a class="qa" href="/members/${m.id}/edit">${icon('edit')}<span>${t(L, 'edit')}</span></a>
    </div>
  </div>
  <div class="split-side">
    ${autopay ? autopayCard(L, gym, m, plans, csrf, autopay) : ''}
    <dl class="facts">
      <dt>${t(L, 'whatsapp_no')}</dt><dd>${fmtPhone(m.phone)}</dd>
      <dt>${t(L, 'plan')}</dt><dd>${monthsText(L, m.plan_months)}, ${inr(m.fee)}</dd>
      <dt>${t(L, 'valid_till_label')}</dt><dd>${fmtDate(m.end_date)}</dd>
      <dt>${t(L, 'joined')}</dt><dd>${fmtDate(m.join_date)}</dd>
      ${m.notes ? html`<dt>${t(L, 'notes')}</dt><dd>${m.notes}</dd>` : ''}
    </dl>
    ${st === 'paused' ? '' : html`
    <details class="more">
      <summary>${t(L, 'renew_other')}</summary>
      <form method="post" action="/members/${m.id}/renew" class="form">
        ${hidden}
        <label>${t(L, 'plan')}<select name="plan_id">${plans.map((x) => planOption(L, x, p && x.id === p.id))}</select></label>
        <label>${t(L, 'amount_received')}<input name="amount" type="number" inputmode="numeric" min="0" max="1000000" step="1" placeholder="${t(L, 'plan_price')}"></label>
        <button class="btn">${t(L, 'renew_btn')}</button>
        <p class="muted small">${m.end_date >= today ? t(L, 'renew_from', { date: fmtDate(addDays(m.end_date, 1)) }) : t(L, 'renew_today')}</p>
      </form>
    </details>`}
    <details class="more">
      <summary>${icon('gift')}<span>${t(L, 'extend_title')}</span></summary>
      <p class="muted small">${t(L, 'extend_sub')}</p>
      <div class="extend-quick">${[3, 7, 15].map((n) => html`<form method="post" action="/members/${m.id}/extend" class="inline" data-confirm="${t(L, 'extend_confirm', { n, name: m.name, date: fmtDate(addDays(m.end_date, n)) })}">${hidden}<input type="hidden" name="days" value="${n}"><button class="btn small ghost">+${n} ${t(L, 'days_word')}</button></form>`)}</div>
      <form method="post" action="/members/${m.id}/extend" class="form extend-custom">
        ${hidden}
        <label>${t(L, 'extend_custom')}<input name="days" type="number" inputmode="numeric" min="1" max="90" required placeholder="10"></label>
        <button class="btn small">${t(L, 'extend_btn')}</button>
      </form>
    </details>
    <details class="more">
      <summary>${t(L, 'history')}</summary>
      <h3>${t(L, 'payments')}</h3>
      ${payments.length ? html`<ul class="list plain pay-list">${payments.map((x) => html`<li><span>${fmtDate(x.paid_on)}<em>${monthsText(L, x.months)}${x.note ? html` · ${x.note}` : ''}</em></span><b>${inr(x.amount)}</b></li>`)}</ul>`
    : html`<p class="empty">${t(L, 'no_payments')}</p>`}
      <h3>${t(L, 'last_visits')}</h3>
      ${checkins.length ? html`<p class="visits">${checkins.map((c) => html`<span>${shortDate(c.day, today)}</span>`)}</p>` : html`<p class="empty">${t(L, 'no_visits')}</p>`}
    </details>
    <form method="post" action="/members/${m.id}/delete" class="danger-zone" data-confirm="${t(L, 'confirm_delete')}">
      ${hidden}<button class="link danger">${t(L, 'delete_member')}</button>
    </form>
  </div>
  </div>`;
}

function checkinPage({
  L, members, today, csrf, q, done, more = 0,
}) {
  return html`
  <div class="head-row"><h1 class="page-title">${t(L, 'checkin_title')}</h1><span class="pill-count">${icon('checkin')}<b>${done.size}</b> ${t(L, 'checkin_in_today')}</span></div>
  <p class="muted small checkin-hint">${t(L, 'checkin_hint')}</p>
  <div class="sticky-tools">${searchBox(L, { action: '/checkin', q, autofocus: true })}</div>
  ${members.length ? html`<ul class="list cards checkin-list">
    ${members.map((m) => {
    const st = memberState(m, today);
    return html`<li class="member ${done.has(m.id) ? 'is-in' : ''}">
      ${avatar(m, 'md', st)}
      <div class="grow"><a class="name stretched" href="/members/${m.id}">${m.name}</a><div class="sub">${fmtPhone(m.phone)}</div></div>
      ${done.has(m.id) ? html`<span class="chip active in-chip">${raw('&#10003;')} ${t(L, 'in_word')}</span>`
    : st === 'expired' || st === 'paused' ? stateChip(L, st)
      : html`<form method="post" action="/members/${m.id}/checkin?back=checkin" class="quick"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn small">${t(L, 'checkin_btn')}</button></form>`}
    </li>`;
  })}
  </ul>${more ? html`<p class="muted small">${t(L, 'checkin_more', { n: more })}</p>` : ''}` : html`<p class="empty">${q ? t(L, 'members_none_match') : t(L, 'members_empty')}</p>`}`;
}

function broadcastPage({
  L, csrf, counts, gym, waLive, allowance = null,
}) {
  return html`
  <div class="narrow">
  <h1 class="page-title">${t(L, 'broadcast_title')}</h1>
  <p class="muted">${t(L, 'broadcast_sub')}</p>
  <form method="post" action="/broadcast" class="form card" data-confirm="${t(L, 'confirm_broadcast')}">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'message')}<textarea name="message" required maxlength="900" rows="5"></textarea></label>
    <label>${t(L, 'send_to')}
      <select name="audience">
        <option value="current">${t(L, 'aud_current', { n: counts.current })}</option>
        <option value="all">${t(L, 'aud_all', { n: counts.all })}</option>
        <option value="expired">${t(L, 'aud_expired', { n: counts.expired })}</option>
      </select>
    </label>
    <p class="muted small">${t(L, 'broadcast_prefix', { gym: gym.name })} ${waLive ? '' : t(L, 'test_mode_note')}</p>
    ${allowance ? html`<p class="muted small">${t(L, 'broadcast_left', { left: allowance.left, limit: allowance.limit, date: fmtDate(allowance.resets) })}</p>` : ''}
    <button class="btn">${t(L, 'send_broadcast')}</button>
  </form>
  </div>`;
}

function messagesPage({ L, messages }) {
  return html`
  <h1 class="page-title">${t(L, 'messages_title')}</h1>
  <p class="muted">${t(L, 'messages_sub')}</p>
  ${messages.length ? html`<ul class="list plain msgs">${messages.map((x) => html`
    <li>
      <div class="small"><b>${t(L, `kind_${x.kind}`)}</b> · ${fmtPhone(x.to_phone)} · ${fmtDateTime(x.created_at)}
        <span class="chip ${x.status === 'sent' ? 'active' : x.status === 'failed' ? 'expired' : 'paused'}">${t(L, `st_${x.status}`)}</span></div>
      <div class="body">${x.body}</div>
      ${x.error ? html`<div class="small error-text">${x.error}</div>` : ''}
    </li>`)}</ul>` : html`<p class="empty">${t(L, 'messages_none')}</p>`}`;
}

function settingsPage({
  L, gym, plans, csrf, waLive, isAdmin, billingOn, memberPay = null,
}) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  return html`
  <h1 class="page-title">${t(L, 'nav_more')}</h1>
  <ul class="menu">
    ${billingOn ? html`<li><a href="/billing">${icon('card')}<span>${t(L, 'nav_billing')}</span>${icon('next', 'ic chev')}</a></li>` : ''}
    <li><a href="/broadcast">${icon('broadcast')}<span>${t(L, 'nav_broadcast')}</span>${icon('next', 'ic chev')}</a></li>
    <li><a href="/settings/poster">${icon('qr')}<span>${t(L, 'poster_title')}</span>${icon('next', 'ic chev')}</a></li>
    <li><a href="/members/requests">${icon('inbox')}<span>${t(L, 'req_title')}</span>${icon('next', 'ic chev')}</a></li>
    <li><a href="/members/import">${icon('upload')}<span>${t(L, 'import_cta')}</span>${icon('next', 'ic chev')}</a></li>
    <li><a href="/messages">${icon('chat')}<span>${t(L, 'nav_messages')}</span>${icon('next', 'ic chev')}</a></li>
    <li><a href="/members.csv">${icon('download')}<span>${t(L, 'export_csv')}</span>${icon('next', 'ic chev')}</a></li>
    ${isAdmin ? html`<li><a href="/admin">${icon('shield')}<span>Admin</span>${icon('next', 'ic chev')}</a></li>` : ''}
    <li><form method="post" action="/logout">${hidden}<button>${icon('logout')}<span>${t(L, 'logout')}</span></button></form></li>
  </ul>
  <h2>${t(L, 'settings_title')}</h2>
  <div class="settings-grid">
  <section>
  <h3>${t(L, 'gym_details')}</h3>
  <form method="post" action="/settings" class="form card">
    ${hidden}
    <label>${t(L, 'gym_name')}<input name="name" required maxlength="80" value="${gym.name}"></label>
    <label>${t(L, 'city')}<input name="city" maxlength="60" value="${gym.city}"></label>
    <label>${t(L, 'address')}<textarea name="address" maxlength="300" rows="2">${gym.address}</textarea></label>
    <label>${t(L, 'your_name')}<input name="owner_name" required maxlength="60" value="${gym.owner_name}"></label>
    <label>${t(L, 'your_whatsapp')}<input name="owner_phone" required inputmode="tel" value="${fmtPhone(gym.owner_phone)}"></label>
    <label>${t(L, 'reminder_days')}<input name="reminder_days" type="number" inputmode="numeric" min="1" max="15" required value="${gym.reminder_days}"></label>
    <button class="btn">${t(L, 'save')}</button>
  </form>
  </section>
  <section>
  <h3 id="plans">${t(L, 'plans_title')}</h3>
  <form method="post" action="/settings/plans" class="form card">
    ${hidden}
    ${plans.map((p) => html`
    <div class="plan-row">
      <input type="hidden" name="id" value="${p.id}">
      <input name="pname" maxlength="40" value="${p.name}" aria-label="${t(L, 'plan')}">
      <input name="months" type="number" min="1" max="36" value="${p.months}" aria-label="Months">
      <input name="price" type="number" min="0" max="1000000" value="${p.price}" aria-label="Price">
    </div>`)}
    <div class="plan-row">
      <input type="hidden" name="id" value="new">
      <input name="pname" maxlength="40" placeholder="${t(L, 'new_plan')}">
      <input name="months" type="number" min="1" max="36" placeholder="1">
      <input name="price" type="number" min="0" max="1000000" placeholder="₹">
    </div>
    <p class="muted small">${t(L, 'plans_hint')}</p>
    <button class="btn">${t(L, 'save_plans')}</button>
  </form>
  </section>
  <section>
  <h3 id="whatsapp">${t(L, 'wa_title')}</h3>
  <div class="card wa-card ${waLive ? 'live' : 'test'}">
    <p><b>${waLive ? t(L, 'wa_live') : t(L, 'wa_test')}</b></p>
    <p class="muted small">${waLive ? t(L, 'wa_live_sub') : t(L, 'wa_test_sub')}</p>
    <form method="post" action="/settings/test-message">${hidden}<button class="btn ghost">${t(L, 'send_test')}</button></form>
  </div>
  </section>
  ${memberPay ? html`<section>
  <h3 id="autopay">Member autopay</h3>
  <div class="card autopay-settings">
    <p><b>${memberPay.connected ? (memberPay.on ? 'On' : 'Linked, switched off') : 'Not set up'}</b>${memberPay.connected ? html` · ${memberPay.env === 'production' ? 'live money' : 'test mode'}` : ''}</p>
    <p class="muted small">Members approve UPI Autopay once, and their fee is taken each time their plan ends. The money goes from Cashfree straight to your bank. ${brandName()} never holds it.</p>
    <form method="post" action="/settings/autopay" class="form">
      ${hidden}
      <label>Cashfree App ID<input name="cf_app_id" maxlength="100" autocomplete="off" value="${gym.cf_app_id || ''}"></label>
      <label>Cashfree Secret key<input name="cf_secret" type="password" maxlength="200" autocomplete="new-password" placeholder="${memberPay.connected ? 'Saved. Leave empty to keep it' : 'From Cashfree: Developers > API Keys'}"></label>
      <label>Keys are for<select name="cf_env"><option value="sandbox" ${memberPay.env !== 'production' ? raw('selected') : ''}>Test (sandbox)</option><option value="production" ${memberPay.env === 'production' ? raw('selected') : ''}>Live money (production)</option></select></label>
      <label class="check"><input type="checkbox" name="member_pay_on" value="1" ${memberPay.on ? raw('checked') : ''}> Let members pay by autopay</label>
      <button class="btn">Save</button>
    </form>
    <p class="muted small">In Cashfree, add this webhook for Subscriptions so payments show up at once (otherwise they show up within a day):</p>
    <p class="small copy-line"><span>${memberPay.webhookUrl}</span></p>
    ${memberPay.connected ? html`<form method="post" action="/settings/autopay/unlink" data-confirm="Unlink your Cashfree account?">${hidden}<button class="link danger">Unlink Cashfree</button></form>` : ''}
  </div>
  </section>` : ''}
  <section>
  <h3>${t(L, 'security_title')}</h3>
  <form method="post" action="/settings/password" class="form card">
    ${hidden}
    <label>${t(L, 'current_password')}<input name="current" type="password" required autocomplete="current-password"></label>
    <label>${t(L, 'new_password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <button class="btn">${t(L, 'change_password')}</button>
  </form>
  <form method="post" action="/settings/logout-all" class="spaced">${hidden}<button class="btn ghost">${t(L, 'logout_all')}</button></form>
  </section>
  </div>
`;
}

function billingPage({
  L, csrf, bill, gym, price, enabled,
}) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const st = gym.sub_status || '';
  const running = ['ACTIVE', 'BANK_APPROVAL_PENDING', 'ON_HOLD'].includes(st);
  let line = '';
  if (!enabled) line = t(L, 'bill_off');
  else if (st === 'BANK_APPROVAL_PENDING' || st === 'INITIALIZED') line = t(L, 'bill_pending');
  else if (bill.state === 'active' && st === 'CANCELLED') line = t(L, 'bill_cancelled', { date: fmtDate(bill.paidUntil) });
  else if (bill.state === 'active') line = t(L, 'bill_active', { date: fmtDate(bill.paidUntil) });
  else if (bill.state === 'trial') line = t(L, 'bill_trial', { date: fmtDate(bill.trialEnd), n: bill.daysLeft });
  else if (bill.state === 'grace') line = t(L, 'bill_grace', { date: fmtDate(bill.graceEnd) });
  else line = t(L, 'bill_locked');
  return html`
  <div class="mid">
  <h1 class="page-title">${t(L, 'bill_title')}</h1>
  <section class="price-card">
    <div class="price">${inr(price)}<span>/month</span></div>
    <p>${t(L, 'bill_sub')}</p>
  </section>
  <p class="bill-line ${bill.state || ''}">${line}</p>
  ${enabled && st ? html`<p class="muted small">${t(L, 'bill_status', { status: st.replace(/_/g, ' ').toLowerCase() })}</p>` : ''}
  ${enabled && bill.state === 'trial' && !running ? html`<p class="muted">${t(L, 'bill_trial_cta')}</p>` : ''}
  ${enabled && !running ? html`<form method="post" action="/billing/start">${hidden}<button class="btn big plate wide">${t(L, 'bill_start')}</button></form>` : ''}
  ${enabled && running ? html`<form method="post" action="/billing/cancel" class="danger-zone" data-confirm="${t(L, 'bill_cancel_confirm')}">${hidden}<button class="link danger">${t(L, 'bill_cancel')}</button></form>` : ''}
  </div>`;
}

function memberPayPage({
  gym, member, sub, production, canOpen,
}) {
  const first = String(member.name).split(' ')[0];
  let body;
  if (sub.status === 'ACTIVE') {
    body = html`<p class="bill-line active">Autopay is on. ${inr(sub.amount)} will be paid ${autopayEvery(sub)}, from ${fmtDate(sub.first_charge)}.</p>
      <p class="muted small">You can stop it any time from your UPI app (Autopay or Mandates section).</p>`;
  } else if (canOpen) {
    body = html`<div class="checkout" data-cf-auto="0" data-cf-session="${sub.session_id}" data-cf-mode="${production ? 'production' : 'sandbox'}">
      <p>Approve once in your UPI app. ₹1 is taken to check your account and given back.</p>
      <button class="btn big plate wide" data-cf-open>Set up autopay</button>
      <p class="error-text small" data-cf-error></p>
    </div>`;
  } else {
    body = html`<p class="bill-line">This link no longer works. Please ask ${gym.name} for a new one.</p>`;
  }
  return html`
  <div class="narrow center pay-page">
    <p class="eyebrow">${gym.name}</p>
    <h1>Hi ${first}</h1>
    <section class="price-card">
      <div class="price">${inr(sub.amount)}<span>${sub.months === 1 ? '/month' : ` / ${sub.months} months`}</span></div>
      <p>Your gym fee, paid by itself ${autopayEvery(sub)}. First payment on ${fmtDate(sub.first_charge)}.</p>
    </section>
    ${body}
    <p class="muted small">Payments go to ${gym.name} through Cashfree Payments.</p>
  </div>`;
}

function checkoutPage({ L, sessionId, production }) {
  return html`
  <div class="narrow center checkout" data-cf-session="${sessionId}" data-cf-mode="${production ? 'production' : 'sandbox'}">
    <h1>${t(L, 'bill_title')}</h1>
    <p>${t(L, 'bill_redirect')}</p>
    <p class="muted small">${t(L, 'bill_redirect_fallback')}</p>
    <button class="btn big plate" data-cf-open>${t(L, 'bill_open')}</button>
    <p class="error-text small" data-cf-error></p>
  </div>`;
}

function legalPage({ title, body }) {
  return html`<article class="legal card"><h1>${title}</h1>${body}</article>`;
}

function adminPage({ gyms, totals }) {
  return html`
  <div class="admin-page">
  <h1 class="page-title">Admin</h1>
  <div class="today">
    <div><b>${totals.gyms}</b><span>Gyms (${totals.new7} new in 7 days)</span></div>
    <div><b>${totals.members}</b><span>Members</span></div>
    ${totals.billing ? html`<div><b>${totals.paying}</b><span>Paying gyms</span></div>
    <div><b>${inr(totals.mrr)}</b><span>Monthly revenue</span></div>` : ''}
  </div>
  <ul class="list admin-list">${gyms.map((g) => html`<li>
    <div class="name"><a href="/admin/gyms/${g.id}">${g.name}${g.city ? `, ${g.city}` : ''}</a></div>
    <div class="sub">${g.owner_name}, ${fmtPhone(g.owner_phone)}, ${g.email}</div>
    ${g.address ? html`<div class="sub">${g.address}</div>` : ''}
    <div class="sub">${g.members} members. Joined ${fmtDate(g.created_at.slice(0, 10))}${g.last_login_at ? `. Last login ${fmtDateTime(g.last_login_at)}` : ''}</div>
    ${g.bill ? html`<div class="sub">Billing: ${g.bill}${g.paid_until ? `, paid until ${fmtDate(g.paid_until)}` : ''}${g.sub_status ? `, autopay ${g.sub_status.toLowerCase()}` : ''}</div>` : ''}
  </li>`)}</ul>
  </div>`;
}

function importPage({
  L, csrf, plans, result = null, text = '',
}) {
  return html`
  <div class="narrow">
  <a class="back" href="/members">${icon('back')}<span>${t(L, 'members_title')}</span></a>
  <h1 class="page-title">${t(L, 'import_title')}</h1>
  ${result ? html`<div class="flash ${result.errors.length ? 'error' : 'ok'}" role="status">${t(L, 'import_done', { n: result.added, s: result.errors.length })}</div>
    ${result.errors.length ? html`<ul class="list plain small">${result.errors.slice(0, 100).map((e) => html`<li>${t(L, 'import_row', { n: e.line })}: ${e.reason}${e.text ? html` <span class="muted">(${e.text.slice(0, 60)})</span>` : ''}</li>`)}</ul>` : ''}` : ''}
  <p class="muted">${t(L, 'import_sub')}</p>
  <pre class="example">Rahul Sharma, 98765 43210, 31/01/2027, 800
Priya Verma, 9123456789, 15-02-2027
Aman, 9988776655</pre>
  <form method="post" action="/members/import" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'import_rows')}<textarea name="rows" rows="10" required placeholder="Name, phone, valid till, fee">${text}</textarea></label>
    <label>${t(L, 'import_plan')}<select name="plan_id">${plans.map((p, i) => planOption(L, p, i === 0))}</select></label>
    <button class="btn big wide">${t(L, 'import_btn')}</button>
    <p class="muted small">${t(L, 'import_note')}</p>
  </form>
  </div>`;
}

function adminLoginPage({ csrf, email = '', error }) {
  return authShell('en', html`
  <h1>Admin login</h1>
  ${errBox(error)}
  <form method="post" action="/admin/login" class="form">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>Email<input name="email" type="email" required autocomplete="username" value="${email}"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn big">Log in</button>
  </form>
  <p class="muted small">No password yet, or forgot it? On the server run <code>npm run admin -- your@email</code> and open the link it prints.</p>`);
}

function adminSetupPage({
  csrf, token, email, bad, error,
}) {
  if (bad) {
    return authShell('en', html`<h1>Link expired</h1><p class="muted">This admin link has expired or was already used. Run <code>npm run admin -- your@email</code> on the server for a new one.</p>`);
  }
  return authShell('en', html`
  <h1>Set admin password</h1>
  <p class="muted">For ${email}</p>
  ${errBox(error)}
  <form method="post" action="/admin/setup/${token}" class="form">
    <input type="hidden" name="_csrf" value="${csrf}">
    <input type="email" name="username" value="${email}" autocomplete="username" hidden>
    <label>New password<input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
    <button class="btn big">Save password</button>
  </form>`);
}

function adminGymPage({
  g, members, events, csrf, bill, price,
}) {
  const counts = members.reduce((a, m) => { a[m.state] = (a[m.state] || 0) + 1; return a; }, {});
  return html`
  <div class="admin-page">
  <a class="back" href="/admin">${icon('back')}<span>Admin</span></a>
  <h1>${g.name}</h1>
  <dl class="facts">
    <dt>Owner</dt><dd>${g.owner_name}</dd>
    <dt>WhatsApp</dt><dd><a href="https://wa.me/${g.owner_phone}" target="_blank" rel="noopener">${fmtPhone(g.owner_phone)}</a></dd>
    <dt>Email</dt><dd>${g.email}</dd>
    <dt>City</dt><dd>${g.city || '-'}</dd>
    <dt>Address</dt><dd>${g.address || '-'}</dd>
    <dt>Joined</dt><dd>${fmtDate(String(g.created_at).slice(0, 10))}${g.last_login_at ? `, last login ${fmtDateTime(g.last_login_at)}` : ''}</dd>
    <dt>Billing</dt><dd>${bill.state}${g.trial_ends_at ? `, trial till ${fmtDate(g.trial_ends_at)}` : ''}${g.paid_until ? `, paid until ${fmtDate(g.paid_until)}` : ''}${g.sub_status ? `, autopay ${g.sub_status.toLowerCase()}` : ''}</dd>
  </dl>
  <section class="card">
    <h2>Record a payment</h2>
    <p class="muted small">For an owner who paid you by UPI or cash. It extends their access from the end of their paid period (or today).</p>
    <form method="post" action="/admin/gyms/${g.id}/payment" class="form" data-confirm="Record this payment for ${g.name}?">
      <input type="hidden" name="_csrf" value="${csrf}">
      <label>Months<input name="months" type="number" min="1" max="24" value="1" required></label>
      <label>Amount received (₹)<input name="amount" type="number" min="0" max="1000000" value="${price}" required></label>
      <label>Note (UPI ref, cash)<input name="note" maxlength="80"></label>
      <button class="btn">Record payment</button>
    </form>
    ${events.length ? html`<ul class="list plain small">${events.map((e) => html`<li>${fmtDateTime(e.created_at)}: ${e.type.toLowerCase().replace(/_/g, ' ')}${e.amount !== null ? `, ${inr(e.amount)}` : ''}${e.status ? `, ${e.status}` : ''}</li>`)}</ul>` : ''}
  </section>
  <h2>Members (${members.length})</h2>
  <p class="muted small">${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}</p>
  <ul class="list admin-list">${members.map((m) => html`<li>
    <div class="name">${m.name} <span class="chip ${m.state}">${m.state}</span></div>
    <div class="sub">${fmtPhone(m.phone)}. Valid till ${fmtDate(m.end_date)}. ${inr(m.fee)} for ${m.plan_months} month${m.plan_months === 1 ? '' : 's'}</div>
  </li>`)}</ul>
  </div>`;
}

// ---------- join poster + public join form ----------
function requestsPage({
  L, csrf, requests, plans, today,
}) {
  return html`
  <div class="narrow">
  <a class="back" href="/members">${icon('back')}<span>${t(L, 'members_title')}</span></a>
  <div class="head-row"><h1 class="page-title">${t(L, 'req_title')} <span class="title-count">${requests.length}</span></h1><a class="btn small ghost" href="/settings/poster">${icon('qr')}<span>${t(L, 'poster_short')}</span></a></div>
  <p class="muted small">${t(L, 'req_sub')}</p>
  ${requests.length ? html`<ul class="req-list">${requests.map((r) => {
    const chosen = plans.find((p) => p.id === r.plan_id) || plans[0];
    return html`<li class="req-card">
      <div class="req-top">
        <span class="avatar sm empty" aria-hidden="true">${r.name.trim().charAt(0).toUpperCase()}</span>
        <div class="grow"><b class="name">${r.name}</b><div class="sub">${fmtPhone(r.phone)} · ${t(L, 'req_when', { date: shortDate(new Date(Date.parse(r.created_at) + 19800000).toISOString().slice(0, 10), today) })}</div></div>
        <a class="btn small wa icon-only" href="https://wa.me/${r.phone}" target="_blank" rel="noopener" aria-label="${t(L, 'whatsapp')}: ${r.name}">${icon('wa')}</a>
      </div>
      ${r.plan_id && chosen ? html`<p class="small req-wants">${t(L, 'req_wants', { plan: monthsText(L, chosen.months), price: inr(chosen.price) })}</p>` : ''}
      ${r.note ? html`<p class="small muted">“${r.note}”</p>` : ''}
      <form method="post" action="/members/requests/${r.id}/approve" class="form req-form">
        <input type="hidden" name="_csrf" value="${csrf}">
        <label>${t(L, 'plan')}<select name="plan_id">${plans.map((p) => planOption(L, p, chosen && p.id === chosen.id))}</select></label>
        <label>${t(L, 'fee_paid')}<input name="fee" type="number" inputmode="numeric" min="0" max="1000000" step="1" placeholder="${t(L, 'fee_hint')}"></label>
        <input type="hidden" name="join_date" value="${today}">
        <button class="btn">${t(L, 'req_approve')}</button>
      </form>
      <form method="post" action="/members/requests/${r.id}/dismiss" class="inline req-dismiss" data-confirm="${t(L, 'req_dismiss_confirm', { name: r.name })}">
        <input type="hidden" name="_csrf" value="${csrf}"><button class="link danger small">${t(L, 'req_dismiss')}</button>
      </form>
    </li>`;
  })}</ul>` : html`<div class="empty-art"><span class="welcome-mark">${icon('inbox')}</span><p>${t(L, 'req_none')}</p><a class="btn" href="/settings/poster">${icon('qr')}<span>${t(L, 'poster_link')}</span></a></div>`}
  </div>`;
}

function posterPage({
  L, gym, csrf, url, qr, plans,
}) {
  const share = `https://wa.me/?text=${encodeURIComponent(t(L, 'poster_share_text', { gym: gym.name, url }))}`;
  return html`
  <div class="mid">
  <div class="no-print">
    <a class="back" href="/settings">${icon('back')}<span>${t(L, 'nav_more')}</span></a>
    <h1 class="page-title">${t(L, 'poster_title')}</h1>
    <p class="muted">${t(L, 'poster_sub')}</p>
    <div class="poster-actions">
      <button type="button" class="btn" data-print>${icon('print')}<span>${t(L, 'poster_print')}</span></button>
      <a class="btn ghost" href="${share}" target="_blank" rel="noopener">${icon('wa')}<span>${t(L, 'poster_share')}</span></a>
    </div>
  </div>
  <section class="poster" aria-label="${t(L, 'poster_title')}">
    <p class="poster-kicker">${icon('bolt')}<span>${t(L, 'poster_kicker')}</span></p>
    <h2 class="poster-gym">${gym.name}</h2>
    <p class="poster-lead">${t(L, 'poster_lead')}</p>
    <div class="poster-qr">${raw(qr)}</div>
    <ol class="poster-steps"><li><b>1</b>${t(L, 'poster_s1')}</li><li><b>2</b>${t(L, 'poster_s2')}</li><li><b>3</b>${t(L, 'poster_s3')}</li></ol>
    ${plans.length ? html`<ul class="poster-plans">${plans.map((p) => html`<li><span>${monthsText(L, p.months)}</span><b>${inr(p.price)}</b></li>`)}</ul>` : ''}
    <p class="poster-url">${url}</p>
  </section>
  <div class="no-print poster-foot">
    <p class="muted small">${t(L, 'poster_reset_sub')}</p>
    <form method="post" action="/settings/poster/new" data-confirm="${t(L, 'poster_reset_confirm')}"><input type="hidden" name="_csrf" value="${csrf}"><button class="link danger small">${t(L, 'poster_reset')}</button></form>
  </div>
  </div>`;
}

function joinPage({
  L, g, csrf, plans, code, values = {}, error,
}) {
  const chosen = String(values.plan_id || '');
  return html`
  <div class="narrow join">
    <p class="kicker">${icon('dumbbell')}<span>${t(L, 'join_kicker')}</span></p>
    <h1 class="page-title">${t(L, 'join_title', { gym: g.name })}</h1>
    ${g.city ? html`<p class="muted">${g.city}</p>` : ''}
    <p class="muted">${t(L, 'join_sub')}</p>
    ${errBox(error)}
    <form method="post" action="/join/${code}" class="form">
      <input type="hidden" name="_csrf" value="${csrf}">
      <section class="form-card">
        <label>${t(L, 'full_name')}<input name="name" required maxlength="80" autocomplete="name" autocapitalize="words" value="${values.name}"></label>
        <label>${t(L, 'whatsapp_no')}<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="98765 43210" value="${values.phone_raw}"></label>
      </section>
      ${plans.length ? html`<section class="form-card">
      <fieldset class="plans">
        <legend>${t(L, 'join_plan')}</legend>
        ${plans.map((p) => html`<label class="plan-pick"><input type="radio" name="plan_id" value="${p.id}" ${String(p.id) === chosen ? raw('checked') : ''}>
          <span><b>${monthsText(L, p.months)}</b><em>${inr(p.price)}</em></span></label>`)}
      </fieldset>
      <label>${t(L, 'join_note')}<input name="note" maxlength="200" placeholder="${t(L, 'join_note_hint')}" value="${values.note}"></label>
      </section>` : ''}
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn big wide">${t(L, 'join_btn')}</button>
      <p class="muted small">${t(L, 'join_privacy', { gym: g.name })}</p>
    </form>
  </div>`;
}

function joinDone({
  L, g, name, plan,
}) {
  return html`
  <div class="narrow join center-page join-done">
    <span class="welcome-mark">${icon('checkin')}</span>
    <h1 class="page-title">${t(L, 'join_done_title', { name: name.split(' ')[0] })}</h1>
    <p>${t(L, 'join_done_sub', { gym: g.name })}</p>
    ${plan ? html`<p class="muted">${t(L, 'join_done_plan', { plan: monthsText(L, plan.months), price: inr(plan.price) })}</p>` : ''}
    ${g.owner_phone ? html`<a class="btn wa" href="https://wa.me/${g.owner_phone}" target="_blank" rel="noopener">${icon('wa')}<span>${t(L, 'join_done_wa', { gym: g.name })}</span></a>` : ''}
  </div>`;
}

function errorPage(L, status) {
  return html`<div class="empty card center"><h1>${status === 404 ? t(L, 'not_found') : t(L, 'server_error')}</h1><a class="btn" href="/">${t(L, 'back_home')}</a></div>`;
}

module.exports = {
  layout, landing, signupPage, loginPage, forgotPage, resetPage, dashboard, membersPage, memberForm, memberPage,
  checkinPage, broadcastPage, messagesPage, settingsPage, legalPage, adminPage, errorPage, billingPage, checkoutPage, memberPayPage, autopayLinkText,
  importPage, adminGymPage, waRemindLink, adminLoginPage, adminSetupPage, requestsPage, posterPage, joinPage, joinDone,
};
