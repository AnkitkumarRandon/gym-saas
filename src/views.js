'use strict';
// Server-rendered pages. Every value goes through html`` which escapes it.

const {
  html, raw, fmtDate, fmtDateTime, fmtPhone, inr, todayIST, addDays,
} = require('./util');
const { memberState, daysLeft } = require('./members');

const STATE_LABEL = {
  active: 'Active', ending: 'Ending soon', expired: 'Expired', paused: 'Paused',
};

function layout({ title, gym, csrf, flash, body, waLive }) {
  const nav = gym ? html`
    <nav class="nav">
      <a href="/dashboard">Home</a>
      <a href="/members">Members</a>
      <a href="/checkin">Check-in</a>
      <a href="/broadcast">Broadcast</a>
      <a href="/messages">Messages</a>
      <a href="/settings">Settings</a>
      <form method="post" action="/logout" class="inline"><input type="hidden" name="_csrf" value="${csrf}"><button class="link">Log out</button></form>
    </nav>` : '';
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0f766e">
<title>${title ? `${title} · ` : ''}${gym ? gym.name : 'GymDesk'}</title>
<link rel="stylesheet" href="/static/style.css">
</head>
<body>
<header class="top">
  <a class="brand" href="${gym ? '/dashboard' : '/'}">${gym ? gym.name : 'GymDesk'}</a>
  ${gym ? html`<a class="btn small" href="/members/new">+ Add member</a>` : ''}
</header>
${nav}
${gym && waLive === false ? html`<div class="banner">WhatsApp is in test mode: messages are saved on the Messages page but not sent.</div>` : ''}
<main>
${flash ? html`<div class="flash ${flash.type}">${flash.text}</div>` : ''}
${body}
</main>
</body>
</html>`;
}

function landing() {
  return html`
  <section class="hero">
    <h1>Run your gym from your phone</h1>
    <p>Add members with a photo, see whose plan ends this week, pause and resume memberships, and send WhatsApp reminders and announcements to everyone.</p>
    <div class="row"><a class="btn" href="/signup">Create your gym</a><a class="btn ghost" href="/login">Log in</a></div>
  </section>
  <section class="cards3">
    <div class="card"><h3>Members with photos</h3><p>Name, WhatsApp number, joining date and plan, with a photo from the phone camera.</p></div>
    <div class="card"><h3>Renewal reminders</h3><p>The member and the owner get a WhatsApp message 3 days before a plan ends.</p></div>
    <div class="card"><h3>WhatsApp broadcast</h3><p>Holiday timings, offers or a new batch: one message to every member.</p></div>
  </section>`;
}

function signupPage({ csrf, values = {}, error }) {
  return html`
  <h1>Create your gym</h1>
  ${error ? html`<div class="flash error">${error}</div>` : ''}
  <form method="post" action="/signup" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>Gym name<input name="gym_name" required maxlength="80" value="${values.gym_name}"></label>
    <label>City<input name="city" maxlength="60" value="${values.city}"></label>
    <label>Your name<input name="owner_name" required maxlength="60" value="${values.owner_name}"></label>
    <label>Your WhatsApp number<input name="owner_phone" required inputmode="tel" placeholder="98765 43210" value="${values.owner_phone}"></label>
    <label>Email<input name="email" type="email" required maxlength="120" value="${values.email}"></label>
    <label>Password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
    <button class="btn">Create gym</button>
    <p class="muted">Already have an account? <a href="/login">Log in</a></p>
  </form>`;
}

function loginPage({ csrf, email, error }) {
  return html`
  <h1>Log in</h1>
  ${error ? html`<div class="flash error">${error}</div>` : ''}
  <form method="post" action="/login" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>Email<input name="email" type="email" required value="${email}"></label>
    <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn">Log in</button>
    <p class="muted">New here? <a href="/signup">Create your gym</a></p>
  </form>`;
}

function avatar(m, size = 'sm') {
  return m.photo
    ? html`<img class="avatar ${size}" src="/photos/${m.id}?v=${m.photo.slice(0, 6)}" alt="" loading="lazy">`
    : html`<span class="avatar ${size} empty">${(m.name || '?').trim().charAt(0).toUpperCase()}</span>`;
}

function waLink(phone) {
  return `https://wa.me/${phone}`;
}

function memberRow(m, { today, days, csrf }) {
  const st = memberState(m, today, days);
  const left = daysLeft(m, today);
  const endText = st === 'paused'
    ? `Paused since ${fmtDate(m.paused_on)}`
    : st === 'expired' ? `Expired ${fmtDate(m.end_date)}` : `Valid till ${fmtDate(m.end_date)} (${left} day${left === 1 ? '' : 's'})`;
  return html`
  <li class="member">
    ${avatar(m)}
    <div class="grow">
      <a class="name" href="/members/${m.id}">${m.name}</a>
      <div class="muted small">${fmtPhone(m.phone)} · ${endText}</div>
    </div>
    <span class="chip ${st}">${STATE_LABEL[st]}</span>
  </li>`;
}

function dashboard({ gym, today, stats, ending, expired, checkedIn, csrf }) {
  return html`
  <h1>Hello, ${gym.owner_name}</h1>
  <p class="muted">${fmtDate(today)}</p>
  <div class="stats">
    <a class="stat" href="/members?state=active"><b>${stats.active}</b><span>Active</span></a>
    <a class="stat warn" href="/members?state=ending"><b>${stats.ending}</b><span>Ending in ${gym.reminder_days} days</span></a>
    <a class="stat bad" href="/members?state=expired"><b>${stats.expired}</b><span>Expired</span></a>
    <a class="stat" href="/members?state=paused"><b>${stats.paused}</b><span>Paused</span></a>
    <a class="stat" href="/checkin"><b>${checkedIn}</b><span>Checked in today</span></a>
    <div class="stat"><b>${inr(stats.collected)}</b><span>Collected this month</span></div>
  </div>

  <h2>Plans ending soon</h2>
  ${ending.length ? html`<ul class="list">${ending.map((m) => memberRow(m, { today, days: gym.reminder_days, csrf }))}</ul>`
    : html`<p class="muted">No memberships end in the next ${gym.reminder_days} days.</p>`}

  <h2>Expired, not renewed</h2>
  ${expired.length ? html`<ul class="list">${expired.map((m) => memberRow(m, { today, days: gym.reminder_days, csrf }))}</ul>`
    : html`<p class="muted">Nobody is waiting to renew.</p>`}`;
}

function membersPage({ gym, members, today, state, q, counts, csrf }) {
  const tab = (key, label) => html`<a class="tab ${state === key ? 'on' : ''}" href="/members?state=${key}${q ? `&q=${encodeURIComponent(q)}` : ''}">${label} <span>${counts[key]}</span></a>`;
  return html`
  <h1>Members</h1>
  <form class="search" method="get" action="/members">
    <input type="hidden" name="state" value="${state}">
    <input name="q" type="search" placeholder="Search name or phone" value="${q}">
  </form>
  <div class="tabs">
    ${tab('all', 'All')}${tab('active', 'Active')}${tab('ending', 'Ending soon')}${tab('expired', 'Expired')}${tab('paused', 'Paused')}
  </div>
  ${members.length ? html`<ul class="list">${members.map((m) => memberRow(m, { today, days: gym.reminder_days, csrf }))}</ul>`
    : html`<p class="muted">No members here yet. <a href="/members/new">Add a member</a></p>`}`;
}

function memberForm({ csrf, plans, member, values = {}, error, today }) {
  const v = { join_date: today, ...member, ...values };
  const editing = Boolean(member);
  return html`
  <h1>${editing ? `Edit ${member.name}` : 'Add member'}</h1>
  ${error ? html`<div class="flash error">${error}</div>` : ''}
  <form method="post" enctype="multipart/form-data" class="form card"
        action="${editing ? `/members/${member.id}/edit` : '/members'}?_csrf=${encodeURIComponent(csrf)}">
    <div class="photo-pick">
      ${member ? avatar(member, 'lg') : ''}
      <label class="file">Photo<input type="file" name="photo" accept="image/*" capture="user"></label>
      <p class="muted small">Take a photo with the phone camera. It is shrunk and compressed before saving.</p>
    </div>
    <label>Full name<input name="name" required maxlength="80" value="${v.name}"></label>
    <label>WhatsApp number<input name="phone" required inputmode="tel" placeholder="98765 43210" value="${v.phone ? fmtPhone(v.phone) : v.phone_raw}"></label>
    ${editing ? '' : html`
    <label>Joining date<input name="join_date" type="date" required value="${v.join_date}"></label>
    <label>Plan
      <select name="plan_id" required>
        ${plans.map((p) => html`<option value="${p.id}" ${String(v.plan_id) === String(p.id) ? raw('selected') : ''}>${p.name}: ${p.months} month${p.months > 1 ? 's' : ''}, ${inr(p.price)}</option>`)}
      </select>
    </label>
    <label>Fee paid (₹)<input name="fee" type="number" min="0" step="1" placeholder="Leave empty to use the plan price" value="${v.fee_raw}"></label>`}
    ${editing ? html`<label>Valid till<input name="end_date" type="date" required value="${v.end_date}"></label>` : ''}
    <label>Notes<textarea name="notes" maxlength="500" rows="2">${v.notes}</textarea></label>
    <button class="btn">${editing ? 'Save changes' : 'Add member'}</button>
  </form>`;
}

function memberPage({ gym, m, today, csrf, payments, plans, checkins }) {
  const st = memberState(m, today, gym.reminder_days);
  const left = daysLeft(m, today);
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  return html`
  <div class="profile card">
    ${avatar(m, 'lg')}
    <div>
      <h1>${m.name}</h1>
      <p><a href="${waLink(m.phone)}" target="_blank" rel="noopener">${fmtPhone(m.phone)}</a></p>
      <span class="chip ${st}">${STATE_LABEL[st]}</span>
    </div>
  </div>
  <dl class="facts card">
    <dt>Joined</dt><dd>${fmtDate(m.join_date)}</dd>
    <dt>Plan</dt><dd>${m.plan_months} month${m.plan_months > 1 ? 's' : ''}, ${inr(m.fee)}</dd>
    <dt>Valid till</dt><dd>${fmtDate(m.end_date)}${st === 'paused' ? '' : st === 'expired' ? ' (expired)' : ` (${left} days left)`}</dd>
    ${st === 'paused' ? html`<dt>Paused since</dt><dd>${fmtDate(m.paused_on)}</dd>` : ''}
    ${m.notes ? html`<dt>Notes</dt><dd>${m.notes}</dd>` : ''}
  </dl>

  <div class="actions">
    ${st === 'paused'
    ? html`<form method="post" action="/members/${m.id}/resume">${hidden}<button class="btn">Resume membership</button></form>
       <p class="muted small">Resuming adds the paused days to the end date.</p>`
    : html`<form method="post" action="/members/${m.id}/pause">${hidden}<button class="btn ghost">Pause membership</button></form>
       ${st !== 'expired' ? html`<form method="post" action="/members/${m.id}/checkin">${hidden}<button class="btn ghost">Check in today</button></form>` : ''}`}
    <a class="btn ghost" href="/members/${m.id}/edit">Edit</a>
  </div>

  ${st === 'paused' ? '' : html`
  <h2>Renew</h2>
  <form method="post" action="/members/${m.id}/renew" class="form card">
    ${hidden}
    <label>Plan
      <select name="plan_id">
        ${plans.map((p) => html`<option value="${p.id}" ${p.months === m.plan_months ? raw('selected') : ''}>${p.name}: ${p.months} month${p.months > 1 ? 's' : ''}, ${inr(p.price)}</option>`)}
      </select>
    </label>
    <label>Amount received (₹)<input name="amount" type="number" min="0" step="1" placeholder="Plan price"></label>
    <button class="btn">Renew and record payment</button>
    <p class="muted small">${m.end_date >= today ? `The new period starts on ${fmtDate(addDays(m.end_date, 1))}.` : 'The new period starts today.'}</p>
  </form>`}

  <h2>Payments</h2>
  ${payments.length ? html`<ul class="list plain">${payments.map((p) => html`<li>${fmtDate(p.paid_on)}: ${inr(p.amount)} for ${p.months} month${p.months > 1 ? 's' : ''} <span class="muted">${p.note}</span></li>`)}</ul>`
    : html`<p class="muted">No payments recorded.</p>`}

  <h2>Last visits</h2>
  ${checkins.length ? html`<p>${checkins.map((c) => fmtDate(c.day)).join(', ')}</p>` : html`<p class="muted">No check-ins yet.</p>`}

  <form method="post" action="/members/${m.id}/delete" class="danger-zone" onsubmit="return confirm('Delete ${m.name.replace(/[^\w\s]/g, '')} and their photo?')">
    ${hidden}<button class="link danger">Delete member</button>
  </form>`;
}

function checkinPage({ members, today, csrf, q, done }) {
  return html`
  <h1>Check-in</h1>
  <p class="muted">${fmtDate(today)} · ${done.size} checked in</p>
  <form class="search" method="get" action="/checkin">
    <input name="q" type="search" placeholder="Search name or phone" value="${q}" autofocus>
  </form>
  <ul class="list">
    ${members.map((m) => {
    const st = memberState(m, today);
    return html`<li class="member">
      ${avatar(m)}
      <div class="grow"><span class="name">${m.name}</span><div class="muted small">${fmtPhone(m.phone)}</div></div>
      ${done.has(m.id) ? html`<span class="chip active">In</span>`
    : st === 'expired' || st === 'paused' ? html`<span class="chip ${st}">${STATE_LABEL[st]}</span>`
      : html`<form method="post" action="/members/${m.id}/checkin?back=checkin"><input type="hidden" name="_csrf" value="${csrf}"><button class="btn small">Check in</button></form>`}
    </li>`;
  })}
  </ul>`;
}

function broadcastPage({ csrf, counts, gym, waLive }) {
  return html`
  <h1>WhatsApp broadcast</h1>
  <p class="muted">Send one message to your members, for example holiday timings or a new offer.</p>
  <form method="post" action="/broadcast" class="form card">
    <input type="hidden" name="_csrf" value="${csrf}">
    <label>Message<textarea name="message" required maxlength="900" rows="5" placeholder="Gym will stay closed on Sunday for maintenance."></textarea></label>
    <label>Send to
      <select name="audience">
        <option value="current">Current members (${counts.current})</option>
        <option value="all">Everyone, including expired and paused (${counts.all})</option>
        <option value="expired">Expired members only (${counts.expired})</option>
      </select>
    </label>
    <p class="muted small">Each message starts with "${gym.name}:".${waLive ? '' : ' Test mode is on, so nothing is sent yet.'}</p>
    <button class="btn" onclick="return confirm('Send this message on WhatsApp?')">Send broadcast</button>
  </form>`;
}

const KIND_LABEL = {
  broadcast: 'Broadcast', reminder_member: 'Reminder to member', reminder_owner: 'Reminder to you', test: 'Test',
};

function messagesPage({ messages }) {
  return html`
  <h1>Messages</h1>
  <p class="muted">The last 200 WhatsApp messages from this gym.</p>
  ${messages.length ? html`<ul class="list plain msgs">${messages.map((x) => html`
    <li>
      <div class="small"><b>${KIND_LABEL[x.kind] || x.kind}</b> to ${fmtPhone(x.to_phone)} · ${fmtDateTime(x.created_at)}
        <span class="chip ${x.status === 'sent' ? 'active' : x.status === 'failed' ? 'expired' : 'paused'}">${x.status === 'dry_run' ? 'test mode' : x.status}</span></div>
      <div class="body">${x.body}</div>
      ${x.error ? html`<div class="small error-text">${x.error}</div>` : ''}
    </li>`)}</ul>` : html`<p class="muted">No messages yet.</p>`}`;
}

function settingsPage({ gym, plans, csrf, waLive, provider }) {
  const hidden = html`<input type="hidden" name="_csrf" value="${csrf}">`;
  return html`
  <h1>Settings</h1>
  <form method="post" action="/settings" class="form card">
    ${hidden}
    <label>Gym name<input name="name" required maxlength="80" value="${gym.name}"></label>
    <label>City<input name="city" maxlength="60" value="${gym.city}"></label>
    <label>Your name<input name="owner_name" required maxlength="60" value="${gym.owner_name}"></label>
    <label>Your WhatsApp number<input name="owner_phone" required inputmode="tel" value="${fmtPhone(gym.owner_phone)}"></label>
    <label>Send renewal reminders this many days before a plan ends
      <input name="reminder_days" type="number" min="1" max="15" required value="${gym.reminder_days}"></label>
    <button class="btn">Save</button>
  </form>

  <h2>Plans</h2>
  <form method="post" action="/settings/plans" class="form card">
    ${hidden}
    ${plans.map((p) => html`
    <div class="plan-row">
      <input type="hidden" name="id" value="${p.id}">
      <input name="pname" maxlength="40" value="${p.name}" aria-label="Plan name">
      <input name="months" type="number" min="1" max="36" value="${p.months}" aria-label="Months">
      <input name="price" type="number" min="0" value="${p.price}" aria-label="Price in rupees">
    </div>`)}
    <div class="plan-row">
      <input type="hidden" name="id" value="new">
      <input name="pname" maxlength="40" placeholder="New plan name">
      <input name="months" type="number" min="1" max="36" placeholder="Months">
      <input name="price" type="number" min="0" placeholder="₹">
    </div>
    <p class="muted small">Name, months, price in rupees. Clear a plan's name to hide it.</p>
    <button class="btn">Save plans</button>
  </form>

  <h2>WhatsApp</h2>
  <div class="card">
    <p>Mode: <b>${waLive ? 'Live (WhatsApp Business Cloud API)' : 'Test mode'}</b></p>
    <p class="muted small">${waLive ? 'Messages are sent from your WhatsApp Business number.' : 'Messages are written to the Messages page only. Add the WhatsApp Business details on the server to send for real.'}</p>
    <form method="post" action="/settings/test-message">${hidden}<button class="btn ghost">Send me a test message</button></form>
  </div>`;
}

function notFound() {
  return html`<h1>Not found</h1><p><a href="/dashboard">Back to home</a></p>`;
}

module.exports = {
  layout, landing, signupPage, loginPage, dashboard, membersPage, memberForm, memberPage, checkinPage,
  broadcastPage, messagesPage, settingsPage, notFound, todayIST,
};
