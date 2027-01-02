/**
 * What happens when an unsubscribe does not save (Brew, 2027-01-02).
 *
 * Nothing here needs the database that just failed. The pending removal goes to
 * KV, sends are blocked with a Resend suppression (account wide, for as long as it
 * is unresolved), and the owner gets an email with what is needed to finish it.
 * A 15 minute cron retries the save, lifts only a block we put there, and sends
 * the one confirmation to a reader who asked for it.
 */
const PREFIX = 'unsub-pending:';
const RESEND = 'https://api.resend.com';
const WAIT_BEFORE_RETRY_MS = 10 * 60 * 1000; // leaves time to press a button

export const BRANDS = {
  cw: { name: 'Carnivore Weekly', from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>', reply: 'newsletter@carnivoreweekly.com' },
  kd: { name: 'KetoDial', from: 'KetoDial <ketodial@ketodial.com>', reply: 'ketodial@carnivoreweekly.com' },
  pd: { name: 'PescoDial', from: 'PescoDial <sarah@pescodial.com>', reply: 'pescodial@carnivoreweekly.com' },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function pendingKey(site, email) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
  return `${PREFIX}${site}:${[...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function resend(env, method, path, body) {
  if (!env.RESEND_API_KEY) return null;
  try {
    return await fetch(`${RESEND}${path}`, {
      method,
      headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    return null;
  }
}

async function tellOwner(env, to, subject, html) {
  const res = await resend(env, 'POST', '/emails', { from: BRANDS.cw.from, to: [to], subject, html });
  return Boolean(res && res.ok);
}

// True only if WE created the block: an existing bounce or complaint block stays.
async function blockSends(env, email) {
  const found = await resend(env, 'GET', `/suppressions/${encodeURIComponent(email)}`);
  if (!found || found.status !== 404) return { blocked: Boolean(found && found.ok), ours: false };
  const made = await resend(env, 'POST', '/suppressions', { email });
  const ok = Boolean(made && made.ok);
  return { blocked: ok, ours: ok };
}

/** Returns { reported }: true only when the owner's alert was accepted. */
export async function recordFailedUnsubscribe(env, { email, site, detail, owner }) {
  const key = await pendingKey(site, email);
  let earlier = null;
  try { earlier = await env.ETSY_AUTH_KV?.get(key, 'json'); } catch { /* treated as new */ }
  const block = await blockSends(env, email);
  const entry = { email, site, at: earlier?.at || new Date().toISOString(), followUp: earlier?.followUp ?? null, ours: Boolean(earlier?.ours || block.ours) };
  let queued = false;
  try {
    if (env.ETSY_AUTH_KV) { await env.ETSY_AUTH_KV.put(key, JSON.stringify(entry)); queued = true; }
  } catch { /* the alert below carries the same facts */ }

  const reported = await tellOwner(env, owner, `🚨 An unsubscribe did not save (${site})`,
    `<p>A reader asked to unsubscribe and the database did not save it.</p>
<p>Reader: ${esc(email)}<br>List: ${BRANDS[site].name}<br>Problem: ${esc(detail)}<br>Time: ${entry.at}</p>
<p>${block.blocked ? 'Email to this reader is blocked for now.' : '<b>Email to this reader is NOT blocked.</b> Add them to Resend suppressions.'}<br>
${queued ? 'The removal is queued and retried every 15 minutes.' : '<b>The removal is NOT queued.</b> Set them unsubscribed by hand in drip_subscribers and newsletter_subscribers.'}</p>`);
  console.error(`[unsubscribe] SAVE FAILED site=${site} ${detail} reported=${reported} queued=${queued} blocked=${block.blocked}`);
  return { reported, queued };
}

async function sendConfirmation(env, email, site) {
  const b = BRANDS[site];
  const res = await resend(env, 'POST', '/emails', {
    from: b.from,
    to: [email],
    reply_to: b.reply,
    subject: `You're off the ${b.name} list`,
    html: `<p>You asked us to tell you: you're now off the ${b.name} email list.</p><p>Sorry for the trouble. You won't get any more emails from that list.</p>`,
  });
  return Boolean(res && res.ok);
}

/** The Yes / No button. Returns false when it could not be recorded anywhere. */
export async function recordFollowUp(env, { email, site, followUp, owner }) {
  const key = await pendingKey(site, email);
  try {
    const entry = await env.ETSY_AUTH_KV.get(key, 'json');
    if (entry) {
      await env.ETSY_AUTH_KV.put(key, JSON.stringify({ ...entry, followUp }));
      return true;
    }
  } catch { /* fall through to the owner */ }
  return tellOwner(env, owner, `Unsubscribe follow-up: ${followUp ? 'YES' : 'no'} (${site})`,
    `<p>Reader: ${esc(email)}<br>List: ${BRANDS[site].name}<br>Wants a confirmation: ${followUp ? 'yes' : 'no'}</p><p>The queued removal was not found, so check they are off the list.</p>`);
}

/** Cron. `save(email, site)` returns the list of writes that failed. */
export async function retryPendingUnsubscribes(env, { save, owner, now = Date.now() }) {
  if (!env.ETSY_AUTH_KV) return { done: 0, waiting: 0 };
  let done = 0, waiting = 0;
  const { keys } = await env.ETSY_AUTH_KV.list({ prefix: PREFIX });
  for (const { name } of keys) {
    const e = await env.ETSY_AUTH_KV.get(name, 'json');
    if (!e) continue;
    if (now - Date.parse(e.at) < WAIT_BEFORE_RETRY_MS || (await save(e.email, e.site)).length) { waiting++; continue; }
    if (e.ours) {
      const lifted = await resend(env, 'DELETE', `/suppressions/${encodeURIComponent(e.email)}`);
      if (!lifted || !(lifted.ok || lifted.status === 404)) { waiting++; continue; }
    }
    if (e.followUp === true && !(await sendConfirmation(env, e.email, e.site))) {
      // Saved but not told yet: try the email again next run.
      await env.ETSY_AUTH_KV.put(name, JSON.stringify({ ...e, ours: false }));
      waiting++;
      continue;
    }
    await env.ETSY_AUTH_KV.delete(name);
    done++;
    await tellOwner(env, owner, `Fixed: unsubscribe saved (${e.site})`,
      `<p>${esc(e.email)} is now off the ${BRANDS[e.site].name} list.${e.followUp === true ? ' The confirmation was sent.' : ''}</p>`);
  }
  return { done, waiting };
}
