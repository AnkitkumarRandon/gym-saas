'use strict';
// Email (used for password reset). With SMTP_HOST set it sends through that SMTP server
// (for example a Hostinger mailbox: smtp.hostinger.com, port 465). Without it, emails are only written to the log.

const nodemailer = require('nodemailer');

function createMailer(cfg = process.env, { logger = console } = {}) {
  const live = Boolean(cfg.SMTP_HOST);
  const transport = live ? nodemailer.createTransport({
    host: cfg.SMTP_HOST,
    port: Number(cfg.SMTP_PORT || 465),
    secure: String(cfg.SMTP_PORT || 465) === '465',
    auth: cfg.SMTP_USER ? { user: cfg.SMTP_USER, pass: cfg.SMTP_PASS } : undefined,
  }) : null;
  const from = cfg.MAIL_FROM || cfg.SMTP_USER || 'GymDesk <no-reply@localhost>';

  async function send({ to, subject, text }) {
    if (!live) {
      logger.log(`[mail dry-run] to ${to}: ${subject}\n${text}`);
      return { status: 'dry_run' };
    }
    try {
      await transport.sendMail({ from, to, subject, text });
      return { status: 'sent' };
    } catch (e) {
      logger.error('[mail] failed', e.message);
      return { status: 'failed', error: e.message };
    }
  }
  return { live, send };
}

module.exports = { createMailer };
