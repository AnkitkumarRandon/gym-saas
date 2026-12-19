'use strict';
// Server-rendered pages. Every value goes through html`` which escapes it. `L` is the page language (always 'en').

const {
  html, raw, fmtDate, fmtDateTime, fmtPhone, inr, addDays,
} = require('./util');
const { memberState, daysLeft } = require('./members');
const { t, monthsText } = require('./i18n');

const brandName = () => process.env.BRAND_NAME || 'GymDesk';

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
<symbol id="i-back" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></symbol>
</svg>`;
const icon = (name) => raw(`<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`);

function layout({
  L, title, gym, csrf, flash, body, waLive, description, active = '', fab = false, bill = null, headExtra = '',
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
<link rel="preload" href="/static/fonts/teko-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css?v=6">
<script src="/static/app.js?v=6" defer></script>
${headExtra}
</head>
<body class="${gym ? 'app' : 'site'}">
${raw(ICONS)}
<header class="top">
  <a class="brand" href="${gym ? '/dashboard' : '/'}">${gym ? gym.name : brandName()}</a>
  <div class="top-actions">
    ${gym ? '' : html`<a class="btn small chalk" href="/login">${t(L, 'cta_login')}</a>`}
  </div>
</header>
${bill && (bill.state === 'trial' || bill.state === 'grace') && active !== 'billing' ? html`<a class="banner pay" href="/billing">${bill.state === 'trial' ? t(L, 'bill_banner_trial', { n: bill.daysLeft }) : t(L, 'bill_banner_grace')} <u>${t(L, 'bill_banner_cta')}</u></a>` : ''}
${gym && waLive === false ? html`<div class="banner">${t(L, 'test_mode_banner')}</div>` : ''}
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
  ${tab('/broadcast', 'nav_broadcast', 'broadcast', 'broadcast')}
  ${tab('/settings', 'nav_more', 'more', 'more')}
  <a class="btn plate side-add" href="/members/new">${icon('plus')}<span>${t(L, 'add_title')}</span></a>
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

function landing(L) {
  const feat = (n) => html`<li class="feature"><img src="/static/img/f${n}.svg" alt="" width="72" height="72" loading="lazy"><div><h3>${t(L, `f${n}_t`)}</h3><p>${t(L, `f${n}_d`)}</p></div></li>`;
  return html`
  <section class="hero">
    <div class="hero-text">
      <h1>${t(L, 'hero_title')}</h1>
      <p class="lead">${t(L, 'hero_sub')}</p>
      <div class="hero-cta"><a class="btn big plate" href="/signup">${t(L, 'cta_create')}</a><a class="btn big ghost-light" href="/login">${t(L, 'cta_login')}</a></div>
    </div>
    <img class="hero-art" src="/static/img/hero.svg" alt="" width="640" height="420">
  </section>
  <section class="band">
    <h2>${t(L, 'features_title')}</h2>
    <ul class="features">${[1, 2, 3, 4, 5, 6].map(feat)}</ul>
  </section>
  <section class="band">
    <h2>${t(L, 'how_title')}</h2>
    <ol class="steps"><li>${t(L, 'how1')}</li><li>${t(L, 'how2')}</li><li>${t(L, 'how3')}</li></ol>
  </section>
  <section class="band">
    <h2>${t(L, 'faq_title')}</h2>
    <div class="faq-list">${[1, 2, 3].map((n) => html`<details class="faq"><summary>${t(L, `faq${n}_q`)}</summary><p>${t(L, `faq${n}_a`)}</p></details>`)}</div>
  </section>
  <section class="band end"><a class="btn big plate" href="/signup">${t(L, 'cta_create')}</a></section>`;
}

const errBox = (error) => (error ? html`<div class="flash error" role="alert">${error}</div>` : '');

function signupPage({
  L, csrf, values = {}, error,
}) {
  const link = (href, key) => `<a href="${href}">${t(L, key)}</a>`;
  return html`
  <div class="narrow">
  <h1>${t(L, 'signup_title')}</h1>
  ${errBox(error)}
  <form method="post" action="/signup" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'gym_name')}<input name="gym_name" required maxlength="80" autocomplete="organization" value="${values.gym_name}"></label>
    <label>${t(L, 'city')}<input name="city" maxlength="60" value="${values.city}"></label>
    <label>${t(L, 'your_name')}<input name="owner_name" required maxlength="60" autocomplete="name" value="${values.owner_name}"></label>
    <label>${t(L, 'your_whatsapp')}<input name="owner_phone" required inputmode="tel" autocomplete="tel" placeholder="98765 43210" value="${values.owner_phone}"></label>
    <label>${t(L, 'email')}<input name="email" type="email" required maxlength="120" autocomplete="email" value="${values.email}"></label>
    <label>${t(L, 'password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn">${t(L, 'cta_create')}</button>
    <p class="muted small">${raw(t(L, 'agree_terms', { terms: link('/terms', 'footer_terms'), privacy: link('/privacy', 'footer_privacy') }))}</p>
    <p class="muted">${t(L, 'have_account')} <a href="/login">${t(L, 'cta_login')}</a></p>
  </form>
  </div>`;
}

function loginPage({
  L, csrf, email, error,
}) {
  return html`
  <div class="narrow">
  <h1>${t(L, 'login_title')}</h1>
  ${errBox(error)}
  <form method="post" action="/login" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>${t(L, 'email')}<input name="email" type="email" required autocomplete="email" value="${email}"></label>
    <label>${t(L, 'password')}<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn">${t(L, 'cta_login')}</button>
    <p class="row between"><a href="/forgot">${t(L, 'forgot_link')}</a><span class="muted">${t(L, 'new_here')} <a href="/signup">${t(L, 'cta_create')}</a></span></p>
  </form>
  </div>`;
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

function memberRow(L, m, today, days) {
  const st = memberState(m, today, days);
  return html`
  <li class="member">
    ${avatar(m, 'sm', st)}
    <div class="grow">
      <a class="name stretched" href="/members/${m.id}">${m.name}</a>
      <div class="sub">${memberLine(L, m, today, days)}</div>
    </div>
    ${stateChip(L, st)}
  </li>`;
}

function dashboard({
  L, gym, today, stats, ending, expired, checkedIn, setup,
}) {
  const days = gym.reminder_days;
  const setupLeft = setup.filter((s) => !s.done).length;
  return html`
  <div class="greet"><h1>${t(L, 'hello', { name: gym.owner_name })}</h1><p class="muted">${fmtDate(today)}</p></div>
  ${setupLeft ? html`
  <section class="card setup">
    <h2>${t(L, 'setup_title')}</h2>
    <ol>${setup.map((s) => html`<li class="${s.done ? 'done' : ''}"><a href="${s.href}">${t(L, s.key)}</a>${s.done ? html` <span class="chip active">${t(L, 'setup_done')}</span>` : ''}</li>`)}</ol>
  </section>` : ''}
  <div class="dash-top">
  <div class="plates" role="list">
    <a class="plate-stat active" role="listitem" href="/members?state=active"><span class="disc"><b>${stats.active}</b></span><span>${t(L, 'stat_active')}</span></a>
    <a class="plate-stat ending" role="listitem" href="/members?state=ending"><span class="disc"><b>${stats.ending}</b></span><span>${t(L, 'stat_ending', { n: days })}</span></a>
    <a class="plate-stat expired" role="listitem" href="/members?state=expired"><span class="disc"><b>${stats.expired}</b></span><span>${t(L, 'stat_expired')}</span></a>
    <a class="plate-stat paused" role="listitem" href="/members?state=paused"><span class="disc"><b>${stats.paused}</b></span><span>${t(L, 'stat_paused')}</span></a>
  </div>
  <div class="today">
    <a href="/checkin"><b>${checkedIn}</b><span>${t(L, 'stat_checkins')}</span></a>
    <div><b>${inr(stats.collected)}</b><span>${t(L, 'stat_collected')}</span></div>
  </div>
  </div>

  <div class="cols">
  <section>
  <h2>${t(L, 'ending_title')}</h2>
  ${ending.length ? html`<ul class="list">${ending.map((m) => memberRow(L, m, today, days))}</ul>`
    : html`<p class="empty">${t(L, 'ending_none', { n: days })}</p>`}
  </section>
  <section>
  <h2>${t(L, 'expired_title')}</h2>
  ${expired.length ? html`<ul class="list">${expired.map((m) => memberRow(L, m, today, days))}</ul>`
    : html`<p class="empty">${t(L, 'expired_none')}</p>`}
  </section>
  </div>`;
}

function membersPage({
  L, gym, members, today, state, q, counts, total,
}) {
  const tab = (key, label) => html`<a class="tab ${state === key ? 'on' : ''}" href="/members?state=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}">${label} <span>${counts[key]}</span></a>`;
  return html`
  <div class="row between page-head"><h1>${t(L, 'members_title')}</h1>${total ? html`<a class="small" href="/members.csv">${t(L, 'export_csv')}</a>` : ''}</div>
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

function memberForm({
  L, csrf, plans, member, values = {}, error, today,
}) {
  const v = { join_date: today, ...member, ...values };
  const editing = Boolean(member);
  return html`
  <div class="narrow">
  <h1>${editing ? t(L, 'edit_title', { name: member.name }) : t(L, 'add_title')}</h1>
  ${errBox(error)}
  <form method="post" enctype="multipart/form-data" class="form card"
        action="${editing ? `/members/${member.id}/edit` : '/members'}?_csrf=${encodeURIComponent(csrf)}">
    <div class="photo-pick" data-photo-box>
      ${member ? avatar(member, 'lg') : html`<span class="avatar lg empty" aria-hidden="true">${icon('plus')}</span>`}
      <div class="photo-text">
        <span class="photo-label">${t(L, 'photo')}</span>
        <div class="photo-btns">
          <button type="button" class="btn small" data-camera-open>${icon('camera')}<span>${t(L, 'take_photo')}</span></button>
          <label class="btn ghost small file-btn">${icon('upload')}<span>${t(L, 'upload_photo')}</span><input type="file" name="photo" accept="image/*" data-photo-input></label>
        </div>
        <span class="muted small">${t(L, 'photo_hint')}</span>
        <span class="small error-text" data-camera-msg role="status"></span>
      </div>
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
    </dialog>
    <label>${t(L, 'full_name')}<input name="name" required maxlength="80" autocomplete="off" value="${v.name}"></label>
    <label>${t(L, 'whatsapp_no')}<input name="phone" required inputmode="tel" placeholder="98765 43210" value="${v.phone ? fmtPhone(v.phone) : v.phone_raw}"></label>
    ${editing ? html`<label>${t(L, 'valid_till_label')}<input name="end_date" type="date" required value="${v.end_date}"></label>` : html`
    <label>${t(L, 'join_date')}<input name="join_date" type="date" required value="${v.join_date}"></label>
    <label>${t(L, 'plan')}
      <select name="plan_id" required>${plans.map((p) => planOption(L, p, String(v.plan_id) === String(p.id)))}</select>
    </label>
    <label>${t(L, 'fee_paid')}<input name="fee" type="number" min="0" max="1000000" step="1" placeholder="${t(L, 'fee_hint')}" value="${v.fee_raw}"></label>`}
    <label>${t(L, 'notes')}<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>
    <button class="btn">${editing ? t(L, 'save_changes') : t(L, 'add_title')}</button>
  </form>
  </div>`;
}

function memberPage({
  L, gym, m, today, csrf, payments, plans, checkins,
}) {
  const st = memberState(m, today, gym.reminder_days);
  const left = daysLeft(m, today);
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  return html`
  <a class="back" href="/members">${icon('back')}<span>${t(L, 'members_title')}</span></a>
  <div class="split">
  <div class="split-main">
  <div class="profile">
    ${avatar(m, 'lg', st)}
    <div>
      <h1>${m.name}</h1>
      ${stateChip(L, st)}
      <p><a class="wa" href="https://wa.me/${m.phone}" target="_blank" rel="noopener">${icon('chat')}<span>${fmtPhone(m.phone)}</span></a></p>
    </div>
  </div>
  <dl class="facts card">
    <dt>${t(L, 'joined')}</dt><dd>${fmtDate(m.join_date)}</dd>
    <dt>${t(L, 'plan')}</dt><dd>${monthsText(L, m.plan_months)}, ${inr(m.fee)}</dd>
    <dt>${t(L, 'valid_till_label')}</dt><dd>${fmtDate(m.end_date)}${st === 'paused' ? '' : st === 'expired' ? ` (${t(L, 'expired_word')})` : ` (${left === 0 ? t(L, 'last_day') : t(L, left === 1 ? 'days_left_one' : 'days_left', { n: left })})`}</dd>
    ${st === 'paused' ? html`<dt>${t(L, 'state_paused')}</dt><dd>${fmtDate(m.paused_on)}</dd>` : ''}
    ${m.notes ? html`<dt>${t(L, 'notes')}</dt><dd>${m.notes}</dd>` : ''}
  </dl>

  <div class="actions">
    ${st === 'paused'
    ? html`<form method="post" action="/members/${m.id}/resume">${hidden}<button class="btn">${t(L, 'resume')}</button></form>
       <p class="muted small">${t(L, 'resume_hint')}</p>`
    : html`${st !== 'expired' ? html`<form method="post" action="/members/${m.id}/checkin">${hidden}<button class="btn">${t(L, 'checkin_today')}</button></form>` : ''}
       <form method="post" action="/members/${m.id}/pause">${hidden}<button class="btn ghost">${t(L, 'pause')}</button></form>
       ${st === 'ending' || st === 'expired' ? html`<form method="post" action="/members/${m.id}/remind">${hidden}<button class="btn ghost">${t(L, 'remind_now')}</button></form>` : ''}`}
    <a class="btn ghost" href="/members/${m.id}/edit">${t(L, 'edit')}</a>
  </div>
  </div>
  <div class="split-side">

  ${st === 'paused' ? '' : html`
  <h2>${t(L, 'renew')}</h2>
  <form method="post" action="/members/${m.id}/renew" class="form card">
    ${hidden}
    <label>${t(L, 'plan')}<select name="plan_id">${plans.map((p) => planOption(L, p, p.months === m.plan_months))}</select></label>
    <label>${t(L, 'amount_received')}<input name="amount" type="number" min="0" max="1000000" step="1" placeholder="${t(L, 'plan_price')}"></label>
    <button class="btn">${t(L, 'renew_btn')}</button>
    <p class="muted small">${m.end_date >= today ? t(L, 'renew_from', { date: fmtDate(addDays(m.end_date, 1)) }) : t(L, 'renew_today')}</p>
  </form>`}

  <h2>${t(L, 'payments')}</h2>
  ${payments.length ? html`<ul class="list plain">${payments.map((p) => html`<li>${fmtDate(p.paid_on)}: <b>${inr(p.amount)}</b>, ${monthsText(L, p.months)} <span class="muted">${p.note}</span></li>`)}</ul>`
    : html`<p class="empty">${t(L, 'no_payments')}</p>`}

  <h2>${t(L, 'last_visits')}</h2>
  ${checkins.length ? html`<p>${checkins.map((c) => fmtDate(c.day)).join(', ')}</p>` : html`<p class="empty">${t(L, 'no_visits')}</p>`}

  <form method="post" action="/members/${m.id}/delete" class="danger-zone" data-confirm="${t(L, 'confirm_delete')}">
    ${hidden}<button class="link danger">${t(L, 'delete_member')}</button>
  </form>
  </div>
  </div>`;
}

function checkinPage({
  L, members, today, csrf, q, done,
}) {
  return html`
  <h1>${t(L, 'checkin_title')}</h1>
  <p class="muted">${fmtDate(today)} · ${t(L, 'checked_in_count', { n: done.size })}</p>
  <form class="search" method="get" action="/checkin" role="search">
    <input name="q" type="search" placeholder="${t(L, 'search')}" value="${q}" aria-label="${t(L, 'search')}" autofocus>
  </form>
  ${members.length ? html`<ul class="list cards">
    ${members.map((m) => {
    const st = memberState(m, today);
    return html`<li class="member">
      ${avatar(m, 'sm', st)}
      <div class="grow"><span class="name">${m.name}</span><div class="muted small">${fmtPhone(m.phone)}</div></div>
      ${done.has(m.id) ? html`<span class="chip active">${t(L, 'in_word')}</span>`
    : st === 'expired' || st === 'paused' ? stateChip(L, st)
      : html`<form method="post" action="/members/${m.id}/checkin?back=checkin"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn small">${t(L, 'checkin_btn')}</button></form>`}
    </li>`;
  })}
  </ul>` : html`<p class="empty">${q ? t(L, 'members_none_match') : t(L, 'members_empty')}</p>`}`;
}

function broadcastPage({
  L, csrf, counts, gym, waLive,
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
  <h1>${t(L, 'nav_more')}</h1>
  <ul class="menu">
    ${billingOn ? html`<li><a href="/billing">${icon('checkin')}<span>${t(L, 'nav_billing')}</span></a></li>` : ''}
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
    <div class="name">${g.name}${g.city ? `, ${g.city}` : ''}</div>
    <div class="sub">${g.owner_name}, ${fmtPhone(g.owner_phone)}, ${g.email}</div>
    <div class="sub">${g.members} members. Joined ${fmtDate(g.created_at.slice(0, 10))}${g.last_login_at ? `. Last login ${fmtDateTime(g.last_login_at)}` : ''}</div>
    ${g.bill ? html`<div class="sub">Billing: ${g.bill}${g.paid_until ? `, paid until ${fmtDate(g.paid_until)}` : ''}${g.sub_status ? `, autopay ${g.sub_status.toLowerCase()}` : ''}</div>` : ''}
  </li>`)}</ul>
  </div>`;
}

function errorPage(L, status) {
  return html`<div class="empty card center"><h1>${status === 404 ? t(L, 'not_found') : t(L, 'server_error')}</h1><a class="btn" href="/">${t(L, 'back_home')}</a></div>`;
}

module.exports = {
  layout, landing, signupPage, loginPage, forgotPage, resetPage, dashboard, membersPage, memberForm, memberPage,
  checkinPage, broadcastPage, messagesPage, settingsPage, legalPage, adminPage, errorPage, billingPage, checkoutPage,
};
