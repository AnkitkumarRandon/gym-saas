'use strict';
// All text shown in the app. t(lang, key, vars) looks up a key; English is the only language.

const en = {
  brand: 'GymDesk',
  nav_home: 'Home', nav_members: 'Members', nav_checkin: 'Check-in', nav_broadcast: 'Broadcast',
  nav_messages: 'Messages', nav_settings: 'Settings', nav_more: 'More', features_title: 'Everything the front desk needs', logout: 'Log out', add_member: '+ Add member',
  test_mode_banner: 'WhatsApp is in test mode: messages are saved on the Messages page but not sent.',
  state_active: 'Active', state_ending: 'Ending soon', state_expired: 'Expired', state_paused: 'Paused',
  // landing
  hero_title: 'Know who has paid, who is due, and remind them on WhatsApp',
  hero_sub: 'Simple member records with photos, one-tap renewals and automatic WhatsApp reminders. Made for Indian gyms.',
  cta_create: 'Create your gym', cta_login: 'Log in',
  f1_t: 'Members with photos', f1_d: 'Photo, name, WhatsApp number and plan. About 30 seconds per member.',
  f2_t: 'Automatic renewal reminders', f2_d: 'Members and you get a WhatsApp message 3 days before a plan ends.',
  f3_t: 'Pause and resume', f3_d: 'Member travelling or injured? Pause the plan. The days are added back when they return.',
  f4_t: 'WhatsApp broadcast', f4_d: 'Holiday timings, offers or a new batch: one message to every member.',
  f5_t: 'Front-desk check-in', f5_d: 'Search a name and tap Check in. Expired members are stopped at the desk.',
  f6_t: 'Collections at a glance', f6_d: 'See who is active, who is ending this week, who has not renewed and what you collected this month.',
  how_title: 'Start in 3 steps', how1: 'Create your gym account', how2: 'Set your plan prices', how3: 'Add members with their photo',
  faq_title: 'Questions',
  faq1_q: 'Do I need to install anything?', faq1_a: 'No. It works in the phone browser. You can add it to your home screen like an app.',
  faq2_q: 'Is my members\' data safe?', faq2_a: 'Each gym sees only its own members. Photos are compressed and stored on our server, and backups run every day.',
  faq3_q: 'Which devices does it work on?', faq3_a: 'Any Android phone, iPhone, tablet, laptop or desktop with an up-to-date browser. The same account works on all of them.',
  footer_terms: 'Terms', footer_privacy: 'Privacy', footer_contact: 'Contact',
  // auth
  signup_title: 'Create your gym', gym_name: 'Gym name', city: 'City', your_name: 'Your name',
  your_whatsapp: 'Your WhatsApp number', email: 'Email', password: 'Password', password_hint: 'At least 8 characters',
  agree_terms: 'By creating an account you agree to the {terms} and {privacy}.',
  have_account: 'Already have an account?', new_here: 'New here?', login_title: 'Log in',
  forgot_link: 'Forgot password?', forgot_title: 'Reset your password',
  forgot_sub: 'Enter your account email and we will send you a link to set a new password.',
  send_link: 'Send link', forgot_sent: 'If an account exists for that email, a reset link is on its way. It works for 1 hour.',
  reset_title: 'Set a new password', new_password: 'New password', save_password: 'Save password',
  reset_bad: 'This link has expired or was already used. Ask for a new one.',
  reset_done: 'Password changed. Please log in with the new password.',
  err_login: 'Wrong email or password.', err_too_many: 'Too many tries. Please wait a few minutes and try again.',
  err_required: 'Please fill in {field}.', err_phone: 'Please enter a valid 10-digit Indian mobile number.',
  err_email: 'Please enter a valid email.', err_password: 'The password needs at least 8 characters.',
  err_email_taken: 'An account with this email already exists. Try logging in.',
  err_form_expired: 'This form expired. Please reload the page and try again.',
  // dashboard
  hello: 'Hello, {name}', stat_active: 'Active', stat_ending: 'Ending in {n} days', stat_expired: 'Expired',
  stat_paused: 'Paused', stat_checkins: 'Checked in today', stat_collected: 'Collected this month',
  ending_title: 'Plans ending soon', ending_none: 'No plans end in the next {n} days.',
  expired_title: 'Expired, not renewed', expired_none: 'Nobody is waiting to renew.',
  setup_title: 'Get your gym ready', setup1: 'Check your plan prices', setup2: 'Add your first member',
  setup3: 'Send yourself a test WhatsApp', setup_done: 'Done',
  // members
  members_title: 'Members', search: 'Search name or phone', tab_all: 'All',
  members_empty: 'No members here yet.', members_empty_cta: 'Add your first member',
  members_none_match: 'No members match this search.', export_csv: 'Download list (CSV)',
  valid_till: 'Valid till {date} ({n} days)', valid_till_one: 'Valid till {date} (1 day)', valid_till_today: 'Last day today ({date})', last_day: 'last day today', days_left_one: '1 day left', expired_on: 'Expired {date}', paused_since: 'Paused since {date}',
  add_title: 'Add member', take_photo: 'Take photo', upload_photo: 'Upload photo', capture: 'Capture photo', retake: 'Retake', use_photo: 'Use photo', switch_camera: 'Switch camera', cancel: 'Cancel', camera_starting: 'Starting the camera…', camera_ready: 'Fit the face inside the circle, then tap the round button.', camera_check: 'Happy with it? Tap Use photo, or Retake.', camera_denied: 'Camera access is blocked. Allow the camera for this site in your browser settings, or use Upload photo.', camera_none: 'No camera was found on this device. Use Upload photo instead.', camera_failed: 'The camera could not start. Use Upload photo instead.', camera_added: 'Photo added. It is saved when you press the button below.', edit_title: 'Edit {name}', photo: 'Photo', photo_hint: 'Use the camera or pick a picture. It is shrunk and compressed before saving.',
  full_name: 'Full name', whatsapp_no: 'WhatsApp number', join_date: 'Joining date', plan: 'Plan',
  fee_paid: 'Fee paid (₹)', fee_hint: 'Leave empty to use the plan price', notes: 'Notes', save_changes: 'Save changes',
  joined: 'Joined', valid_till_label: 'Valid till', days_left: '{n} days left', expired_word: 'expired',
  pause: 'Pause membership', resume: 'Resume membership', resume_hint: 'Resuming adds the paused days to the end date.',
  checkin_today: 'Check in today', edit: 'Edit', remind_now: 'Send renewal reminder',
  renew: 'Renew', amount_received: 'Amount received (₹)', plan_price: 'Plan price', renew_btn: 'Renew and record payment',
  renew_from: 'The new period starts on {date}.', renew_today: 'The new period starts today.',
  payments: 'Payments', no_payments: 'No payments recorded.', last_visits: 'Last visits', no_visits: 'No check-ins yet.',
  delete_member: 'Delete member', confirm_delete: 'Delete this member and their photo? This cannot be undone.',
  months: '{n} month', months_pl: '{n} months',
  // check-in
  checkin_title: 'Check-in', checked_in_count: '{n} checked in', checkin_btn: 'Check in', in_word: 'In',
  // broadcast / messages
  broadcast_title: 'WhatsApp broadcast', broadcast_sub: 'Send one message to your members, for example holiday timings or a new offer.',
  message: 'Message', send_to: 'Send to', aud_current: 'Current members ({n})', aud_all: 'Everyone, including expired and paused ({n})',
  aud_expired: 'Expired members only ({n})', broadcast_prefix: 'Each message starts with "{gym}:".',
  test_mode_note: 'Test mode is on, so nothing is sent yet.', send_broadcast: 'Send broadcast',
  confirm_broadcast: 'Send this message on WhatsApp?',
  broadcast_left: '{left} of {limit} broadcast messages left this month (one message per member). The count resets on {date}.',
  broadcast_over: 'Not sent: this would send {n} messages, and {left} of your {limit} broadcast messages are left this month. Pick a smaller group, or wait until {date}.',
  messages_title: 'Messages', messages_sub: 'The last 200 WhatsApp messages from this gym.', messages_none: 'No messages yet.',
  kind_broadcast: 'Broadcast', kind_reminder_member: 'Reminder to member', kind_reminder_owner: 'Reminder to you', kind_test: 'Test',
  st_sent: 'sent', st_failed: 'failed', st_dry_run: 'test mode',
  // settings
  settings_title: 'Settings', gym_details: 'Gym details', address: 'Address', reminder_days: 'Send renewal reminders this many days before a plan ends',
  save: 'Save',
  plans_title: 'Plans', plans_hint: 'Name, months, price in rupees. Clear a plan\'s name to hide it.', new_plan: 'New plan name', save_plans: 'Save plans',
  wa_title: 'WhatsApp', wa_live: 'Live (WhatsApp Business)', wa_test: 'Test mode', wa_live_sub: 'Messages are sent from your WhatsApp Business number.',
  wa_test_sub: 'Messages are saved on the Messages page only, until WhatsApp Business is connected on the server.',
  send_test: 'Send me a test message',
  security_title: 'Password and sign-in', current_password: 'Current password', change_password: 'Change password',
  logout_all: 'Log out on all devices', password_changed: 'Password changed. Other devices were logged out.',
  err_current_password: 'Your current password is wrong.',
  data_title: 'Your data', data_sub: 'Download your members list any time.',
  // misc
  nav_billing: 'Subscription',
  bill_title: 'Your subscription', bill_price: '{price} a month', bill_sub: 'Everything in GymDesk for your gym: members, reminders, broadcasts and check-ins. Pay monthly by UPI Autopay, card or bank mandate. Cancel any time.',
  bill_off: 'Payments are not switched on yet, so your gym has full access for now.',
  bill_trial: 'Your free trial ends on {date} ({n} days left).', bill_trial_cta: 'Set up autopay now and your first payment is taken when the trial ends.',
  bill_active: 'Your subscription is active. You are paid up until {date}.',
  bill_grace: 'Your payment is due. You can keep using GymDesk until {date}.',
  bill_locked: 'Your free trial or last payment has ended. Start the subscription to keep using GymDesk. Your members and photos are safe.',
  bill_pending: 'Your autopay approval is with your bank. This page updates once Cashfree confirms it.',
  bill_status: 'Autopay status: {status}', bill_start: 'Start subscription', bill_cancel: 'Cancel subscription',
  bill_already: 'Autopay is already set up for your gym, so nothing new was started.',
  checkin_more: '{n} more members are not shown. Search a name to find them.',
  bill_cancel_confirm: 'Cancel your GymDesk subscription? You keep access until the end of the period you have paid for.',
  bill_cancelled: 'Your subscription is cancelled. You keep access until {date}.',
  bill_error: 'Cashfree could not start the payment just now. Please try again in a minute.',
  bill_redirect: 'Opening Cashfree to set up autopay…', bill_redirect_fallback: 'If nothing opens, tap the button below.', bill_open: 'Open Cashfree',
  bill_banner_trial: 'Free trial: {n} days left.', bill_banner_grace: 'Payment due.', bill_banner_cta: 'Set up autopay',

  // simpler screens
  cta_start: 'Start free for {n} days', hero_note: 'Then {price} a month. No card needed to start.',
  f7_t: 'Phone or laptop', f7_d: 'Use it on the reception laptop and on your phone. Same account, same members.',
  also_title: 'Also included', also_list: 'Pause and resume plans, front-desk check-in, WhatsApp broadcast to all members, monthly collections, CSV download.',
  end_title: 'Ready when you are',
  alt_hero: 'Gym owner at the front desk', alt_members: 'Taking a member photo', alt_reminders: 'WhatsApp renewal reminder', alt_desk: 'Member list on a laptop',
  signup_sub: 'Takes a minute. You can add your members right after.',
  test_mode_short: 'WhatsApp test mode: messages are not sent yet. Tap to see how to switch it on.',
  welcome_title: 'Welcome, {name}', welcome_sub: 'Add your first member to get started. It takes about 30 seconds.', welcome_plans: 'Check your plan prices first',
  today_line: 'Today: {n} checked in · {amount} collected this month',
  attention_title: 'Needs attention', attention_none: 'All good. No plans are ending or expired.',
  broadcast_link: 'Send a WhatsApp message to all members',
  renew_confirm: 'Renew {name} for {plan} at {price}?', renew_will: 'Renews for {plan} at {price}.', renew_other: 'Renew with another plan or amount',
  history: 'Payments and visits', whatsapp: 'WhatsApp', remind_short: 'Remind', pause_short: 'Pause',
  more_options: 'Joining date, fee and notes',
  wa_remind: 'Remind on WhatsApp',
  err_admin_email: 'This email is the admin account. Log in at /admin/login instead.',
  dues_line: 'to collect from {n} members whose plans are ending or ended this month',
  dues_line_one: 'to collect from 1 member whose plan is ending or ended this month',
  import_cta: 'Import members from Excel', import_short: 'Import', import_title: 'Import members',
  import_sub: 'Copy the rows from Excel, Google Sheets or your register and paste them here. One member per line: name, phone, valid till, fee. Valid till and fee can be left out.',
  import_rows: 'Members', import_plan: 'Plan for these members (used when a row has no date or fee)',
  import_btn: 'Import members', import_done: '{n} members added. {s} rows skipped.', import_row: 'Row {n}',
  import_note: 'Members already in your list (same phone number) are skipped. Rows that could not be read stay in the box so you can fix them.',
  not_found: 'Page not found', back_home: 'Back to home', server_error: 'Something went wrong. Please try again.',
};

const DICTS = { en };
const LANGS = ['en'];

function t(lang, key, vars = {}) {
  const s = (DICTS[lang] && DICTS[lang][key]) || en[key] || key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
}

function monthsText(lang, n) {
  return t(lang, n === 1 ? 'months' : 'months_pl', { n });
}

module.exports = { t, monthsText, LANGS };
