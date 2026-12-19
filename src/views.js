'use strict';
// Server-rendered pages. Every value goes through html`` which escapes it. `L` is the page language ('en' or 'hi').

const {
  html, raw, fmtDate, fmtDateTime, fmtPhone, inr, addDays,
} = require('./util');
const { memberState, daysLeft } = require('./members');
const { t, monthsText } = require('./i18n');

const brandName = () => process.env.BRAND_NAME || 'GymDesk';

function layout({
  L, title, gym, csrf, flash, body, waLive, description,
}) {
  const nav = gym ? html`
    <nav class="nav" aria-label="Main">
      <a href="/dashboard">${t(L, 'nav_home')}</a>
      <a href="/members">${t(L, 'nav_members')}</a>
      <a href="/checkin">${t(L, 'nav_checkin')}</a>
      <a href="/broadcast">${t(L, 'nav_broadcast')}</a>
      <a href="/messages">${t(L, 'nav_messages')}</a>
      <a href="/settings">${t(L, 'nav_settings')}</a>
    </nav>` : '';
  const other = L === 'hi' ? 'en' : 'hi';
  return html`<!doctype html>
<html lang="${L}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f766e">
<meta name="description" content="${description || t(L, 'hero_sub')}">
<title>${title ? `${title} · ` : ''}${gym ? gym.name : brandName()}</title>
<link rel="manifest" href="/static/manifest.webmanifest">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/icon-192.png">
<link rel="stylesheet" href="/static/style.css?v=2">
<script src="/static/app.js?v=2" defer></script>
</head>
<body>
<header class="top">
  <a class="brand" href="${gym ? '/dashboard' : '/'}">${gym ? gym.name : brandName()}</a>
  <div class="top-actions">
    ${gym ? html`<a class="btn small light" href="/members/new">${t(L, 'add_member')}</a>
      <form method="post" action="/logout" class="inline"><input type="hidden" name="_csrf" value="${csrf}"><button class="link light">${t(L, 'logout')}</button></form>`
    : html`<a class="link light" href="/login">${t(L, 'cta_login')}</a>`}
  </div>
</header>
${nav}
${gym && waLive === false ? html`<div class="banner">${t(L, 'test_mode_banner')}</div>` : ''}
<main>
${flash ? html`<div class="flash ${flash.type}" role="status">${flash.text}</div>` : ''}
${body}
</main>
<footer class="foot">
  <a href="/lang/${other}">${t(L, 'lang_switch')}</a>
  <a href="/terms">${t(L, 'footer_terms')}</a>
  <a href="/privacy">${t(L, 'footer_privacy')}</a>
  ${process.env.CONTACT_EMAIL ? html`<a href="mailto:${process.env.CONTACT_EMAIL}">${t(L, 'footer_contact')}</a>` : ''}
  <span class="muted">© ${new Date().getFullYear()} ${brandName()}</span>
</footer>
</body>
</html>`;
}

function landing(L) {
  const feat = (n) => html`<div class="card feature"><h3>${t(L, `f${n}_t`)}</h3><p>${t(L, `f${n}_d`)}</p></div>`;
  return html`
  <section class="hero">
    <h1>${t(L, 'hero_title')}</h1>
    <p class="lead">${t(L, 'hero_sub')}</p>
    <div class="row"><a class="btn big" href="/signup">${t(L, 'cta_create')}</a><a class="btn ghost big" href="/login">${t(L, 'cta_login')}</a></div>
  </section>
  <section class="grid3">${[1, 2, 3, 4, 5, 6].map(feat)}</section>
  <section>
    <h2>${t(L, 'how_title')}</h2>
    <ol class="steps"><li>${t(L, 'how1')}</li><li>${t(L, 'how2')}</li><li>${t(L, 'how3')}</li></ol>
  </section>
  <section>
    <h2>${t(L, 'faq_title')}</h2>
    ${[1, 2, 3].map((n) => html`<details class="card faq"><summary>${t(L, `faq${n}_q`)}</summary><p>${t(L, `faq${n}_a`)}</p></details>`)}
  </section>
  <section class="center"><a class="btn big" href="/signup">${t(L, 'cta_create')}</a></section>`;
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

function avatar(m, size = 'sm') {
  return m.photo
    ? html`<img class="avatar ${size}" src="/photos/${m.id}?v=${m.photo.slice(0, 6)}" alt="" loading="lazy">`
    : html`<span class="avatar ${size} empty" aria-hidden="true">${(m.name || '?').trim().charAt(0).toUpperCase()}</span>`;
}

function stateChip(L, st) {
  return html`<span class="chip ${st}">${t(L, `state_${st}`)}</span>`;
}

function memberLine(L, m, today, days) {
  const st = memberState(m, today, days);
  if (st === 'paused') return t(L, 'paused_since', { date: fmtDate(m.paused_on) });
  if (st === 'expired') return t(L, 'expired_on', { date: fmtDate(m.end_date) });
  return t(L, 'valid_till', { date: fmtDate(m.end_date), n: daysLeft(m, today) });
}

function memberRow(L, m, today, days) {
  return html`
  <li class="member">
    ${avatar(m)}
    <div class="grow">
      <a class="name stretched" href="/members/${m.id}">${m.name}</a>
      <div class="muted small">${fmtPhone(m.phone)} · ${memberLine(L, m, today, days)}</div>
    </div>
    ${stateChip(L, memberState(m, today, days))}
  </li>`;
}

function dashboard({
  L, gym, today, stats, ending, expired, checkedIn, setup,
}) {
  const days = gym.reminder_days;
  const setupLeft = setup.filter((s) => !s.done).length;
  return html`
  <h1>${t(L, 'hello', { name: gym.owner_name })}</h1>
  <p class="muted">${fmtDate(today)}</p>
  ${setupLeft ? html`
  <section class="card setup">
    <h2>${t(L, 'setup_title')}</h2>
    <ol>${setup.map((s) => html`<li class="${s.done ? 'done' : ''}"><a href="${s.href}">${t(L, s.key)}</a>${s.done ? html` <span class="chip active">${t(L, 'setup_done')}</span>` : ''}</li>`)}</ol>
  </section>` : ''}
  <div class="stats">
    <a class="stat" href="/members?state=active"><b>${stats.active}</b><span>${t(L, 'stat_active')}</span></a>
    <a class="stat warn" href="/members?state=ending"><b>${stats.ending}</b><span>${t(L, 'stat_ending', { n: days })}</span></a>
    <a class="stat bad" href="/members?state=expired"><b>${stats.expired}</b><span>${t(L, 'stat_expired')}</span></a>
    <a class="stat" href="/members?state=paused"><b>${stats.paused}</b><span>${t(L, 'stat_paused')}</span></a>
    <a class="stat" href="/checkin"><b>${checkedIn}</b><span>${t(L, 'stat_checkins')}</span></a>
    <div class="stat"><b>${inr(stats.collected)}</b><span>${t(L, 'stat_collected')}</span></div>
  </div>

  <h2>${t(L, 'ending_title')}</h2>
  ${ending.length ? html`<ul class="list">${ending.map((m) => memberRow(L, m, today, days))}</ul>`
    : html`<p class="empty">${t(L, 'ending_none', { n: days })}</p>`}

  <h2>${t(L, 'expired_title')}</h2>
  ${expired.length ? html`<ul class="list">${expired.map((m) => memberRow(L, m, today, days))}</ul>`
    : html`<p class="empty">${t(L, 'expired_none')}</p>`}`;
}

function membersPage({
  L, gym, members, today, state, q, counts, total,
}) {
  const tab = (key, label) => html`<a class="tab ${state === key ? 'on' : ''}" href="/members?state=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}">${label} <span>${counts[key]}</span></a>`;
  return html`
  <div class="row between"><h1>${t(L, 'members_title')}</h1>${total ? html`<a class="small" href="/members.csv">${t(L, 'export_csv')}</a>` : ''}</div>
  <form class="search" method="get" action="/members" role="search">
    <input type="hidden" name="state" value="${state}">
    <input name="q" type="search" placeholder="${t(L, 'search')}" value="${q}" aria-label="${t(L, 'search')}">
  </form>
  <div class="tabs">
    ${tab('all', t(L, 'tab_all'))}${tab('active', t(L, 'state_active'))}${tab('ending', t(L, 'state_ending'))}${tab('expired', t(L, 'state_expired'))}${tab('paused', t(L, 'state_paused'))}
  </div>
  ${members.length ? html`<ul class="list">${members.map((m) => memberRow(L, m, today, gym.reminder_days))}</ul>`
    : total ? html`<p class="empty">${t(L, 'members_none_match')}</p>`
      : html`<div class="empty card"><p>${t(L, 'members_empty')}</p><a class="btn" href="/members/new">${t(L, 'members_empty_cta')}</a></div>`}`;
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
    <div class="photo-pick">
      ${member ? avatar(member, 'lg') : html`<span class="avatar lg empty" aria-hidden="true">+</span>`}
      <label class="file btn ghost small">${t(L, 'photo')}<input type="file" name="photo" accept="image/*" capture="user" data-photo-input></label>
      <p class="muted small">${t(L, 'photo_hint')}</p>
    </div>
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
  <div class="profile card">
    ${avatar(m, 'lg')}
    <div>
      <h1>${m.name}</h1>
      <p><a href="https://wa.me/${m.phone}" target="_blank" rel="noopener">${fmtPhone(m.phone)}</a></p>
      ${stateChip(L, st)}
    </div>
  </div>
  <dl class="facts card">
    <dt>${t(L, 'joined')}</dt><dd>${fmtDate(m.join_date)}</dd>
    <dt>${t(L, 'plan')}</dt><dd>${monthsText(L, m.plan_months)}, ${inr(m.fee)}</dd>
    <dt>${t(L, 'valid_till_label')}</dt><dd>${fmtDate(m.end_date)}${st === 'paused' ? '' : st === 'expired' ? ` (${t(L, 'expired_word')})` : ` (${t(L, 'days_left', { n: left })})`}</dd>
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
  </form>`;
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
  ${members.length ? html`<ul class="list">
    ${members.map((m) => {
    const st = memberState(m, today);
    return html`<li class="member">
      ${avatar(m)}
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
  L, gym, plans, csrf, waLive,
}) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  const sel = (a, b) => (a === b ? raw('selected') : '');
  return html`
  <h1>${t(L, 'settings_title')}</h1>
  <h2>${t(L, 'gym_details')}</h2>
  <form method="post" action="/settings" class="form card">
    ${hidden}
    <label>${t(L, 'gym_name')}<input name="name" required maxlength="80" value="${gym.name}"></label>
    <label>${t(L, 'city')}<input name="city" maxlength="60" value="${gym.city}"></label>
    <label>${t(L, 'address')}<textarea name="address" maxlength="300" rows="2">${gym.address}</textarea></label>
    <label>${t(L, 'your_name')}<input name="owner_name" required maxlength="60" value="${gym.owner_name}"></label>
    <label>${t(L, 'your_whatsapp')}<input name="owner_phone" required inputmode="tel" value="${fmtPhone(gym.owner_phone)}"></label>
    <label>${t(L, 'reminder_days')}<input name="reminder_days" type="number" min="1" max="15" required value="${gym.reminder_days}"></label>
    <label>${t(L, 'msg_lang')}
      <select name="lang"><option value="en" ${sel(gym.lang, 'en')}>English</option><option value="hi" ${sel(gym.lang, 'hi')}>हिंदी</option></select>
    </label>
    <button class="btn">${t(L, 'save')}</button>
  </form>

  <h2 id="plans">${t(L, 'plans_title')}</h2>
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

  <h2 id="whatsapp">${t(L, 'wa_title')}</h2>
  <div class="card">
    <p><b>${waLive ? t(L, 'wa_live') : t(L, 'wa_test')}</b></p>
    <p class="muted small">${waLive ? t(L, 'wa_live_sub') : t(L, 'wa_test_sub')}</p>
    <form method="post" action="/settings/test-message">${hidden}<button class="btn ghost">${t(L, 'send_test')}</button></form>
  </div>

  <h2>${t(L, 'security_title')}</h2>
  <form method="post" action="/settings/password" class="form card">
    ${hidden}
    <label>${t(L, 'current_password')}<input name="current" type="password" required autocomplete="current-password"></label>
    <label>${t(L, 'new_password')}<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="${t(L, 'password_hint')}"></label>
    <button class="btn">${t(L, 'change_password')}</button>
  </form>
  <form method="post" action="/settings/logout-all" class="spaced">${hidden}<button class="btn ghost">${t(L, 'logout_all')}</button></form>

  <h2>${t(L, 'data_title')}</h2>
  <div class="card"><p class="muted small">${t(L, 'data_sub')}</p><a class="btn ghost" href="/members.csv">${t(L, 'export_csv')}</a></div>`;
}

function legalPage({ title, body }) {
  return html`<article class="legal card"><h1>${title}</h1>${body}</article>`;
}

function adminPage({ gyms, totals }) {
  return html`
  <h1>Admin</h1>
  <div class="stats">
    <div class="stat"><b>${totals.gyms}</b><span>Gyms</span></div>
    <div class="stat"><b>${totals.members}</b><span>Members</span></div>
    <div class="stat"><b>${totals.new7}</b><span>New gyms, 7 days</span></div>
  </div>
  <div class="table-wrap card"><table class="table">
    <thead><tr><th>Gym</th><th>Owner</th><th>Members</th><th>Joined</th><th>Last login</th></tr></thead>
    <tbody>${gyms.map((g) => html`<tr><td>${g.name}<div class="muted small">${g.city}</div></td><td>${g.owner_name}<div class="muted small">${fmtPhone(g.owner_phone)} · ${g.email}</div></td><td>${g.members}</td><td>${fmtDate(g.created_at.slice(0, 10))}</td><td>${g.last_login_at ? fmtDateTime(g.last_login_at) : ''}</td></tr>`)}</tbody>
  </table></div>`;
}

function errorPage(L, status) {
  return html`<div class="empty card center"><h1>${status === 404 ? t(L, 'not_found') : t(L, 'server_error')}</h1><a class="btn" href="/">${t(L, 'back_home')}</a></div>`;
}

module.exports = {
  layout, landing, signupPage, loginPage, forgotPage, resetPage, dashboard, membersPage, memberForm, memberPage,
  checkinPage, broadcastPage, messagesPage, settingsPage, legalPage, adminPage, errorPage,
};
