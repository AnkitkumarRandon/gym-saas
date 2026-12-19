'use strict';
/*
 * WhatsApp sending behind one small adapter.
 *
 *   WHATSAPP_PROVIDER=dryrun  (default) nothing leaves the server: every message is logged to the console
 *                             and to the Messages page with status "dry_run". Safe for demos.
 *   WHATSAPP_PROVIDER=cloud   sends through Meta's WhatsApp Business Cloud API.
 *
 * Cloud API rule that matters: a business may only send free text to someone who messaged it in the last
 * 24 hours. Reminders and broadcasts go to people who usually haven't, so they must use message templates
 * approved in WhatsApp Manager. Set a template name per message kind below; when a kind has no template,
 * the message is sent as plain text, which WhatsApp only delivers inside that 24-hour window.
 *
 * Template parameters (create the templates with exactly this many {{n}} variables, in this order):
 *   WHATSAPP_TEMPLATE_MEMBER_REMINDER  {{1}} member name, {{2}} gym name, {{3}} end date, {{4}} days left
 *   WHATSAPP_TEMPLATE_OWNER_REMINDER   {{1}} owner name, {{2}} count, {{3}} member list
 *   WHATSAPP_TEMPLATE_BROADCAST        {{1}} gym name, {{2}} message text
 *
 * A gym can choose Hindi for member messages; those templates are sent with language WHATSAPP_TEMPLATE_LANG_HI
 * (default 'hi'), so create a Hindi translation of each template in WhatsApp Manager too.
 */

const TEMPLATE_ENV = {
  reminder_member: 'WHATSAPP_TEMPLATE_MEMBER_REMINDER',
  reminder_owner: 'WHATSAPP_TEMPLATE_OWNER_REMINDER',
  broadcast: 'WHATSAPP_TEMPLATE_BROADCAST',
};

// WhatsApp rejects template parameters containing new lines, tabs or more than 4 spaces in a row.
function cleanParam(v) {
  return String(v).replace(/[\r\n\t]+/g, ' | ').replace(/ {4,}/g, '   ').slice(0, 1000);
}

function createWhatsApp(cfg = process.env, { fetchImpl = globalThis.fetch, logger = console } = {}) {
  const provider = String(cfg.WHATSAPP_PROVIDER || 'dryrun').toLowerCase();
  const live = provider === 'cloud';

  if (live && (!cfg.WHATSAPP_TOKEN || !cfg.WHATSAPP_PHONE_NUMBER_ID)) {
    throw new Error('WHATSAPP_PROVIDER=cloud needs WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID');
  }

  /**
   * @param {object} msg
   * @param {string} msg.to      phone as '91XXXXXXXXXX'
   * @param {string} msg.kind    reminder_member | reminder_owner | broadcast | test
   * @param {string} msg.text    full text (used for dry run, the log, and plain-text sends)
   * @param {Array}  msg.params  template parameters for this kind
   * @returns {Promise<{status: 'dry_run'|'sent'|'failed', id?: string, error?: string}>}
   */
  async function send({
    to, kind, text, params = [], lang = 'en',
  }) {
    if (!live) {
      logger.log(`[whatsapp dry-run] ${kind} to +${to}: ${text.replace(/\n/g, ' / ')}`);
      return { status: 'dry_run' };
    }
    const template = cfg[TEMPLATE_ENV[kind]];
    const body = template
      ? {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: template,
          language: { code: lang === 'hi' ? (cfg.WHATSAPP_TEMPLATE_LANG_HI || 'hi') : (cfg.WHATSAPP_TEMPLATE_LANG || 'en') },
          components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: cleanParam(p) })) }],
        },
      }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: text, preview_url: false } };

    const url = `https://graph.facebook.com/${cfg.WHATSAPP_API_VERSION || 'v21.0'}/${cfg.WHATSAPP_PHONE_NUMBER_ID}/messages`;
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { status: 'failed', error: (data.error && data.error.message) || `HTTP ${res.status}` };
      return { status: 'sent', id: data.messages && data.messages[0] && data.messages[0].id };
    } catch (e) {
      return { status: 'failed', error: e.message };
    }
  }

  return { provider, live, send };
}

/** Send one message and record it on the Messages page. */
async function sendAndLog(db, wa, {
  gymId, memberId = null, to, kind, text, params, lang = 'en',
}) {
  const result = await wa.send({
    to, kind, text, params, lang,
  });
  db.prepare(`INSERT INTO messages (gym_id, member_id, to_phone, kind, body, status, error, provider_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    gymId, memberId, to, kind, text, result.status, result.error || null, result.id || null,
  );
  return result;
}

module.exports = { createWhatsApp, sendAndLog, cleanParam };
