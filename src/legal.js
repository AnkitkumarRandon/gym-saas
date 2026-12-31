'use strict';
// Text for the Terms, Privacy, Refund and Contact pages. Review it (ideally with a lawyer) before launch and fill in
// BUSINESS_NAME, BUSINESS_ADDRESS, CONTACT_EMAIL, BUSINESS_PHONE, BUSINESS_CITY and HOSTING_LOCATION in .env.
// When a value is missing, the sentence that needs it is left out, so no [blank] ever shows to visitors.

const { html } = require('./util');

const env = (k) => String(process.env[k] || '').trim();

function biz() {
  const brand = env('BRAND_NAME') || 'GymDesk';
  const legalName = env('BUSINESS_NAME');
  return {
    brand,
    legalName,
    // "GymDesk" alone, or "GymDesk, a product of REELSTACKAI" once the legal name is set.
    name: legalName && legalName.toLowerCase() !== brand.toLowerCase() ? `${brand}, a product of ${legalName}` : brand,
    address: env('BUSINESS_ADDRESS'),
    email: env('CONTACT_EMAIL'),
    phone: env('BUSINESS_PHONE'),
    city: env('BUSINESS_CITY'),
    hosting: env('HOSTING_LOCATION'),
    price: Number(env('BILLING_PRICE')) || 699,
    trialDays: Number(env('TRIAL_DAYS')) || 14,
  };
}

const mail = (email) => html`<a href="mailto:${email}">${email}</a>`;
// "write to us at x@y" when an email is set, otherwise "contact us".
const reach = (b) => (b.email ? html`write to us at ${mail(b.email)}` : 'contact us');

function terms() {
  const b = biz();
  return html`
  <p class="muted small">Last updated: 20 December 2026</p>
  <p>These terms are between you (the gym owner who creates an account) and ${b.name}${b.address ? ` (${b.address})` : ''}. By creating an account you agree to them.</p>
  <h2>1. The service</h2>
  <p>${b.name} lets gyms keep member records, track memberships, record payments and attendance, and send WhatsApp messages to their members. Features may change as we improve the service.</p>
  <h2>2. Your account</h2>
  <p>You must be at least 18 and authorised to act for the gym. Keep your password private; you are responsible for activity in your account. Tell us at once (${reach(b)}) if you think someone else has used it.</p>
  <h2>3. Your members' data</h2>
  <p>You decide what member data to enter and you are responsible for having your members' consent to store their details and photo and to message them on WhatsApp. We process this data only to provide the service to you, as described in our Privacy Policy.</p>
  <h2>4. Messages</h2>
  <p>You must only send messages your members expect, such as membership updates and gym announcements, and follow WhatsApp's Business and Commerce policies. Do not use the service for spam or unlawful content.</p>
  <h2>5. Fees</h2>
  <p>${b.brand} costs ₹${b.price} a month after a ${b.trialDays}-day free trial. No card is needed for the trial. Fees and payment terms are shown to you before you are charged, and we will not charge you without your agreement. Cancellations and refunds follow our <a href="/refund">Refund and Cancellation Policy</a>.</p>
  <h2>6. Availability and data</h2>
  <p>We work to keep the service running and back up data every day, but we cannot promise it will be uninterrupted or error-free. You can download your members list at any time from Settings.</p>
  <h2>7. Ending the service</h2>
  <p>You may stop using the service at any time and ask us to delete your account (${reach(b)}). We may suspend accounts that break these terms.</p>
  <h2>8. Liability</h2>
  <p>To the extent the law allows, we are not liable for indirect losses, and our total liability is limited to the fees you paid us in the 3 months before the claim.</p>
  <h2>9. Law</h2>
  <p>These terms are governed by the laws of India.${b.city ? ` Courts at ${b.city} have jurisdiction.` : ''}</p>
  <h2>10. Contact</h2>
  <p>See our <a href="/contact">Contact page</a>.</p>`;
}

function privacy() {
  const b = biz();
  return html`
  <p class="muted small">Last updated: 20 December 2026</p>
  <p>This policy explains how ${b.name} handles personal data, in line with India's Digital Personal Data Protection Act, 2023.</p>
  <h2>Data we collect</h2>
  <ul>
    <li><b>Gym owners:</b> name, email, WhatsApp number, gym name, city and address, and a securely hashed password.</li>
    <li><b>Gym members (entered by the gym):</b> name, WhatsApp number, photo, joining date, plan, payments recorded, attendance and notes.</li>
    <li><b>Technical:</b> server logs with IP address, pages requested and time, kept for security and troubleshooting.</li>
  </ul>
  <h2>How we use it</h2>
  <p>Only to run the service: to show records to the gym that entered them, send the WhatsApp messages the gym asks for (renewal reminders and announcements), send account emails such as password resets, keep the service secure, and make backups.</p>
  <h2>Who processes it</h2>
  <p>For member data, the gym is the Data Fiduciary and ${b.name} acts as its Data Processor. Our administrators can see gym accounts and member records only to run the service: onboarding help, support, billing and fixing problems. Data is stored on our servers${b.hosting ? ` in ${b.hosting}` : ''}. WhatsApp messages are delivered through Meta's WhatsApp Business Platform. We do not sell personal data or use it for advertising.</p>
  <h2>Photos</h2>
  <p>Member photos are resized and compressed when uploaded, stored on our server and shown only to the gym that uploaded them.</p>
  <h2>Retention</h2>
  <p>Data is kept while the gym's account is active. When a gym deletes a member or asks us to close the account, we delete the data within 30 days, except daily backups, which are overwritten within 14 days.</p>
  <h2>Your rights</h2>
  <p>You can ask to access, correct or erase your personal data, or raise a grievance. Gym members should first contact their gym. To do so, ${reach(b)}; we reply within 30 days.</p>
  <h2>Security</h2>
  <p>Passwords are hashed, every gym can see only its own records, connections should use HTTPS, and access to servers is restricted.</p>
  <h2>Changes</h2>
  <p>We will post changes on this page and tell account holders by email about important ones.</p>`;
}

function refund() {
  const b = biz();
  return html`
  <p class="muted small">Last updated: 31 December 2026</p>
  <p>This policy covers payments that gym owners make to ${b.legalName || b.brand} for the ${b.brand} software. Gym members' fees are paid to their gym, not to us, so questions about those go to the gym.</p>
  <h2>Free trial</h2>
  <p>Every new gym gets ${b.trialDays} days free, with no card needed. Nothing is charged during the trial.</p>
  <h2>Subscription</h2>
  <p>After the trial, ${b.brand} costs ₹${b.price} a month, charged at the start of each monthly period. If you set up autopay, the same amount is collected each month until you cancel.</p>
  <h2>Cancelling</h2>
  <p>You can cancel at any time from the Subscription page in the app, or ${reach(b)}. After you cancel, nothing more is charged, and you keep access until the end of the month you have already paid for. You can download your members list at any time.</p>
  <h2>Refunds</h2>
  <p>Monthly fees are not refunded for a month that has already started. We refund in full if you were charged twice, charged after you cancelled, or charged when the service was not available to you because of a fault on our side. To ask for a refund, ${reach(b)} within 7 days of the charge with your gym name and the payment date. Approved refunds go back to the original payment method within 5 to 7 working days.</p>
  <h2>Delivery</h2>
  <p>${b.brand} is online software. There is nothing to ship: your account works in the browser as soon as you sign up.</p>
  <h2>Contact</h2>
  <p>See our <a href="/contact">Contact page</a>.</p>`;
}

function contact() {
  const b = biz();
  return html`
  <p>${b.brand} is online software for gyms in India${b.legalName ? html`, run by <b>${b.legalName}</b>` : ''}.</p>
  <ul>
    ${b.email ? html`<li><b>Email:</b> ${mail(b.email)}</li>` : ''}
    ${b.phone ? html`<li><b>Phone and WhatsApp:</b> <a href="tel:${b.phone.replace(/[^+\d]/g, '')}">${b.phone}</a></li>` : ''}
    ${b.address ? html`<li><b>Address:</b> ${b.address}</li>` : ''}
  </ul>
  <p>Read our <a href="/terms">Terms</a>, <a href="/privacy">Privacy Policy</a> and <a href="/refund">Refund and Cancellation Policy</a>.</p>`;
}

module.exports = { terms, privacy, refund, contact, biz };
