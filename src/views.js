'use strict';
// Server-rendered pages. Every value goes through html`` which escapes it. `L` is the page language (always 'en').

const fs = require('node:fs');
const path = require('node:path');
const {
  html, raw, fmtDate, fmtDateTime, fmtPhone, inr, addDays,
} = require('./util');
const { memberState, daysLeft } = require('./members');
const { memberText } = require('./reminders');

// Click-to-chat link that opens WhatsApp on the owner's own phone with the renewal reminder already typed.
// Works today with no WhatsApp Business setup and costs nothing per message.
function waRemindLink(gym, m, today) {
  return `https://wa.me/${m.phone}?text=${encodeURIComponent(memberText(gym, m, daysLeft(m, today), today))}`;
}
const { t, monthsText } = require('./i18n');

const brandName = () => process.env.BRAND_NAME || 'GymDesk';

// Image spots on the public pages. Drop a file at public/photos/<name>.jpg (or .jpeg, .png, .webp) and it
// shows up; until then a labelled box at the right size shows where it goes. Listed in README "Images".
const PHOTO_DIR = path.join(__dirname, '..', 'public', 'photos');
const SLOTS = {
  hero: { w: 1200, h: 800, ratio: 'r3x2', what: 'Gym owner at the front desk with a phone, members training behind' },
  'feature-members': { w: 800, h: 600, ratio: 'r4x3', what: 'Taking a new member\'s photo with a phone at reception' },
  'feature-reminders': { w: 800, h: 600, ratio: 'r4x3', what: 'Phone showing a WhatsApp renewal reminder' },
  'feature-desk': { w: 800, h: 600, ratio: 'r4x3', what: 'Laptop on the reception desk with the member list open' },
  login: { w: 900, h: 1200, ratio: 'r3x4', what: 'Gym floor with racks and weights, warm light (shown on laptops beside log in and sign up)' },
};
function slot(name, alt = '') {
  const s = SLOTS[name];
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    const file = path.join(PHOTO_DIR, `${name}.${ext}`);
    let st = null;
    try { st = fs.statSync(file); } catch { /* not there yet */ }
    if (st) {
      return html`<img class="photo-slot ${s.ratio}" src="/static/photos/${name}.${ext}?v=${Math.round(st.mtimeMs)}" alt="${alt}" width="${s.w}" height="${s.h}" loading="lazy">`;
    }
  }
  return html`<div class="photo-slot empty-slot ${s.ratio}" role="img" aria-label="${alt}">
    <span><b>IMAGE: ${s.what}</b><br>${s.w} × ${s.h} · public/photos/${name}.jpg</span></div>`;
}

const ICONS = `<svg xmlns="http://www.w3.org/2000/svg" class="sprite" aria-hidden="true">
<symbol id="i-home" viewBox="0 0 24 24"><path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-members" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14.5c2.4 0 4 1.5 4.5 4"/></g></symbol>
<symbol id="i-checkin" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="m8 12 3 3 5-6"/></g></symbol>
<symbol id="i-broadcast" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M3.5 10v4h3l8 5V5l-8 5z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5"/></g></symbol>
<symbol id="i-more" viewBox="0 0 24 24"><g fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g></symbol>
<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></symbol>
<symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></symbol>
<symbol id="i-camera" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h3l1.6-2.2h5.8L16.5 7h3A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><circle cx="12" cy="13.3" r="3.6"/></g></symbol>
<symbol id="i-upload" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/></g></symbol>
<symbol id="i-flip" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/></g></symbol>
<symbol id="i-pause" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6v12M15 6v12"/></g></symbol>
<symbol id="i-edit" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></g></symbol>
<symbol id="i-back" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
</svg>`;
const icon = (name) => raw(`<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`);

function layout({
  L, title, gym, csrf, flash, body, waLive, description, active = '', fab = false, bill = null, headExtra = '', admin = null,
}) {
  const tab = (href, key, ic, name) => html`<a href="${href}" class="${active === name ? 'on' : ''}" ${active === name ? raw('aria-current="page"') : ''}>${icon(ic)}<span>${t(L, key)}</span></a>`;
  return html`<!doctype html>
<html lang="${L}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0e3534">
<meta name="description" content="${description || t(L, 'hero_sub')}">
<title>${title ? `${title} · ` : ''}${gym ? gym.name : brandName()}</title>
<link rel="manifest" href="/static/manifest.webmanifest">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/icon-192.png">
<link rel="preload" href="/static/fonts/mukta-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css?v=8">
<script src="/static/app.js?v=7" defer></script>
${headExtra}
</head>
<body class="${gym ? 'app' : 'site'}">
${raw(ICONS)}
<header class="top">
  ${admin ? html`<a class="brand" href="/admin">${brandName()} Admin</a>
  <form method="post" action="/admin/logout" class="inline"><input type="hidden" name="_csrf" value="${csrf}"><button class="top-link link">${t(L, 'logout')}</button></form>`
    : html`<a class="brand" href="${gym ? '/dashboard' : '/'}">${gym ? gym.name : brandName()}</a>
  ${gym ? '' : html`<a class="top-link" href="/login">${t(L, 'cta_login')}</a>`}`}
</header>
${bill && (bill.state === 'trial' || bill.state === 'grace') && active !== 'billing' ? html`<a class="banner pay" href="/billing">${bill.state === 'trial' ? t(L, 'bill_banner_trial', { n: bill.daysLeft }) : t(L, 'bill_banner_grace')} <u>${t(L, 'bill_banner_cta')}</u></a>` : ''}
${gym && waLive === false ? html`<a class="banner" href="/settings#whatsapp">${t(L, 'test_mode_short')}</a>` : ''}
<main>
${flash ? html`<div class="flash ${flash.type}" role="status">${flash.text}</div>` : ''}
${body}
</main>
${gym ? html`
${fab ? html`<a class="fab" href="/members/new" aria-label="${t(L, 'add_title')}">${icon('plus')}</a>` : ''}
<nav class="tabbar" aria-label="Main">
  <a class="side-brand" href="/dashboard">${gym.name}</a>
  ${tab('/dashboard', 'nav_home', 'home', 'home')}
  ${tab('/members', 'nav_members', 'members', 'members')}
  ${tab('/checkin', 'nav_checkin', 'checkin', 'checkin')}
  ${tab('/settings', 'nav_more', 'more', 'more')}
  <a class="btn side-add" href="/members/new">${icon('plus')}<span>${t(L, 'add_title')}</span></a>
</nav>` : html`
<footer class="foot">
  <a href="/terms">${t(L, 'footer_terms')}</a>
  <a href="/privacy">${t(L, 'footer_privacy')}</a>
  ${process.env.CONTACT_EMAIL ? html`<a href="mailto:${process.env.CONTACT_EMAIL}">${t(L, 'footer_contact')}</a>` : ''}
  <span>© ${new Date().getFullYear()} ${brandName()}</span>
</footer>`}
</body>
</html>`;
}

function landing(L, { price = 699, trialDays = 14 } = {}) {
  const feat = (img, n, alt) => html`<li class="feature">${slot(img, alt)}<h3>${t(L, `f${n}_t`)}</h3><p>${t(L, `f${n}_d`)}</p></li>`;
  return html`
  <section class="hero">
    <div class="hero-text">
      <h1>${t(L, 'hero_title')}</h1>
      <p class="lead">${t(L, 'hero_sub')}</p>
      <a class="btn big" href="/signup">${t(L, 'cta_start', { n: trialDays })}</a>
      <p class="muted small">${t(L, 'hero_note', { price: inr(price) })}</p>
    </div>
    <div class="hero-art">${slot('hero', t(L, 'alt_hero'))}</div>
  </section>
  <section class="band">
    <ul class="features">
      ${feat('feature-members', 1, t(L, 'alt_members'))}
      ${feat('feature-reminders', 2, t(L, 'alt_reminders'))}
      ${feat('feature-desk', 7, t(L, 'alt_desk'))}
    </ul>
  </section>
  <section class="band also">
    <h2>${t(L, 'also_title')}</h2>
    <p class="muted">${t(L, 'also_list')}</p>
  </section>
  <section class="band">
    <h2>${t(L, 'faq_title')}</h2>
    <div class="faq-list">${[1, 2, 3].map((n) => html`<details class="faq"><summary>${t(L, `faq${n}_q`)}</summary><p>${t(L, `faq${n}_a`)}</p></details>`)}</div>
  </section>
  <section class="band end">
    <h2>${t(L, 'end_title')}</h2>
    <a class="btn big" href="/signup">${t(L, 'cta_start', { n: trialDays })}</a>
  </section>`;
}

const errBox = (error) => (error ? html`<div class="flash error" role="alert">${error}</div>` : '');
const authShell = (inner) => html`<div class="auth"><div class="auth-form">${inner}</div><div class="auth-art">${slot('login', '')}</div></div>`;

function signupPage({
  L, csrf, values = {}, error,
}) {
  const link = (href, key) => `<a href="${href}">${t(L, key)}</a>`;
  return authShell(html`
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
  return authShell(html`
  <h1>${t(L, 'login_title')}</h1>
  ${errBox(error)}
  <form method="post" action="/login" class="form">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'email')}<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>${t(L, 'password')}<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn big">${t(L, 'cta_login')}</button>
    <a class="small" href="/forgot">${t(L, 'forgot_link')}</a>
  </form>
  <p class="switch">${t(L, 'new_here')} <a href="/signup">${t(L, 'cta_create')}</a></p>`);
}

function forgotPage({
  L, csrf, sent, error,
}) {
  return html`
  <div class="narrow">
  <h1>${t(L, 'forgot_title')}</h1>
  ${errBox(error)}
  ${sent ? html`<div class="flash ok">${t(L, 'forgot_sent')}</div>` : html`
  <form method="post" action="/forgot" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <p class="muted">${t(L, 'forgot_sub')}</p>
    <label>${t(L, 'email')}<input name="email" type="email" required autocomplete="email"></label>
    <button class="btn">${t(L, 'send_link')}</button>
  </form>`}
  <p><a href="/login">${t(L, 'cta_login')}</a></p>
  </div>`;
}

function resetPage({
  L, csrf, token, error, bad,
}) {
  return html`
  <div class="narrow">
  <h1>${t(L, 'reset_title')}</h1>
  ${bad ? html`<div class="flash error">${t(L, 'reset_bad')}</div><p><a class="btn" href="/forgot">${t(L, 'send_link')}</a></p>` : html`
  ${errBox(error)}
  <form method="post" action="/reset/${token}" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'new_password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <button class="btn">${t(L, 'save_password')}</button>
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

function memberLine(L, m, today, days) {
  const st = memberState(m, today, days);
  if (st === 'paused') return t(L, 'paused_since', { date: fmtDate(m.paused_on) });
  if (st === 'expired') return t(L, 'expired_on', { date: fmtDate(m.end_date) });
  const n = daysLeft(m, today);
  return t(L, n === 0 ? 'valid_till_today' : n === 1 ? 'valid_till_one' : 'valid_till', { date: fmtDate(m.end_date), n });
}

// The plan a one-tap renew uses: the member's own plan, else one of the same length, else the first plan.
function renewPlan(m, plans) {
  return plans.find((p) => p.id === m.plan_id) || plans.find((p) => p.months === m.plan_months) || plans[0] || null;
}

function quickRenew(L, m, plans, csrf, cls = 'btn small') {
  const p = renewPlan(m, plans);
  if (!p) return '';
  return html`<form method="post" action="/members/${m.id}/renew" class="inline quick" data-confirm="${t(L, 'renew_confirm', { name: m.name, plan: monthsText(L, p.months), price: inr(p.price) })}">
    <input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="plan_id" value="${p.id}">
    <button class="${cls}">${t(L, 'renew')}</button></form>`;
}

function memberRow(L, m, today, days, extra = '') {
  const st = memberState(m, today, days);
  return html`
  <li class="member">
    ${avatar(m, 'sm', st)}
    <div class="grow">
      <a class="name stretched" href="/members/${m.id}">${m.name}</a>
      <div class="sub ${st}">${memberLine(L, m, today, days)}</div>
    </div>
    ${extra || stateChip(L, st)}
  </li>`;
}

function dashboard({
  L, gym, today, stats, ending, expired, checkedIn, plans, csrf, total, dues = { amount: 0, count: 0 }, waLive = false,
}) {
  const days = gym.reminder_days;
  if (!total) {
    return html`
    <section class="welcome">
      <img src="/static/img/empty.svg" alt="" width="220" height="140">
      <h1>${t(L, 'welcome_title', { name: gym.owner_name })}</h1>
      <p class="muted">${t(L, 'welcome_sub')}</p>
      <a class="btn big" href="/members/new">${t(L, 'members_empty_cta')}</a>
      <p><a class="btn ghost" href="/members/import">${t(L, 'import_cta')}</a></p>
      <p class="small"><a href="/settings#plans">${t(L, 'welcome_plans')}</a></p>
    </section>`;
  }
  const attention = [...expired, ...ending];
  const stat = (key, n, label) => html`<a class="stat ${key}" href="/members?state=${key}"><b>${n}</b><span>${label}</span></a>`;
  return html`
  <div class="head-row"><h1 class="page-title">${t(L, 'hello', { name: gym.owner_name })}</h1><a class="btn small ghost phone-only" href="/members/new">${icon('plus')}<span>${t(L, 'add_title')}</span></a></div>
  <form class="search" method="get" action="/members" role="search">
    <input name="q" type="search" placeholder="${t(L, 'search')}" aria-label="${t(L, 'search')}">
  </form>
  <div class="stats">
    ${stat('active', stats.active, t(L, 'stat_active'))}
    ${stat('ending', stats.ending, t(L, 'state_ending'))}
    ${stat('expired', stats.expired, t(L, 'stat_expired'))}
  </div>
  <p class="muted small today-line">${t(L, 'today_line', { n: checkedIn, amount: inr(stats.collected) })}</p>
  ${dues.count ? html`<a class="dues" href="/members?state=ending"><b>${inr(dues.amount)}</b> <span>${t(L, dues.count === 1 ? 'dues_line_one' : 'dues_line', { n: dues.count })}</span></a>` : ''}

  <section class="panel">
    <h2>${t(L, 'attention_title')}</h2>
    ${attention.length
    ? html`<ul class="list">${attention.map((m) => memberRow(L, m, today, days, html`<span class="row-actions">${waLive ? '' : html`<a class="btn small ghost" href="${waRemindLink(gym, m, today)}" target="_blank" rel="noopener" aria-label="${t(L, 'wa_remind')}">${icon('chat')}</a>`}${quickRenew(L, m, plans, csrf)}</span>`))}</ul>`
    : html`<p class="empty">${t(L, 'attention_none')}</p>`}
  </section>
  <p class="small quiet-links"><a href="/broadcast">${t(L, 'broadcast_link')}</a></p>`;
}

function membersPage({
  L, gym, members, today, state, q, counts, total,
}) {
  const tab = (key, label) => html`<a class="tab ${state === key ? 'on' : ''}" href="/members?state=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}">${label} <span>${counts[key]}</span></a>`;
  return html`
  <div class="head-row"><h1 class="page-title">${t(L, 'members_title')}</h1><a class="btn small ghost" href="/members/import">${t(L, 'import_short')}</a></div>
  <form class="search" method="get" action="/members" role="search">
    <input type="hidden" name="state" value="${state}">
    <input name="q" type="search" placeholder="${t(L, 'search')}" value="${q}" aria-label="${t(L, 'search')}">
  </form>
  <div class="tabs">
    ${tab('all', t(L, 'tab_all'))}${tab('active', t(L, 'state_active'))}${tab('ending', t(L, 'state_ending'))}${tab('expired', t(L, 'state_expired'))}${tab('paused', t(L, 'state_paused'))}
  </div>
  ${members.length ? html`<ul class="list cards">${members.map((m) => memberRow(L, m, today, gym.reminder_days))}</ul>`
    : total ? html`<p class="empty">${t(L, 'members_none_match')}</p>`
      : html`<div class="empty-art"><img src="/static/img/empty.svg" alt="" width="220" height="140"><p>${t(L, 'members_empty')}</p><a class="btn" href="/members/new">${t(L, 'members_empty_cta')}</a></div>`}`;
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
        <button type="button" class="btn plate small" data-camera-use hidden>${t(L, 'use_photo')}</button>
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
  <form method="post" enctype="multipart/form-data" class="form"
        action="${editing ? `/members/${member.id}/edit` : '/members'}?_csrf=${encodeURIComponent(csrf)}">
    ${photoPicker(L, member)}
    <label>${t(L, 'full_name')}<input name="name" required maxlength="80" autocomplete="off" value="${v.name}"></label>
    <label>${t(L, 'whatsapp_no')}<input name="phone" required inputmode="tel" placeholder="98765 43210" value="${v.phone ? fmtPhone(v.phone) : v.phone_raw}"></label>
    ${editing ? html`<label>${t(L, 'valid_till_label')}<input name="end_date" type="date" required value="${v.end_date}"></label>
    <label>${t(L, 'notes')}<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>` : html`
    <fieldset class="plans">
      <legend>${t(L, 'plan')}</legend>
      ${plans.map((p) => html`<label class="plan-pick"><input type="radio" name="plan_id" value="${p.id}" ${String(p.id) === chosen ? raw('checked') : ''} required>
        <span><b>${monthsText(L, p.months)}</b><em>${inr(p.price)}</em></span></label>`)}
    </fieldset>
    <details class="more" ${values.fee_raw || values.notes || (values.join_date && values.join_date !== today) ? raw('open') : ''}>
      <summary>${t(L, 'more_options')}</summary>
      <label>${t(L, 'join_date')}<input name="join_date" type="date" required value="${v.join_date}"></label>
      <label>${t(L, 'fee_paid')}<input name="fee" type="number" min="0" max="1000000" step="1" placeholder="${t(L, 'fee_hint')}" value="${v.fee_raw}"></label>
      <label>${t(L, 'notes')}<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>
    </details>`}
    <button class="btn big">${editing ? t(L, 'save_changes') : t(L, 'add_title')}</button>
  </form>
  </div>`;
}

function memberPage({
  L, gym, m, today, csrf, payments, plans, checkins, waLive = false,
}) {
  const st = memberState(m, today, gym.reminder_days);
  const left = daysLeft(m, today);
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const p = renewPlan(m, plans);
  const post = (action, label, cls = 'btn ghost') => html`<form method="post" action="/members/${m.id}/${action}" class="inline">${hidden}<button class="${cls}">${label}</button></form>`;
  let status = '';
  if (st === 'paused') status = t(L, 'paused_since', { date: fmtDate(m.paused_on) });
  else if (st === 'expired') status = t(L, 'expired_on', { date: fmtDate(m.end_date) });
  else status = `${t(L, 'valid_till_label')} ${fmtDate(m.end_date)} · ${left === 0 ? t(L, 'last_day') : t(L, left === 1 ? 'days_left_one' : 'days_left', { n: left })}`;
  let main = '';
  if (st === 'paused') main = post('resume', t(L, 'resume'), 'btn big');
  else if (st === 'expired' || st === 'ending') main = p ? quickRenew(L, m, plans, csrf, 'btn big') : '';
  else main = post('checkin', t(L, 'checkin_today'), 'btn big');
  return html`
  <a class="back" href="/members">${icon('back')}<span>${t(L, 'members_title')}</span></a>
  <div class="split">
  <div class="split-main">
    <div class="profile">
      ${avatar(m, 'lg', st)}
      <h1>${m.name}</h1>
      <p class="status ${st}">${stateChip(L, st)} <span>${status}</span></p>
    </div>
    <div class="primary">${main}
      ${p && (st === 'expired' || st === 'ending') ? html`<p class="muted small">${t(L, 'renew_will', { plan: monthsText(L, p.months), price: inr(p.price) })}</p>` : ''}
      ${st === 'paused' ? html`<p class="muted small">${t(L, 'resume_hint')}</p>` : ''}
    </div>
    <div class="quick-actions">
      ${(st === 'ending' || st === 'expired') && !waLive
    ? html`<a class="qa" href="${waRemindLink(gym, m, today)}" target="_blank" rel="noopener">${icon('chat')}<span>${t(L, 'wa_remind')}</span></a>`
    : html`<a class="qa" href="https://wa.me/${m.phone}" target="_blank" rel="noopener">${icon('chat')}<span>${t(L, 'whatsapp')}</span></a>`}
      ${(st === 'ending' || st === 'expired') && waLive ? html`<form method="post" action="/members/${m.id}/remind" class="inline">${hidden}<button class="qa">${icon('broadcast')}<span>${t(L, 'remind_short')}</span></button></form>` : ''}
      ${st === 'active' || st === 'ending' ? html`<form method="post" action="/members/${m.id}/pause" class="inline">${hidden}<button class="qa">${icon('pause')}<span>${t(L, 'pause_short')}</span></button></form>` : ''}
      <a class="qa" href="/members/${m.id}/edit">${icon('edit')}<span>${t(L, 'edit')}</span></a>
    </div>
  </div>
  <div class="split-side">
    <dl class="facts">
      <dt>${t(L, 'whatsapp_no')}</dt><dd>${fmtPhone(m.phone)}</dd>
      <dt>${t(L, 'plan')}</dt><dd>${monthsText(L, m.plan_months)}, ${inr(m.fee)}</dd>
      <dt>${t(L, 'joined')}</dt><dd>${fmtDate(m.join_date)}</dd>
      ${m.notes ? html`<dt>${t(L, 'notes')}</dt><dd>${m.notes}</dd>` : ''}
    </dl>
    ${st === 'paused' ? '' : html`
    <details class="more">
      <summary>${t(L, 'renew_other')}</summary>
      <form method="post" action="/members/${m.id}/renew" class="form">
        ${hidden}
        <label>${t(L, 'plan')}<select name="plan_id">${plans.map((x) => planOption(L, x, p && x.id === p.id))}</select></label>
        <label>${t(L, 'amount_received')}<input name="amount" type="number" min="0" max="1000000" step="1" placeholder="${t(L, 'plan_price')}"></label>
        <button class="btn">${t(L, 'renew_btn')}</button>
        <p class="muted small">${m.end_date >= today ? t(L, 'renew_from', { date: fmtDate(addDays(m.end_date, 1)) }) : t(L, 'renew_today')}</p>
      </form>
    </details>`}
    <details class="more">
      <summary>${t(L, 'history')}</summary>
      <h3>${t(L, 'payments')}</h3>
      ${payments.length ? html`<ul class="list plain">${payments.map((x) => html`<li>${fmtDate(x.paid_on)}: <b>${inr(x.amount)}</b>, ${monthsText(L, x.months)} <span class="muted">${x.note}</span></li>`)}</ul>`
    : html`<p class="empty">${t(L, 'no_payments')}</p>`}
      <h3>${t(L, 'last_visits')}</h3>
      ${checkins.length ? html`<p>${checkins.map((c) => fmtDate(c.day)).join(', ')}</p>` : html`<p class="empty">${t(L, 'no_visits')}</p>`}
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
  <h1 class="page-title">${t(L, 'checkin_title')}</h1>
  <p class="muted">${t(L, 'checked_in_count', { n: done.size })}</p>
  <form class="search" method="get" action="/checkin" role="search">
    <input name="q" type="search" placeholder="${t(L, 'search')}" value="${q}" aria-label="${t(L, 'search')}" autofocus>
  </form>
  ${members.length ? html`<ul class="list cards">
    ${members.map((m) => {
    const st = memberState(m, today);
    return html`<li class="member">
      ${avatar(m, 'sm', st)}
      <div class="grow"><span class="name">${m.name}</span><div class="sub">${fmtPhone(m.phone)}</div></div>
      ${done.has(m.id) ? html`<span class="chip active">${t(L, 'in_word')}</span>`
    : st === 'expired' || st === 'paused' ? stateChip(L, st)
      : html`<form method="post" action="/members/${m.id}/checkin?back=checkin"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn small">${t(L, 'checkin_btn')}</button></form>`}
    </li>`;
  })}
  </ul>${more ? html`<p class="muted small">${t(L, 'checkin_more', { n: more })}</p>` : ''}` : html`<p class="empty">${q ? t(L, 'members_none_match') : t(L, 'members_empty')}</p>`}`;
}

function broadcastPage({
  L, csrf, counts, gym, waLive, allowance = null,
}) {
  return html`
  <div class="narrow">
  <h1>${t(L, 'broadcast_title')}</h1>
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
  <h1>${t(L, 'messages_title')}</h1>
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
  L, gym, plans, csrf, waLive, isAdmin, billingOn,
}) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  return html`
  <h1 class="page-title">${t(L, 'nav_more')}</h1>
  <ul class="menu">
    ${billingOn ? html`<li><a href="/billing">${icon('checkin')}<span>${t(L, 'nav_billing')}</span></a></li>` : ''}
    <li><a href="/broadcast">${icon('broadcast')}<span>${t(L, 'nav_broadcast')}</span></a></li>
    <li><a href="/messages">${icon('chat')}<span>${t(L, 'nav_messages')}</span></a></li>
    <li><a href="/members.csv">${icon('members')}<span>${t(L, 'export_csv')}</span></a></li>
    ${isAdmin ? html`<li><a href="/admin">${icon('home')}<span>Admin</span></a></li>` : ''}
    <li><form method="post" action="/logout">${hidden}<button>${icon('back')}<span>${t(L, 'logout')}</span></button></form></li>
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
    <label>${t(L, 'reminder_days')}<input name="reminder_days" type="number" min="1" max="15" required value="${gym.reminder_days}"></label>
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
  <div class="card">
    <p><b>${waLive ? t(L, 'wa_live') : t(L, 'wa_test')}</b></p>
    <p class="muted small">${waLive ? t(L, 'wa_live_sub') : t(L, 'wa_test_sub')}</p>
    <form method="post" action="/settings/test-message">${hidden}<button class="btn ghost">${t(L, 'send_test')}</button></form>
  </div>
  </section>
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
  <h1>${t(L, 'bill_title')}</h1>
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
  <h1>Admin</h1>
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
  return authShell(html`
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
    return authShell(html`<h1>Link expired</h1><p class="muted">This admin link has expired or was already used. Run <code>npm run admin -- your@email</code> on the server for a new one.</p>`);
  }
  return authShell(html`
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

function errorPage(L, status) {
  return html`<div class="empty card center"><h1>${status === 404 ? t(L, 'not_found') : t(L, 'server_error')}</h1><a class="btn" href="/">${t(L, 'back_home')}</a></div>`;
}

module.exports = {
  layout, landing, signupPage, loginPage, forgotPage, resetPage, dashboard, membersPage, memberForm, memberPage,
  checkinPage, broadcastPage, messagesPage, settingsPage, legalPage, adminPage, errorPage, billingPage, checkoutPage,
  importPage, adminGymPage, waRemindLink, adminLoginPage, adminSetupPage,
};
