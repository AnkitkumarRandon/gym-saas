'use strict';
// Starting text for the Terms and Privacy pages. Review it (ideally with a lawyer) before launch and fill in
// BUSINESS_NAME, BUSINESS_ADDRESS and CONTACT_EMAIL in .env.

const { html } = require('./util');

function biz() {
  return {
    name: process.env.BUSINESS_NAME || process.env.BRAND_NAME || 'GymDesk',
    address: process.env.BUSINESS_ADDRESS || '[business address]',
    email: process.env.CONTACT_EMAIL || '[contact email]',
  };
}

function terms() {
  const b = biz();
  return html`
  <p class="muted small">Last updated: 20 December 2026</p>
  <p>These terms are between you (the gym owner who creates an account) and ${b.name} (${b.address}). By creating an account you agree to them.</p>
  <h2>1. The service</h2>
  <p>${b.name} lets gyms keep member records, track memberships, record payments and attendance, and send WhatsApp messages to their members. Features may change as we improve the service.</p>
  <h2>2. Your account</h2>
  <p>You must be at least 18 and authorised to act for the gym. Keep your password private; you are responsible for activity in your account. Tell us at ${b.email} if you think someone else has used it.</p>
  <h2>3. Your members' data</h2>
  <p>You decide what member data to enter and you are responsible for having your members' consent to store their details and photo and to message them on WhatsApp. We process this data only to provide the service to you, as described in our Privacy Policy.</p>
  <h2>4. Messages</h2>
  <p>You must only send messages your members expect, such as membership updates and gym announcements, and follow WhatsApp's Business and Commerce policies. Do not use the service for spam or unlawful content.</p>
  <h2>5. Fees</h2>
  <p>Any fees, trial periods and payment terms will be shown to you before you are charged. We will not charge you without your agreement.</p>
  <h2>6. Availability and data</h2>
  <p>We work to keep the service running and back up data every day, but we cannot promise it will be uninterrupted or error-free. You can download your members list at any time from Settings.</p>
  <h2>7. Ending the service</h2>
  <p>You may stop using the service at any time and ask us to delete your account at ${b.email}. We may suspend accounts that break these terms.</p>
  <h2>8. Liability</h2>
  <p>To the extent the law allows, we are not liable for indirect losses, and our total liability is limited to the fees you paid us in the 3 months before the claim.</p>
  <h2>9. Law</h2>
  <p>These terms are governed by the laws of India. Courts at [city] have jurisdiction.</p>
  <h2>10. Contact</h2>
  <p>${b.email}</p>`;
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
  <p>For member data, the gym is the Data Fiduciary and ${b.name} acts as its Data Processor. Our administrators can see gym accounts and member records only to run the service: onboarding help, support, billing and fixing problems. Data is stored on our servers in [hosting location]. WhatsApp messages are delivered through Meta's WhatsApp Business Platform. We do not sell personal data or use it for advertising.</p>
  <h2>Photos</h2>
  <p>Member photos are resized and compressed when uploaded, stored on our server and shown only to the gym that uploaded them.</p>
  <h2>Retention</h2>
  <p>Data is kept while the gym's account is active. When a gym deletes a member or asks us to close the account, we delete the data within 30 days, except daily backups, which are overwritten within 14 days.</p>
  <h2>Your rights</h2>
  <p>You can ask to access, correct or erase your personal data, or raise a grievance. Gym members should first contact their gym. Write to our grievance contact at ${b.email}; we reply within 30 days.</p>
  <h2>Security</h2>
  <p>Passwords are hashed, every gym can see only its own records, connections should use HTTPS, and access to servers is restricted.</p>
  <h2>Changes</h2>
  <p>We will post changes on this page and tell account holders by email about important ones.</p>`;
}

module.exports = { terms, privacy };
