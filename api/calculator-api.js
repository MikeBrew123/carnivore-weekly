/**
 * Cloudflare Worker: Calculator API - UNIFIED
 * Leo's Complete Implementation: All payment & report endpoints
 * Philosophy: "ACID properties don't negotiate. All-or-nothing, always."
 *
 * COMPLETE ENDPOINT REFERENCE:
 * 1. POST /api/v1/calculator/session - Create new session
 * 2. POST /api/v1/calculator/step/{1-4} - Save form steps
 * 3. GET /api/v1/calculator/payment/tiers - Fetch available tiers
 * 4. POST /api/v1/calculator/payment/initiate - Start Stripe checkout
 * 5. POST /api/v1/calculator/payment/verify - Verify payment + unlock step 4
 * 6. GET /api/v1/calculator/report/{token}/status - Track report generation
 * 7. POST /api/v1/calculator/report/init - Initialize report generation
 * 8. GET /api/v1/calculator/report/{token}/content - Get generated report HTML
 * 9. POST /api/v1/calculator/validate - Check if session is premium
 *
 * ETSY INTEGRATION ENDPOINTS:
 * 10. GET /etsy/callback - OAuth callback handler
 * 11. POST /api/v1/etsy/refresh - Refresh access token
 * 12. GET /api/v1/etsy/shop - Get shop info
 * 13. POST /api/v1/etsy/listings - Create listing
 *
 * Environment Variables Required:
 * - SUPABASE_URL: Your Supabase project URL
 * - SUPABASE_SERVICE_ROLE_KEY: Service role key for admin access
 * - SUPABASE_ANON_KEY: Anonymous key for public access
 * - STRIPE_SECRET_KEY: Stripe API secret key
 * - STRIPE_PUBLISHABLE_KEY: Stripe publishable key
 * - CLAUDE_API_KEY: Anthropic Claude API key
 * - FRONTEND_URL: Frontend domain for CORS
 * - API_BASE_URL: API base URL
 * - ETSY_CLIENT_ID: Etsy API key
 * - ETSY_CLIENT_SECRET: Etsy shared secret
 * - ETSY_REDIRECT_URI: OAuth callback URL
 *
 * Deploy with: cd api && npm run deploy:production   (wrangler deploy --env production)
 * A bare `wrangler deploy` targets the top-level (development) Worker, not the
 * production one the live site calls. Use npm run deploy:dev for that on purpose.
 */

import {
  deriveMedicalContext,
  buildMedicalContextBanner,
  buildAdaptationOutlook,
  assertNoDeterministicOutcomes,
  assertNoAdvocacy,
  buildElectrolyteProtocol,
  buildMedicalSafetyRules,
  buildProteinTargetNote,
  buildMealPlanMedicalNote,
  withMedicalFoodExclusions,
  humanizeList,
  buildSymptomDisclosure,
  assertNoConditionClaimFrames,
  assertNoUnfoundedClearance,
  applyCalorieGuidance,
  needsKidneyAck,
  KIDNEY_ACK_VERSION,
} from './medical-context.js';
import {
  buildMedicineWarningBox,
  buildMealPlanNumberNote,
  twoNumbers,
  BINGE_SUPPORT_LINE,
  HEALTHY_START_LINE,
} from './medicine-warning.js';
import {
  checklistStop,
  checklistAnswered,
  checklistStopCopy,
  CHECKLIST_COPY,
} from './health-checklist.js';
import { BRANDS as UNSUBSCRIBE_BRANDS, recordFailedUnsubscribe, recordFollowUp, retryPendingUnsubscribes } from './unsubscribe-followup.js';
import { resolveGoal, detectGoalConflict } from './goal-semantics.js';
import {
  parseFoodExclusions, isFoodExcluded, excludedFoodsIn, foodProblemsIn, removeExcludedFoods,
  cookingFatsFor, exclusionWords, restaurantForReader,
} from './food-exclusions.js';
import { buildPescoWeek, buildPescoDishWeek, groceryFromWeek, groceryNamesFromWeek } from './pd-meal-plan.js';
import { PD_FOODS } from './pd-foods.js';
import { renderPescoSections, pdSectionText, wrapPdReportHTML, pdStyleLabel } from './pd-report.js';
import {
  looksLikeGiftCode, normalizeGiftCode, describeGiftCode, giftErrorMessage, claimGift, attachRedemption,
  releaseGift, voidGiftForPaymentIntent, isGiftCheckout, fulfillGiftCheckout, parseGiftPurchase,
  giftCheckoutForm, createStripeCheckout, handleGiftCardPage, giftStatusForCheckout, GIFT_BRANDS,
} from './gift.js';

// Version marker for deployment verification
const DEPLOY_VERSION = "v2026-06-07-resend-webhook";

// ===== CANARY TOKENS (honeytokens) =====
//
// A canary token is a credential with no power that exists only to be stolen.
// Nothing legitimate ever sends one, so a single hit means someone found a
// planted key or URL and tried it. Placements are minted by
// scripts/canary_mint.py and recorded in secrets/canary-tokens.json (gitignored).
//
// DO NOT "fix", rotate, or remove these. They are inert by design and grant
// nothing. See docs/guides/canary-tokens.md.
//
// Two shapes, both matched on prefix so planting a new one needs no redeploy:
//   cw_live_sk_<placement>_<random>   a fake API key   -> fires when USED
//   /api/v1/hooks/cwc_<placement>_..  a fake webhook   -> fires when FETCHED
//
// Everything here is wrapped so a canary can never break a real request.

const CANARY_KEY_PREFIX = 'cw_live_sk_';
const CANARY_URL_PREFIX = 'cwc_';

function findCanaryToken(request, url) {
  // Header and query string only. Bodies are deliberately not read: consuming
  // the stream here would break every downstream handler.
  const probes = [
    request.headers.get('Authorization') || '',
    request.headers.get('X-Api-Key') || '',
    url.searchParams.get('key') || '',
    url.searchParams.get('api_key') || '',
    url.searchParams.get('token') || '',
  ];
  for (const p of probes) {
    const i = p.indexOf(CANARY_KEY_PREFIX);
    if (i !== -1) return p.slice(i).split(/[^A-Za-z0-9_]/)[0];
  }
  return null;
}

function canaryPlacement(token) {
  // cw_live_sk_ghpub_a1b2c3  ->  ghpub        (where we planted it)
  const rest = token.replace(CANARY_KEY_PREFIX, '').replace(CANARY_URL_PREFIX, '');
  const label = rest.split('_')[0];
  return label || 'unknown';
}

// --- Is this us being helpful, or somebody else? ---
//
// The useful question is not "what user agent is this" but "could this request
// have come from where we planted the token". A key planted on the Mac can only
// legitimately be used from the Mac. The same key arriving from a datacenter in
// another country means the file left the machine, which is the whole point of
// planting it.
//
// Tunable without a redeploy via wrangler secret/vars:
//   CANARY_TRUSTED_IPS   comma-separated exact IPs (home, VPS)
//   CANARY_HOME_ASNS     comma-separated ASNs we consider "our own line"

const CANARY_DEFAULT_HOME_ASNS = ['852'];        // TELUS (Brew's ISP)
const CANARY_LOCAL_ONLY = ['mac', 'vault', 'env', 'laptop'];  // placement prefixes that must never travel
const CANARY_PUBLIC = ['ghpub'];                 // planted somewhere public on purpose

// Hosting/cloud networks. A bait file on a laptop has no business calling from
// one of these, so it is a strong signal on its own.
const CANARY_HOSTING = /amazon|aws|google|azure|microsoft|digitalocean|linode|akamai|hetzner|ovh|scaleway|vultr|contabo|alibaba|tencent|oracle|choopa|leaseweb|m247|datacamp|cogent|hostinger|namecheap|godaddy|cloudflare|fastly|censys|shodan|internet-measurement|driftnet|palo alto|recyber|binaryedge/i;

// Runtimes that scripts and agents use. Not incriminating by itself: our own
// tooling looks exactly like this. It only matters next to the origin.
const CANARY_TOOL_UA = /curl|wget|python|node|undici|axios|got\/|okhttp|java|go-http|libwww|powershell|httpie|insomnia|postman|claude|anthropic/i;
const CANARY_SCANNER_UA = /zgrab|masscan|nmap|nuclei|sqlmap|dirbuster|gobuster|feroxbuster|censys|shodan|internet-?measurement|expanse|paloalto|bot\b|spider|crawler/i;

function classifyCaller(request, cf, env, placement) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const ua = request.headers.get('User-Agent') || '';
  const asn = String(cf.asn || '');
  const org = cf.asOrganization || '';
  const country = cf.country || '';

  const trustedIps = String(env.CANARY_TRUSTED_IPS || '').split(',').map(s => s.trim()).filter(Boolean);
  const homeAsns = String(env.CANARY_HOME_ASNS || '').split(',').map(s => s.trim()).filter(Boolean);
  const homeAsnList = homeAsns.length ? homeAsns : CANARY_DEFAULT_HOME_ASNS;

  const p = (placement || '').toLowerCase();
  const isLocalOnly = CANARY_LOCAL_ONLY.some(x => p.startsWith(x));
  const isPublic = CANARY_PUBLIC.some(x => p.startsWith(x));

  const onTrustedIp = trustedIps.includes(ip);
  const onHomeAsn = homeAsnList.includes(asn);
  const fromHosting = CANARY_HOSTING.test(org);
  const scannerUa = CANARY_SCANNER_UA.test(ua);
  const toolUa = CANARY_TOOL_UA.test(ua);

  const why = [];
  let verdict;

  if (isPublic) {
    // Planted in the open. A hit is a measurement, not an incident.
    verdict = 'EXPECTED';
    why.push('this token was planted somewhere public on purpose, so anyone can find it');
    if (fromHosting) why.push(`fetched from hosting infrastructure (${org}) — consistent with an automated harvester`);
    if (scannerUa) why.push(`scanner user agent (${ua.slice(0, 60)})`);
  } else if (onTrustedIp) {
    verdict = 'INTERNAL';
    why.push(`came from a known address of yours (${ip})`);
    why.push(toolUa ? 'tool or agent user agent, which is what your own scripts look like'
                    : 'user agent is not a known tool, worth a glance');
  } else if (onHomeAsn && !fromHosting) {
    verdict = 'PROBABLY INTERNAL';
    why.push(`came from your own ISP (AS${asn} ${org}), so most likely your machine on a new address`);
    why.push('confirm the IP looks like yours before dismissing it');
  } else if (isLocalOnly) {
    verdict = 'EXTERNAL';
    why.push('this token was only ever readable on your own machine, and this request did not come from it');
    why.push(`origin: ${ip} · ${org || 'unknown network'} · ${country}`);
    if (fromHosting) why.push('hosting network, so the file is being used from a server, not a laptop');
    why.push('treat as the file having left the machine');
  } else if (fromHosting || scannerUa) {
    verdict = 'EXTERNAL';
    why.push(`hosting network or scanner signature (${org || ua.slice(0, 40)})`);
  } else {
    verdict = 'UNCLEAR';
    why.push(`unrecognised origin: ${ip} · ${org || 'unknown network'} · ${country}`);
    why.push('not one of your known addresses, but not obviously hostile either');
  }

  return { verdict, why, onTrustedIp, onHomeAsn, fromHosting, scannerUa, toolUa };
}

async function alertCanary(env, ctx, detail) {
  try {
    if (!env.RESEND_API_KEY) return;

    // One alert per token+IP per hour, so a scanner hammering the endpoint
    // cannot turn into a thousand emails.
    const bucket = `canary:alert:${detail.token}:${detail.ip}`;
    if (env.ETSY_AUTH_KV) {
      const seen = await env.ETSY_AUTH_KV.get(bucket);
      if (seen) return;
      await env.ETSY_AUTH_KV.put(bucket, '1', { expirationTtl: 3600 });
    }

    const rows = Object.entries(detail)
      .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-family:monospace;font-size:12px;vertical-align:top">${k}</td><td style="padding:4px 0;font-family:monospace;font-size:12px">${String(v ?? '').slice(0, 400).replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</td></tr>`)
      .join('');

    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'Canary <canary@carnivoreweekly.com>',
        to: [ownerAlertAddress(env)],
        subject: `CANARY [${detail.verdict}] ${detail.placement} - ${detail.ip} ${detail.asn_org ? '(' + detail.asn_org + ')' : ''}`.trim(),
        html:
          `<div style="font-family:system-ui,sans-serif;max-width:640px">` +
          `<h2 style="color:${detail.verdict === 'EXTERNAL' ? '#b91c1c' : detail.verdict === 'INTERNAL' ? '#0f766e' : '#b45309'};margin:0 0 6px">Canary tripped &mdash; ${detail.verdict}</h2>` +
          `<p style="color:#475569;line-height:1.6;margin:0 0 14px">${detail.reasoning}</p>` +
          `<p style="color:#475569;line-height:1.5;margin:0 0 18px;font-size:13px">A planted credential was used. The token grants nothing, so no data was exposed by this request.</p>` +
          `<table style="border-collapse:collapse;width:100%">${rows}</table>` +
          `<p style="color:#94a3b8;font-size:12px;margin-top:20px;line-height:1.5">The token grants nothing and no data was exposed by this request. Placement map: secrets/canary-tokens.json. Runbook: docs/guides/canary-tokens.md</p>` +
          `</div>`,
      }),
    });
  } catch (e) {
    // A canary must never take the API down with it.
    console.error('[canary] alert failed:', e && e.message);
  }
}

function canaryTripped(request, url, env, ctx) {
  try {
    const isHook = url.pathname.startsWith('/api/v1/hooks/');
    const token = isHook
      ? url.pathname.split('/api/v1/hooks/')[1].split('/')[0]
      : findCanaryToken(request, url);

    if (!token) return null;
    if (!token.startsWith(CANARY_KEY_PREFIX) && !token.startsWith(CANARY_URL_PREFIX)) return null;

    const cf = request.cf || {};
    const placement = canaryPlacement(token);
    const call = classifyCaller(request, cf, env, placement);
    const detail = {
      verdict: call.verdict,
      reasoning: call.why.join('; '),
      placement,
      token: token.slice(0, 48),
      kind: isHook ? 'url fetched' : 'key used',
      ip: request.headers.get('CF-Connecting-IP') || 'unknown',
      country: cf.country || 'unknown',
      asn: cf.asOrganization ? `${cf.asOrganization} (AS${cf.asn})` : 'unknown',
      asn_org: cf.asOrganization || '',
      method: request.method,
      url: url.toString(),
      user_agent: request.headers.get('User-Agent') || 'none',
      referer: request.headers.get('Referer') || 'none',
      at: new Date().toISOString(),
    };

    console.log('[canary]', JSON.stringify(detail));
    const send = alertCanary(env, ctx, detail);
    if (ctx && ctx.waitUntil) ctx.waitUntil(send);

    // Answer exactly like the real thing would to an unauthorised caller, so a
    // prober learns nothing and has no reason to think they were seen.
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('[canary] check failed:', e && e.message);
    return null;
  }
}

// ===== UTILITY FUNCTIONS =====

// Where the owner's alerts go: the OWNER_ALERT_EMAIL secret, never written in this public
// file (Brew, 2026-12-28). Unset, they land in the support inbox.
function ownerAlertAddress(env) {
  return env.OWNER_ALERT_EMAIL || 'support@carnivoreweekly.com';
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateSessionToken() {
  // Generate UUID-like token
  return 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16)
  );
}

function generateAccessToken() {
  const chars = 'abcdef0123456789';
  let token = '';
  for (let i = 0; i < 64; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

function createErrorResponse(code, message, statusCode = 400, details) {
  const response = new Response(JSON.stringify({ code, message, ...(details && { details }) }), {
    status: statusCode,
    headers: { 'Content-Type': 'application/json' },
  });
  return addCorsHeaders(response);
}

function createSuccessResponse(data, statusCode = 200) {
  const response = new Response(JSON.stringify(data), {
    status: statusCode,
    headers: { 'Content-Type': 'application/json' },
  });
  return addCorsHeaders(response);
}

function addCorsHeaders(response, origin = '*') {
  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  return response;
}

async function parseJsonBody(request) {
  try {
    return await request.json();
  } catch (err) {
    throw new Error('Invalid JSON body');
  }
}

function validateContentType(request, expected = 'application/json') {
  const contentType = request.headers.get('Content-Type') || '';
  return contentType.includes(expected);
}

// The ONE email shape check for every endpoint that accepts an address
// (subscribe, create-checkout, step-2 save, coach waitlist, feedback, refund).
// A PescoDial reader typed "name@aol..ccoom" on 2026-10-04 and the old regex
// stored it, because [A-Za-z0-9.-]+ happily matches "aol." and ".". Rejects:
// consecutive dots, a dot at either end of the local part or domain, empty
// domain labels or labels starting/ending with "-", a TLD that is not 2-24
// letters, whitespace, more than one "@", and anything over 254 characters.
// Accepts plus-addressing (never flag "+"), subdomains, long TLDs, digits and
// inner hyphens and an apostrophe (o'brien@). Shape only: domain typos like gmial.com are a valid shape and
// are handled by correctEmailTypo / resolveSignupEmail, never refused here.
// Keep pescodial/static/js/calculator.js isPlausibleEmail in step with this.
function isPlausibleEmail(email) {
  if (typeof email !== 'string') return false;
  if (email.length === 0 || email.length > 254) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64) return false;
  if (!/^[A-Za-z0-9._%+'-]+$/.test(local)) return false; // ' for O'Brien
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label)) return false;
  }
  return /^[A-Za-z]{2,24}$/.test(labels[labels.length - 1]);
}

// ===== SIGNUP EMAIL DELIVERABILITY =====
// A syntactically valid address can still be undeliverable forever. Two real
// signups were lost to this, one at 'gmail.vom' and one at 'yagoo.com': both
// passed every check we had, then bounced for weeks while the user assumed
// they had subscribed (ISSUE-067). The addresses themselves were removed from
// this repo on 2026-09-03; the domains are the part that matters here.
//
// Domains sorted by real subscriber counts, so the near-miss check is weighted
// toward what people here actually type.
const COMMON_EMAIL_DOMAINS = [
  'gmail.com', 'yahoo.com', 'aol.com', 'hotmail.com', 'outlook.com',
  'icloud.com', 'proton.me', 'protonmail.com', 'duck.com', 'comcast.net',
  'bellsouth.net', 'sbcglobal.net', 'msn.com', 'live.com', 'me.com',
  'yahoo.ca', 'shaw.ca', 'rogers.com', 'telus.net', 'verizon.net',
];

function levenshtein(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99; // cheap bail, we only care about <=2
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

// Returns the corrected address, or null when nothing is obviously close.
function suggestEmailFix(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).toLowerCase();
  if (COMMON_EMAIL_DOMAINS.includes(domain)) return null;

  let best = null;
  let bestDist = 99;
  for (const candidate of COMMON_EMAIL_DOMAINS) {
    const d = levenshtein(domain, candidate);
    // Distance 1 is a confident single-character slip (gmail.vom, yagoo.com).
    // Allow 2 only on longer domains, where two edits still read unambiguously
    // and a short domain like "duck.com" can't be dragged to something else.
    if (d < bestDist && (d === 1 || (d === 2 && candidate.length >= 10))) {
      best = candidate;
      bestDist = d;
    }
  }
  if (!best) best = stutterMatch(domain);
  return best ? `${local}@${best}` : null;
}

// 'aol.ccoom', 'gmaill.coom': a key held or double-tapped. Collapsing runs of the
// same character on both sides catches these when Levenshtein says 2+ on a short
// domain. Returns the matching big provider, or null.
const collapseRuns = (s) => s.replace(/(.)\1+/g, '$1');
function stutterMatch(domain) {
  const c = collapseRuns(domain);
  return COMMON_EMAIL_DOMAINS.find((d) => d !== domain && collapseRuns(d) === c) || null;
}

// Misspellings of the big providers that are REAL registered domains, so the DNS
// gate below lets them through and the mail bounces or goes to a stranger.
// 'gnail.com' got a real KD signup past the gate on 2026-09-20. Every entry here
// is a domain nobody uses on purpose; correct it silently rather than bounce.
// Brew 2026-09-30: "fix the typos don't just block them".
const KNOWN_TYPO_DOMAINS = {
  'gnail.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gamil.com': 'gmail.com',
  'gmal.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmaill.com': 'gmail.com',
  'gmsil.com': 'gmail.com', 'gmaul.com': 'gmail.com', 'gmali.com': 'gmail.com',
  'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.con': 'gmail.com',
  'gmail.cmo': 'gmail.com', 'gmail.vom': 'gmail.com', 'gmail.xom': 'gmail.com',
  'gmail.comm': 'gmail.com', 'gmail.om': 'gmail.com', 'googlemail.co': 'googlemail.com',
  'yagoo.com': 'yahoo.com', 'yaho.com': 'yahoo.com', 'yahho.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'uahoo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com', 'yahoo.cm': 'yahoo.com', 'yahoo.vom': 'yahoo.com',
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmal.com': 'hotmail.com',
  'hotmil.com': 'hotmail.com', 'hotnail.com': 'hotmail.com', 'hotmaill.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com', 'hotmail.cm': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outllok.com': 'outlook.com', 'outlook.con': 'outlook.com',
  'iclod.com': 'icloud.com', 'icoud.com': 'icloud.com', 'icloud.con': 'icloud.com',
  'aol.con': 'aol.com', 'aoll.com': 'aol.com',
  'comcast.com': 'comcast.net', 'sbcglobal.com': 'sbcglobal.net',
};

// Returns { email, correctedFrom }. When the domain is a known misspelling the
// address comes back trimmed, lowercased and corrected; otherwise it comes back
// exactly as given, so existing case-sensitive matching is untouched.
// Synchronous and DNS-free so it can run on every write path without latency.
function correctEmailTypo(email) {
  const raw = String(email || '').trim();
  const clean = raw.toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at < 1) return { email: raw, correctedFrom: null };
  const fixed = KNOWN_TYPO_DOMAINS[clean.slice(at + 1)];
  if (!fixed) return { email: raw, correctedFrom: null };
  const corrected = `${clean.slice(0, at)}@${fixed}`;
  console.log(`[email-typo] corrected ${clean.slice(at + 1)} -> ${fixed}`);
  return { email: corrected, correctedFrom: clean };
}

// Full cleanup for enrollment paths: known misspellings first, then, when the
// domain cannot receive mail at all and one confident near-miss exists, take the
// near-miss instead of rejecting. Only a dead domain with no close match is
// still refused. Returns { email, correctedFrom, error }.
async function resolveSignupEmail(email) {
  const first = correctEmailTypo(email);
  first.email = first.email.toLowerCase();
  const domain = first.email.slice(first.email.lastIndexOf('@') + 1);
  if (await domainHasMailRecords(domain)) return { ...first, error: null };
  const guess = suggestEmailFix(first.email);
  if (guess) {
    console.log(`[email-typo] dead domain ${domain} -> ${guess.slice(guess.lastIndexOf('@') + 1)}`);
    return { email: guess, correctedFrom: first.correctedFrom || first.email, error: null };
  }
  return { ...first, error: await checkEmailDeliverable(first.email) };
}

// True = domain can plausibly receive mail (or we could not find out).
// FAILS OPEN on any DNS trouble: a signup must never be lost to our own
// resolver having a bad minute. Accepts an A record with no MX because RFC 5321
// still allows delivery there, and all four addresses that triggered this had
// neither.
async function domainHasMailRecords(domain) {
  const ask = async (type) => {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
      { headers: { Accept: 'application/dns-json' } },
    );
    if (!res.ok) throw new Error(`DoH ${type} ${res.status}`);
    const body = await res.json();
    // Status 3 = NXDOMAIN, the domain itself does not exist.
    return { nx: body.Status === 3, hits: (body.Answer || []).filter(a => a.type === (type === 'MX' ? 15 : 1)) };
  };
  try {
    const mx = await ask('MX');
    if (mx.hits.length > 0) return true;
    if (mx.nx) return false;
    const a = await ask('A');
    return a.hits.length > 0;
  } catch (err) {
    console.warn(`DNS check failed for ${domain}, allowing signup:`, String(err));
    return true;
  }
}

// Single gate for anything that enrolls an address. Returns null when the
// address is fine, or an error response describing the problem.
// Blocking is decided ONLY by DNS, never by the near-miss guess: a real domain
// that happens to sit one character from gmail.com still resolves, so it passes.
// The guess only makes the message actionable.
async function checkEmailDeliverable(email) {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  if (await domainHasMailRecords(domain)) return null;

  const suggestion = suggestEmailFix(email);
  return createErrorResponse(
    'UNDELIVERABLE_EMAIL',
    suggestion
      ? `Did you mean ${suggestion}? We can't deliver to ${domain}.`
      : `We can't deliver mail to ${domain}. Please check the spelling.`,
    400,
    suggestion ? { suggestion } : undefined,
  );
}

// Rate limiter (in-memory for Workers)
const rateLimitStore = new Map();

function checkRateLimit(sessionToken, limit = 10) {
  const now = Date.now();
  const entry = rateLimitStore.get(sessionToken);

  if (!entry || entry.resetAt < now) {
    rateLimitStore.set(sessionToken, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }

  if (entry.count >= limit) {
    return false;
  }

  entry.count++;
  return true;
}

// ===== COUPON VALIDATION (STRIPE INTEGRATION) =====

// Map user-facing promotion codes to Stripe coupon IDs
// To add new codes: Create coupon in Stripe Dashboard, then add mapping here
const stripeCouponMap = {
  // TEST999/TEST95 removed 2026-08-05 (Brew's Jul 17 retire-test-coupons decision;
  // their Stripe coupons DjCf14wH/ZnZXGHka no longer exist in live mode)
  'WELCOME10': 'kFK8x4SZ',    // 10% off once ($26.10)
  'WELCOME5': 'WELCOME5',     // $5 off once ($24) — drip Day 3 welcome offer
  'CARNIVORE20': 'R0cRj1NP',  // 20% off once ($23.20)
  'CARNIVORE50': '0yWiiOLv',  // 25% off once ($21.75) — name says 50 but it's actually 25% off 😏
  'THANKYOU25': 'ks9WVZAP',   // 25% off once ($21.75) — thank-you code for readers who report site issues
  // ETSY50 and DRIP50 pointed at the SAME Stripe coupon (52fYA51M) until
  // 2026-09-20, so a redemption could not say which channel it came from and
  // the Etsy insert card shipped 2026-09-15 had no meter on it. They are now
  // two distinct Stripe coupon objects with identical economics (50% off), so
  // the coupon id on a charge IS the attribution (deck add99e65).
  'ETSY50': 'ETSY50',         // 50% off once ($14.50) — Etsy insert card only
  'DRIP50': '52fYA51M',       // 50% off ($14.50) — Day 7 drip graduation reward
                              // (scripts/send_drip.py mints WEEK1-/GRAD- promo
                              //  codes against this same coupon; leave it alone)
  // TEST99 removed - $0.10 below Stripe's 50 cent minimum
  'EARLY25': null,            // TODO: Create in Stripe
  'LAUNCH50': null,           // TODO: Create in Stripe
  'FRIEND15': null,           // TODO: Create in Stripe
};

/**
 * Validate coupon code via Stripe API
 * @param {string} code - User-entered promo code
 * @param {object} env - Environment variables (contains STRIPE_SECRET_KEY)
 * @returns {Promise<object>} - Validation result
 */
async function validateCoupon(code, env) {
  const upperCode = code?.toUpperCase();
  const stripeCouponId = stripeCouponMap[upperCode];

  if (!stripeCouponId) {
    // Not in the static map — check Stripe promotion codes. The drip
    // sequence mints per-subscriber codes (WEEK1-XXXX / GRAD-XXXX) with a
    // real expires_at; Stripe flips active=false at expiry, so the
    // active=true filter is the expiry enforcement.
    return await validatePromotionCode(upperCode, env);
  }

  try {
    // Fetch coupon from Stripe to verify it's active
    const stripeResponse = await fetch(`https://api.stripe.com/v1/coupons/${stripeCouponId}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
      },
    });

    if (!stripeResponse.ok) {
      console.error('Stripe coupon fetch failed:', await stripeResponse.text());
      return {
        valid: false,
        error: 'Coupon code not found or expired'
      };
    }

    const coupon = await stripeResponse.json();

    // Check if coupon is still valid
    if (!coupon.valid) {
      return {
        valid: false,
        error: 'Coupon has expired'
      };
    }

    return {
      valid: true,
      code: upperCode,
      stripe_coupon_id: stripeCouponId,
      percent: coupon.percent_off || 0,
      amount_off: coupon.amount_off || 0,
      currency: coupon.currency,
      description: coupon.name || upperCode
    };
  } catch (error) {
    console.error('Error validating coupon:', error);
    return {
      valid: false,
      error: 'Unable to validate coupon'
    };
  }
}

/**
 * Validate a Stripe promotion code (minted per-subscriber by the drip
 * sender) by looking it up via the Stripe API. Expired or fully-redeemed
 * codes come back active=false, so filtering active=true rejects them.
 * @param {string} upperCode - Uppercased user-entered code
 * @param {object} env - Environment variables (contains STRIPE_SECRET_KEY)
 * @returns {Promise<object>} - Same shape as validateCoupon, plus
 *   stripe_promotion_code_id when valid
 */
async function validatePromotionCode(upperCode, env) {
  if (!upperCode || !/^[A-Z0-9-]{4,40}$/.test(upperCode)) {
    return { valid: false, error: 'Coupon code not found or expired' };
  }

  try {
    const params = new URLSearchParams({ code: upperCode, active: 'true', limit: '1' });
    // Stripe-Version pinned: newer account-default versions changed the
    // promotion_code shape (no embedded coupon). The drip minter
    // (scripts/send_drip.py) pins the same version.
    const resp = await fetch(`https://api.stripe.com/v1/promotion_codes?${params}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Stripe-Version': '2024-06-20',
      },
    });

    if (!resp.ok) {
      console.error('Stripe promotion code lookup failed:', await resp.text());
      return { valid: false, error: 'Coupon code not found or expired' };
    }

    const { data } = await resp.json();
    const promo = data && data[0];
    if (!promo || !promo.active || !promo.coupon || !promo.coupon.valid) {
      return { valid: false, error: 'Coupon code not found or expired' };
    }

    return {
      valid: true,
      code: upperCode,
      stripe_promotion_code_id: promo.id,
      stripe_coupon_id: promo.coupon.id,
      percent: promo.coupon.percent_off || 0,
      amount_off: promo.coupon.amount_off || 0,
      currency: promo.coupon.currency,
      description: promo.coupon.name || upperCode,
      expires_at: promo.expires_at || null
    };
  } catch (error) {
    console.error('Error validating promotion code:', error);
    return { valid: false, error: 'Unable to validate coupon' };
  }
}

// ===== ROUTE HANDLERS =====

const PD_DIET_TYPES = ['pesco-mediterranean', 'pesco-keto', 'pesco-lowcarb', 'pesco-carnivore'];

/**
 * POST /api/v1/calculator/session
 */
async function handleCreateSession(request, env) {
  try {
    const sessionToken = generateSessionToken();
    const now = new Date().toISOString();

    // Parse optional attribution data from request body
    let attribution = {};
    try {
      if (request.headers.get('content-type')?.includes('application/json')) {
        const body = await request.json();
        attribution = {
          ga_client_id: body.ga_client_id || null,
          utm_source: body.utm_source || null,
          utm_medium: body.utm_medium || null,
          utm_campaign: body.utm_campaign || null,
          utm_content: body.utm_content || null,
          utm_term: body.utm_term || null,
          referrer: body.referrer || null,
          landing_page: body.landing_page || null,
          device_type: body.device_type || null,
          // Persist email at creation when the client sends it (the calculator now
          // includes it in the create payload). This stops emailless funnel rows,
          // which also let the Stripe webhook's email-fallback match the row and
          // mark it paid — the cause of revenue under-counting in the v2 funnel.
          ...(body.email ? { email: correctEmailTypo(body.email).email } : {}),
          // PescoDial's free calculator saves its run here too (2026-11-23); before,
          // nothing PD wrote a row, so PD had no first-touch attribution. Allowlisted:
          // anything else keeps the column default ('cw'), so CW rows are unchanged.
          ...(body.source === 'pd' ? { source: 'pd' } : {}),
          ...(body.source === 'pd' && PD_DIET_TYPES.includes(body.diet_type) ? { diet_type: body.diet_type } : {}),
        };
      }
    } catch (_) { /* no body is fine */ }

    // Call Supabase REST API
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=representation',
        },
        body: JSON.stringify({
          session_token: sessionToken,
          step_completed: 1,
          is_premium: false,
          payment_status: 'pending',
          created_at: now,
          updated_at: now,
          ...attribution,
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Supabase error:', response.status, errorText);
      return createErrorResponse('DB_INSERT_FAILED', `Failed to create session: ${response.status}`, 500);
    }

    const data = await response.json();
    const sessionRecord = Array.isArray(data) ? data[0] : data;
    const sessionId = sessionRecord?.id;

    return createSuccessResponse({
      session_token: sessionToken,
      session_id: sessionId,
      created_at: now,
    }, 201);
  } catch (err) {
    console.error('handleCreateSession error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/validate
 * Check if session is premium
 */
async function handleValidateSession(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token } = body;

    if (!session_token) {
      return createErrorResponse('MISSING_FIELDS', 'session_token required', 400);
    }

    // Fetch session
    const sessionResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!sessionResponse.ok) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const sessions = await sessionResponse.json();
    if (!sessions || sessions.length === 0) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const session = sessions[0];

    return createSuccessResponse({
      session_token,
      is_premium: true,
      payment_status: session.payment_status || 'pending',
      step_completed: session.step_completed || 1,
    });
  } catch (err) {
    console.error('handleValidateSession error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/survey
 * EXP-004 micro-survey: record what the user says they want next after the free
 * results (offer-message fit signal for the $29 report). Body: { session_token, next_step }.
 */
async function handleSaveSurvey(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }
    const body = await parseJsonBody(request);
    const { session_token, next_step } = body || {};
    if (!session_token || !next_step) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and next_step required', 400);
    }
    // Whitelist the options so the column stays clean and can't be written arbitrarily.
    const ALLOWED = ['eat_this_week', 'fat_protein_target', 'lose_without_stalling', 'meal_plan_grocery', 'starting_from_zero', 'not_sure'];
    if (!ALLOWED.includes(next_step)) {
      return createErrorResponse('INVALID_VALUE', 'next_step not recognized', 400);
    }
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${encodeURIComponent(session_token)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({ survey_next_step: next_step, updated_at: new Date().toISOString() }),
      }
    );
    if (!res.ok) {
      console.warn('[handleSaveSurvey] PATCH failed:', res.status, await res.text());
      return createErrorResponse('DB_UPDATE_FAILED', `Failed to save survey: ${res.status}`, 500);
    }
    return createSuccessResponse({ saved: true });
  } catch (err) {
    console.error('handleSaveSurvey error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/results-viewed
 * Record the first render of the free-results screen. Body: { session_token }.
 * Sets free_results_viewed_at once (never overwritten) so the funnel can
 * distinguish "saw free results and left" from "abandoned mid-form" —
 * step_completed=3 alone cannot (2026-08-01 root-cause verdict).
 */
async function handleResultsViewed(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }
    const body = await parseJsonBody(request);
    const { session_token } = body || {};
    if (!session_token) {
      return createErrorResponse('MISSING_FIELDS', 'session_token required', 400);
    }
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${encodeURIComponent(session_token)}&free_results_viewed_at=is.null`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({ free_results_viewed_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
      }
    );
    if (!res.ok) {
      console.warn('[handleResultsViewed] PATCH failed:', res.status, await res.text());
      return createErrorResponse('DB_UPDATE_FAILED', `Failed to record results view: ${res.status}`, 500);
    }
    return createSuccessResponse({ saved: true });
  } catch (err) {
    console.error('handleResultsViewed error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/offer-event
 * Record what happens at the $29 offer. Body: { session_token, event, surface }
 * where event is 'click' (a $29 CTA was pressed) or 'dismiss' (the payment modal
 * was closed without paying).
 *
 * Why this exists (deck add99e65, money-path costing 2026-09-18): 158 sessions
 * reached free results in 30 days and 4 bought, and nothing on record could say
 * whether the other 154 pressed the button and backed out or never pressed it.
 * GA4 could not answer it — begin_checkout read 0 while the modal was opening and
 * calculator_payment_cancelled has never fired — so the signal is written to the
 * funnel row instead of trusting a client-side analytics beacon.
 *
 * Best-effort by design: the caller ignores the response, and a failure here must
 * never block a customer from buying.
 */
async function handleOfferEvent(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }
    const body = await parseJsonBody(request);
    const { session_token, event, surface } = body || {};
    if (!session_token || !event) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and event required', 400);
    }
    if (event !== 'click' && event !== 'dismiss') {
      return createErrorResponse('INVALID_EVENT', "event must be 'click' or 'dismiss'", 400);
    }
    if (!checkRateLimit(`offer_${session_token}`, 30)) {
      return createErrorResponse('RATE_LIMIT', 'Too many requests. Try again later.', 429);
    }

    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/record_calculator_offer_event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({
        p_session_token: String(session_token).slice(0, 128),
        p_event: event,
        p_surface: typeof surface === 'string' ? surface.slice(0, 64) : null,
      }),
    });

    if (!res.ok) {
      console.warn('[handleOfferEvent] RPC failed:', res.status, await res.text());
      return createErrorResponse('DB_UPDATE_FAILED', `Failed to record offer event: ${res.status}`, 500);
    }

    // The RPC returns how many funnel rows it matched. Zero means the token is
    // unknown (stale tab, cleared storage) — worth logging, not worth an error.
    const matched = await res.json();
    if (matched === 0) {
      console.warn(`[handleOfferEvent] no funnel row for token (event=${event})`);
    }
    return createSuccessResponse({ saved: true, event, matched });
  } catch (err) {
    console.error('handleOfferEvent error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/step/1
 */
async function handleSaveStep1(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token, data } = body;

    if (!session_token || !data) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and data are required', 400);
    }

    if (!checkRateLimit(session_token, 10)) {
      return createErrorResponse('RATE_LIMIT', 'Too many requests. Try again later.', 429);
    }

    // Basic validation
    if (!data.sex || !['male', 'female'].includes(data.sex)) {
      return createErrorResponse('VALIDATION_FAILED', 'Invalid sex value', 400);
    }
    if (!data.age || data.age < 13 || data.age > 150) {
      return createErrorResponse('VALIDATION_FAILED', 'Age must be between 13 and 150', 400);
    }
    // Email is mandatory on CW as of 2026-06-29; enforce here so stale cached
    // frontends can't write email-less sessions (frontend saves are fire-and-forget)
    if (!data.email || !isPlausibleEmail(String(data.email).trim())) {
      return createErrorResponse('VALIDATION_FAILED', 'Email is required', 400);
    }

    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          sex: data.sex,
          age: data.age,
          height_feet: data.height_feet || null,
          height_inches: data.height_inches || null,
          height_cm: data.height_cm || null,
          weight_value: data.weight_value,
          weight_unit: data.weight_unit || 'lbs',
          email: data.email ? correctEmailTypo(data.email).email : null,
          step_completed: 2,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!response.ok) {
      return createErrorResponse('DB_UPDATE_FAILED', 'Failed to save step 1', 500);
    }

    return createSuccessResponse({
      session_token,
      step_completed: 2,
      next_step: 3,
    });
  } catch (err) {
    console.error('handleSaveStep1 error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/step/2
 */
async function handleSaveStep2(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token, data } = body;

    if (!session_token || !data) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and data are required', 400);
    }

    if (!checkRateLimit(session_token, 10)) {
      return createErrorResponse('RATE_LIMIT', 'Too many requests. Try again later.', 429);
    }

    // Optional goal weight (lbs). Anything unusable is stored as null rather than
    // failing the step save: goal, diet and activity must still land. The column's
    // 50-1000 check is only a backstop for this.
    const goalWeightRaw = Number(data.goal_weight_lb);
    const goal_weight_lb = Number.isFinite(goalWeightRaw) && goalWeightRaw >= 50 && goalWeightRaw <= 1000
      ? Math.round(goalWeightRaw * 10) / 10
      : null;

    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}&select=email`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=representation',
        },
        body: JSON.stringify({
          lifestyle_activity: data.lifestyle_activity,
          exercise_frequency: data.exercise_frequency,
          goal: data.goal,
          deficit_percentage: data.deficit_percentage || null,
          diet_type: data.diet_type,
          goal_weight_lb,
          step_completed: 3,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!response.ok) {
      return createErrorResponse('DB_UPDATE_FAILED', 'Failed to save step 2', 500);
    }

    // Server-side drip enrollment — see subscribeCore. Never fails the step save.
    try {
      const rows = await response.json();
      const email = rows && rows[0] && rows[0].email;
      if (email && isPlausibleEmail(email.trim())) {
        const clean = email.trim().toLowerCase();
        // The step save already succeeded and must not be undone. We just
        // decline to enroll a dead address into the drip. The client-side
        // check in Step 1 should have caught this already; this is the
        // backstop for anything that bypasses it.
        const domain = clean.slice(clean.lastIndexOf('@') + 1);
        if (await domainHasMailRecords(domain)) {
          await subscribeCore(env, clean, 'calculator', data.diet_type, null);
        } else {
          console.warn(`[handleSaveStep2] skipped drip enrollment, undeliverable domain: ${domain}`);
        }
      }
    } catch (err) {
      console.warn('[handleSaveStep2] enrollment hook failed (non-fatal):', String(err));
    }

    return createSuccessResponse({
      session_token,
      step_completed: 3,
      next_step: 4,
    });
  } catch (err) {
    console.error('handleSaveStep2 error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/step/3
 */
async function handleSaveStep3(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token, calculated_macros } = body;

    if (!session_token || !calculated_macros) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and calculated_macros required', 400);
    }

    if (!checkRateLimit(session_token, 10)) {
      return createErrorResponse('RATE_LIMIT', 'Too many requests. Try again later.', 429);
    }

    // Update session with macros
    const updateResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          calculated_macros,
          step_completed: 3,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!updateResponse.ok) {
      return createErrorResponse('DB_UPDATE_FAILED', 'Failed to save step 3', 500);
    }

    // Fetch available payment tiers
    const tiersResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/payment_tiers?is_active=eq.true&order=display_order.asc`,
      {
        headers: {
          'apikey': env.SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${env.SUPABASE_ANON_KEY}`,
        },
      }
    );

    const tiers = tiersResponse.ok ? await tiersResponse.json() : [];

    return createSuccessResponse({
      session_token,
      step_completed: 3,
      calculated_macros,
      available_tiers: tiers,
      next_step: 4,
    });
  } catch (err) {
    console.error('handleSaveStep3 error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * GET /api/v1/calculator/payment/tiers
 */
async function handleGetPaymentTiers(request, env) {
  try {
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/payment_tiers?is_active=eq.true&order=display_order.asc`,
      {
        headers: {
          'apikey': env.SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${env.SUPABASE_ANON_KEY}`,
        },
      }
    );

    const tiers = response.ok ? await response.json() : [];

    return createSuccessResponse({
      tiers,
      count: tiers.length,
    });
  } catch (err) {
    console.error('handleGetPaymentTiers error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /validate-coupon
 * Validate coupon code and return discount percent
 */
async function handleValidateCoupon(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { code } = body;

    if (!code) {
      return createErrorResponse('MISSING_CODE', 'Coupon code is required', 400);
    }

    // Gift codes (CW-/PD-/KD-XXXXXXXX) are ours, not Stripe's. Checked here without
    // being claimed; the claim happens at checkout, after the payment boundary.
    if (looksLikeGiftCode(code)) {
      const gift = await describeGiftCode(env, code);
      if (!gift.ok) {
        return createErrorResponse('INVALID_COUPON', giftErrorMessage(gift.reason, gift.site || 'cw'), 400);
      }
      return createSuccessResponse({
        code: gift.code, stripe_coupon_id: null, percent: 100, amount_off: 0,
        description: 'Gift', gift: true, site: gift.site,
      });
    }

    // Validate via Stripe API (async)
    const result = await validateCoupon(code, env);
    if (!result.valid) {
      return createErrorResponse('INVALID_COUPON', result.error, 400);
    }

    return createSuccessResponse({
      code: result.code,
      stripe_coupon_id: result.stripe_coupon_id,
      percent: result.percent,
      amount_off: result.amount_off,
      description: result.description
    });
  } catch (err) {
    console.error('handleValidateCoupon error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/payment/initiate
 */
async function handleInitiatePayment(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token, tier_id } = body;

    if (!session_token || !tier_id) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and tier_id required', 400);
    }

    if (!checkRateLimit(session_token, 5)) {
      return createErrorResponse('RATE_LIMIT', 'Too many payment attempts.', 429);
    }

    // Fetch tier
    const tierResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/payment_tiers?id=eq.${tier_id}`,
      {
        headers: {
          'apikey': env.SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${env.SUPABASE_ANON_KEY}`,
        },
      }
    );

    if (!tierResponse.ok) {
      return createErrorResponse('TIER_NOT_FOUND', 'Payment tier not found', 404);
    }

    const tiers = await tierResponse.json();
    if (!tiers || tiers.length === 0) {
      return createErrorResponse('TIER_NOT_FOUND', 'Payment tier not found', 404);
    }

    const tier = tiers[0];

    // Create payment intent
    // ===== PAYMENT BOUNDARY (second route) =====
    // This legacy endpoint records a payment intent rather than charging, and the live
    // calculator does not call it. It is guarded anyway: it is named a payment
    // initiation path, calculator_sessions_v2 carries `goal` and `goals` directly, and
    // an unguarded second door is how the first fix stops applying.
    // `select=*` on purpose: naming a column that does not exist makes PostgREST
    // return 400, and a guard that skips itself on a failed read is not a guard.
    const initiateSessionRes = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}&select=*`,
      { headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      } }
    );
    if (!initiateSessionRes.ok) {
      console.error('[handleInitiatePayment] cannot read session to validate goals');
      return createErrorResponse('SESSION_LOOKUP_FAILED', 'Could not validate this session', 500);
    }
    const initiateRows = await initiateSessionRes.json();
    const initiateRow = Array.isArray(initiateRows) ? initiateRows[0] : initiateRows;
    if (!initiateRow) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }
    {
      // primary_goal_confirmed does not exist on this legacy table today, so it reads
      // as undefined and an unresolved contradiction blocks. That is the correct
      // default: absence of a recorded decision is not a decision.
      const conflict = detectGoalConflict({
        goal: initiateRow.goal,
        goals: initiateRow.goals,
        primaryGoalConfirmed: initiateRow.primary_goal_confirmed === true,
      });
      if (conflict.blocking) {
        console.warn('[handleInitiatePayment] refusing payment initiation:', conflict.message);
        return createErrorResponse('GOAL_CONFLICT_UNRESOLVED', conflict.message, 422, {
          field: 'goal',
          primaryGoal: conflict.primary,
          primaryGoalLabel: conflict.primaryLabel,
          conflictingMotivations: conflict.conflicting,
          resolution: 'CONFIRM_PRIMARY_GOAL',
          charged: false,
        });
      }
    }

    // The same eligibility rules as the checkout boundary. This handler records
    // an intent rather than charging, and the live client does not call it, but
    // two payment-named doors enforcing different rule sets is exactly how the
    // first fix stops applying (this handler's own goal-conflict comment above
    // makes the argument). Adult-only, and nothing that depends on a target we
    // refused to compute.
    const initiateEligibility = checkTargetEligibility(initiateRow.form_data || initiateRow);
    if (initiateEligibility) {
      console.warn('[handleInitiatePayment] refusing payment initiation:', initiateEligibility.code);
      return createErrorResponse(
        initiateEligibility.code,
        initiateEligibility.message,
        422,
        initiateEligibility.validation
      );
    }

    const paymentIntentId = `pi_${Math.random().toString(36).substring(2, 26)}`;

    // Update session
    const updateResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          tier_id,
          stripe_payment_intent_id: paymentIntentId,
          amount_paid_cents: tier.price_cents,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!updateResponse.ok) {
      return createErrorResponse('DB_UPDATE_FAILED', 'Failed to initiate payment', 500);
    }

    return createSuccessResponse({
      stripe_session_url: `https://checkout.stripe.com/pay/${paymentIntentId}`,
      payment_intent_id: paymentIntentId,
      created_at: new Date().toISOString(),
    }, 201);
  } catch (err) {
    console.error('handleInitiatePayment error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/payment/verify
 */
async function handleVerifyPayment(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_token, stripe_payment_intent_id } = body;

    if (!session_token || !stripe_payment_intent_id) {
      return createErrorResponse('MISSING_FIELDS', 'session_token and stripe_payment_intent_id required', 400);
    }

    if (!checkRateLimit(session_token, 5)) {
      return createErrorResponse('RATE_LIMIT', 'Too many verification attempts.', 429);
    }

    // Fetch session
    const sessionResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!sessionResponse.ok) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const sessions = await sessionResponse.json();
    if (!sessions || sessions.length === 0) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const session = sessions[0];

    if (session.stripe_payment_intent_id !== stripe_payment_intent_id) {
      return createErrorResponse('PAYMENT_MISMATCH', 'Payment intent does not match session', 400);
    }

    try {
      // Update session: Mark as premium
      const updateResponse = await fetch(
        `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${session_token}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          },
          body: JSON.stringify({
            is_premium: true,
            payment_status: 'completed',
            payment_verified_at: new Date().toISOString(),
            step_completed: 4,
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!updateResponse.ok) {
        throw new Error('Failed to update session');
      }

      // Create report record
      const accessToken = generateAccessToken();
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

      const reportResponse = await fetch(
        `${env.SUPABASE_URL}/rest/v1/calculator_reports`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Prefer': 'return=representation',
          },
          body: JSON.stringify({
            session_id: session.id,
            email: session.email,
            access_token: accessToken,
            report_html: '<p>Report generation starting...</p>',
            report_json: {
              status: 'queued',
              stage: 0,
              queued_at: new Date().toISOString(),
              tier_id: session.tier_id,
            },
            is_generated: false,
            is_expired: false,
            created_at: new Date().toISOString(),
            expires_at: expiresAt.toISOString(),
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!reportResponse.ok) {
        throw new Error('Failed to create report');
      }

      console.log(`[Report Queue] Session ${session.id} queued for generation`);

      return createSuccessResponse({
        session_token,
        is_premium: true,
        payment_status: 'completed',
        access_token: accessToken,
        expires_at: expiresAt.toISOString(),
        message: 'Payment verified. Report generation started.',
      }, 200);
    } catch (transactionError) {
      return createErrorResponse('PAYMENT_VERIFICATION_FAILED', 'Transaction failed', 500);
    }
  } catch (err) {
    console.error('handleVerifyPayment error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/step/4
 */
async function handleStep4Submission(request, env) {
  try {
    console.log('[handleStep4Submission] Processing Step 4 submission');

    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { assessment_id, data: formData } = body;

    console.log('[handleStep4Submission] Received assessment_id:', assessment_id);
    console.log('[handleStep4Submission] Received formData keys:', formData ? Object.keys(formData).slice(0, 15) : 'null');
    console.log('[handleStep4Submission] Has weight:', formData?.weight, 'has sex:', formData?.sex, 'has age:', formData?.age);

    if (!assessment_id || !formData) {
      return createErrorResponse('MISSING_FIELDS', 'assessment_id and data required', 400);
    }

    // Fetch assessment session to verify payment
    const sessionResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${assessment_id}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!sessionResponse.ok) {
      console.error('[handleStep4Submission] Failed to fetch session:', sessionResponse.status);
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const sessions = await sessionResponse.json();
    if (!sessions || sessions.length === 0) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const session = sessions[0];
    console.log('[handleStep4Submission] Session found, payment_status:', session.payment_status);

    if (session.payment_status === 'refunded') {
      return createErrorResponse('ORDER_REFUNDED', 'This order has been refunded.', 403);
    }

    // Verify payment was completed
    if (session.payment_status !== 'completed' && session.payment_status !== 'success') {
      console.error('[handleStep4Submission] Payment not completed, status:', session.payment_status);
      return createErrorResponse('PAYMENT_REQUIRED', 'Payment required to access step 4', 403);
    }

    // Once a report exists its answers are final: a later write could otherwise erase
    // a declared medicine and unlock numbers the report withheld.
    const existingReport = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${encodeURIComponent(session.id)}&select=id&limit=1`,
      { headers: { 'apikey': env.SUPABASE_SERVICE_ROLE_KEY, 'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
    );
    if (existingReport.ok) {
      const rows = await existingReport.json().catch(() => []);
      if (Array.isArray(rows) && rows.length) {
        return createErrorResponse('ANSWERS_LOCKED', 'Your plan has already been built from your answers.', 409);
      }
    }

    // Merge only step-4 answers over the stored form data (allowlist).
    const existingFormData = session.form_data || {};
    const step4Answers = {};
    for (const [k, v] of Object.entries(formData || {})) if (STEP4_FIELDS.has(k)) step4Answers[k] = v;
    const updatedFormData = {
      ...existingFormData,
      ...step4Answers,
    };
    // Kidney "I understand" (Brew, 2026-10-12). Only this server writes the stamp, with
    // its own clock, and only when the answers being saved trigger the kidney screen
    // AND the reader ticked the box for the current warning text. Every resubmission
    // re-decides it: unticking, or answers that no longer mention kidneys, clears it.
    delete updatedFormData.kidney_risk_ack;
    if (formData.kidneyRiskAcknowledged === true && formData.kidneyAckVersion === KIDNEY_ACK_VERSION &&
        needsKidneyAck({ ...updatedFormData, diet_type: session.diet_type })) {
      updatedFormData.kidney_risk_ack = { version: KIDNEY_ACK_VERSION, at: new Date().toISOString() };
      console.log(`[handleStep4Submission] kidney warning acknowledged (${KIDNEY_ACK_VERSION}) for ${assessment_id}`);
    }
    console.log('[handleStep4Submission] Updating session with Step 4 data');

    // Prepare update payload - include first_name and last_name if provided
    const updatePayload = {
      form_data: updatedFormData,
      payment_status: 'completed',
      updated_at: new Date().toISOString(),
    };

    // Update the first_name column if firstName was provided in Step 4
    if (formData.firstName && typeof formData.firstName === 'string' && formData.firstName.trim().length > 0) {
      updatePayload.first_name = formData.firstName.trim();
      console.log('[handleStep4Submission] Updating first_name to:', formData.firstName.trim());
    }

    // Note: lastName is stored in form_data JSONB, not as separate column

    // Update session with Step 4 data. Only while the order is still paid: this write sets
    // payment_status, so without the filter a second tab could re-open a refunded order.
    const updateResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${assessment_id}&payment_status=in.(completed,success)`,
      {
        method: 'PATCH',
        headers: {
          'Prefer': 'return=representation',
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify(updatePayload),
      }
    );

    if (!updateResponse.ok) {
      const error = await updateResponse.text();
      console.error('[handleStep4Submission] DB update failed:', error);
      return createErrorResponse('DB_UPDATE_FAILED', 'Failed to save step 4 data', 500);
    }
    const savedRows = await updateResponse.json().catch(() => null);
    if (Array.isArray(savedRows) && savedRows.length === 0) {
      return createErrorResponse('ORDER_REFUNDED', 'This order has been refunded.', 403);
    }

    console.log('[handleStep4Submission] Step 4 data saved successfully');

    return createSuccessResponse({
      success: true,
      assessment_id,
      step_completed: 4,
      message: 'Step 4 submitted successfully. Report generation will begin shortly.',
    }, 200);
  } catch (err) {
    console.error('handleStep4Submission error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /api/v1/calculator/refund   { assessment_id }
 *
 * "Please refund me" on the turned-away screen (Brew, 2026-12-29: a reader we turn away
 * for a medical reason must not have to email us for their money). Returns the whole
 * payment to the card it came from, only when ALL of these hold:
 *   - the order is paid and the answers SAVED on it are ones we turn away (checklistStop);
 *   - no report has been made for it;
 *   - the Stripe checkout on the order names this same order.
 * The request carries no amount and no card: both are Stripe's own. Pressing twice is
 * safe, Stripe will not refund a charge that is already refunded.
 */
async function handleChecklistRefund(request, env) {
  const headers = {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const failed = () => createErrorResponse('REFUND_FAILED', CHECKLIST_COPY.refundFailed, 502);
  try {
    const { assessment_id: id } = await parseJsonBody(request);
    if (!id || !UUID_RE.test(id)) return createErrorResponse('INVALID_SESSION_ID', 'Invalid order id', 400);
    if (!checkRateLimit(`checklist-refund:${id}`, 10)) return createErrorResponse('RATE_LIMITED', CHECKLIST_COPY.refundFailed, 429);

    const orderResponse = await fetch(`${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${id}`, { headers });
    if (!orderResponse.ok) return failed();
    const order = (await orderResponse.json())?.[0];
    if (!order) return createErrorResponse('SESSION_NOT_FOUND', 'Order not found', 404);
    if (order.payment_status === 'refunded') return createSuccessResponse({ success: true, status: 'already_refunded' });
    if (!['completed', 'success'].includes(order.payment_status)) {
      return createErrorResponse('PAYMENT_REQUIRED', 'This order has not been paid for.', 402);
    }
    if (!checklistStop({ ...(order.form_data || {}), diet_type: order.diet_type }).groups.length) {
      return createErrorResponse('REFUND_NOT_AVAILABLE', 'This order cannot be refunded here.', 403);
    }

    // Fails closed: if we cannot tell whether a report exists, no money moves.
    const reportResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${id}&select=id&limit=1`, { headers });
    const reports = reportResponse.ok ? await reportResponse.json().catch(() => null) : null;
    if (!Array.isArray(reports)) return failed();
    if (reports.length) return createErrorResponse('REPORT_ALREADY_MADE', CHECKLIST_COPY.refundReportMade, 409);

    // Gifts, free codes and 100%-off checkouts took no card payment from this reader.
    const noCharge = () => createErrorResponse('NOTHING_TO_REFUND', CHECKLIST_COPY.giftNote, 409);
    if (!order.stripe_session_id || String(order.stripe_payment_intent_id || '').startsWith('gift_')) return noCharge();

    const stripeAuth = { 'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}` };
    const checkoutResponse = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(order.stripe_session_id)}`, { headers: stripeAuth });
    if (!checkoutResponse.ok) {
      console.error('[handleChecklistRefund] Stripe checkout lookup failed:', checkoutResponse.status);
      return failed();
    }
    const checkout = await checkoutResponse.json();
    if (checkout.client_reference_id !== id) {
      console.error(`[handleChecklistRefund] checkout does not belong to order ${id}`);
      return failed();
    }
    if (checkout.payment_status !== 'paid' || !checkout.payment_intent) return noCharge();

    const refundResponse = await fetch('https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        ...stripeAuth,
        'Content-Type': 'application/x-www-form-urlencoded',
        // One key per minute: a double tap is one refund, and a later retry after a
        // failure is not handed the stored failure back.
        'Idempotency-Key': `checklist-refund-${id}-${Math.floor(Date.now() / 60000)}`,
      },
      // No amount: Stripe returns everything that was paid.
      body: new URLSearchParams({
        payment_intent: checkout.payment_intent,
        reason: 'requested_by_customer',
        'metadata[source]': 'health_checklist',
        'metadata[assessment_id]': id,
      }).toString(),
    });
    const refund = await refundResponse.json().catch(() => ({}));
    const alreadyBack = refund.error?.code === 'charge_already_refunded';
    if (!alreadyBack && (!refundResponse.ok || !['succeeded', 'pending'].includes(refund.status))) {
      console.error('[handleChecklistRefund] Stripe refused:', refundResponse.status, refund.error?.code || refund.status);
      return failed();
    }

    // The money is on its way, so from here the buyer is always told so. A report being
    // built in another tab checks this status again before it is delivered.
    let closed = false;
    try {
      const close = await fetch(`${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${id}`, {
        method: 'PATCH', headers,
        body: JSON.stringify({ payment_status: 'refunded', updated_at: new Date().toISOString() }),
      });
      closed = close.ok;
    } catch { /* reported in the note below */ }
    if (!closed) console.error(`[ALERT][handleChecklistRefund] refunded but order ${id} not closed`);

    if (env.RESEND_API_KEY) {
      const amount = `$${((refund.amount ?? checkout.amount_total ?? 0) / 100).toFixed(2)} ${String(checkout.currency || 'usd').toUpperCase()}`;
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
          to: [ownerAlertAddress(env)],
          subject: `Report refund processed: ${amount}`,
          // No health answer and no buyer name in the email; the order id finds both.
          html: `<p>A buyer was turned away by the health checklist and asked for a refund. ${amount} is on its way back to their card. No report was made.</p>` +
            `<p>Order: ${escHtml(id)}</p>` +
            (closed ? '<p>Nothing for you to do.</p>' : '<p><strong>The refund went through but the order did not close by itself. Ask Claude to check it.</strong></p>'),
        }),
      }).catch(e => console.error('[handleChecklistRefund] note failed:', e && e.message));
    }
    return createSuccessResponse({ success: true, status: 'refunded' });
  } catch (err) {
    console.error('[handleChecklistRefund] error:', err && err.message);
    return failed();
  }
}

/**
 * GET /api/v1/calculator/report/{access_token}/status
 */
async function handleReportStatus(request, env, accessToken) {
  try {
    if (!accessToken || accessToken.length !== 64 || !/^[a-f0-9]{64}$/i.test(accessToken)) {
      return createErrorResponse('INVALID_TOKEN', 'Invalid access token format', 400);
    }

    // Security (2026-07-22, Leo review Finding 1): this token-gated read runs
    // server-side, so it uses the service role key rather than the anon key. This
    // lets us drop the public anon SELECT policy on calculator_reports (which
    // otherwise let anyone with the publishable key dump every report's email,
    // access_token and content) without breaking customer report links.
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?access_token=eq.${accessToken}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!response.ok) {
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found', 404);
    }

    const reports = await response.json();
    if (!reports || reports.length === 0) {
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found', 404);
    }

    const report = reports[0];

    // Check expiration
    if (report.is_expired || new Date(report.expires_at) < new Date()) {
      return createErrorResponse('REPORT_EXPIRED', 'Report access has expired', 410);
    }

    // Parse status
    const reportMeta = report.report_json || {};
    const status = reportMeta.status || 'unknown';
    const stage = reportMeta.stage || 0;
    const progress = reportMeta.progress || 0;

    // Calculate time remaining
    let timeRemaining = 0;
    if (status === 'queued') {
      timeRemaining = 30;
    } else if (status === 'generating') {
      const stageMap = { 1: 25, 2: 20, 3: 30, 4: 20, 5: 5 };
      timeRemaining = stageMap[stage] || 15;
    }

    const stageNames = {
      0: 'Initializing...',
      1: 'Calculating your macros...',
      2: 'Analyzing your health profile...',
      3: 'Generating your protocol...',
      4: 'Personalizing recommendations...',
      5: 'Finalizing your report...',
    };

    return createSuccessResponse({
      access_token: accessToken,
      status,
      is_generated: report.is_generated,
      stage,
      stage_name: stageNames[stage] || 'Processing...',
      progress,
      time_remaining_seconds: timeRemaining,
      expires_at: report.expires_at,
    }, 200);
  } catch (err) {
    console.error('handleReportStatus error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

// What a reader is told when report generation fails for a reason they cannot act on.
// Deliberately says nothing about WHY: the reasons are gate text, model corrections and
// database errors. It states what is true and what they can do, and nothing else. It
// promises no email, because nothing here sends one.
const REPORT_GENERATION_FAILED_MESSAGE =
  'We could not finish building your report. Your payment is safe and your answers ' +
  'are saved. Please try again, and if it happens a second time use the feedback ' +
  'button on the site so we can finish it for you.';

/**
 * POST /api/v1/calculator/report/init
 * Initialize report generation with Claude API
 */
async function handleReportInit(request, env, ctx) {
  console.log('=== REPORT GENERATION REQUESTED ===');

  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_id, session_token } = body;
    console.log('Session identifier:', session_id || session_token?.substring(0, 20) + '...');

    // Support both assessment sessions (new) and old session tokens
    let sessionQuery = '';
    if (session_id) {
      sessionQuery = `cw_assessment_sessions?id=eq.${session_id}`;
    } else if (session_token) {
      sessionQuery = `calculator_sessions_v2?session_token=eq.${session_token}`;
    } else {
      return createErrorResponse('MISSING_FIELDS', 'session_id or session_token required', 400);
    }

    // Fetch session data
    const sessionResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/${sessionQuery}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!sessionResponse.ok) {
      console.error('[handleReportInit] Session fetch failed:', sessionResponse.status);
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const sessions = await sessionResponse.json();
    if (!sessions || sessions.length === 0) {
      return createErrorResponse('SESSION_NOT_FOUND', 'Session not found', 404);
    }

    const session = sessions[0];
    console.log('[handleReportInit] Processing report for session:', session.id || session_id);

    // A report is something someone paid for. Before 2026-10-03 this endpoint built
    // one for any session id it was handed, paid or not.
    if (!['completed', 'success'].includes(String(session.payment_status || '').toLowerCase())) {
      return createErrorResponse('PAYMENT_REQUIRED', 'This plan has not been paid for yet.', 402);
    }
    console.log('[handleReportInit] Session form_data keys:', session.form_data ? Object.keys(session.form_data) : 'NULL');
    console.log('[handleReportInit] Session form_data sample:', JSON.stringify({
      weight: session.form_data?.weight,
      age: session.form_data?.age,
      sex: session.form_data?.sex,
      heightFeet: session.form_data?.heightFeet,
      goal: session.form_data?.goal,
      diet: session.form_data?.diet,
    }));

    // Check if report already exists
    const existingReportResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${session.id}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    let accessToken;
    if (existingReportResponse.ok) {
      const existingReports = await existingReportResponse.json();
      if (existingReports && existingReports.length > 0) {
        // Return existing report access token
        accessToken = existingReports[0].access_token;
        return createSuccessResponse({
          access_token: accessToken,
          report_id: existingReports[0].id,
          status: 'already_generated',
        }, 200);
      }
    }

    // Queue report for generation
    accessToken = generateAccessToken();
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);

    // Call COMPREHENSIVE generator for full 60-80 page report (13 sections)
    console.log('=== FORM DATA FOR PERSONALIZATION ===');
    console.log('Session ID:', session.id);
    // (removed: health/PII logging, security red team 2026-10-03)
    // (removed: health/PII logging, security red team 2026-10-03)
    console.log('Selected Protocol:', session.selectedProtocol);
    // (removed: health/PII logging, security red team 2026-10-03)
    // (removed: health/PII logging, security red team 2026-10-03)
    console.log('Health Conditions:', session.healthConditions);
    console.log('=====================================');

    // FIX: The form field names are SCRAMBLED - remap them correctly
    const correctedData = buildReportData(session);

    // VALIDATION LOG: Verify diet selection source
    console.log('=== DIET SELECTION DEBUG ===');
    console.log('session.diet_type (COLUMN):', session.diet_type);
    console.log('session.form_data?.diet (JSONB):', session.form_data?.diet);
    console.log('FINAL selectedProtocol:', correctedData.selectedProtocol);
    console.log('============================');

    // Same gate as the payment boundary, re-checked here: a session created
    // before this rule shipped, or reached by a crafted POST, must not generate
    // a report off a suppressed target or for a minor.
    const reportEligibility = checkTargetEligibility(session.form_data);
    if (reportEligibility) {
      console.warn('[handleReportInit] refusing to generate:', reportEligibility.code);
      return createErrorResponse(
        reportEligibility.code,
        reportEligibility.message,
        422,
        reportEligibility.validation
      );
    }

    // Readers we turn away (Brew, 2026-12-28), and readers who were never asked. The form
    // asks first; this is the check that counts. PescoDial has its own form and rules.
    const checklistData = { ...(session.form_data || {}), diet_type: session.diet_type };
    const stop = checklistStop(checklistData);
    if (stop.groups.length) {
      console.warn('[handleReportInit] turned away by the health checklist');
      return createErrorResponse('HEALTH_CHECKLIST_STOP', checklistStopCopy(stop).heading, 422, stop);
    }
    if (!checklistAnswered(checklistData)) {
      return createErrorResponse('HEALTH_CHECKLIST_REQUIRED', CHECKLIST_COPY.required, 422);
    }

    // CRITICAL: Calculate macros from form data
    const macros = calculateMacros(session.form_data);
    correctedData.macros = macros;

    console.log('=== CORRECTED DATA MAPPING ===');
    // (removed: health/PII logging, security red team 2026-10-03)
    // (removed: health/PII logging, security red team 2026-10-03)
    // (removed: health/PII logging, security red team 2026-10-03)
    console.log('Calculated macros:', macros);
    console.log('=================================');

    let reportsObject;
    try {
      reportsObject = await generateAllReports(correctedData, env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY);
    } catch (err) {
      if (err instanceof ReportValidationError) {
        // A structured refusal, not a crash. The reader is asked which goal should set
        // their calorie target; nothing is generated and nothing is charged again.
        console.warn('[handleReportInit] refusing to generate:', err.code, err.message);
        return createErrorResponse(err.code, err.message, 422, err.validation);
      }
      throw err;
    }

    // Building takes minutes. If the order was refunded meanwhile (a second tab), it no
    // longer buys a report.
    const stillPaid = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${session.id}&select=payment_status`,
      { headers: { 'apikey': env.SUPABASE_SERVICE_ROLE_KEY, 'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
    ).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (stillPaid?.[0]?.payment_status === 'refunded') {
      return createErrorResponse('ORDER_REFUNDED', 'This order has been refunded.', 403);
    }

    // CRITICAL: Combine all 13 sections into single markdown string. A PescoDial
    // report's sections are HTML pages and are joined as they are.
    const pdReport = isPescoMedReport(correctedData);
    let reportMarkdown = '';
    for (let i = 1; i <= 13; i++) {
      if (reportsObject[i]) {
        if (i > 1) {
          reportMarkdown += pdReport ? '\n' : '\n\n---\n\n';
        }
        reportMarkdown += reportsObject[i];
      }
    }

    console.log('[handleReportInit] Combined markdown size:', reportMarkdown.length, 'chars');

    // Convert markdown to styled HTML with CSS
    const reportHTML = wrapInPrintHTML(reportMarkdown, correctedData);
    console.log('[handleReportInit] Final HTML size:', reportHTML.length, 'chars');

    // Build report metadata - handle both old and new session structures
    const reportMeta = {
      status: 'completed',
      stage: 5,
      generated_at: new Date().toISOString(),
    };

    // Add tier_id if it exists (old table structure)
    if (session.tier_id) {
      reportMeta.tier_id = session.tier_id;
    }

    // Save report to database - use direct INSERT for all sessions
    const saveResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=representation',
        },
        body: JSON.stringify({
          session_id: session.id,
          email: session.email || 'unknown@example.com',
          access_token: accessToken,
          report_html: reportHTML,
          report_json: reportMeta,
          is_generated: true,
          is_expired: false,
          expires_at: expiresAt.toISOString(),
        }),
      }
    );

    // The report is returned from memory either way, but a PAID report that fails
    // to persist means the customer loses access after this response. Retry once,
    // then alert loudly (log + ops email) so it never fails silently.
    let reportPersisted = saveResponse.ok;
    let saveErrorText = '';
    if (!saveResponse.ok) {
      saveErrorText = (await saveResponse.text()).substring(0, 300);
      const retryResponse = await fetch(
        `${env.SUPABASE_URL}/rest/v1/calculator_reports`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Prefer': 'return=representation',
          },
          body: JSON.stringify({
            session_id: session.id,
            email: session.email || 'unknown@example.com',
            access_token: accessToken,
            report_html: reportHTML,
            report_json: reportMeta,
            is_generated: true,
            is_expired: false,
            expires_at: expiresAt.toISOString(),
          }),
        }
      );
      reportPersisted = retryResponse.ok;
    }

    if (reportPersisted) {
      console.log('[handleReportInit] Report persisted for session', session.id);
    } else {
      console.error(`[ALERT][handleReportInit] PAID REPORT FAILED TO PERSIST after retry — session ${session.id}, email ${session.email}, error: ${saveErrorText}`);
      if (env.RESEND_API_KEY) {
        fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
            to: [ownerAlertAddress(env)],
            subject: `🚨 Paid report failed to persist — session ${session.id}`,
            html: `<p>A paid calculator report was generated but could NOT be saved to calculator_reports (retried once).</p><p>Session: ${session.id}<br>Email: ${session.email}<br>Error: ${saveErrorText}</p><p>The customer received the report in-browser/email but their access link will not work. Re-run report init for this session or insert the row manually.</p>`,
          }),
        }).catch(() => {});
      }
    }

    // Email the buyer their copy now. Until 2026-10-20 the only send was the "Email me"
    // button on the results page, so a buyer who never tapped it (one paid $29 on
    // 2026-10-17) had no copy in their inbox. Same body the button sends. This runs
    // once per report: a retry hits the already_generated return above.
    const ownerEmail = String(session.email || '').trim().toLowerCase();
    if (ownerEmail.includes('@') && env.RESEND_API_KEY) {
      const send = sendReportEmail(env, ownerEmail, reportHTML)
        .then(async (r) => {
          if (r.ok) console.log('[handleReportInit] report emailed for session', session.id);
          else console.error('[handleReportInit] report email failed:', r.status, (await r.text()).substring(0, 300));
        })
        .catch((e) => console.error('[handleReportInit] report email error:', e && e.message));
      if (ctx && ctx.waitUntil) ctx.waitUntil(send);
      else await send;
    }

    // Append AI/medical disclaimer to report
    const reportDisclaimer = '<div style="margin-top:40px;padding:20px;border-top:1px solid #e0d5c8;font-size:15px;color:#5c4433;line-height:1.6;font-family:Inter,sans-serif;">' +
      '<p style="margin:0 0 8px 0;"><strong style="color:#8b4513;">About this report:</strong> This report was generated by AI (Claude by Anthropic) based on the information you provided, within human-defined editorial guidelines. It is not written by a doctor, dietitian, or licensed healthcare professional.</p>' +
      '<p style="margin:0;">This content is for educational and entertainment purposes only and does not constitute medical advice, diagnosis, or treatment. Consult a qualified healthcare provider before making dietary changes. Individual results may vary. &copy; 2026 Carnivore Weekly.</p>' +
      '</div>';
    // The PD report carries its own last-page statement (no AI, PescoDial branding).
    const finalReportHTML = pdReport ? reportHTML : reportHTML.replace(/<\/body>/i, reportDisclaimer + '</body>');

    // Log the report size for debugging
    console.log('[handleReportInit] FINAL REPORT SIZE:', finalReportHTML.length, 'characters');
    console.log('[handleReportInit] Report ends with:', finalReportHTML.slice(-200));

    return createSuccessResponse({
      access_token: accessToken,
      status: 'generated',
      report_html: finalReportHTML,
      message: 'Report generated successfully. Download your protocol below.',
    }, 200);
  } catch (err) {
    // The detail stays server side, where it is useful. It does not go to the reader.
    //
    // This returned `String(err)`, and the browser prints that message verbatim in the
    // failure banner. A content-gate failure quotes the rejected report copy, names the
    // gate, and explains what the model should have written instead; a persistence
    // failure carries PostgREST internals. A paying customer read the first of those on
    // 2026-09-09. None of it is theirs to see, and none of it helps them.
    console.error('[handleReportInit] generation failed:', err && err.stack ? err.stack : String(err));
    return createErrorResponse('INTERNAL_ERROR', REPORT_GENERATION_FAILED_MESSAGE, 500);
  }
}

/**
 * POST /api/v1/calculator/email-report
 * Email a completed, PAID report to the address that bought it.
 *
 * AUTHORIZATION (added 2026-09-13 after an audit found this endpoint would mail a
 * report anywhere). The old code took `session_id` and `email` from the request body
 * and mailed report_html to whatever address was supplied, with no check that the
 * address owned the session and no check that anyone had paid. A CW report carries
 * the reader's weight, goals, medications and kidney status, so anyone holding a
 * session UUID could have a stranger's health data delivered to themselves.
 *
 * Three things must now be true, and each one fails closed:
 *   1. A report row exists for this assessment.
 *   2. Its assessment session says payment_status = 'completed'.
 *   3. The supplied address matches the address stored on the report row.
 *
 * Delivery then goes to the STORED address, never to the supplied one. The match in
 * (3) is a second, independent control: even if it were ever loosened, the report
 * still cannot be routed anywhere the buyer did not name at checkout.
 *
 * Verified against production before the change: all 10 report rows have
 * calculator_reports.email equal to cw_assessment_sessions.email, all are
 * payment_status='completed', and no script, admin tool or ops workflow calls this
 * endpoint with an override address. The browser sends the session's own email, so
 * no legitimate caller is affected.
 */
const PAID_STATUS = 'completed';

/**
 * Mail a report to its owner. Shared by the "Email me" button (handleEmailReport,
 * after its authorization gate) and the automatic send in handleReportInit, so the
 * two can never differ in sender, subject or body.
 */
async function sendReportEmail(env, ownerEmail, reportHtml) {
  // Branded by what the report IS: the PD document carries data-pd-section markers
  // (api/pd-report.js), so the email can never disagree with the plan it delivers.
  const reportBrand = /data-pd-section="/.test(reportHtml) ? REPORT_BRANDS.pd : REPORT_BRANDS.cw;
  return fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: reportBrand.from,
      to: [ownerEmail],
      ...(reportBrand === REPORT_BRANDS.pd ? { reply_to: reportBrand.replyTo } : {}),
      subject: reportBrand.reportSubject,
      html: reportHtml,
    }),
  });
}

async function handleEmailReport(request, env) {
  try {
    if (!validateContentType(request)) {
      return createErrorResponse('INVALID_CONTENT_TYPE', 'Expected application/json', 400);
    }

    const body = await parseJsonBody(request);
    const { session_id, email } = body;

    // email may be omitted: the copy always goes to the stored owner address, so
    // the page never has to hold or echo it (security red team 2026-10-03).
    if (!session_id) {
      return createErrorResponse('MISSING_PARAMS', 'session_id is required', 400);
    }

    // Fetch report from calculator_reports table (reports are stored there, not on session)
    const reportResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${session_id}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!reportResponse.ok) {
      console.error('[Email Report] Failed to fetch report:', reportResponse.status);
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found', 404);
    }

    const reports = await reportResponse.json();
    if (!reports || reports.length === 0) {
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found. Please generate your report first.', 404);
    }

    const report = reports[0];

    // ---- AUTHORIZATION GATE -------------------------------------------------
    // The canonical recipient. A report row cannot exist without it (the column is
    // NOT NULL), so a blank one means the row is malformed and we refuse rather
    // than guess. Everything below compares against this, never against the body.
    const ownerEmail = String(report.email || '').trim().toLowerCase();
    const requested = email ? String(email).trim().toLowerCase() : String(report.email || '').trim().toLowerCase();
    if (!ownerEmail) {
      console.error(`[Email Report] DENIED session=${session_id}: report row has no owner email`);
      return createErrorResponse('NOT_AUTHORIZED', 'Report not available for this request', 403);
    }

    // The disclosure path that prompted this gate: a valid session id with somebody
    // else's address in the body. Deliberately the same generic 403 as every other
    // denial, so the response cannot be used to test whether a session id is real.
    if (requested !== ownerEmail) {
      console.warn(`[Email Report] DENIED session=${session_id}: requested address does not own this report`);
      return createErrorResponse('NOT_AUTHORIZED', 'Report not available for this request', 403);
    }

    // Entitlement. The report row is written by report/init; payment lives on the
    // assessment session, so it has to be read there. An unreadable answer is not
    // permission: a lookup that fails is treated as unpaid.
    const paidResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${encodeURIComponent(session_id)}&select=payment_status`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );
    if (!paidResponse.ok) {
      console.error(`[Email Report] DENIED session=${session_id}: entitlement lookup failed ${paidResponse.status}`);
      return createErrorResponse('NOT_AUTHORIZED', 'Report not available for this request', 403);
    }
    const paidRows = await paidResponse.json().catch(() => []);
    if (!Array.isArray(paidRows) || paidRows.length === 0
        || paidRows[0].payment_status !== PAID_STATUS) {
      console.warn(`[Email Report] DENIED session=${session_id}: payment_status=`
        + `${paidRows?.[0]?.payment_status || 'no-session-row'}`);
      return createErrorResponse('NOT_AUTHORIZED', 'Report not available for this request', 403);
    }
    // ---- END AUTHORIZATION GATE ---------------------------------------------

    // Check if report HTML exists
    if (!report.report_html || report.report_html.length < 100) {
      return createErrorResponse('REPORT_NOT_READY', 'Report has not been generated yet', 400);
    }

    // Send email using Resend
    const resendApiKey = env.RESEND_API_KEY;
    if (!resendApiKey) {
      console.error('[Email Report] RESEND_API_KEY not configured');
      return createErrorResponse('EMAIL_NOT_CONFIGURED', 'Email service not available', 500);
    }

    // The stored owner, never the request body. See the authorization note above.
    const emailResponse = await sendReportEmail(env, ownerEmail, report.report_html);

    if (!emailResponse.ok) {
      const errorText = await emailResponse.text();
      console.error('[Email Report] Resend error:', errorText);
      return createErrorResponse('EMAIL_SEND_FAILED', 'Failed to send email', 500);
    }

    const emailResult = await emailResponse.json();
    console.log('[Email Report] Email sent successfully, ID:', emailResult.id);
    await noteReportButton(env, session_id, report, 'email_pressed_at');

    return createSuccessResponse({ message: 'Email sent successfully', email_id: emailResult.id });
  } catch (error) {
    console.error('[Email Report] Error:', error);
    return createErrorResponse('EMAIL_ERROR', error.message, 500);
  }
}

/**
 * Internal reporting only: the first time a buyer pressed "Email me" or "Save as PDF",
 * kept as a timestamp on their own report row. Nothing goes to GA4. A missing value
 * means "not recorded", never "no". A failure here must never reach the buyer.
 */
async function noteReportButton(env, sessionId, report, key) {
  if (report.report_json?.[key]) return;
  try {
    await fetch(`${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({ report_json: { ...(report.report_json || {}), [key]: new Date().toISOString() } }),
    });
  } catch (e) {
    console.error('[noteReportButton] update failed:', key, e && e.message);
  }
}

/**
 * POST /api/v1/calculator/report-pdf-click  { session_id }
 * Answers 200 whether or not the report exists, so it says nothing about a session id.
 */
async function handleReportPdfClick(request, env) {
  try {
    const { session_id } = await parseJsonBody(request);
    if (/^[0-9a-f-]{36}$/i.test(String(session_id || ''))) {
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/calculator_reports?session_id=eq.${session_id}&select=report_json`, {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      });
      const [report] = res.ok ? await res.json() : [];
      if (report) await noteReportButton(env, session_id, report, 'pdf_pressed_at');
    }
  } catch (e) {
    console.error('[report-pdf-click]', e && e.message);
  }
  return createSuccessResponse({ ok: true });
}

/**
 * Calculate macros from form data (mirrors frontend calculation)
 */
/**
 * Goal semantics live in api/goal-semantics.js so the questionnaire and this worker
 * apply the SAME rule. The customer is asked to resolve a contradiction before
 * payment; handleCreateCheckout blocks an unresolved one before a charge exists; and
 * generateAllReports blocks it again as a final backstop. One definition, three gates.
 */

/**
 * Assemble the object every report section is rendered from.
 *
 * Extracted out of handleReportInit() on 2026-09-07 so that the adversarial
 * regression fixture (tests/report-safety.test.mjs) renders from the SAME mapping
 * production uses, instead of a hand-copied replica that silently drifts.
 * If you change the shape of the report data, change it here.
 */
function buildReportData(session) {
  const form = session.form_data || {};
  return {
    ...session,
    ...form,
    // Map frontend field names correctly:
    firstName: form.firstName || session.first_name,
    lastName: form.lastName || session.last_name,
    goals: form.goals || '',                   // User's health goals
    currentSymptoms: form.otherSymptoms || '', // Current symptoms
    dietHistory: form.previousDiets || '',     // Past diet experience
    allergies: form.allergies || '',           // Food allergies
    avoidFoods: form.avoidFoods || '',         // Foods to avoid
    medications: form.medications || '',       // Current medications
    whatWorked: form.whatWorked || '',         // What worked before
    // NOTE: `lifestyle` is overwritten with biggestChallenge below for historical
    // reasons, which is why the real activity level is preserved separately here.
    // buildProfile() reads activityLevel first; without this the AI prompt reported
    // the user's biggest challenge as their activity level.
    activityLevel: form.lifestyle || form.activityLevel || '',
    lifestyle: form.biggestChallenge || '',    // Lifestyle details
    challenges: form.additionalNotes || '',    // Challenges
    healthConditions: form.conditions || [],
    // diet_type is stored as a SEPARATE COLUMN from Step 2, NOT in form_data.diet.
    // selectedProtocol is the content FAMILY every section branches on (always
    // capitalised); dietLabel is what the reader sees; dietProfile carries both.
    ...(() => {
      const dietProfile = resolveDietProfile(pickReportDiet(session.diet_type, form.diet));
      return { dietProfile, dietLabel: dietProfile.label, selectedProtocol: dietProfile.family };
    })()
  };
}

/**
 * Which diet the report is for, from the two places it is stored: the session's
 * diet_type column (Step 2) and the form's own diet field. diet_type wins, as before,
 * EXCEPT that a PescoDial style (pesco-*) in either one wins over a non-PescoDial
 * diet in the other (red team 2026-10-03): a mismatch must never send a PescoDial
 * buyer to the CW report. Two different PescoDial styles: diet_type still wins.
 */
function pickReportDiet(sessionDiet, formDiet) {
  const isPd = d => String(d || '').toLowerCase().trim().indexOf('pesco-') === 0
    || /^pesco /.test(String(d || '').toLowerCase().trim());
  if (isPd(sessionDiet)) return sessionDiet;
  if (isPd(formDiet)) return formDiet;
  return sessionDiet || formDiet;
}

/**
 * Eligibility gate for anything that depends on a calorie target (2026-09-10).
 *
 * Two refusals, both upstream of money:
 *  - the calculator is an adult product, so under 18 gets no target and no
 *    paid pathway (no pediatric substitute, this is a refusal);
 *  - when maintenance is at or below the self-service floor, calculateMacros
 *    suppresses the target, and a suppressed value must not go on to size a
 *    meal plan or a report. Suppress, never substitute.
 *
 * Returns null when sellable, otherwise {code, message, validation}.
 */
function checkTargetEligibility(formData) {
  // Fails CLOSED: calculateMacros defaults a missing age to 30, so a crafted or
  // legacy POST with age absent, null, 0 or "" would otherwise be priced as an
  // adult. Anything that is not a real age of at least 18 is refused.
  const age = Number((formData || {}).age);
  if (!Number.isFinite(age) || age < 18) {
    return {
      code: 'UNDER_18_NOT_SUPPORTED',
      message: 'This calculator is designed for adults 18 and over.',
      validation: { field: 'age', minimumAge: 18, charged: false },
    };
  }

  const macros = calculateMacros(formData || {});
  if (macros && macros.targetSuppressed) {
    return {
      code: 'CALORIE_TARGET_SUPPRESSED',
      message: 'We cannot generate a self-guided calorie target from these inputs. '
        + 'Estimated maintenance is at or below the lower limit we use for self-guided plans, '
        + 'so this needs a clinician or registered dietitian rather than an automated calculator.',
      validation: {
        field: 'calories',
        reason: macros.suppressionReason,
        selfServiceFloor: macros.selfServiceFloor,
        estimatedMaintenance: macros.tdee,
        charged: false,
      },
    };
  }

  return null;
}

// ===== DIET PROFILES (ISSUE-086, PescoDial 2026-10-03) =====
// One place that turns a stored diet value into everything the report needs:
// the reader-facing label, which food-database tags count, and which content
// family (the existing Carnivore / Pescatarian / Keto / Lion branches) to use.
// Before this, report sections keyed on "Pescatarian" while the stored value
// was "pescatarian", so a pescatarian buyer got carnivore copy, and `lowcarb`
// matched no food at all and crashed the meal plan.
const DIET_PROFILES = {
  carnivore: { key: 'carnivore', label: 'Carnivore', family: 'Carnivore', site: 'cw', ketoExtras: false },
  'strict carnivore': { key: 'carnivore', label: 'Carnivore', family: 'Carnivore', site: 'cw', ketoExtras: false },
  lion: { key: 'lion', label: 'Lion', family: 'Lion', site: 'cw', ketoExtras: false },
  pescatarian: { key: 'pescatarian', label: 'Pescatarian', family: 'Pescatarian', site: 'cw', ketoExtras: false },
  keto: { key: 'keto', label: 'Keto', family: 'Keto', site: 'cw', ketoExtras: true },
  lowcarb: { key: 'lowcarb', label: 'Low Carb', family: 'Keto', site: 'cw', ketoExtras: true },
  'pesco-carnivore': { key: 'pesco-carnivore', label: 'Pescatarian Carnivore', family: 'Pescatarian', site: 'pd', ketoExtras: false },
  'pesco-keto': { key: 'pesco-keto', label: 'Pescatarian Keto', family: 'Pescatarian', site: 'pd', ketoExtras: true },
  'pesco-lowcarb': { key: 'pesco-lowcarb', label: 'Pescatarian Low Carb', family: 'Pescatarian', site: 'pd', ketoExtras: true },
  'pesco-mediterranean': { key: 'pesco-mediterranean', label: 'Pescatarian Mediterranean', family: 'Mediterranean', site: 'pd', ketoExtras: false },
};

function resolveDietProfile(raw) {
  const k = String(raw || 'carnivore').toLowerCase().trim().replace(/[\s_]+/g, ' ');
  const alias = { 'low carb': 'lowcarb', 'low-carb': 'lowcarb', 'pesco mediterranean': 'pesco-mediterranean',
    'pesco keto': 'pesco-keto', 'pesco lowcarb': 'pesco-lowcarb', 'pesco low carb': 'pesco-lowcarb',
    'pesco carnivore': 'pesco-carnivore' };
  // Unknown values keep the historical carnivore fallback; every known value,
  // whatever its capitalisation, now resolves to its own profile.
  return DIET_PROFILES[alias[k] || k] || DIET_PROFILES.carnivore;
}

function calculateMacros(formData) {
  // Handle undefined formData
  if (!formData) {
    console.warn('[calculateMacros] formData is null/undefined, using defaults');
    formData = {};
  }

  const weight = formData.weight || 200;
  const heightFeet = formData.heightFeet || 6;
  const heightInches = formData.heightInches || 0;
  const heightCm = formData.heightCm;
  const age = formData.age || 30;
  const sex = (formData.sex || 'male').toLowerCase();
  // Normalize goal - frontend sends 'lose'/'gain'/'maintain' (ISSUE: 'loss' check never matched)
  const goal = String(formData.goal || 'maintain').toLowerCase().trim();
  const isLose = goal === 'lose' || goal === 'loss';
  const isGain = goal === 'gain';
  // Normalize diet - check both 'diet' and 'selectedProtocol' fields, case-insensitive
  const rawDiet = formData.diet || formData.selectedProtocol || 'carnivore';
  const dietIn = rawDiet.toLowerCase().trim();
  // PescoDial styles (Brew, 2026-10-03). Keto, low carb and carnivore reuse the
  // existing branches unchanged; only pesco-mediterranean has its own split.
  const pescoAlias = { 'pesco-keto': 'keto', 'pesco-lowcarb': 'lowcarb', 'pesco-carnivore': 'pescatarian' };
  const isPesco = dietIn.indexOf('pesco-') === 0;
  const diet = pescoAlias[dietIn] || dietIn;
  // lifestyle is what the frontend free-results calc keys off; exercise is a fallback
  const activityKey = String(formData.lifestyle || formData.exercise || 'moderate').toLowerCase().trim();

  console.log('[calculateMacros] Input diet:', rawDiet, '-> normalized:', diet);

  // BMR using Mifflin-St Jeor
  let bmr;
  const weightKg = weight * 0.453592;
  // Use heightCm if provided, otherwise calculate from feet/inches
  const heightCmVal = heightCm || ((heightFeet || 6) * 12 + (heightInches || 0)) * 2.54;

  if (sex === 'male') {
    bmr = 10 * weightKg + 6.25 * heightCmVal - 5 * age + 5;
  } else {
    bmr = 10 * weightKg + 6.25 * heightCmVal - 5 * age - 161;
  }

  // Activity multiplier - covers both lifestyle values (sedentary/light/moderate/very/extreme)
  // and exercise values (none/1-2/3-4/5+). Unknown values fall back to the LOWEST
  // multiplier, never moderate: overestimating burn for a weight-loss customer is the
  // failure mode that produced ISSUE reports (exercise:"none" used to resolve to 1.55).
  const activityMap = {
    none: 1.2,
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    very: 1.725,
    active: 1.725,
    extreme: 1.9,
    veryactive: 1.9,
  };
  const multiplier = activityMap[activityKey] || 1.2;
  const tdee = bmr * multiplier;

  // Percent-based goal adjustment, mirroring the frontend free-results calc:
  // use the user's chosen deficit %, else 20% for loss / 10% for gain.
  const deficitPct = parseFloat(formData.deficit) || (isLose ? 20 : isGain ? 10 : 0);
  let calories = tdee;
  if (isLose) calories = tdee * (1 - deficitPct / 100);
  if (isGain) calories = tdee * (1 + deficitPct / 100);

  // ── Self-service fat-loss calorie guardrail (Brew, 2026-09-10) ──────────────
  // A PRODUCT bound on what this unattended calculator will print, not a
  // universal medical safe minimum. Below it we stop guessing and route the
  // reader to a clinician.
  //
  // Kept inline and identical on both sides on purpose: tests/macro_parity
  // extracts this function standalone via new Function(), so it cannot import
  // a shared module. Change one side, change the other, regenerate golden.json.
  const selfServiceFloor = sex === 'female' ? 1200 : 1500;
  let floorApplied = false;
  let targetSuppressed = false;
  let suppressionReason = 'maintenance_at_or_below_self_service_floor';
  let requestedDeficitPct = isLose ? deficitPct : 0;
  let effectiveDeficitPct = requestedDeficitPct;

  if (isLose) {
    if (tdee <= selfServiceFloor) {
      // Case B: maintenance is already at or under the floor, so there is no
      // honest self-guided deficit to offer. Suppress rather than substitute —
      // returning the floor here would be a deficit that is really a surplus.
      targetSuppressed = true;
      effectiveDeficitPct = 0;
    } else if (calories < selfServiceFloor) {
      // Case A: cap, and stop claiming the deficit they picked was achieved.
      calories = selfServiceFloor;
      floorApplied = true;
      effectiveDeficitPct = Math.round(((tdee - selfServiceFloor) / tdee) * 100);
    }
  }

  // PescoDial: an underweight reader (BMI under 18.5) who picks "lose" gets no
  // deficit target (Brew, 2026-10-03). Suppress, never substitute.
  if (isLose && isPesco && !targetSuppressed) {
    const hM = heightCmVal / 100;
    if (weightKg / (hM * hM) < 18.5) {
      targetSuppressed = true;
      suppressionReason = 'underweight_weight_loss';
      effectiveDeficitPct = 0;
    }
  }

  let protein, fat, carbs;

  // All low-carb/animal-based diets use similar macro calculation
  // High protein (2g/kg), fat fills remaining calories, minimal carbs
  const isLowCarbDiet = ['carnivore', 'lion', 'pescatarian', 'keto', 'strict carnivore', 'lowcarb', 'low-carb', 'low carb'].includes(diet);

  if (diet === 'pesco-mediterranean') {
    // Pesco-Mediterranean (PescoDial, Brew 2026-10-03, Option A of
    // PescoDial-Macro-Profile-Proposal-2026-10): protein 1.2 g/kg of the same
    // goal-weight basis as the low-carb branch, capped at 35% of calories;
    // fat 35% of calories; carbs fill the rest.
    const heightM = heightCmVal / 100;
    const bmi = weightKg / (heightM * heightM);
    const goalLb = Number(formData.goalWeight) || 0;
    const goalKg = goalLb > 0 ? goalLb * 0.453592 : 0;
    let proteinBasisKg;
    if (goalKg > 0) {
      const goalBmi = goalKg / (heightM * heightM);
      const floorKg = 18.5 * heightM * heightM;
      proteinBasisKg = goalBmi >= 30 ? 25 * heightM * heightM : Math.max(goalKg, floorKg);
    } else {
      proteinBasisKg = bmi >= 30 ? 25 * heightM * heightM : weightKg;
    }
    protein = Math.min(Math.round(proteinBasisKg * 1.2), Math.floor((calories * 0.35) / 4));
    fat = Math.round((calories * 0.35) / 9);
    carbs = Math.round((calories - protein * 4 - fat * 9) / 4);
  } else if (isLowCarbDiet) {
    // 2g/kg, but for BMI >= 30 base it on reference weight at BMI 25 instead of
    // total weight - 2g/kg of total weight told a 312 lb customer to eat 283g/day.
    const heightM = heightCmVal / 100;
    const bmi = weightKg / (heightM * heightM);
    // Goal weight, when the reader gives one, is the protein basis. That is the
    // house standard (0.8-1.0 g per lb of GOAL weight) and it replaces the
    // BMI>=30 proxy below, which only ever existed as a stand-in for the goal
    // weight we never asked for. Two guards on it: floored at BMI 18.5 so an
    // unrealistically low goal cannot cut the protein target (under-eating
    // protein while losing weight is the failure mode we write against), and
    // the same BMI>=30 proxy still caps a goal set that high. No goal weight
    // means the old path, unchanged, so existing sessions price identically.
    const goalLb = Number(formData.goalWeight) || 0;
    const goalKg = goalLb > 0 ? goalLb * 0.453592 : 0;
    let proteinBasisKg;
    if (goalKg > 0) {
      const goalBmi = goalKg / (heightM * heightM);
      const floorKg = 18.5 * heightM * heightM;
      proteinBasisKg = goalBmi >= 30 ? 25 * heightM * heightM : Math.max(goalKg, floorKg);
    } else {
      proteinBasisKg = bmi >= 30 ? 25 * heightM * heightM : weightKg;
    }
    protein = Math.round(proteinBasisKg * 2);
    const proteinCals = protein * 4;

    // Keto and Low-Carb allow a small carb budget (20g), rest from fat.
    // Carnivore/Lion/Pescatarian are the zero-carb diets (Brew, 2026-08-30:
    // "it is only low if they choose Low Carb or Keto"). lowcarb previously
    // fell into the zero branch, contradicting its own "moderate carbs" label.
    if (diet === 'keto' || diet === 'lowcarb' || diet === 'low-carb' || diet === 'low carb') {
      // Pescatarian Low Carb is up to 100 g/day; Pescatarian Keto stays 20 g
      // (Brew, 2026-10-03). CW's own lowcarb is unchanged at 20 g. The 100 g is
      // a ceiling: carbs step down (never below 20 g) when they would push fat
      // under 20% of calories, the AMDR lower bound. Only very high protein on a
      // very low calorie target reaches this.
      carbs = dietIn === 'pesco-lowcarb'
        ? Math.min(100, Math.max(20, Math.floor((calories - proteinCals - 0.2 * calories) / 4)))
        : 20;
      const carbCals = carbs * 4;
      const fatCals = calories - proteinCals - carbCals;
      fat = Math.round(fatCals / 9);
    } else {
      // Carnivore, Lion, Pescatarian - zero/minimal carbs
      carbs = 0;
      const fatCals = calories - proteinCals;
      fat = Math.round(fatCals / 9);
    }
  } else {
    // Standard macro split for other diets (not currently used but keeping for safety)
    protein = Math.round(weightKg * 1.6);
    const proteinCals = protein * 4;
    const fatCals = calories * 0.3;
    fat = Math.round(fatCals / 9);
    carbs = Math.round((calories - proteinCals - fatCals) / 4);
  }

  // Validate: ensure protein + fat + carbs calories roughly equal total
  const calculatedCals = (protein * 4) + (fat * 9) + (carbs * 4);
  console.log('[calculateMacros] Calorie check: target=' + Math.round(calories) + ', calculated=' + calculatedCals + ', diff=' + (Math.round(calories) - calculatedCals));

  // A suppressed target must not leak a number that downstream code could treat
  // as a calorie goal, so the macro fields go null rather than zero.
  const result = targetSuppressed ? {
    calories: null,
    protein_grams: null,
    fat_grams: null,
    carbs_grams: null,
    tdee: Math.round(tdee),
    targetSuppressed: true,
    suppressionReason,
    selfServiceFloor,
    floorApplied: false,
    requestedDeficitPct,
    effectiveDeficitPct: 0,
  } : {
    calories: Math.round(calories),
    protein_grams: protein,
    fat_grams: fat,
    carbs_grams: carbs,
    tdee: Math.round(tdee),
    targetSuppressed: false,
    selfServiceFloor,
    floorApplied,
    requestedDeficitPct,
    effectiveDeficitPct,
  };

  console.log('[calculateMacros] Result:', {
    input: { weight, heightFeet, heightInches, age, sex, goal, diet, activityKey },
    output: result,
  });

  return result;
}

// generateSimpleFallbackReport() and its HTML wrappers (generateFallbackReport,
// wrapReportHTML) were DELETED on 2026-09-07.
//
// They were unreachable — nothing called generateSimpleFallbackReport, and
// handleReportInit 500s rather than falling back — but they were a complete second
// report generator that bypassed every guardrail in this file: no medical safety
// rule block, no medication field in the prompt, no api/medical-context.js, and a
// prompt that asked the model for "how to handle their specific conditions/symptoms"
// and "when to adjust macros". Their HTML also printed an ungated daily protein
// target. Wiring one back in during an incident would have silently reverted the
// report to pre-remediation behaviour.
//
// Do not reintroduce a fallback generator. If generateAllReports() fails, the request
// must fail — a paid medical-adjacent report that quietly degrades to an ungated one
// is worse than an error the customer can retry.

/**
 * COMPREHENSIVE REPORT GENERATOR - EXTRACTED CODE
 *
 * This file contains all code needed to generate the comprehensive 13-section
 * 60-80 page personalized diet reports.
 *
 * Originally extracted 2026-01-13 from api/generate-report.js, which was a second,
 * divergent copy of this generator. That file was DELETED on 2026-09-08 after it was
 * proven to have no runtime: no wrangler main, no package main, no import, no route,
 * no CI step. This file is now the only Carnivore Weekly report generator that exists.
 *
 * CONTENTS:
 * 1. foodDatabase constant (master ingredient database)
 * 2. shouldFilterOutFood() - allergies/restrictions filtering
 * 3. generateFullMealPlan() - 30-day meal generation
 * 4. generateGroceryListByWeek() - 4-week shopping lists
 * 5. generateAllReports() - main orchestrator
 * 6. callClaudeAPI() - Claude API wrapper
 * 7. buildExecutiveSummarySystemPrompt() - Report #1 system prompt
 * 8. buildExecutiveSummaryPrompt() - Report #1 user prompt
 * 9. buildObstacleProtocolSystemPrompt() - Report #6 system prompt
 * 10. buildObstacleProtocolPrompt() - Report #6 user prompt
 * 11. loadAndCustomizeTemplate() - template loader
 * 12. generateDynamicFoodGuide() - Report #2 food guide generator
 * 13. getTemplateContent() - all template constants
 * 14. replacePlaceholders() - template variable replacement
 * 15. Helper functions (buildProfile, evaluateCondition, etc.)
 */

// ============================================================================
// 1. MASTER INGREDIENT DATABASE
// ============================================================================

const foodDatabase = {
  proteins: [
    // Beef
    { name: 'Ground Beef (80/20)', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['tight', 'moderate', 'premium'], calories: 290, protein: 20, fat: 23, carbs: 0 },
    { name: 'Grass-fed Ground Beef', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 280, protein: 21, fat: 22, carbs: 0 },
    { name: 'Ribeye Steak', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['moderate', 'premium'], calories: 291, protein: 24, fat: 23, carbs: 0 },
    { name: 'NY Strip Steak', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['moderate', 'premium'], calories: 271, protein: 27, fat: 18, carbs: 0 },
    { name: 'Chuck Steak', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['tight', 'moderate'], calories: 300, protein: 22, fat: 24, carbs: 0 },
    { name: 'Beef Brisket', category: 'Beef', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['tight', 'moderate'], calories: 289, protein: 26, fat: 21, carbs: 0 },
    { name: 'Beef Liver', category: 'Beef Organs', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['tight', 'moderate'], calories: 165, protein: 26, fat: 6, carbs: 5 },
    { name: 'Beef Heart', category: 'Beef Organs', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Lion'], cost: ['tight'], calories: 96, protein: 17, fat: 3.5, carbs: 0.2 },

    // Lamb
    { name: 'Ground Lamb', category: 'Lamb', diet: ['Carnivore', 'Strict Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 282, protein: 23, fat: 22, carbs: 0 },
    { name: 'Lamb Chops', category: 'Lamb', diet: ['Carnivore', 'Strict Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 294, protein: 25, fat: 22, carbs: 0 },

    // Pork
    { name: 'Pork Chops', category: 'Pork', diet: ['Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 242, protein: 27, fat: 14, carbs: 0 },
    { name: 'Bacon', category: 'Pork', diet: ['Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 541, protein: 37, fat: 43, carbs: 1 },

    // Fish
    { name: 'Salmon Fillet (wild)', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 280, protein: 25, fat: 20, carbs: 0 },
    { name: 'Salmon Fillet (farmed)', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 208, protein: 20, fat: 13, carbs: 0 },
    { name: 'Canned Salmon (in oil)', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 220, protein: 20, fat: 15, carbs: 0 },
    { name: 'Mackerel', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 305, protein: 20, fat: 25, carbs: 0 },
    { name: 'Sardines (in oil)', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 208, protein: 25, fat: 11, carbs: 0 },
    { name: 'Herring', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 206, protein: 20, fat: 13, carbs: 0 },
    { name: 'Cod Fillet', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['moderate'], calories: 82, protein: 18, fat: 0.7, carbs: 0 },
    { name: 'Tuna Steak', category: 'Fish', diet: ['Pescatarian', 'Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 132, protein: 23, fat: 4.6, carbs: 0 },

    // Shellfish
    { name: 'Shrimp', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['moderate', 'premium'], calories: 99, protein: 24, fat: 0.3, carbs: 0 },
    { name: 'Oysters', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['moderate', 'premium'], calories: 68, protein: 7, fat: 2.5, carbs: 4 },
    { name: 'Crab', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['moderate', 'premium'], calories: 82, protein: 18, fat: 1.1, carbs: 0 },
    { name: 'Lobster', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['premium'], calories: 89, protein: 19, fat: 1.1, carbs: 1.3 },
    { name: 'Clams', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['moderate', 'premium'], calories: 86, protein: 15, fat: 1.2, carbs: 3 },
    { name: 'Mussels', category: 'Shellfish', diet: ['Pescatarian', 'Keto'], cost: ['tight', 'moderate'], calories: 86, protein: 12, fat: 2.2, carbs: 4 },

    // Poultry
    { name: 'Eggs', category: 'Eggs', diet: ['Carnivore', 'Keto', 'Pescatarian'], cost: ['tight', 'moderate'], calories: 155, protein: 13, fat: 11, carbs: 1.1 },
    { name: 'Chicken Thighs', category: 'Poultry', diet: ['Carnivore', 'Keto'], cost: ['tight', 'moderate'], calories: 209, protein: 22, fat: 13, carbs: 0 },
    { name: 'Duck', category: 'Poultry', diet: ['Carnivore', 'Keto'], cost: ['moderate', 'premium'], calories: 337, protein: 19, fat: 29, carbs: 0 },
  ],

  pantryItems: [
    { name: 'Salt (Redmond Real Salt)', category: 'Pantry', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Pescatarian', 'Lion'], cost: ['tight', 'moderate', 'premium'], calories: 0, protein: 0, fat: 0, carbs: 0 },
    { name: 'Quality Salt', category: 'Pantry', diet: ['Carnivore', 'Strict Carnivore', 'Keto', 'Pescatarian', 'Lion'], cost: ['tight', 'moderate'], calories: 0, protein: 0, fat: 0, carbs: 0 },
  ],

  fats: [
    { name: 'Butter', category: 'Dairy', diet: ['Carnivore', 'Keto', 'Pescatarian'], cost: ['tight', 'moderate', 'premium'], calories: 717, protein: 0.9, fat: 81, carbs: 0.1 },
    { name: 'Grass-fed Butter', category: 'Dairy', diet: ['Carnivore', 'Keto', 'Pescatarian'], cost: ['moderate', 'premium'], calories: 717, protein: 0.9, fat: 81, carbs: 0.1 },
    { name: 'Ghee', category: 'Dairy', diet: ['Carnivore', 'Keto', 'Pescatarian'], cost: ['moderate', 'premium'], calories: 900, protein: 0, fat: 100, carbs: 0 },
  ],

  vegetables: [
    { name: 'Spinach', category: 'Vegetables', diet: ['Keto'], cost: ['tight', 'moderate'], allergies: [], carbs: 3.6 },
    { name: 'Leafy Greens', category: 'Vegetables', diet: ['Keto'], cost: ['tight', 'moderate'], allergies: [], carbs: 4 },
    { name: 'Broccoli', category: 'Vegetables', diet: ['Keto'], cost: ['tight', 'moderate'], allergies: [], carbs: 7 },
    { name: 'Cauliflower', category: 'Vegetables', diet: ['Keto'], cost: ['tight', 'moderate'], allergies: [], carbs: 5 },
    { name: 'Asparagus', category: 'Vegetables', diet: ['Keto'], cost: ['moderate', 'premium'], allergies: [], carbs: 2 },
  ],

  other: [
    { name: 'Filtered Water', category: 'Beverages', diet: ['Carnivore', 'Keto', 'Pescatarian', 'Lion'], cost: ['tight'], calories: 0, protein: 0, fat: 0, carbs: 0 },
  ]
};

// ============================================================================
// 2. FOOD FILTERING FUNCTION
// ============================================================================

/**
 * Helper function: Check if a food should be filtered out based on allergies/restrictions
 */
function shouldFilterOutFood(food, allergies, foodRestrictions) {
  // The shared parser first (api/food-exclusions.js). The older checks below stay as a
  // second net; they only ever remove more.
  if (isFoodExcluded(food, parseFoodExclusions({ allergies, avoidFoods: foodRestrictions }))) return true;
  const foodName = food.name.toLowerCase();
  const category = (food.category || '').toLowerCase();

  // Filter out allergies
  if (allergies) {
    if (allergies.includes('dairy') && (category.includes('dairy') || foodName.includes('cheese') || foodName.includes('butter') || foodName.includes('ghee') || foodName.includes('cream'))) {
      return true;
    }
    if (allergies.includes('egg') && foodName.includes('egg')) {
      console.log(`[shouldFilterOutFood] EGG CHECK - Food: "${food.name}", allergies: "${allergies}", foodName: "${foodName}", FILTERED OUT: true`);
      return true;
    }
    // IMPORTANT: Check shellfish BEFORE fish - "shellfish" contains "fish" as substring!
    // Use regex word boundary to avoid false matches
    // ENHANCED: Detect shellfish allergy from keyword OR any shellfish item in allergies string
    const hasFishAllergy = /\bfish\b/i.test(allergies);
    const allergiesLower = allergies.toLowerCase();
    const hasShellfishAllergy = /\bshellfish\b/i.test(allergies) ||
      allergiesLower.includes('shrimp') || allergiesLower.includes('crab') ||
      allergiesLower.includes('lobster') || allergiesLower.includes('oyster') ||
      allergiesLower.includes('clam') || allergiesLower.includes('mussel') ||
      allergiesLower.includes('scallop');

    // Check if this food IS a shellfish item (by name or category)
    const isShellfish = category.includes('shellfish') ||
      foodName.includes('shrimp') || foodName.includes('crab') ||
      foodName.includes('lobster') || foodName.includes('oyster') ||
      foodName.includes('clam') || foodName.includes('mussel') ||
      foodName.includes('scallop');

    // If user has ANY shellfish allergy, filter out ALL shellfish items
    if (hasShellfishAllergy && isShellfish) {
      console.log(`[shouldFilterOutFood] SHELLFISH ALLERGY - Filtering: "${food.name}" (category: ${category})`);
      return true;
    }
    if (hasFishAllergy && (category.includes('fish') || foodName.includes('fish') || foodName.includes('salmon') || foodName.includes('tuna') || foodName.includes('mackerel') || foodName.includes('sardine') || foodName.includes('herring') || foodName.includes('cod') || foodName.includes('trout'))) {
      return true;
    }
    if (allergies.includes('pork') && (category.includes('pork') || foodName.includes('pork') || foodName.includes('bacon') || foodName.includes('ham'))) {
      return true;
    }
    if (allergies.includes('beef') && (category.includes('beef') || foodName.includes('beef') || foodName.includes('ground beef') || foodName.includes('ribeye') || foodName.includes('steak'))) {
      return true;
    }
    if (allergies.includes('lamb') && (category.includes('lamb') || foodName.includes('lamb'))) {
      return true;
    }
  }

  // Filter out foods user doesn't like
  if (foodRestrictions) {
    const restrictions = foodRestrictions
      .split(',')
      .map(r => r.trim().toLowerCase())
      .filter(r => r);

    for (const restriction of restrictions) {
      // Exact match first
      if (foodName === restriction) {
        if (foodName.includes('ground') || restriction.includes('ground')) {
          console.log(`[shouldFilterOutFood] EXACT MATCH - Filtering out: "${food.name}" - restriction: "${restriction}"`);
        }
        return true;
      }

      // Substring match (handles "ground beef" matching "Ground Beef (80/20)")
      if (foodName.includes(restriction) || category.includes(restriction)) {
        if (foodName.includes('ground') || restriction.includes('ground')) {
          console.log(`[shouldFilterOutFood] SUBSTRING MATCH - Filtering out: "${food.name}" (${foodName}) - matches restriction "${restriction}"`);
        }
        return true;
      }
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// BASE-FOOD IDENTITY
// ---------------------------------------------------------------------------
// The food database lists the same food more than once when it is sold at different
// quality or preparation grades: "Ground Beef (80/20)" and "Grass-fed Ground Beef",
// "Butter" and "Grass-fed Butter". As shopping options those are correctly two rows.
// As a SET OF DISTINCT FOODS SHOWN TOGETHER they are one food, and printing both is
// how a reader ends up being told to eat "Ground Beef (80/20) + Grass-fed Ground Beef"
// in a single meal (reported 2026-09-09).
//
// The grade lives in the NAME, not in a column, so identity has to be derived from it.
// A food may pin its own identity with an explicit `base` field when the name does not
// carry it; the normalizer is the fallback, not the authority.
//
// SCOPE. This is for places that present several foods together as if each were a
// different food: the eating-pattern options, the budget picks, the substitution
// alternatives. It is deliberately NOT applied to the tier listings (where both grades
// are legitimate things to buy) or to the meal-plan rotation (where the same food on
// two different days is legitimate variety, and where portion macros are read off the
// specific row).
const FOOD_GRADE_PREFIXES = /^(grass[- ]?fed|pasture[d]?(?:[- ]raised)?|wild(?:[- ]caught)?|organic|free[- ]range|farmed|conventional)\s+/i;
const FOOD_GRADE_SUFFIXES = /\s*\((?:\d{2}\/\d{1,2}|grass[- ]?fed|farmed|wild(?:[- ]caught)?|organic|in oil|in water|raw|cooked)\)\s*$/i;

function baseFoodKey(food) {
  const explicit = typeof food === 'object' && food !== null ? food.base : null;
  if (explicit) return String(explicit).trim().toLowerCase();
  const name = typeof food === 'string' ? food : (food?.name || '');
  let key = String(name).trim();
  // Suffix first: "Grass-fed Ground Beef (80/20)" must lose both ends.
  let previous;
  do { previous = key; key = key.replace(FOOD_GRADE_SUFFIXES, '').trim(); } while (key !== previous);
  do { previous = key; key = key.replace(FOOD_GRADE_PREFIXES, '').trim(); } while (key !== previous);
  return key.toLowerCase().replace(/\s+/g, ' ');
}

// Keep the first row for each base food, drop later grades of the same food. First
// wins so the database's own ordering still decides which grade the reader is shown.
function distinctByBaseFood(foods) {
  const seen = new Set();
  const out = [];
  for (const food of foods || []) {
    const key = baseFoodKey(food);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(food);
  }
  return out;
}

// ============================================================================
// 3. FULL 30-DAY MEAL PLAN GENERATOR
// ============================================================================

/**
 * Generate full 30-day meal plan using database and week/day loops
 */
/**
 * The length of the plan this product sells, in days. ONE definition.
 *
 * The generator built 30 days and the calendar template had four week placeholders,
 * so days 29 and 30 were generated, bucketed into a fifth week, and silently dropped
 * on the way to the page (5128d550, 2026-09-08). The report kept its "30-Day Meal
 * Calendar" title throughout. Nothing failed, because nothing compared the two.
 *
 * Both the generator and the renderer now derive from this constant and from the
 * plan object itself, and assertRenderedPlanIsComplete() below fails generation if
 * the rendered day set ever stops matching the generated one.
 */
const MEAL_PLAN_DAYS = 30;

/** Customer-facing heading for each week bucket, by week number. */
function weekHeading(weekNumber, days) {
  const NAMED = {
    1: 'Adaptation & Baseline',
    2: 'Building Consistency',
    3: 'Finding Your Rhythm',
    4: 'The Last Full Week',
  };
  const first = days[0]?.dayNumber;
  const last = days[days.length - 1]?.dayNumber;
  const range = first === last ? `Day ${first}` : `Days ${first}-${last}`;
  // Week 5 is the two-day tail of a 30-day plan, not a real week, so it gets a name
  // that reads correctly to a customer instead of "Week 5: " and two rows.
  const title = NAMED[weekNumber] || 'Final Days';
  return { label: `Week ${weekNumber}`, title, range };
}

/**
 * THE structural invariant for the calendar: everything the generator produced is on
 * the page, exactly once, with no gaps.
 *
 * Throws rather than warns. A report that quietly contains 28 of the 30 days it
 * promises is worse than a report that failed to build, because only one of those
 * two reaches a customer.
 */
function assertRenderedPlanIsComplete(mealPlan, renderedDayNumbers) {
  const generated = (mealPlan.weeks || []).flatMap(w => (w.days || []).map(d => d.dayNumber));
  const rendered = [...renderedDayNumbers];
  const uniq = new Set(rendered);

  if (uniq.size !== rendered.length) {
    const dupes = rendered.filter((d, i) => rendered.indexOf(d) !== i);
    throw new Error(`meal calendar: day(s) rendered more than once: ${[...new Set(dupes)].join(', ')}`);
  }
  const missing = generated.filter(d => !uniq.has(d));
  if (missing.length) {
    throw new Error(`meal calendar: generated ${generated.length} days but rendered ` +
      `${rendered.length}. Days missing from the page: ${missing.join(', ')}. ` +
      `The renderer must consume every week the generator produced.`);
  }
  if (generated.length !== MEAL_PLAN_DAYS) {
    throw new Error(`meal calendar: expected ${MEAL_PLAN_DAYS} generated days, got ${generated.length}.`);
  }
}

/**
 * What Reports #3 and #4 say when the meal plan is withheld.
 *
 * Written by Sarah (sarah-health-coach) on 2026-09-09 and used verbatim. The brief was
 * narrow: say what is missing and why, acknowledge that the right amount depends on
 * clinical information this questionnaire does not have, and send that decision to the
 * reader's doctor or renal dietitian. No substitute figure, no renal diet, no claim
 * that this way of eating suits kidney disease, no promised outcome. 111 words across
 * both notices.
 *
 * "what you told us about your kidneys" is deliberate. A reader who answered that they
 * are not sure about their kidney function gets the same suppression, and must not be
 * handed a diagnosis they did not give us.
 *
 * The headings match the templates these replace, so the report keeps 13 sections in
 * the same order. Nothing is renumbered.
 */
/**
 * MEAL FREQUENCY IS A TEMPLATE, NOT A PERSONALIZATION.
 *
 * The questionnaire has never asked how many times a day the reader eats. The plan
 * generator defaulted to 2 and said nothing, so every buyer received a two-meal
 * calendar presented as if it had been chosen for them. Brew, 2026-09-14: state the
 * assumption plainly rather than either faking the personalization or bolting another
 * question onto a questionnaire people already abandon.
 *
 * `hasExplicitMealFrequency` is the gate that makes the 1-meal and 3-meal branches
 * honest. They are real code paths and the test suite exercises them, but nothing in
 * production supplies the input, so nothing in production may render copy that claims
 * the reader chose a frequency. A default is not a declaration.
 */
const MEAL_PLAN_DEFAULT_MEALS_PER_DAY = 2;
const SUPPORTED_MEALS_PER_DAY = [1, 2, 3];

function hasExplicitMealFrequency(data) {
  return SUPPORTED_MEALS_PER_DAY.includes(Number((data || {}).mealsPerDay));
}

function resolveMealsPerDay(data) {
  return hasExplicitMealFrequency(data)
    ? Number(data.mealsPerDay)
    : MEAL_PLAN_DEFAULT_MEALS_PER_DAY;
}

/**
 * Copy by Sarah (sarah-health-coach), 2026-09-14, used verbatim. Printed at the top of
 * Report #3 whenever the frequency was defaulted rather than declared.
 */
const MEAL_FREQUENCY_TEMPLATE_NOTE =
  '**How this calendar is laid out.** The 30 days below are built around two meals a ' +
  'day. We did not ask you how often you eat, so this is a structure, not a ' +
  'recommendation: if you normally eat three times or once, split or combine the meals ' +
  'as they are written and the day still adds up the same. Two meals is simply an easy ' +
  'way to lay out a day\'s food on paper, not a claim that it is the right number for you.';

/**
 * Shown only to a reader who reported insulin, a sulfonylurea or another
 * glucose-lowering medication. It replaces nothing: the plan and its numbers are
 * unchanged. It exists because the failure mode here is the reader deciding on their
 * own to stretch to one meal a day, on a dose that was set around eating more often.
 *
 * Copy by Sarah (sarah-health-coach), 2026-09-14, used verbatim.
 */
const MEAL_TIMING_GLUCOSE_MEDICATION_NOTE =
  // "That is not a reason you cannot eat this way" is deliberate, and Sarah flagged it
  // as a near-miss on the unfounded-clearance pattern (which requires the literal
  // "no reason"). It stays because the next sentence hands the decision to the
  // prescriber rather than granting clearance. If that regex is ever widened, this is
  // an intentional keep, not an oversight.
  '**Before you stretch the gap between meals.** You reported insulin or another ' +
  'glucose-lowering medication, and doses of those are set around the way you ' +
  'currently eat. Going from two meals to one, or holding a long fasting window, ' +
  'changes the timing that dose was matched to, and can take your blood sugar lower ' +
  'than anyone intended, especially with insulin or a sulfonylurea. That is not a ' +
  'reason you cannot eat this way. It is a reason to talk to whoever prescribes it ' +
  'first, so they can tell you what to watch and whether anything on their side needs ' +
  'to change.';

/**
 * Replaces the Lion-diet "one meal per day (OMAD)" pattern. See the call site for why
 * the OMAD text is not merely gated but removed from the default path.
 *
 * Copy by Sarah (sarah-health-coach), 2026-09-14, used verbatim.
 */
/**
 * What the reader is told about their calorie figure, per calorieGuidance.
 *
 * QUALIFIED is the one that protects the product. The temptation with a medicated
 * reader is to print nothing and call it safe, which is how a $29 report becomes a
 * disclaimer. They still get their number. What they do not get is a deficit, and the
 * copy says why in terms they can act on.
 *
 * Copy by Sarah (sarah-health-coach), 2026-09-14, used verbatim.
 */
const CALORIE_QUALIFIED_NOTE = (calories) =>
  '**About your calorie figure.** This number, about ' + calories + ' a day, is higher ' +
  'than the one the free calculator showed you, and that is deliberate: we took the ' +
  'weight-loss deficit out because you told us about a medication or a health ' +
  'condition, and an unsupervised calorie cut is the part of a diet change that ' +
  'interacts with medication. Nothing has been taken away from you here. Losing weight ' +
  'is still very much on the table, and the person who prescribes or manages your ' +
  'medication is the right one to set the size of the deficit and the pace, because ' +
  'they can watch your labs, your blood pressure and your dosing while you do it. In ' +
  'the meantime, treat ' + calories + ' as a starting reference point rather than a ' +
  'deficit to push hard against: eat to roughly that level, move slowly, and pay ' +
  'attention to how you actually feel over the first couple of weeks rather than how ' +
  'fast the scale moves. Tell whoever manages your medication that you are changing ' +
  'how you eat, because a change in intake can matter to them even when the number ' +
  'itself is only a starting estimate.';

const CALORIE_SUPPRESSED_NOTE =
  '**About your calorie figure.** You reported kidney disease, so this report does not ' +
  'set a daily calorie target for you either. With reduced kidney function, how much you ' +
  'eat and how much protein you eat are tied together: eating too little pushes your body ' +
  'to break down its own protein, which is the opposite of what most renal plans are ' +
  'trying to achieve. Where that balance sits depends on your stage, your labs and ' +
  'whether you are being treated, which is a renal dietitian\'s call and not something a ' +
  'questionnaire can work out. Everything else in this report still applies, and the most ' +
  'useful thing you can do with it is take it to your appointment and ask two questions: ' +
  'how many calories a day should I be eating, and how much protein should that include? ' +
  'Bring their answers back to the food lists, the recipes and the tracking pages in ' +
  'here, and the rest of this report is built to work from your numbers rather than ' +
  'general ones.';

const NEUTRAL_MEAL_PATTERN_LINE =
  '**Meal pattern:** the daily food in this plan is divided into two meals, mostly so ' +
  'the amounts are easy to read and shop for. When you eat them, and whether you ' +
  'spread the same food across more sittings or fewer, is up to you.';

const RENAL_MEAL_CALENDAR_NOTICE =
  'Because of what you told us about your kidneys, this report does not set a protein ' +
  'target for you, so we are not printing a meal calendar with portion amounts. The ' +
  'right amounts depend on clinical information this questionnaire does not have. ' +
  '**Ask your doctor or a renal dietitian what your intake should be**, and build your ' +
  'meals around their guidance.';

const RENAL_GROCERY_LIST_NOTICE =
  'This shopping list is built from the meal calendar, so without portion amounts ' +
  'there are no quantities to buy. The rest of your report is unchanged. Once your ' +
  'doctor or renal dietitian tells you what your intake should be, use their number to ' +
  'work out how much to shop for.';

/**
 * The heading is taken FROM the template it replaces, not retyped beside it. A
 * hardcoded copy agrees on the day it is written and silently disagrees the day
 * someone renames the section, which is how a report ends up with two titles for the
 * same thing. Same reasoning as the tracker renumber in generateAllReports: if the
 * heading it depends on moves, fail rather than ship something malformed.
 */
function suppressedSection(templateName, expectedNumber, notice) {
  const heading = String(getTemplateContent(templateName) || '').split('\n')[0];
  if (!new RegExp(`^## Report #${expectedNumber}:`).test(heading)) {
    throw new Error(
      `suppressedSection: ${templateName} no longer starts with a "## Report #${expectedNumber}:" ` +
      'heading, so the suppressed section would not match the one it replaces.'
    );
  }
  return `${heading}\n\n${notice}`;
}

function buildSuppressedMealCalendarSection() {
  // The calorie note rides with the protein one. A reader who is told we will not size
  // their protein, and is then told nothing at all about calories, is left to assume the
  // calorie silence is an oversight. Saying why both are withheld, in one place, is what
  // makes this a referral rather than a gap.
  return suppressedSection(
    'mealCalendar',
    3,
    `${RENAL_MEAL_CALENDAR_NOTICE}\n\n${CALORIE_SUPPRESSED_NOTE}`
  );
}

function buildSuppressedGroceryListSection() {
  return suppressedSection('shoppingList', 4, RENAL_GROCERY_LIST_NOTICE);
}

/**
 * What the calorie gap between a reader's two numbers looks like as food, from the same
 * food table and the same allergy filter as the plan. Empty when nothing fits.
 */
function untilThenFoodExample(data, ctx) {
  const numbers = twoNumbers(data.macros);
  if (!numbers) return '';
  const diet = (data.selectedProtocol || 'Carnivore').toLowerCase();
  const avoid = withMedicalFoodExclusions(statedAvoids(data), ctx);
  const food = ['ribeye', 'ground beef', 'salmon', 'chicken thigh', 'eggs']
    .map(want => foodDatabase.proteins.find(p => p.name.toLowerCase().includes(want)
      && p.calories >= 150
      && p.diet.some(d => d.toLowerCase() === diet)
      && !shouldFilterOutFood(p, (data.allergies || '').toLowerCase(), avoid)))
    .find(Boolean);
  if (!food) return '';
  const grams = numbers.difference / food.calories * 100;
  return `about ${Math.max(1, Math.round(grams / 28.35))} oz (${Math.round(grams / 10) * 10} g) more ${food.name.toLowerCase()}`;
}

function generateFullMealPlan(data) {
  // THE SUPPRESSION BOUNDARY. This plan is protein-anchored: portions are sized to
  // hit data.macros.protein_grams, and the grocery list is derived from the portions.
  // So for a reader whose protein target is withheld, the plan IS the withheld number,
  // written as food. Hiding the figure in prose while the calendar tells them to cook
  // 474 g of meat a day is not suppression, it is the same recommendation in a
  // different unit. Verified 2026-09-09: a declared-CKD persona's day 1 was identical
  // to the healthy baseline's, in the same report that says we set no protein target.
  //
  // Refusing HERE, rather than blanking the section afterwards, is the point: there is
  // no path that can produce the quantities and then forget to hide one of them. The
  // callers that must not reach this are gated before they call (replacePlaceholders
  // and generateAllReports); this throw is what makes a future caller a build failure
  // instead of a silent regression.
  //
  // SUPPRESS, DO NOT SUBSTITUTE: no reduced target, no alternate formula, no renal
  // plan. Choosing a protein intake for reduced kidney function is a clinical
  // decision, and api/medical-context.js is authoritative that the software stops
  // rather than inventing a second number.
  const mealPlanContext = deriveMedicalContext(data);
  if (mealPlanContext.restrictProteinTarget) {
    throw new Error(
      'generateFullMealPlan: refusing to build a protein-anchored meal plan for a ' +
      'reader whose protein target is withheld. Use the suppression notice instead.'
    );
  }

  // THE SAME BOUNDARY, FOR THE CALORIE TARGET. Portions are anchored to protein, but
  // the per-meal calorie budget below sizes the cooking fat and caps the meat, so a
  // suppressed calorie figure that reaches this function comes back out as food in
  // exactly the way the protein one did.
  //
  // The `|| 2000` on the next lines is the specific hazard: a null or withheld target
  // does not stop the plan, it silently substitutes a 2,000 kcal day that nobody
  // calculated and nobody reviewed, which is worse than either printing the real number
  // or printing none. Refusing here means a future caller that forgets the gate is a
  // build failure, not a quiet invention.
  if (mealPlanContext.calorieGuidance === 'suppressed' || data.macros?.targetSuppressed) {
    throw new Error(
      'generateFullMealPlan: refusing to size a meal plan from a suppressed calorie ' +
      'target. Use the suppression notice instead.'
    );
  }

  console.log('=== MEAL PLAN DEBUG ===');
  console.log('dailyProtein:', data.dailyProtein);
  console.log('dailyFat:', data.dailyFat);
  console.log('dailyCalories:', data.dailyCalories);
  console.log('mealsPerDay:', data.mealsPerDay);
  console.log('selectedProtocol:', data.selectedProtocol);
  console.log('allergies:', data.allergies);
  console.log('avoidFoods:', data.avoidFoods);
  console.log('Full data keys:', Object.keys(data));

  const diet = (data.selectedProtocol || 'Carnivore').trim();
  const budget = data.budget || 'moderate';
  const allergies = (data.allergies || '').toLowerCase();
  // Use avoidFoods (form field) or foodRestrictions (API field) - whichever is provided
  // Foods the reader asked us to leave out, PLUS foods withheld for a declared medical
  // reason (api/medical-context.js). Both go through the same shouldFilterOutFood()
  // path: one mechanism, so a medical exclusion cannot be honoured in the meal plan
  // and forgotten in the grocery list. This removes items; it never swaps in a
  // "safer" quantity of the removed one.
  const foodRestrictions = withMedicalFoodExclusions(statedAvoids(data), deriveMedicalContext(data));

  console.log('[generateFullMealPlan] ===  MEAL PLAN GENERATION START ===');
  console.log('[generateFullMealPlan] Diet/Protocol:', diet);
  console.log('[generateFullMealPlan] Budget:', budget);
  console.log('[generateFullMealPlan] Allergies:', allergies);
  console.log('[generateFullMealPlan] Food Restrictions:', foodRestrictions);
  console.log('[generateFullMealPlan] Has macros?:', !!data.macros);
  console.log('[generateFullMealPlan] Macros:', data.macros);

  // Normalize budget - "flexible" means any cost level is acceptable
  const normalizedBudget = budget.toLowerCase();
  const skipBudgetFilter = normalizedBudget === 'flexible' || normalizedBudget === '';
  console.log('[generateFullMealPlan] Normalized budget:', normalizedBudget, 'Skip budget filter:', skipBudgetFilter);

  // Filter proteins by diet, budget, allergies, and restrictions (case-insensitive diet matching)
  // DEBUG: Log each protein's filter results
  console.log('[generateFullMealPlan] === PROTEIN FILTER DEBUG ===');
  console.log('[generateFullMealPlan] Total proteins in DB:', foodDatabase.proteins.length);

  const availableProteins = foodDatabase.proteins.filter(p => {
    const dietMatch = p.diet.some(d => d.toLowerCase() === diet.toLowerCase());
    const budgetMatch = skipBudgetFilter || p.cost.includes(normalizedBudget);
    const notFiltered = !shouldFilterOutFood(p, allergies, foodRestrictions);

    // Log first 5 proteins that FAIL any filter
    if (!dietMatch || !budgetMatch || !notFiltered) {
      if (p.name.toLowerCase().includes('salmon') || p.name.toLowerCase().includes('cod') || p.name.toLowerCase().includes('tuna')) {
        console.log(`[FILTER] ${p.name}: diet=${dietMatch}(${p.diet.join(',')}), budget=${budgetMatch}(${p.cost.join(',')}), notFiltered=${notFiltered}`);
      }
    }

    return dietMatch && budgetMatch && notFiltered;
  });

  console.log('[generateFullMealPlan] Available proteins after filtering:', availableProteins.length);
  console.log('[generateFullMealPlan] First 5 proteins:', availableProteins.slice(0, 5).map(p => p.name).join(', '));

  // Fallback: if no matches, try same diet without budget filter
  if (availableProteins.length === 0) {
    console.log('[generateFullMealPlan] No proteins found, trying without budget filter...');
    availableProteins.push(...foodDatabase.proteins.filter(p =>
      p.diet.some(d => d.toLowerCase() === diet.toLowerCase()) &&
      !shouldFilterOutFood(p, allergies, foodRestrictions)
    ));
    console.log('[generateFullMealPlan] After diet-only fallback:', availableProteins.length);
  }

  // Last resort fallback: if user has conflicting restrictions, show error message in meal plan
  if (availableProteins.length === 0) {
    console.warn('[generateFullMealPlan] WARNING: No proteins available after applying allergies/restrictions. Diet conflict detected.');
    return {
      weeks: [],
      warning: `Your diet selection (${diet}) conflicts with your allergies/restrictions. Please review your selections.`
    };
  }

  // Rotation pool: very lean proteins (cod, tuna, shellfish) can't reach the per-meal
  // calorie target within the 500g portion cap, because portions are protein-anchored -
  // a cod-based day came out ~1,000 cal under target (ISSUE-069 follow-up). Keep them
  // out of the automatic rotation; the substitution guide still offers them as swaps.
  const MIN_ROTATION_CAL_DENSITY = 150; // calories per 100g
  // Organ meats are never scheduled (Brew, 2027-01-01). Portions are sized like steak, so
  // liver came out at 246 g in one meal, past the 4 to 8 oz a WEEK we publish. It stays in
  // the food guide for readers who can have it; the plan never sets an amount.
  const mealProteins = availableProteins.filter(p => p.category !== 'Beef Organs');
  if (mealProteins.length === 0) {
    return {
      weeks: [],
      warning: `Your diet selection (${diet}) conflicts with your allergies/restrictions. Please review your selections.`
    };
  }
  const rotationProteins = mealProteins.filter(p => p.calories >= MIN_ROTATION_CAL_DENSITY);
  if (rotationProteins.length === 0) rotationProteins.push(...mealProteins);

  // Get macro targets for portion calculations
  // The macro set this reader is allowed to be fed from, not the raw calculated one.
  // The food always matches the number printed as "your meal plan is built on". For most
  // readers on a medicine that is the weight-loss number (ctx.keepDeficit, 2026-12-28).
  // For a pregnancy or kidney "I understand" reader the deficit has been taken out, so
  // the portions and grocery quantities are maintenance-sized too.
  const effectiveMacros = applyCalorieGuidance(data.macros || {}, mealPlanContext);

  // No `|| 2000` fallback. A missing or withheld target must stop the build, not
  // silently become a 2,000 kcal day that nobody calculated and nobody reviewed.
  const dailyCalories = Number(effectiveMacros.calories);
  const dailyProtein = Number(effectiveMacros.protein_grams);
  const dailyFat = Number(effectiveMacros.fat_grams);
  if (!Number.isFinite(dailyCalories) || !Number.isFinite(dailyProtein) || !Number.isFinite(dailyFat)) {
    throw new Error(
      'generateFullMealPlan: refusing to size a meal plan without a usable calorie, ' +
      'protein and fat target. Use the suppression notice instead.'
    );
  }
  const mealsPerDay = resolveMealsPerDay(data); // 2 unless the reader explicitly declared otherwise
  const calPerMeal = Math.round(dailyCalories / mealsPerDay);

  console.log(`[generateFullMealPlan] Daily macros: ${dailyProtein}g protein, ${dailyFat}g fat, ${mealsPerDay} meals/day`);

  // Calculate per-meal macros based on actual meals per day
  const proteinPerMeal = Math.round(dailyProtein / mealsPerDay);
  const fatPerMeal = Math.round(dailyFat / mealsPerDay);

  console.log(`[generateFullMealPlan] Per-meal targets: ${proteinPerMeal}g protein, ${fatPerMeal}g fat`);

  // The cooking fat for every meal: butter unless the reader ruled it out.
  // Lion is beef, salt and water, so its meals carry no cooking fat at all.
  const mealFat = diet.toLowerCase().includes('lion') ? null
    : cookingFatsFor(parseFoodExclusions({ allergies, avoidFoods: foodRestrictions }), diet)[0] || null;

  // Generate 30-day meal plan
  const mealPlan = {
    weeks: []
  };

  // Generate all 30 days
  for (let dayNum = 1; dayNum <= MEAL_PLAN_DAYS; dayNum++) {
    const week = Math.ceil(dayNum / 7);

    // Create week object if doesn't exist
    if (!mealPlan.weeks[week - 1]) {
      mealPlan.weeks[week - 1] = {
        weekNumber: week,
        days: []
      };
    }

      // Rotate through proteins for variety
      const proteinIndex = dayNum % rotationProteins.length;
      const mainProtein = rotationProteins[proteinIndex];
      const altProtein = rotationProteins[(proteinIndex + 1) % rotationProteins.length];

      // Generate meals based on diet type
      // Check if eggs are allowed (not in allergies or restrictions)
      const eggsAllowed = !shouldFilterOutFood(
        { name: 'Eggs', category: 'Eggs' },
        allergies,
        foodRestrictions
      );

      // Calculate portion sizes accounting for ALL ingredients
      // Food database has .protein and .fat per 100g

      // Known nutritional values for common additions
      const EGG_PROTEIN = 13; // grams protein per egg
      const EGG_FAT = 11; // grams fat per egg
      const BUTTER_FAT = 11; // grams fat per tbsp
      const AVOCADO_FAT = 11; // grams fat per 1/2 avocado

      const eggCount = eggsAllowed ? 2 : 0; // 2 eggs if allowed
      const eggProtein = eggCount * EGG_PROTEIN; // 26g if eggs allowed, 0 otherwise
      const eggFat = eggCount * EGG_FAT; // 22g if eggs allowed, 0 otherwise

      // Calculate how much protein we need from meat (after accounting for eggs)
      // For meals with eggs, meat provides less protein
      // For meals without eggs, meat provides all protein

      // Helper function: Calculate meat portion accounting for eggs
      const calculateMeatPortion = (food, targetProteinGrams, includeEggs) => {
        const proteinFromEggs = includeEggs ? eggProtein : 0;
        const proteinNeededFromMeat = targetProteinGrams - proteinFromEggs;
        let meatGrams = Math.round((proteinNeededFromMeat * 100) / food.protein);

        // Calorie ceiling: portions are protein-anchored, so dense cuts (duck, bacon,
        // fatty fish) can land a meal ~25% past its calorie budget. Cap the portion to
        // the meal's calorie budget (eggs + base butter accounted for), floor 150g so
        // meals stay real. Lean meals get topped back up by butterizeExtras below.
        const eggCals = includeEggs ? (eggProtein * 4 + eggFat * 9) : 0;
        const calCapGrams = Math.floor((calPerMeal - eggCals - 102) * 100 / food.calories);
        meatGrams = Math.max(150, Math.min(meatGrams, calCapGrams));

        // Return portion and actual macros delivered
        const actualProtein = (meatGrams / 100) * food.protein + proteinFromEggs;
        const actualFat = (meatGrams / 100) * food.fat + (includeEggs ? eggFat : 0);

        return {
          grams: meatGrams,
          protein: actualProtein,
          fat: actualFat
        };
      };

      // Generate meals array based on mealsPerDay
      const meals = [];

      // MEAL VARIETY FIX: For high-calorie targets (3000+), split large portions between two proteins
      // to improve palatability. Max single protein portion is 500g.
      const MAX_SINGLE_PROTEIN_GRAMS = 500;

      // Portions are protein-anchored, so meals built on leaner cuts land under the
      // calorie target. Close the gap with the cooking fat: scale the butter from the
      // fixed "1 tbsp" up to at most 4 tbsp (each ~102 cal / 11g fat).
      const BUTTER_CAL_PER_TBSP = mealFat ? mealFat.calPerTbsp : 102;
      // Returns BOTH the display string and the structured items behind it. Every
      // ingredient the reader is told to buy has to leave this function as data, not
      // only as prose: the grocery list is aggregated from these items and from
      // nothing else (see generateGroceryListByWeek), which is what stops the meal
      // calendar and the shopping list from drifting apart the way they did for the
      // 2026-09-07 reports.
      const butterizeExtras = (extras, mealProteinG, mealFatG) => {
        const items = [];
        for (const [needle, item] of NON_MEAT_EXTRAS) {
          if (!extras.includes(needle)) continue;
          // Butter becomes the fat this reader can have; any other excluded extra is dropped.
          if (item.name === 'Butter') { if (mealFat) items.push({ ...item, name: mealFat.name, category: mealFat.category }); continue; }
          if (!shouldFilterOutFood(item, allergies, foodRestrictions)) items.push({ ...item });
        }
        if (!extras.includes('1 tbsp Butter') || !mealFat) return { text: extras, items };
        const mealCals = mealProteinG * 4 + mealFatG * 9;
        const tbsp = Math.min(4, Math.max(1, Math.round((calPerMeal - mealCals) / BUTTER_CAL_PER_TBSP)));
        for (const it of items) if (it.name === mealFat.name) it.qty = tbsp;
        return { text: extras.replace('1 tbsp Butter', `${tbsp} tbsp ${mealFat.name}`), items };
      };

      // Helper: Generate meal description, splitting if portion > 500g
      // STRICT ENFORCEMENT: Never exceed 500g per protein source
      // ---------------------------------------------------------------------
      // DISPLAY UNITS
      // Every ingredient is created as a structured item carrying an explicit
      // display unit, and the sentence the reader sees is RENDERED FROM those
      // items. Nothing builds the prose and the data separately, so the two
      // cannot disagree, and the grocery list aggregates the same objects.
      //
      // Before this, portions were always printed in grams because that is how
      // the nutrition maths works. That produced "423g Eggs", and where the
      // rotation protein was Eggs and the meal also carried the counted egg
      // extra, it produced "2 Eggs, 223g Eggs": one ingredient, twice, in two
      // units, in one sentence.
      // ---------------------------------------------------------------------

      /** Build one structured ingredient from a food-database entry and a gram portion. */
      const meatItem = (food, grams) => {
        const unit = displayUnitFor(food);
        if (unit === 'g') {
          return { name: food.name, category: food.category || 'Protein', unit: 'g', qty: grams,
                   grams, protein: food.protein, calories: food.calories, cost: food.cost, diet: food.diet };
        }
        // Count-denominated food (eggs). ROUNDING POLICY: nearest whole unit,
        // minimum one. The rounded count is AUTHORITATIVE: it is what the reader
        // is told to cook and what the shopping list aggregates, so `grams` is
        // restated from it rather than kept at the pre-rounding figure. Maximum
        // rounding error is half a unit; the suite measures the resulting
        // nutrition variance against an explicit tolerance.
        const per = GRAMS_PER_UNIT[unit];
        const qty = Math.max(1, Math.round(grams / per));
        return { name: food.name, category: food.category || 'Protein', unit, qty,
                 grams: qty * per, protein: food.protein, calories: food.calories,
                 cost: food.cost, diet: food.diet };
      };

      const eggItems = (includeEggs) =>
        includeEggs && eggCount > 0
          ? [{ name: 'Eggs', category: 'Eggs', unit: 'each', qty: eggCount, grams: eggCount * GRAMS_PER_EGG }]
          : [];

      /**
       * Merge duplicates, then render. Merging is what stops "2 Eggs, 223g Eggs":
       * one ingredient appears once per meal, in one unit, with one quantity.
       */
      const buildMeal = (parts) => {
        const merged = [];
        for (const part of parts) {
          if (!part) continue;
          const seen = merged.find(m => m.name === part.name);
          if (!seen) { merged.push({ ...part }); continue; }
          if (seen.unit !== part.unit) {
            throw new Error(`meal render: "${part.name}" appears twice in one meal as ` +
              `"${seen.unit}" and "${part.unit}". One ingredient, one display unit.`);
          }
          seen.qty += part.qty;
          if (typeof seen.grams === 'number' && typeof part.grams === 'number') seen.grams += part.grams;
        }
        return { description: merged.map(renderIngredient).join(', '), items: merged };
      };

      const generateMealDescription = (protein1, protein2, targetProtein, includeEggs, extras = '') => {
        const portion = calculateMeatPortion(protein1, targetProtein, includeEggs);

        if (portion.grams > MAX_SINGLE_PROTEIN_GRAMS) {
          if (protein2 && protein1.name !== protein2.name) {
            const halfProtein = Math.round(targetProtein / 2);
            const portion1 = calculateMeatPortion(protein1, halfProtein, false);
            const portion2 = calculateMeatPortion(protein2, halfProtein, false);
            const splitProtein = portion1.protein + portion2.protein + (includeEggs ? eggProtein : 0);
            const splitFat = portion1.fat + portion2.fat + (includeEggs ? eggFat : 0);
            const splitExtras = butterizeExtras(extras, splitProtein, splitFat);
            return buildMeal([...eggItems(includeEggs), meatItem(protein1, portion1.grams),
                              meatItem(protein2, portion2.grams), ...splitExtras.items]);
          }
          // Only one protein available. HARD CAP at 500g per serving, with the
          // serving count carried on the item so the shopping list buys the
          // whole day rather than one portion of it.
          const servings = Math.ceil(portion.grams / MAX_SINGLE_PROTEIN_GRAMS);
          const cappedExtras = butterizeExtras(extras, portion.protein, portion.fat);
          const capped = meatItem(protein1, MAX_SINGLE_PROTEIN_GRAMS);
          const built = buildMeal([...eggItems(includeEggs),
                                   { ...capped, qty: capped.qty * servings, grams: capped.grams * servings, servings },
                                   ...cappedExtras.items]);
          // Restate the split for the reader without changing what is bought.
          built.description = built.description.replace(
            renderIngredient({ ...capped, qty: capped.qty * servings, grams: capped.grams * servings }),
            `${renderIngredient(capped)} (x${servings} servings throughout day)`);
          return built;
        }

        const ex = butterizeExtras(extras, portion.protein, portion.fat);
        return buildMeal([...eggItems(includeEggs), meatItem(protein1, portion.grams), ...ex.items]);
      };

      if (mealsPerDay === 1) {
        // One meal per day (OMAD) - typically Lion diet.
        // Rendered through buildMeal like every other branch. This branch used to
        // build its own gram strings, which is why "523g Eggs" survived the first
        // pass at display units: the fix has to live in one place or it lives in none.
        const portion = calculateMeatPortion(mainProtein, proteinPerMeal, false);
        // STRICT: For OMAD with high calories, always split if over 500g
        if (portion.grams > MAX_SINGLE_PROTEIN_GRAMS) {
          if (altProtein && mainProtein.name !== altProtein.name) {
            const halfProtein = Math.round(proteinPerMeal / 2);
            const p1 = calculateMeatPortion(mainProtein, halfProtein, false);
            const p2 = calculateMeatPortion(altProtein, halfProtein, false);
            const built = buildMeal([meatItem(mainProtein, p1.grams), meatItem(altProtein, p2.grams)]);
            meals.push({ name: 'Meal', description: built.description, items: built.items });
          } else {
            // Only one protein - cap at 500g per serving with a servings note
            const servings = Math.ceil(portion.grams / MAX_SINGLE_PROTEIN_GRAMS);
            const capped = meatItem(mainProtein, MAX_SINGLE_PROTEIN_GRAMS);
            const whole = { ...capped, qty: capped.qty * servings, grams: capped.grams * servings, servings };
            const built = buildMeal([whole]);
            built.description = built.description.replace(
              renderIngredient(whole), `${renderIngredient(capped)} (x${servings} servings)`);
            meals.push({ name: 'Meal', description: built.description, items: built.items });
          }
        } else {
          const built = buildMeal([meatItem(mainProtein, portion.grams)]);
          meals.push({ name: 'Meal', description: built.description, items: built.items });
        }

      } else if (mealsPerDay === 2) {
        // Two meals per day (common for carnivore/keto)

        // Meal 1 (Morning): Include eggs if allowed
        const isKeto = data.dietProfile ? data.dietProfile.ketoExtras : diet.toLowerCase().includes('keto');
        const extras1 = isKeto ? ', 1/2 Avocado' : ', 1 tbsp Butter';
        const meal1 = generateMealDescription(mainProtein, altProtein, proteinPerMeal, eggsAllowed, extras1);
        meals.push({ name: 'Meal 1', description: meal1.description, items: meal1.items });

        // Meal 2 (Evening): Alternate protein without eggs
        const extras2 = isKeto ? ', 1 cup Broccoli, 1 tbsp Butter' : ', 1 tbsp Butter';
        // Use a third protein if available for more variety
        const thirdProtein = rotationProteins[(proteinIndex + 2) % rotationProteins.length];
        const meal2 = generateMealDescription(altProtein, thirdProtein, proteinPerMeal, false, extras2);
        meals.push({ name: 'Meal 2', description: meal2.description, items: meal2.items });

      } else {
        // Three meals per day - use generateMealDescription for variety on high-calorie plans
        const isKeto = data.dietProfile ? data.dietProfile.ketoExtras : diet.toLowerCase().includes('keto');
        const thirdProtein = rotationProteins[(proteinIndex + 2) % rotationProteins.length];

        // Breakfast: Include eggs if allowed
        const breakfastExtras = isKeto ? ', 1/2 Avocado' : ', 1 tbsp Butter';
        const breakfastMeal = generateMealDescription(mainProtein, altProtein, proteinPerMeal, eggsAllowed, breakfastExtras);
        meals.push({ name: 'Breakfast', description: breakfastMeal.description, items: breakfastMeal.items });

        // Lunch: Main protein, no eggs
        const lunchExtras = isKeto ? ', 1 cup Leafy Greens, 1 tbsp Butter' : '';
        const lunchMeal = generateMealDescription(mainProtein, thirdProtein, proteinPerMeal, false, lunchExtras);
        meals.push({ name: 'Lunch', description: lunchMeal.description, items: lunchMeal.items });

        // Dinner: Alternate protein, no eggs
        const dinnerExtras = isKeto ? ', 1 cup Broccoli, 1 tbsp Butter' : ', 1 tbsp Butter';
        const dinnerMeal = generateMealDescription(altProtein, thirdProtein, proteinPerMeal, false, dinnerExtras);
        meals.push({ name: 'Dinner', description: dinnerMeal.description, items: dinnerMeal.items });
      }

    // Build day object with only the meals that should be included
    const dayObj = {
      dayNumber: dayNum,
      // Structured truth for this day. The rendered strings above are for the reader;
      // THIS is what the grocery list is built from.
      items: meals.flatMap(m => m.items || []),
      // The day's meals in order, named by what they actually are. The calendar table
      // is built from this, so a 2-meal plan renders two columns instead of three with
      // an empty one. Legacy breakfast/lunch/dinner fields below are kept for the
      // sample-day and substitution-guide code that still reads them.
      meals: meals.map(m => ({ name: m.name, description: m.description, items: m.items || [] }))
    };

    // Add meals dynamically (supports 1, 2, or 3 meals)
    meals.forEach((meal, index) => {
      if (mealsPerDay === 1) {
        dayObj.meal = meal.description;
      } else if (mealsPerDay === 2) {
        if (index === 0) dayObj.meal1 = meal.description;
        if (index === 1) dayObj.meal2 = meal.description;
      } else {
        if (index === 0) dayObj.breakfast = meal.description;
        if (index === 1) dayObj.lunch = meal.description;
        if (index === 2) dayObj.dinner = meal.description;
      }
    });

    mealPlan.weeks[week - 1].days.push(dayObj);
  }

  for (const week of mealPlan.weeks) balanceWeekCalories(week, dailyCalories, mealFat);
  return mealPlan;
}

/** Calories in one structured ingredient, as the reader will cook it. */
const EXTRA_CALORIES = { Avocado: 160, Broccoli: 31, 'Leafy Greens': 10, Salt: 0 };
const FAT_CALORIES = { Butter: 102, Ghee: 120, 'Beef Tallow': 115, Lard: 115, 'Olive Oil': 119, 'Avocado Oil': 124 };
function itemCalories(item) {
  if (item.name in FAT_CALORIES) return FAT_CALORIES[item.name] * item.qty;
  if (item.name in EXTRA_CALORIES) return EXTRA_CALORIES[item.name] * item.qty;
  return item.grams * (item.calories ?? 155) / 100; // 155: eggs added as a counted extra
}

/**
 * THE WEEKLY CALORIE RULE (Brew, 2027-01-01): a single day may run over or under, the
 * week stays close to the target. Every meal used to carry at least 150 g of meat, so a
 * small reader on three meals was handed about 1,840 calories a day against 1,285.
 *
 * Moves one meal at a time, always the day furthest off: cooking fat first, because it
 * carries no protein, then the meat portion. Rewrites the item and the printed words
 * together, so the calendar and the shopping list cannot disagree.
 */
const MIN_BALANCED_MEAT_GRAMS = 60; // about 2 oz
const MAX_BALANCED_MEAT_GRAMS = 500;
// One meal is the whole day's food, and those portions already start as high as 570 g.
const MAX_ONE_MEAL_MEAT_GRAMS = 600;
const MEAL_FIELDS = { 1: ['meal'], 2: ['meal1', 'meal2'], 3: ['breakfast', 'lunch', 'dinner'] };
function balanceWeekCalories(week, dailyCalories, addableFat) {
  const total = day => day.items.reduce((sum, i) => sum + itemCalories(i), 0);
  const change = (day, item, qty) => {
    const before = renderIngredient(item);
    const meal = day.meals.find(m => m.items.includes(item));
    const was = meal.description;
    if (qty <= 0) {
      meal.items.splice(meal.items.indexOf(item), 1);
      day.items.splice(day.items.indexOf(item), 1);
      meal.description = was.replace(`, ${before}`, '');
    } else {
      if (item.unit === 'g') item.grams = qty;
      item.qty = qty;
      meal.description = was.replace(before, renderIngredient(item));
    }
    // By position, never by matching the words: two meals in a day can read the same.
    day[MEAL_FIELDS[day.meals.length][day.meals.indexOf(meal)]] = meal.description;
  };
  const isFat = i => i.name in FAT_CALORIES;
  const isMeat = i => i.unit === 'g' && !i.servings;

  for (const day of week.days) {
    const maxMeat = day.meals.length === 1 ? MAX_ONE_MEAL_MEAT_GRAMS : MAX_BALANCED_MEAT_GRAMS;
    // A one-meal day is built with no cooking fat at all, so there is nothing to top up.
    if (addableFat && !day.items.some(isFat) && dailyCalories - total(day) > dailyCalories * 0.04) {
      const meal = day.meals[day.meals.length - 1];
      const item = { name: addableFat.name, category: addableFat.category, unit: 'tbsp', qty: 1 };
      meal.items.push(item); day.items.push(item);
      meal.description += `, ${renderIngredient(item)}`;
      day[MEAL_FIELDS[day.meals.length][day.meals.length - 1]] = meal.description;
    }
    for (let step = 0; step < 60; step++) {
      const gap = dailyCalories - total(day);
      if (Math.abs(gap) <= dailyCalories * 0.04) break;
      const fats = day.items.filter(isFat).sort((a, b) => (gap < 0 ? b.qty - a.qty : a.qty - b.qty));
      const perTbsp = fats.length ? FAT_CALORIES[fats[0].name] : 0;
      // Over: trim the fat, keeping one spoon in the day to cook with. Under: up to 4 a meal.
      if (gap < 0 && fats.length && -gap >= perTbsp / 2 && (fats[0].qty > 1 || fats.length > 1)) {
        change(day, fats[0], fats[0].qty - 1); continue;
      }
      if (gap > 0 && fats.length && gap >= perTbsp / 2 && fats[0].qty < (day.meals.length === 1 ? 5 : 4)) {
        change(day, fats[0], fats[0].qty + 1); continue;
      }
      const meats = day.items.filter(isMeat)
        .filter(i => (gap < 0 ? i.grams > MIN_BALANCED_MEAT_GRAMS : i.grams < maxMeat))
        .sort((a, b) => (gap < 0 ? b.grams - a.grams : a.grams - b.grams));
      if (!meats.length) break;
      const item = meats[0];
      const grams = Math.round(gap / meats.length / item.calories * 100) || Math.sign(gap);
      change(day, item, Math.min(maxMeat, Math.max(MIN_BALANCED_MEAT_GRAMS, item.grams + grams)));
    }
  }
}

/**
 * Every non-meat extra a meal description can mention, mapped to the structured item
 * behind it. If you add a new extra to a meal string, add it here in the same commit:
 * the grocery list is built only from structured items, so an extra that is missing
 * from this table is an extra the reader is never told to buy.
 */
const NON_MEAT_EXTRAS = [
  ['1 tbsp Butter',        { name: 'Butter',            category: 'Dairy',   unit: 'tbsp', qty: 1 }],
  ['1/2 Avocado',          { name: 'Avocado',           category: 'Produce', unit: 'half', qty: 1 }],
  ['1 cup Leafy Greens',   { name: 'Leafy Greens',      category: 'Produce', unit: 'cup',  qty: 1 }],
  ['1 cup Broccoli',       { name: 'Broccoli',          category: 'Produce', unit: 'cup',  qty: 1 }],
  ['Salt',                 { name: 'Salt',              category: 'Pantry',  unit: 'each', qty: 1 }],
];

/**
 * UNIT NORMALIZATION
 * ------------------
 * Every aggregated ingredient carries an explicit unit. Nothing infers a unit from a
 * bare number. This exists because "Eggs" legitimately arrives two ways in the same
 * week: as a counted extra ("2 Eggs") and as a gram-portioned rotation protein
 * ("423g Eggs", the food database has an Eggs entry with protein per 100g). Summing
 * those without conversion produced a real shopping list that read
 * "Eggs - 660 (55 dozen)". Grams were being counted as eggs.
 */

/**
 * DISPLAY UNITS
 * -------------
 * Nutrition is computed in grams throughout, because that is what the food database
 * stores. But a reader does not buy or cook 423 grams of egg. Every ingredient
 * therefore declares the unit it is SHOWN and SHOPPED in, and one renderer turns an
 * item into the words the reader sees.
 *
 * Audited 2026-09-08 across every rotation-eligible food (20 of them, after the
 * calorie-density filter): Beef, Beef Organs, Lamb, Pork, Fish and Poultry are all
 * bought and cooked by weight, so grams is their natural unit. Eggs is the only
 * rotation food that is not, and it was rendering as "423g Eggs".
 *
 * Canned fish (Canned Salmon, Sardines) is a deliberate exception left in grams: a
 * tin is a package size, not a portion, and printing "2 cans" would be inventing a
 * can weight we do not store. Grams here is honest and is never labelled as cans.
 */
const GRAMS_PER_EGG_UNIT = 50;
const GRAMS_PER_UNIT = { each: GRAMS_PER_EGG_UNIT };

/**
 * ROUNDING POLICY for count-denominated foods.
 *
 * A gram portion becomes the NEAREST whole unit, minimum one. The rounded count is
 * authoritative: the item's grams are restated as qty * GRAMS_PER_UNIT so the meal the
 * reader cooks, the macros behind it, and the shopping list all describe the same food.
 *
 * Worst-case error is half a unit, so for eggs at 50g (13g protein, 11g fat, 155 cal
 * per 100g) a single portion can move by at most 25g: 3.25g protein, 2.75g fat, 39 cal.
 * tests/report-integrity.test.mjs asserts both the self-consistency and this bound.
 */
const COUNT_ROUNDING_MAX_GRAMS_ERROR = GRAMS_PER_EGG_UNIT / 2;

/** The unit an ingredient is shown and shopped in. Category-keyed, per-food override. */
function displayUnitFor(food) {
  if (food.displayUnit) return food.displayUnit;
  if (food.category === 'Eggs') return 'each';
  return 'g';
}

/** The single place a structured ingredient becomes the words a reader reads. */
function renderIngredient(item) {
  switch (item.unit) {
    case 'g':    return `${item.qty}g ${item.name}`;
    case 'each': return `${item.qty} ${item.name}`;
    case 'tbsp': return `${item.qty} tbsp ${item.name}`;
    case 'cup':  return `${item.qty} cup ${item.name}`;
    case 'half': return item.qty === 1 ? `1/2 ${item.name}` : `${item.qty / 2} ${item.name}`;
    default:
      throw new Error(`meal render: no display rule for unit "${item.unit}" (${item.name}). ` +
        `Add one to renderIngredient() rather than letting a raw number reach the reader.`);
  }
}

/** One large egg, edible portion. The single place grams of egg become a count. */
const GRAMS_PER_EGG = GRAMS_PER_EGG_UNIT;
/** One tablespoon of butter. The single place grams of butter become tablespoons. */
const GRAMS_PER_TBSP_BUTTER = 14;

/**
 * The unit an ingredient is aggregated and shopped in, decided by category so that the
 * same ingredient always lands in the same unit no matter which meal branch produced it.
 */
function canonicalUnitFor(item) {
  if (item.category === 'Eggs') return 'each';   // you buy eggs by the egg
  if (item.category === 'Dairy' || item.category === 'Fats') return 'tbsp';  // butter accumulates per meal in tbsp
  if (item.category === 'Produce') return item.unit; // avocado halves, cups of greens
  return 'g';                                    // meat and fish
}

/**
 * Convert one item's quantity into `to`. Every accepted pair is listed explicitly.
 * An unlisted pair throws rather than guessing: a silent wrong conversion is exactly
 * the failure this table exists to prevent.
 */
function convertQuantity(qty, from, to, itemName) {
  if (from === to) return qty;
  const key = `${from}->${to}`;
  const conversions = {
    'g->each': g => g / GRAMS_PER_EGG,              // eggs only; see canonicalUnitFor
    'each->g': n => n * GRAMS_PER_EGG,
    'g->tbsp': g => g / GRAMS_PER_TBSP_BUTTER,      // butter only
    'tbsp->g': t => t * GRAMS_PER_TBSP_BUTTER,
  };
  const fn = conversions[key];
  if (!fn) {
    throw new Error(
      `grocery aggregation: no conversion from "${from}" to "${to}" for "${itemName}". ` +
      `Add one to convertQuantity() with a named constant, or give the ingredient a ` +
      `unit it can actually be shopped in. Do not let this fall through to a bare sum.`
    );
  }
  return fn(qty);
}

// ============================================================================
// 4. GROCERY LIST GENERATOR
// ============================================================================

/**
 * Generate data-driven grocery list using database filtering
 */
/**
 * Build the weekly shopping lists.
 *
 * DERIVED, NEVER REGENERATED. This function does not know what a protein rotation is,
 * does not read foodDatabase, and does not look at budget or diet to choose food. It
 * aggregates the structured `items` that generateFullMealPlan already attached to each
 * day. That is the whole design: the only way the shopping list can disagree with the
 * meal calendar is if the calendar disagrees with itself.
 *
 * History: until 2026-09-08 this function ran its OWN protein rotation
 * (meatProteins[(week-1) % len]) alongside the calendar's per-day rotation
 * (dayNum % len). Two generators, two rotations, guaranteed drift. A customer's Week 1
 * meals called for eight cuts while her Week 1 list named two, neither of which she
 * was ever told to cook. Do not reintroduce a food-selection step here.
 *
 * @param {object} data      report data (used only for the pantry staple line)
 * @param {object} mealPlan  the SAME object rendered into the meal calendar
 */
function generateGroceryListByWeek(data, mealPlan) {
  // Fail loudly. A missing meal plan used to mean "improvise a list"; now it means the
  // caller has a bug, and improvising is the bug we are removing.
  if (!mealPlan || !Array.isArray(mealPlan.weeks)) {
    throw new Error('generateGroceryListByWeek: requires the meal plan it must be derived from');
  }

  const GRAMS_PER_LB = 453.6;
  const BUTTER_TBSP_PER_LB = 32;   // ~14g per tbsp

  // Round up, never down: a short shopping list is a reader standing at the counter
  // without enough meat for the day the calendar told them to cook.
  const roundUpHalfLb = g => Math.max(0.5, Math.ceil((g / GRAMS_PER_LB) * 2) / 2);
  const lbs = n => `${n} ${n === 1 ? 'lb' : 'lbs'}`;

  const groceryLists = {};

  for (const week of mealPlan.weeks) {
    const totals = new Map();   // name -> { name, category, unit, qty, ...meta }

    for (const day of (week.days || [])) {
      for (const item of (day.items || [])) {
        if (!item.unit) {
          throw new Error(`grocery aggregation: "${item.name}" has no unit. Every item a ` +
            `meal emits must declare one; see canonicalUnitFor().`);
        }
        const key = item.name;
        const unit = canonicalUnitFor(item);
        const qty = convertQuantity(item.qty, item.unit, unit, item.name);
        const seen = totals.get(key);
        if (seen) {
          // Two entries for one ingredient must already agree on the canonical unit.
          // If they do not, the category is inconsistent and the sum would be nonsense.
          if (seen.unit !== unit) {
            throw new Error(`grocery aggregation: "${item.name}" resolved to both ` +
              `"${seen.unit}" and "${unit}". One ingredient, one canonical unit.`);
          }
          seen.qty += qty;
        } else {
          totals.set(key, { ...item, unit, qty });
        }
      }
    }

    const all = [...totals.values()];
    const fmtEach = n => (n === 1 ? '1' : String(n));

    // Meats and fish: aggregated in grams, shopped in pounds.
    const proteins = all
      .filter(i => i.unit === 'g' && i.category !== 'Eggs')
      .map(i => ({ ...i, quantity: lbs(roundUpHalfLb(i.qty)) }));

    // Eggs: aggregated as a count (grams already converted via GRAMS_PER_EGG), sold
    // by the dozen. Round up once, here, rather than per item.
    const eggs = all
      .filter(i => i.category === 'Eggs')
      .map(i => {
        const count = Math.ceil(i.qty);
        return { ...i, qty: count, quantity: `${count} (${Math.ceil(count / 12)} dozen)` };
      });

    // Fats: butter aggregated in tbsp, shopped in pounds.
    const fats = all
      .filter(i => i.category === 'Dairy' || i.category === 'Fats')
      .map(i => ({
        ...i,
        quantity: / Oil$/.test(i.name) ? '1 bottle' : lbs(Math.max(0.5, Math.ceil((i.qty / BUTTER_TBSP_PER_LB) * 2) / 2))
      }));

    const produce = all
      .filter(i => i.category === 'Produce')
      .map(i => ({
        ...i,
        quantity: i.unit === 'half' ? `${Math.ceil(i.qty / 2)}` : `${fmtEach(i.qty)} ${i.unit}s`
      }));

    groceryLists[`week${week.weekNumber}`] = {
      weekNumber: week.weekNumber,
      proteins,
      fats,
      eggs,
      pantry: [
        ...produce,
        { name: 'Salt (Redmond Real Salt)', quantity: '1 container', category: 'Pantry' }
      ]
    };
  }

  return groceryLists;
}

// ============================================================================
// 5. MAIN REPORT ORCHESTRATOR
// ============================================================================

// ============================================================================
// MARKDOWN TO HTML CONVERSION UTILITIES
// ============================================================================

/**
 * Escape HTML special characters
 */
function escapeHTML(text) {
  const map = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, m => map[m]);
}

/**
 * Apply inline markdown formatting (bold, italic, links, code)
 */
function applyInlineFormatting(html) {
  // Images (must come before links)
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width: 100%; height: auto; margin: 12pt 0;">');

  // Bold.
  //
  // [\s\S] rather than '.' because '.' does not match a newline. The report's
  // markdown is hard-wrapped at roughly 80 characters and bold phrases routinely
  // straddle a line break, so with '.' they never matched and the customer was
  // shown literal '**'. Found in a real paid report on 2026-09-09, where the
  // worst case spanned a page break:
  //
  //   **Take this report to your doctor or pharmacist before you start, and let
  //   them tell you which parts apply to you.**
  //
  // The negative lookahead stops one unbalanced '**' from swallowing everything
  // up to the next one across a block boundary.
  html = html.replace(/\*\*((?:(?!\*\*|<\/p>|<\/h[1-6]>|<\/li>|<\/td>)[\s\S])*?)\*\*/g, '<strong>$1</strong>');
  // A RUN of underscores is a fill-in blank, not emphasis. The one-page physician
  // handout ends with:
  //
  //   **Patient Signature:** ___________________________   **Date:** __________
  //
  // The `__` bold rule chewed through that run, emitted empty <strong></strong>
  // pairs, and left one stray `_` behind. The `_italic_` rule below then paired that
  // stray with an underscore thousands of characters later, opening an <em> that ran
  // 7,823 characters: the whole of Section 8 and the Laboratory Reference Guide
  // rendered in italics for the customer. Found by looking at page images of a real
  // generated report on 2026-09-09, after the text-only checks had all passed.
  //
  // Protect the runs, do the emphasis, put them back. Restoring uses a function
  // replacement so a `$` in the blank cannot be read as a capture reference.
  const underscoreRuns = [];
  html = html.replace(/_{3,}/g, (run) => {
    underscoreRuns.push(run);
    return `\u0000UNDERSCORERUN${underscoreRuns.length - 1}\u0000`;
  });

  html = html.replace(/__((?:(?!__|<\/p>|<\/h[1-6]>|<\/li>|<\/td>)[\s\S])*?)__/g, '<strong>$1</strong>');

  // Italic (but not inside bold)
  html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  html = html.replace(/(?<!_)_([^_]+)_(?!_)/g, '<em>$1</em>');

  // Blanks restored exactly as the reader must see them.
  html = html.replace(/\u0000UNDERSCORERUN(\d+)\u0000/g, (_m, i) => underscoreRuns[Number(i)]);

  // Code
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');

  return html;
}

/**
 * Convert markdown to HTML with proper section wrapping.
 *
 * Split out of markdownToHTML() on 2026-09-09 so that blockquotes can render their
 * inner content recursively without applyInlineFormatting() running twice over the
 * same text. Block structure is decided here; inline formatting runs exactly once,
 * in markdownToHTML() below.
 */
function markdownToBlockHTML(markdown, depth = 0) {
  // Depth cap. Each blockquote level strips one '>' before recursing, so well
  // formed input terminates on its own. The cap exists so that malformed input,
  // or a future edit that stops stripping the prefix, degrades into slightly ugly
  // output instead of blowing the worker's stack on a paid request. Found by
  // mutation testing on 2026-09-09: removing the prefix strip turned a rendering
  // bug into a RangeError.
  if (depth > 8) {
    return '<p>' + markdown + '</p>\n';
  }

  const lines = markdown.split('\n');
  let html = '';
  let currentParagraph = [];
  // The OPEN list's tag, or null. It was a boolean, which was fine while '<ul>' was
  // the only list that existed. Ordered lists close with '</ol>', so the state has to
  // remember which one it opened.
  let listTag = null;
  let inTable = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Headings
    if (/^#+\s/.test(line)) {
      if (currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      if (listTag) {
        html += `</${listTag}>\n`;
        listTag = null;
      }
      if (inTable) {
        html += '</table>\n';
        inTable = false;
      }

      const level = line.match(/^#+/)[0].length;
      const title = line.replace(/^#+\s*/, '');
      html += `<h${level}>${escapeHTML(title)}</h${level}>\n`;
    }
    // Blockquote: a contiguous run of lines starting with '>'.
    //
    // buildMedicalSafetyRules() and buildProteinTargetNote() in
    // api/medical-context.js emit every medical safety block as a markdown
    // blockquote. Until 2026-09-09 there was no branch for them here, so those
    // lines fell through to the paragraph case below and a paying customer saw
    // literal '>' and '###' in the safety sections of a report. The '>' prefix
    // also defeated the heading test above, so '> ### Heading' was not a heading.
    //
    // The quoted body is rendered by recursing, so headings, bold, lists and
    // multiple paragraphs inside a quote take exactly the same code path they
    // take anywhere else. Each level of recursion strips one '>', so nested
    // quotes terminate.
    else if (/^>/.test(line)) {
      if (currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      if (listTag) {
        html += `</${listTag}>\n`;
        listTag = null;
      }
      if (inTable) {
        html += '</table>\n';
        inTable = false;
      }

      const quoted = [];
      while (i < lines.length && /^>/.test(lines[i])) {
        // Strip one '>' plus the single optional space after it. A bare '>' line
        // becomes '', which separates paragraphs inside the quote.
        quoted.push(lines[i].replace(/^>[ \t]?/, ''));
        i++;
      }
      i--; // the for-loop increment would otherwise swallow the line after the quote

      html += '<blockquote class="safety-callout">\n'
        + markdownToBlockHTML(quoted.join('\n'), depth + 1)
        + '</blockquote>\n';
    }
    // Horizontal rule
    else if (/^---+$/.test(line)) {
      if (currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      html += '<hr>\n';
    }
    // Empty line
    else if (line.trim() === '') {
      if (currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      if (listTag) {
        // A blank line BETWEEN numbered items does not end the list, it makes it a
        // loose one, and markdown renders it as a single list. Closing it here opened
        // a fresh <ol> for every item, and each one started at 1: a paying customer
        // read "1. Make dinner your largest meal / 1. If you're hungry after dinner /
        // 1. Clear the kitchen / 1. Identify the trigger" in Report #1, because the
        // model writes its steps with blank lines between them.
        //
        // So look past the blank run before deciding. Another numbered item means the
        // list is still going; anything else (prose, a heading, a table, a bullet)
        // closes it exactly as before. Ordered lists only, deliberately: unordered
        // lists behave the way they always have.
        let nextContent = '';
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].trim() === '') continue;
          nextContent = lines[j];
          break;
        }
        const listContinues = listTag === 'ol' && /^\d{1,3}\.\s+\S/.test(nextContent);
        if (!listContinues) {
          html += `</${listTag}>\n`;
          listTag = null;
        }
      }
      if (inTable) {
        html += '</table>\n';
        inTable = false;
      }
    }
    // List item
    else if (/^[\*\-]\s/.test(line)) {
      if (!listTag && currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      if (listTag && listTag !== 'ul') { html += `</${listTag}>\n`; listTag = null; }
      if (!listTag) { html += '<ul>\n'; listTag = 'ul'; }
      const item = line.replace(/^[\*\-]\s*/, '');
      html += `<li>${escapeHTML(item)}</li>\n`;
    }
    // Ordered list item.
    //
    // Until 2026-09-09 there was no branch for these, so every numbered list in the
    // report ran together as one paragraph: "1. Lab monitoring - Baseline now, recheck
    // at 8 weeks 2. Medication monitoring - What you want me to watch". Nine places in
    // a delivered PDF, including the patient's own requests to their doctor and the
    // tracker instructions.
    //
    // Scope, deliberately narrow, because a false positive turns prose into a list:
    //   * the digits must open the line and be followed by '. ' and real content
    //   * at most three digits, so a year at the start of a wrapped line ("2026. ")
    //     is the only shape that could collide and even that needs the period
    //   * headings are already handled above, so '### 1. IDENTIFYING THE ENEMY'
    //     never reaches here, and a bolded pseudo-heading '**1. ApoB**' starts with
    //     '*' so it does not match either. Both shapes appear in real reports.
    else if (/^\d{1,3}\.\s+\S/.test(line)) {
      if (!listTag && currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }
      if (listTag && listTag !== 'ol') { html += `</${listTag}>\n`; listTag = null; }
      if (!listTag) { html += '<ol>\n'; listTag = 'ol'; }
      const item = line.replace(/^\d{1,3}\.\s*/, '');
      html += `<li>${escapeHTML(item)}</li>\n`;
    }
    // Table row
    else if (/^\|.*\|$/.test(line)) {
      if (currentParagraph.length > 0) {
        html += '<p>' + currentParagraph.join('\n') + '</p>\n';
        currentParagraph = [];
      }

      const cells = line.split('|').filter(c => c.trim());
      const isSeparator = cells.every(cell => /^[:|-]+$/.test(cell.trim()));
      if (isSeparator) continue;

      const isPlaceholder = cells.every(cell => {
        const trimmed = cell.trim();
        return /^[-_☐\s]+$/.test(trimmed) || trimmed === '';
      });
      if (isPlaceholder) continue;

      if (!inTable) {
        html += '<table>\n';
        inTable = true;
      }

      html += '<tr>\n';
      cells.forEach(cell => {
        const content = cell.trim();
        if (/^[-_☐\s]+$/.test(content) || content === '') {
          html += '<td></td>\n';
        } else if (!/^-+$/.test(content)) {
          html += `<td>${escapeHTML(content)}</td>\n`;
        }
      });
      html += '</tr>\n';
    }
    // Regular paragraph
    else if (line.trim()) {
      // Lazy continuation of a hard-wrapped list item.
      //
      // The report's markdown wraps at roughly 80 characters, so a long bullet
      // runs onto the next line. Treated as a new paragraph it closed the list
      // and left the remainder stranded at the margin, which is how Report #10's
      // electrolyte bullets rendered as "Sodium: 3-5 grams a day for most adults,
      // up to 6 grams if you are training hard" followed by an orphaned "or
      // working in the heat." (found 2026-09-09 while reading a delivered PDF).
      // A blank line still closes the list, so a genuine following paragraph is
      // unaffected.
      if (listTag && html.endsWith('</li>\n')) {
        html = html.slice(0, -'</li>\n'.length) + ' ' + escapeHTML(line.trim()) + '</li>\n';
      } else {
        if (listTag) {
          html += `</${listTag}>\n`;
          listTag = null;
        }
        if (inTable) {
          html += '</table>\n';
          inTable = false;
        }
        currentParagraph.push(line);
      }
    }
  }

  // Flush remaining content
  if (currentParagraph.length > 0) {
    html += '<p>' + currentParagraph.join('\n') + '</p>\n';
  }
  if (listTag) html += `</${listTag}>\n`;
  if (inTable) html += '</table>\n';

  return html;
}

/**
 * Convert markdown to HTML: block structure first, then one inline pass over the
 * whole document so nothing is formatted twice.
 */
function markdownToHTML(markdown) {
  return applyInlineFormatting(markdownToBlockHTML(markdown));
}

/**
 * Wrap markdown report in print-optimized HTML with CSS
 */
function wrapInPrintHTML(markdownContent, userData = {}) {
  // PescoDial report: already HTML sections (generatePescoMedReport), PD theme, and no
  // Carnivore Weekly branding anywhere in the document.
  if (isPescoMedReport(userData)) {
    const name = [userData.firstName, userData.lastName].filter(Boolean).join(' ').trim() || 'You';
    return wrapPdReportHTML(markdownContent, { name, label: pdStyleLabel(pescoStyleOf(userData)) });
  }
  // Cover names the reader's own diet (ISSUE-086), never a hard-coded one.
  const reportDietLabel = userData.dietLabel || resolveDietProfile(userData.selectedProtocol).label;
  console.log('[wrapInPrintHTML] userData.firstName:', userData.firstName);
  console.log('[wrapInPrintHTML] userData.lastName:', userData.lastName);

  const printCSS = `
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      /* 18px: readers are mostly 45-70 (Brew, 2026-10-12, matching PescoDial). */
      font-size: 18px;
      line-height: 1.6;
      max-width: 800px;
      margin: 0 auto;
      padding: 20px;
    }

    h1, h2, h3 { margin-top: 1.5em; }

    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1em 0;
    }

    th, td {
      border: 1px solid #ccc;
      padding: 8px;
      text-align: left;
    }

    /* Medical safety callouts. These carry the disclaimer, the "what you told us"
       summary, the kidney and medication warnings and the electrolyte suppression
       note, so they have to read as a deliberate part of the document rather than
       as leftover markup. Deliberately full body size: this report goes to readers
       in their 50s, 60s and 70s, and the safety text is the last thing that should
       ever shrink. */
    blockquote.safety-callout {
      margin: 1.6em 0;
      padding: 16px 22px;
      border-left: 4px solid #8c2f21;
      background: #faf6f3;
      border-radius: 4px;
      font-size: 1em;
      line-height: 1.65;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    blockquote.safety-callout > *:first-child { margin-top: 0; }
    blockquote.safety-callout > *:last-child { margin-bottom: 0; }

    blockquote.safety-callout h1,
    blockquote.safety-callout h2,
    blockquote.safety-callout h3,
    blockquote.safety-callout h4 {
      margin: 0 0 0.6em;
      font-size: 1.05em;
      line-height: 1.4;
    }

    blockquote.safety-callout p { margin: 0 0 0.85em; }
    blockquote.safety-callout ul { margin: 0 0 0.85em; padding-left: 1.3em; }
    blockquote.safety-callout strong { color: #6d2418; }

    .cover-page {
      text-align: center;
      padding: 50px 0;
    }

    .cover-logo img {
      max-width: 300px;
    }

    .cover-title {
      font-size: 28px;
      margin: 30px 0;
    }

    .save-pdf-button {
      position: fixed;
      top: 20px;
      right: 20px;
      background: #ffd700;
      color: #000;
      padding: 12px 24px;
      border: none;
      border-radius: 8px;
      cursor: pointer;
      font-weight: bold;
    }

    @media print {
      .no-print, .save-pdf-button { display: none; }
    }
  `;

  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  let contentHTML = markdownToHTML(markdownContent);
  contentHTML = contentHTML.replace(/<h1>[^<]*<\/h1>\n?/, '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Personalized ${reportDietLabel} Diet Report</title>
  <style>${printCSS}</style>
</head>
<body>
  <button class="save-pdf-button no-print" onclick="window.print()">💾 Save as PDF</button>
  <div class="cover-page">
    <div class="cover-logo">
      <img src="https://carnivoreweekly.com/images/logo.png" alt="Carnivore Weekly Logo" />
    </div>
    <h1 class="cover-title">Your Complete Personalized<br>${reportDietLabel} Diet Report${userData.firstName ? `<br><span style="font-size: 24pt; font-weight: normal; color: #666;">Prepared for ${escHtml(userData.firstName)}${userData.lastName ? ' ' + escHtml(userData.lastName) : ''}</span>` : ''}</h1>
    <div class="cover-date">Generated on ${generatedDate}</div>
  </div>
  <div class="content-start report-content">
    ${contentHTML}
  </div>
</body>
</html>`;
}

// ============================================================================

/**
 * Generate all 13 personalized reports (Hybrid Architecture)
 *
 * AI-Generated (Personalized):
 * - Report #1: Executive Summary
 * - Report #6: Obstacle Override Protocol
 *
 * Static Templates (with placeholder replacement):
 * - Reports #2-5: Food Guide, Meal Calendar, Shopping, Physician Consultation
 * - Reports #7-13: Restaurant, Science, Labs, Electrolytes, Timeline, Stall-Breaker, Tracker
 */
/**
 * Thrown when the canonical generator refuses to build a report. Carries a structured
 * validation result so the caller can answer the customer properly instead of
 * surfacing a stack trace.
 */
class ReportValidationError extends Error {
  constructor(validation) {
    super(validation.message);
    this.name = 'ReportValidationError';
    this.code = validation.code;
    this.validation = validation;
  }
}

// ===== PescoDial report, all four styles (Brew, 2026-10-03) =====
// The 7-day plan, fish plan, grocery list and fixed copy from Brew's design, for
// Pescatarian Mediterranean, Low Carb, Keto and Carnivore. This is a branch of
// generateAllReports(), not a second generator: same input gate, same medical
// context, same calorie guidance, same four copy gates, same delivery path.
const PD_REPORT_STYLES = ['pesco-mediterranean', 'pesco-lowcarb', 'pesco-keto', 'pesco-carnivore'];

/** The reader's PescoDial style key, or null for any other diet. */
function pescoStyleOf(data) {
  // EITHER source naming a PescoDial style routes to the PescoDial report, so a
  // diet_type / form.diet mismatch can never hand a PD buyer the CW AI report.
  const d = data || {};
  const keys = [
    d.dietProfile && d.dietProfile.key,
    resolveDietProfile(pickReportDiet(d.diet_type, d.diet) || '').key,
  ];
  return keys.find(k => PD_REPORT_STYLES.includes(k)) || null;
}
// Name kept: every PescoDial style now takes this branch, not only Mediterranean.
function isPescoMedReport(data) {
  return pescoStyleOf(data) !== null;
}

// Plan foods carry a category so the existing allergy rules in shouldFilterOutFood()
// (dairy, egg, fish, shellfish) apply to them by category as well as by name.
const PD_FOOD_CATEGORY = {
  salmon: 'fish', cod: 'fish', sardines: 'fish', tuna: 'fish', trout: 'fish', tilapia: 'fish',
  shrimp: 'shellfish',
  greek_yogurt: 'dairy', milk: 'dairy', feta: 'dairy', parmesan: 'dairy', string_cheese: 'dairy',
  eggs: 'eggs',
  mackerel: 'fish', smoked_salmon: 'fish', halibut: 'fish', scallops: 'shellfish',
  butter: 'dairy', cheddar: 'dairy', cream_cheese: 'dairy', heavy_cream: 'dairy', whole_greek_yogurt: 'dairy',
};

/**
 * When the PD report withholds numbers. One function, read by the report and by its
 * tests, so the trigger cannot drift between them.
 *  - calorieGuidance 'suppressed' (declared kidney disease): the CW rule, inherited.
 * Everyone else gets numbers. Brew, 2026-10-04: readers with a medical concern
 * (blood thinner, diabetes medicine, any other medicine, a heart or blood-pressure
 * condition) SEE their numbers, at maintenance through applyCalorieGuidance(), with
 * a warning box that says why there is a concern and to talk to a professional.
 * Only those readers see it (renderPescoMedSections, pdConcerns).
 */
function pdNumbersHidden(ctx, macros, style) {
  return ctx.calorieGuidance === 'suppressed' || !!ctx.restrictProteinTarget
    || !!(macros && macros.targetSuppressed)
    // Pregnancy or breastfeeding (Brew, 2026-10-03): no numbers, no deficit, no
    // sized plan, in every style.
    || !!ctx.pregnancy
    // A glucose-lowering medicine (or declared diabetes) on Keto or Carnivore (Brew,
    // 2026-10-03): cutting carbs that far on insulin, an SGLT2 or a sulfonylurea is a
    // prescriber's call. Mediterranean and Low Carb keep their numbers at maintenance.
    || (!!ctx.glucoseLowering && PD_VERY_LOW_CARB.includes(style));
}
const PD_VERY_LOW_CARB = ['pesco-keto', 'pesco-carnivore'];
// Pregnancy: the report's own pregnancy box (FDA/EPA) allows 2 to 3 servings of fish a
// week, and less for a reader under about 165 pounds, so the dish week shows 2.
const PD_PREGNANCY_FISH_MEALS = 2;

/**
 * Kidney disease on Keto or Carnivore: no meal calendar, no grocery list and no sized
 * recipes, the CW rule for a renal reader. A dish week for these styles is every meal
 * built on fish, eggs or cheese, and the carnivore plate says to add more if still
 * hungry. Substituting the Mediterranean week instead would be choosing a different
 * diet for a kidney patient (it brings beans and potatoes), which is clinical
 * judgement; suppress, never substitute. The protein question goes to their doctor
 * or renal dietitian through the numbers-hidden note and the doctor questions.
 */
function pdNoMealPlan(ctx, style) {
  return !!ctx.renal && PD_VERY_LOW_CARB.includes(style);
}

function generatePescoMedReport(data, { now = new Date() } = {}) {
  const style = pescoStyleOf(data);
  if (!style) throw new Error('generatePescoMedReport: not a PescoDial style.');
  const ctx = deriveMedicalContext(data);
  const allergies = (data.allergies || '').toLowerCase();
  const restrictions = withMedicalFoodExclusions((data.avoidFoods || data.foodRestrictions || '').toLowerCase(), ctx);
  const isExcluded = (key, f) => shouldFilterOutFood(
    { name: `${key.replace(/_/g, ' ')} ${(f && f.usda) || ''}`, category: PD_FOOD_CATEGORY[key] || '' },
    allergies, restrictions);
  // Copy that says "shellfish" outright is shellfish copy, so a shellfish allergy
  // drops it as it drops "shrimp" (shouldFilterOutFood matches the category).
  const isTextExcluded = text => shouldFilterOutFood(
    { name: String(text), category: /\bshellfish\b/i.test(String(text)) ? 'shellfish' : '' }, allergies, restrictions);
  const isRecipeExcluded = r =>
    r.foods.some(k => isExcluded(k, PD_FOODS[k])) ||
    (r.shellfish && isExcluded('shrimp', PD_FOODS.shrimp)) ||
    r.lines.some(line => shouldFilterOutFood({ name: line, category: '' }, allergies, restrictions));

  const hidden = pdNumbersHidden(ctx, data.macros, style);
  const noPlan = pdNoMealPlan(ctx, style);
  // Never sized from a withheld value: the hidden variant is built with no macro set at all.
  const macros = hidden ? null : applyCalorieGuidance(data.macros || {}, ctx);
  const dishOpts = ctx.pregnancy ? { maxFishMeals: PD_PREGNANCY_FISH_MEALS } : {};
  const week = hidden ? buildPescoDishWeek(style, isExcluded, dishOpts) : buildPescoWeek(style, macros, isExcluded);
  if (!week.days.length) {
    // Two different refusals (red team 2026-10-03): every fish ruled out, or every
    // option for one meal ruled out. Each says what actually happened.
    // TODO(Sarah): PD_MEAL_NOT_POSSIBLE wording is engineering's, modelled on her
    // "No fish possible message" (gap-copy.md); needs her pass before launch.
    const noMeal = week.refusal === 'no-meal';
    throw new ReportValidationError({
      code: noMeal ? 'PD_MEAL_NOT_POSSIBLE' : 'PD_PLAN_NOT_POSSIBLE',
      field: 'allergies',
      message: noMeal
        ? "Your answers about allergies and foods to avoid rule out every option we have for at least one of your meals, so we haven't made your pescatarian week. Please reply to the email that came with your order or contact us, and we'll work it out with you and make it right."
        : "Your answers about allergies and foods to avoid rule out every fish we build our plans around, so we haven't made your pescatarian week. Please reply to the email that came with your order or contact us, and we'll work it out with you and make it right.",
      warnings: week.warnings,
    });
  }
  const grocery = noPlan ? null : hidden ? groceryNamesFromWeek(week) : groceryFromWeek(week);
  const avgFiber = hidden ? null : week.days.reduce((a, d) => a + d.totals.fiber, 0) / week.days.length;
  const name = [data.firstName, data.lastName].filter(Boolean).join(' ').trim() || 'You';
  const date = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/Los_Angeles' });

  const sections = renderPescoSections({
    style, hidden, noPlan, maintenance: !hidden && !!macros.deficitNeutralized, macros,
    // No meal plan: the week is not passed at all, so nothing can render from it.
    week: noPlan ? null : week, grocery, ctx,
    avgFiber, name, date, isRecipeExcluded, isTextExcluded,
  });
  // The same render-time claim gate as every CW section, on the visible text.
  for (const [num, body] of Object.entries(sections)) {
    assertReportCopyIsClean(`PD Report #${num}`, pdSectionText(body), ctx);
  }
  return sections;
}

/**
 * Every production report passes through here, so this is where the invariants that
 * must hold for ANY entry point live. Fail closed: a report that contradicts itself is
 * worse than a report that is late.
 */
function assertReportInputsCoherent(data) {
  const goalConflict = detectGoalConflict(data);
  if (goalConflict.blocking) {
    throw new ReportValidationError({
      code: 'GOAL_CONFLICT_UNRESOLVED',
      field: 'goal',
      message: goalConflict.message,
      primaryGoal: goalConflict.primary,
      primaryGoalLabel: goalConflict.primaryLabel,
      conflictingMotivations: goalConflict.conflicting,
      // How a caller clears it: ask the reader which goal should set the calorie
      // target, write their answer to `goal`, and set primaryGoalConfirmed = true.
      resolution: 'CONFIRM_PRIMARY_GOAL',
    });
  }
}

/**
 * THE gate set for report copy. ONE list, used in both places that check text:
 * the bounded retry around a model-written section, and the final read-back over
 * every assembled section.
 *
 * They used to be two lists. `generateCheckedSection` checked two of the four, so a
 * model-written Report #1 or #6 that tripped the other two was not re-asked: it fell
 * through to final assembly and killed the whole generation for a customer who had
 * already paid. Reproduced 2026-09-09 on a declared-kidney-disease persona, where
 * Report #1 wrote "What protein amount is appropriate for your current kidney
 * function" — a question for the reader's clinician, matched by the clearance gate,
 * and one re-ask away from acceptable copy that never happened.
 *
 * Keeping one runner is the fix, not adding two calls in a second place: a fifth gate
 * added here is enforced on both paths by construction, which is what stopped being
 * true when the lists diverged. The order is the order the final loop already used.
 *
 * This changes NO gate's semantics. Each assertion is the same function, called with
 * the same arguments, and the finished report is still validated section by section
 * after assembly.
 */
function assertReportCopyIsClean(sectionLabel, text, ctx) {
  // The claim-frame gate needs the reader's declared context; without it,
  // findConditionClaimFrames() has no terms and returns [] — it passes everything,
  // silently. A caller that forgets this argument would disable one gate of four with
  // no throw and no log, which is the fail-open shape this whole fix is about. So the
  // runner refuses to run rather than run at three quarters strength.
  if (!ctx) {
    throw new Error(`${sectionLabel}: no medical context passed to the report copy gate.`);
  }
  assertNoConditionClaimFrames(sectionLabel, text, ctx);
  // Unconditional, and NOT keyed on ctx: a reader who declared nothing is the one
  // this fires for. "You didn't report anything that requires modified guidance, so
  // your targets are appropriate to follow" shipped on the default path, which means
  // it was the sentence most readers saw.
  assertNoUnfoundedClearance(sectionLabel, text);
  assertNoDeterministicOutcomes(sectionLabel, text);
  assertNoAdvocacy(sectionLabel, text);
}

/**
 * Brew, 2026-10-04 (CLAUDE.md, paid health reports): a reader who declared a medicine
 * or a condition sees why there is a concern BESIDE their numbers, not sections later.
 * Report #1 is where the numbers first appear, and it is model-written, so the fixed
 * warning (the same banner Reports #5/#9/#10 carry) goes in deterministically, under
 * the section heading and above anything the model wrote.
 *
 * Since 2026-12-28 (Brew) the box is medicine-warning.js for CW readers: it names what
 * they told us, then prints the weight-loss number and the number to stay at until they
 * have talked to a professional. Kidney and pregnancy readers keep the older banner.
 * A reader with nothing to warn about gets one line: check with your doctor first.
 */
function withConcernWarningFirst(summary, ctx, macros = {}) {
  if (!summary) return summary;
  const oldRuleOnly = ctx.renal || ctx.pregnancy;
  if (oldRuleOnly && !(ctx.hasDeclaredMedications || ctx.hasDeclaredConditions)) return summary;
  const banner = oldRuleOnly
    ? buildMedicalContextBanner(ctx)
    : [
        ctx.medicineWarning ? buildMedicineWarningBox(ctx, macros) : HEALTHY_START_LINE,
        ...(ctx.bingeEating ? [BINGE_SUPPORT_LINE] : []),
      ].join('\n\n');
  const m = String(summary).match(/^(\s*#{1,3} [^\n]*\n)/);
  return m
    ? m[1] + '\n' + banner + '\n\n' + summary.slice(m[1].length).replace(/^\n+/, '')
    : banner + '\n\n' + summary;
}

/**
 * THE CW PAID REPORT'S SECTIONS, IN ORDER (2026-12-13).
 *
 * The one place that decides which sections a reader gets. Every "Report #N" the
 * reader sees for a section whose number can move (the stall section and the tracker)
 * is counted from this list, never typed.
 *
 * Why: the stall section is shown to some fat-loss readers and not others, so the
 * tracker is #13 for some and #12 for the rest. The timeline, science section and
 * food guide all said "Report #12, your tracker", which sent every healthy fat-loss
 * reader to the stall section instead (found 2026-12-13, while reading a rendered
 * Keto report). The next section added or removed changes the count here and the
 * text follows it.
 */
function cwReportSectionPlan(data) {
  // The stall section is fat-loss only, and withheld from anyone on a medicine or with a
  // relevant condition (Brew, 2026-12-12). They have the weight-loss number back since
  // 2026-12-28, but "cut fat 20%, dairy 50%" would push them below it on their own.
  // Same blunt signal: deriveMedicalContext().calorieGuidance, never a keyword list.
  const showStall = resolveGoal(data).key === 'lose'
    && deriveMedicalContext(data).calorieGuidance === 'normal';
  return [
    'executiveSummary', 'foodGuide', 'mealCalendar', 'shoppingList', 'physicianConsult',
    'obstacle', 'restaurant', 'science', 'labs', 'electrolytes', 'timeline',
    ...(showStall ? ['stallBreaker'] : []),
    'tracker',
  ];
}

/** The report number this reader sees for a section. Throws if they do not get it. */
function cwReportNumber(sectionKey, data) {
  const i = cwReportSectionPlan(data).indexOf(sectionKey);
  if (i < 0) throw new Error(`cwReportNumber: this reader's report has no "${sectionKey}" section`);
  return i + 1;
}

/**
 * Fail closed if the assembled report disagrees with the plan: a missing or extra
 * section, a heading whose number is not the number it is filed under, or a
 * "Report #" with no number after it (a placeholder the final sweep emptied).
 */
function assertReportMatchesPlan(reports, plan) {
  const keys = Object.keys(reports).map(Number).sort((a, b) => a - b);
  const want = plan.map((_, i) => i + 1);
  if (keys.join(',') !== want.join(',')) {
    throw new Error(`report sections ${keys.join(',')} do not match the plan ${want.join(',')}`);
  }
  for (const n of keys) {
    const body = String(reports[n] || '');
    const heading = body.match(/^\s*## Report #(\d+):/);
    if (heading && Number(heading[1]) !== n) {
      throw new Error(`Report #${n} is headed "Report #${heading[1]}"`);
    }
    if (/Report #(?!\d)/.test(body)) throw new Error(`Report #${n} names a report with no number`);
  }
}

async function generateAllReports(data, apiKey) {
  // Fail closed before a single section is written or a single token is spent.
  assertReportInputsCoherent(data);

  // PescoDial (all four styles): its own section set (Brew's design), built inside
  // this generator so it passes the same gates as every other report.
  if (isPescoMedReport(data)) return generatePescoMedReport(data);

  // CRITICAL VALIDATION: Force diet to lowercase and log source
  const diet = (data.selectedProtocol || 'Carnivore').toLowerCase();
  console.log('========================================');
  console.log('FINAL DIET SELECTION:', diet);
  console.log('isPescatarian:', diet === 'pescatarian');
  console.log('========================================');

  console.log('=== GENERATE ALL REPORTS START ===');
  console.log('Session:', data.sessionToken?.substring(0, 20) + '...');
  console.log('Protocol:', data.selectedProtocol);
  console.log('>>> PERSONALIZATION DATA RECEIVED:');
  console.log('  - Name (firstName):', data.firstName);
  console.log('  - Name (lastName):', data.lastName);
  console.log('  - Allergies:', data.allergies);
  console.log('  - Avoid Foods:', data.avoidFoods);
  console.log('  - Health Conditions:', data.healthConditions);
  console.log('  - Diet:', data.selectedProtocol);
  const startTime = Date.now();

  const reports = {};

  try {
    // Section 1: Executive Summary (AI)
    console.log('>>> Section 1: Executive Summary - STARTING');
    const aiReports = await generateAIReports(data, apiKey);
    reports[1] = withConcernWarningFirst(aiReports.summary, deriveMedicalContext(data), data.macros);
    console.log('<<< Section 1: Executive Summary - DONE, length:', reports[1]?.length || 'NULL');

    // Section 2: Food Guide (Template)
    console.log('>>> Section 2: Food Guide - STARTING');
    reports[2] = await loadAndCustomizeTemplate('foodGuide', data);
    console.log('<<< Section 2: Food Guide - DONE, length:', reports[2]?.length || 'NULL');

    // Sections 3 and 4: the meal calendar and the grocery list derived from it.
    //
    // Both are quantitative and both are anchored on the protein target. When that
    // target is withheld they are replaced by the suppression notices, and no plan is
    // generated: see generateFullMealPlan(). The sections stay in place, with their
    // own headings, so the report still has thirteen of them in the same order.
    const suppressQuantities = deriveMedicalContext(data).restrictProteinTarget;

    console.log('>>> Section 3: Meal Calendar - STARTING' + (suppressQuantities ? ' (SUPPRESSED)' : ''));
    reports[3] = suppressQuantities
      ? buildSuppressedMealCalendarSection()
      : await loadAndCustomizeTemplate('mealCalendar', data);
    console.log('<<< Section 3: Meal Calendar - DONE, length:', reports[3]?.length || 'NULL');

    console.log('>>> Section 4: Shopping List - STARTING' + (suppressQuantities ? ' (SUPPRESSED)' : ''));
    reports[4] = suppressQuantities
      ? buildSuppressedGroceryListSection()
      : await loadAndCustomizeTemplate('shoppingList', data);
    console.log('<<< Section 4: Shopping List - DONE, length:', reports[4]?.length || 'NULL');

    // Section 5: Physician Consultation (Template)
    console.log('>>> Section 5: Physician Consultation - STARTING');
    reports[5] = await loadAndCustomizeTemplate('physicianConsult', data);
    console.log('<<< Section 5: Physician Consultation - DONE, length:', reports[5]?.length || 'NULL');

    // Section 6: Obstacle Protocol (AI)
    console.log('>>> Section 6: Obstacle Protocol - STARTING');
    reports[6] = aiReports.obstacle;
    console.log('<<< Section 6: Obstacle Protocol - DONE, length:', reports[6]?.length || 'NULL');

    // Section 7: Restaurant Guide (Template)
    console.log('>>> Section 7: Restaurant Guide - STARTING');
    reports[7] = await loadAndCustomizeTemplate('restaurant', data);
    console.log('<<< Section 7: Restaurant Guide - DONE, length:', reports[7]?.length || 'NULL');

    // Section 8: Science & Evidence (Template)
    console.log('>>> Section 8: Science & Evidence - STARTING');
    reports[8] = await loadAndCustomizeTemplate('science', data);
    console.log('<<< Section 8: Science & Evidence - DONE, length:', reports[8]?.length || 'NULL');

    // Section 9: Lab Monitoring (Template)
    console.log('>>> Section 9: Lab Monitoring - STARTING');
    reports[9] = await loadAndCustomizeTemplate('labs', data);
    console.log('<<< Section 9: Lab Monitoring - DONE, length:', reports[9]?.length || 'NULL');

    // Section 10: Electrolyte Protocol (Template)
    console.log('>>> Section 10: Electrolyte Protocol - STARTING');
    reports[10] = await loadAndCustomizeTemplate('electrolytes', data);
    console.log('<<< Section 10: Electrolyte Protocol - DONE, length:', reports[10]?.length || 'NULL');

    // Section 11: Timeline (Template)
    console.log('>>> Section 11: Timeline - STARTING');
    reports[11] = await loadAndCustomizeTemplate('timeline', data);
    console.log('<<< Section 11: Timeline - DONE, length:', reports[11]?.length || 'NULL');

    // Section 12: Stall Breaker (Template) — FAT LOSS ONLY.
    //
    // "What to do if weight loss stalls" is a fat-loss intervention, and its remedies
    // are "reduce added fat by 20%" and "track dairy and cut it by 50%". Printed under
    // a maintenance goal it contradicts the reader's own target and pushes them toward
    // a deficit they did not ask for. A 67-year-old maintenance customer at 120 lbs
    // received exactly this on 2026-09-07 alongside a page-one "1,463 (maintenance)".
    //
    // SUPPRESS, DO NOT SUBSTITUTE. A goal-appropriate replacement would be new
    // guidance nobody reviewed, so the section is omitted and the tracker moves up to
    // take its number. Several sections DO cross-reference the tracker (timeline,
    // science, food guide, the Report #1 prompt), so its number is never typed: it is
    // filled from cwReportSectionPlan() (2026-12-13).
    //
    // MAINTENANCE BY MEDICAL CONTEXT TOO (Brew, 2026-12-12). A fat-loss reader whose
    // calories applyCalorieGuidance() moved to maintenance (any declared medicine, a
    // heart or blood-pressure condition, kidney disease, pregnancy) was still told to
    // cut added fat by 20% and dairy by 50%, which rebuilds the deficit the report
    // removed for them. Gated on the same blunt signal that moved their calories,
    // never on a keyword list, and suppressed exactly like a non-loss goal.
    //
    // Both decisions live in cwReportSectionPlan(), and the stall section and the
    // tracker are filed under the number the plan gives them. Their headings and every
    // reference to them are filled from the same plan, so they cannot disagree.
    const plan = cwReportSectionPlan(data);
    if (plan.includes('stallBreaker')) {
      const n = plan.indexOf('stallBreaker') + 1;
      console.log(`>>> Section ${n}: Stall Breaker - STARTING`);
      reports[n] = await loadAndCustomizeTemplate('stallBreaker', data);
    } else {
      console.log(`>>> Stall Breaker SUPPRESSED (goal=${resolveGoal(data).key}, calorieGuidance=${deriveMedicalContext(data).calorieGuidance})`);
    }
    const trackerNumber = plan.indexOf('tracker') + 1;
    console.log(`>>> Section ${trackerNumber}: Progress Tracker - STARTING`);
    reports[trackerNumber] = await loadAndCustomizeTemplate('tracker', data);
    assertReportMatchesPlan(reports, plan);

    // THE RENDER-TIME CLAIM GATE. Reads back what was actually written, for every
    // section, before any of it can reach a reader.
    //
    // This exists because on 2026-09-08 two hardcoded strings in Report #5 put the
    // reader's own diagnosis into "I'm starting a therapeutic {{diet}} protocol to
    // address {{symptoms}}. This is evidence-based metabolic therapy". Prompt rules 11
    // and 12 could not reach it (it is a template, not a prompt), the classifier only
    // decides what sections may say rather than checking what they said, and the
    // fixture asserted the handout CONTAINED the symptom without asserting how. Three
    // layers, all looking somewhere else, all green.
    //
    // Checking the finished text is the one thing none of them did, and the finished
    // text is the only artifact a customer ever sees. It covers the live-written
    // sections too: if the model breaks rule 11, generation fails rather than shipping.
    enforceFoodExclusions(reports, data);
    const medCtx = deriveMedicalContext(data);
    for (const [num, body] of Object.entries(reports)) {
      assertReportCopyIsClean(`Report #${num}`, body, medCtx);
    }

    console.log('=== COMBINING SECTIONS ===');
    const sectionsWithContent = Object.values(reports).filter(s => s && s.length > 0);
    console.log('Total sections with content:', sectionsWithContent.length, '/ 13');
    console.log('Section sizes:', Object.entries(reports).map(([num, content]) =>
      `#${num}:${content?.length || 0}`
    ).join(', '));

    const duration = Date.now() - startTime;
    console.log('=== GENERATE ALL REPORTS COMPLETE ===');
    console.log('Total time:', duration, 'ms');

    return reports;
  } catch (error) {
    console.error('=== generateAllReports FAILED ===');
    console.error('Error:', error.message);
    console.error('Stack:', error.stack);
    throw error;
  }
}

/**
 * Generate AI-personalized reports (#1 and #6)
 */
/**
 * Generate a model-written section and CHECK IT before accepting it.
 *
 * The content gates fail closed, which is right: a report that promises an outcome or
 * argues with a clinician must not reach a reader. But a paying customer's report
 * dying because the model wrote "digestion often simplifies" on one run is not a good
 * outcome either, and it happened on the first run after the gates went in.
 *
 * So: check, and if it fails, ask again with the exact violation quoted. Bounded, and
 * still fails closed when the model will not comply. The retry is a convenience for
 * the customer; the gate is the thing that guarantees correctness.
 */
/** Everything this reader's report must leave out: allergies, avoid list, medical exclusions. */
function readerExclusions(data) {
  return parseFoodExclusions({
    allergies: data.allergies,
    avoidFoods: withMedicalFoodExclusions(statedAvoids(data), deriveMedicalContext(data)),
  });
}

/** Everything that is not beef. A Lion plan is beef, salt and water. */
const LION_AVOIDS = 'eggs, dairy, pork, poultry, lamb, fish, shellfish';

/**
 * What the reader told us not to feed them, from all three places they can say it: the
 * avoid box, the dairy question, and choosing Lion. Every food filter starts here.
 *
 * Until 2027-01-01 the dairy question was asked and never read, so "No dairy at all"
 * still got butter every day, and Lion plans were given eggs, butter and bacon.
 */
function statedAvoids(data) {
  const typed = (data.avoidFoods || data.foodRestrictions || '').toLowerCase();
  const parts = [typed];
  if (data.dairyTolerance === 'none') parts.push('dairy');
  if (data.dairyTolerance === 'butter-only') {
    // Typing "butter" in the avoid box beats the dropdown. When unsure, it is left out.
    const typedNoButter = isFoodExcluded('butter', parseFoodExclusions({ avoidFoods: typed }));
    parts.push(typedNoButter ? 'dairy' : 'dairy except butter');
  }
  if (/\blion\b/i.test(data.selectedProtocol || '')) parts.push(LION_AVOIDS);
  return parts.filter(Boolean).join(', ');
}

/**
 * THE LAST FOOD CHECK (Brew, 2027-01-01). Reads the finished food sections back. A meal,
 * grocery or food-list row naming an excluded food stops the report; a loose sentence is
 * taken out. Runs on every CW report, whichever function wrote the section.
 */
function enforceFoodExclusions(reports, data) {
  const ex = readerExclusions(data);
  if (!ex.any) return;
  const sections = cwReportSectionPlan(data);
  for (const key of ['foodGuide', 'mealCalendar', 'shoppingList', 'restaurant']) {
    const n = sections.indexOf(key) + 1;
    if (key !== 'restaurant') {
      for (const line of String(reports[n]).split('\n')) {
        if (!/^\s*(?:\||[-*] )/.test(line) || /^- (?:Lower|Higher)/.test(line)) continue;
        const hit = excludedFoodsIn(line, ex.terms);
        if (hit.length) throw new Error(`Report #${n} lists a food this reader ruled out`);
      }
    }
    reports[n] = removeExcludedFoods(reports[n], ex, { keepNotes: true });
  }
}

async function generateCheckedSection(apiKey, systemPrompt, userPrompt, maxTokens, label, medCtx, food = null) {
  let lastError = null;
  let usable = null; // clean copy whose only fault is a food this reader ruled out
  for (let attempt = 1; attempt <= 3; attempt++) {
    const correction = lastError
      ? `\n\nYOUR PREVIOUS ATTEMPT WAS REJECTED: ${lastError}\n` +
        'Rewrite it without that. Describe what people report and what varies, never ' +
        'what the reader will experience, and never argue a clinician out of a concern. ' +
        'Do not tell the reader that any number, target or plan is appropriate, safe, ' +
        'suitable or fine for them, and never present this way of eating as treating, ' +
        'addressing, healing or reversing anything they told us about.'
      : '';
    const text = await callClaudeAPI(apiKey, systemPrompt, userPrompt + correction, maxTokens);
    try {
      // The SAME four gates the finished report is held to. A section that would fail
      // at final assembly is re-asked here, where a retry still exists, instead of
      // failing a paid generation outright.
      assertReportCopyIsClean(label, text, medCtx);
      const problems = food ? foodProblemsIn(text, food.ex, food) : [];
      if (!problems.length) return text;
      usable = text;
      lastError = `it offers food this person cannot or will not eat, or that is not on their plan: ${problems.join(', ')}. ` +
        'Leave those foods out completely, including inside sauces and dressings.';
      console.warn(`[generateCheckedSection] ${label} attempt ${attempt} rejected: excluded food (${problems.length})`);
    } catch (err) {
      lastError = err.message;
      console.warn(`[generateCheckedSection] ${label} attempt ${attempt} rejected: ${err.message}`);
    }
  }
  // Three tries and it still names an excluded food: take those lines out, never ship them.
  if (usable) return removeExcludedFoods(usable, food.ex, food);
  throw new Error(`${label}: model would not produce acceptable copy after 3 attempts. Last: ${lastError}`);
}

async function generateAIReports(data, apiKey) {
  // The condition-claim gate needs the reader's declared context to know which terms
  // may not appear inside a treatment frame. Derived once, from the same function the
  // final assembly gate uses, so the retry and the final check judge identically.
  const medCtx = deriveMedicalContext(data);
  const food = {
    ex: readerExclusions(data),
    meatOnly: ['carnivore', 'strict carnivore', 'lion'].includes(String(data.selectedProtocol || 'Carnivore').toLowerCase()),
    ownWords: `${data.lifestyle || ''} ${data.biggestChallenge || ''} ${data.challenges || ''} ${data.additionalNotes || ''}`,
  };

  // Report #1: Executive Summary
  const summaryPrompt = buildExecutiveSummaryPrompt(data);
  const summary = await generateCheckedSection(
    apiKey,
    buildExecutiveSummarySystemPrompt(data),
    summaryPrompt,
    2000,
    'Report #1',
    medCtx,
    food
  );

  // Report #6: Obstacle Override Protocol
  const obstaclePrompt = buildObstacleProtocolPrompt(data);
  const obstacle = await generateCheckedSection(
    apiKey,
    buildObstacleProtocolSystemPrompt(data),
    obstaclePrompt,
    2500,
    'Report #6',
    medCtx,
    food
  );

  return {
    summary: summary,
    obstacle: `## Report #6: Conquering Your Kryptonite\n\n${obstacle}`
  };
}

// ============================================================================
// 6. CLAUDE API WRAPPER
// ============================================================================

/**
 * Call Claude API with proper error handling
 *
 * SECURITY WARNING: Never log API keys or expose them in error messages.
 * Always pass credentials via secure headers, never in function parameters.
 * API keys should only be available in server environment variables.
 */
async function callClaudeAPI(apiKey, systemPrompt, userPrompt, maxTokens) {
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5-20251101',
        max_tokens: maxTokens,
        // Lowered from 1.0 (2026-09-07 safety remediation): these prompts carry the
        // medication guardrails, and max-entropy sampling is not what you want there.
        temperature: 0.4,
        system: systemPrompt,
        messages: [{
          role: 'user',
          content: userPrompt
        }]
      })
    });

    if (!response.ok) {
      const error = await response.json();
      // SECURITY: Never expose API key or sensitive data in error messages
      // Log safely without credentials
      console.error('Claude API error status:', response.status);
      throw new Error(`Claude API request failed with status ${response.status}`);
    }

    const result = await response.json();
    // The prompts forbid em dashes; the model still slips one in now and then. Empty
    // table cells (a dash alone between pipes) are left as they are.
    return String(result.content[0].text).replace(/([^\s|])[ \t]*\u2014[ \t]*(?=[^\s|])/g, '$1, ');
  } catch (error) {
    // SECURITY: Catch and sanitize errors to prevent credential exposure
    console.error('Claude API call failed');
    // Re-throw without exposing sensitive information
    throw new Error('Failed to generate report with AI service');
  }
}

// ============================================================================
// 7-10. SYSTEM PROMPTS AND USER PROMPTS
// ============================================================================

/**
 * Build system prompt for Executive Summary (Report #1)
 */
function buildExecutiveSummarySystemPrompt(data) {
  // Build list of foods to absolutely avoid
  let foodsToAvoid = [];

  if (data.allergies) {
    const allergiesList = data.allergies.toLowerCase().split(',').map(a => a.trim());
    foodsToAvoid.push(...allergiesList);
  }

  if (data.avoidFoods || data.foodRestrictions) {
    const avoidList = (data.avoidFoods || data.foodRestrictions || '').toLowerCase();
    if (avoidList) {
      const restrictions = avoidList.split(',').map(r => r.trim()).filter(r => r);
      foodsToAvoid.push(...restrictions);
      console.log(`[buildExecutiveSummarySystemPrompt] Foods to avoid: ${restrictions.join(', ')}`);
    }
  }

  foodsToAvoid = [...new Set([...foodsToAvoid, ...exclusionWords(readerExclusions(data || {}))])].filter(Boolean);
  const avoidListFormatted = foodsToAvoid.length > 0
    ? `\n\n⚠️ CRITICAL - FOODS THIS USER CANNOT/WILL NOT EAT:\n${foodsToAvoid.map(f => `- ${f}`).join('\n')}\n\nDO NOT RECOMMEND ANY OF THESE FOODS. PERIOD. This is non-negotiable.`
    : '';

  // Medication and medical-context guardrails live in api/medical-context.js so both
  // AI sections, in both generators, are governed by one rule set. These are the only
  // two sections that receive the reader's medication list.
  const medicalSafetyWarnings = buildMedicalSafetyRules(deriveMedicalContext(data));

  const consistencyRules = `

CONSISTENCY REQUIREMENTS:
1. Only reference information EXPLICITLY provided in user profile
2. DO NOT infer or assume past diet success/failure unless stated
3. DO NOT contradict information from other sections
4. If uncertain about user history, use general language ("many people find...")
5. Cross-check all claims against user profile data

HOUSE STYLE:
6. Never use an em-dash. Use a comma, a period, parentheses or a rewrite instead.
   This is a standing rule for everything this business publishes.`;

  // Build diet-specific food recommendations
  const diet = data.selectedProtocol || 'Carnivore';
  let dietSpecificGuidance = '';

  if (diet.toLowerCase() === 'pescatarian') {
    // Build safe fish list respecting allergies and avoidFoods
    const hasShellfishAllergy = (data.allergies || '').toLowerCase().includes('shellfish');
    const avoidFoods = (data.avoidFoods || '').toLowerCase();
    const safeFishList = [];
    if (!avoidFoods.includes('salmon')) safeFishList.push('salmon');
    if (!avoidFoods.includes('cod')) safeFishList.push('cod');
    if (!avoidFoods.includes('tuna')) safeFishList.push('tuna');
    if (!avoidFoods.includes('mackerel')) safeFishList.push('mackerel');
    if (!avoidFoods.includes('tilapia')) safeFishList.push('tilapia');
    // Sardines only if not in avoidFoods
    if (!avoidFoods.includes('sardine')) safeFishList.push('sardines');
    const safeFishText = safeFishList.length > 0 ? safeFishList.join(', ') : 'salmon, cod, tuna';

    const shellfishWarning = hasShellfishAllergy
      ? '\n- ⚠️ USER HAS SHELLFISH ALLERGY - NO shrimp, crab, lobster, oysters, clams, mussels, scallops'
      : '';

    dietSpecificGuidance = `
DIET PROTOCOL: PESCATARIAN
The user has selected a PESCATARIAN protocol. This means:
- PRIMARY proteins: Fish (${safeFishText})
- SECONDARY proteins: Eggs (if not allergic)
- ALLOWED fats: Butter, ghee, olive oil
- ABSOLUTELY NO: Beef, pork, chicken, lamb, or any land animal meat${shellfishWarning}

For "First Action Step", suggest:
- ${safeFishList[0] || 'Salmon'} fillets (fresh or frozen)
- Canned fish (${safeFishList.slice(0, 3).join(', ') || 'tuna, mackerel'})
- Eggs (if not allergic)
- Butter or ghee for cooking

DO NOT suggest ribeye, ground beef, bacon, chicken, or any meat.`;
  } else if (diet.toLowerCase() === 'lion') {
    dietSpecificGuidance = `
DIET PROTOCOL: LION DIET
The user has selected a LION DIET protocol. This means:
- ONLY beef, salt, and water
- No other meats, no dairy, no eggs
- Strictest elimination protocol

For "First Action Step", suggest:
- Ground beef (80/20)
- Ribeye or NY strip steaks
- Quality salt (Redmond Real Salt)
- Water

DO NOT suggest pork, chicken, fish, eggs, or dairy.`;
  } else if (diet.toLowerCase() === 'keto') {
    dietSpecificGuidance = `
DIET PROTOCOL: KETO
The user has selected a KETO protocol. This means:
- All animal proteins allowed (beef, pork, chicken, fish)
- Eggs and dairy allowed
- Low-carb vegetables allowed
- Focus on high fat, moderate protein, very low carb

For "First Action Step", suggest a mix of:
- Fatty meats (ribeye, ground beef, chicken thighs)
- Eggs
- Butter/ghee
- Low-carb vegetables (spinach, broccoli)`;
  } else {
    // Default Carnivore
    dietSpecificGuidance = `
DIET PROTOCOL: CARNIVORE
The user has selected a CARNIVORE protocol. This means:
- All animal proteins allowed (beef, pork, chicken, lamb, fish)
- Eggs allowed
- Dairy optional (butter, ghee, cheese if tolerated)
- No plant foods

For "First Action Step", suggest:
- Ribeye steaks or ground beef
- Eggs
- Butter for cooking
- Quality salt`;
  }

  // The suggested foods above are defaults; take out the ones this reader ruled out.
  dietSpecificGuidance = removeExcludedFoods(dietSpecificGuidance, readerExclusions(data));

  return `You are an expert nutritional and behavioral coach creating personalized Executive Summaries for diet protocols.

${dietSpecificGuidance}

TONE & STYLE:
- Direct, supportive, practical
- Acknowledge their specific situation and challenges
- Evidence-based but accessible
- Like a knowledgeable coach who understands their journey
- Avoid hype or unrealistic promises

OUTPUT FORMAT:
- Pure Markdown, no HTML
- No preamble or introduction
- Start directly with the report content

CONTENT REQUIREMENTS:
- Mission Brief (1-2 sentences): Why this protocol fits their situation
- Daily Targets: macros, calories and approach, EXACTLY as supplied in MACRO TARGETS above. If a target there says WITHHELD, state no figure for it and say the decision belongs with their doctor or renal dietitian. Never estimate, infer or reconstruct a withheld number
- Why This Protocol: Evidence that this works for their goal
- First Action Step: What to do TODAY (must respect diet protocol AND food preferences below)
- 30-Day Timeline: what people COMMONLY REPORT week by week. Individual responses
  vary and you must say so. Do NOT state what the reader's energy, digestion,
  bloating, mood, sleep, skin, hair or mental clarity will do: you do not know.
  Write "some people report", never "energy stabilizes" or "digestion simplifies".
  Point them at Report #${cwReportNumber('tracker', data)}, their own tracker, as the record of what changed for them.
- Biggest Challenge Addressed: Direct response to their stated concern
- Medical Disclaimer: Required at bottom

${avoidListFormatted}

${medicalSafetyWarnings}

${consistencyRules}

When recommending specific foods in "First Action Step" or anywhere else:
- MUST follow the diet protocol above (e.g., NO BEEF for Pescatarian)
- ONLY suggest proteins appropriate for their selected diet
- NEVER force-recommend foods from the avoid list
- ASK what proteins they prefer instead (they told us: ${data.additionalNotes ? data.additionalNotes.substring(0, 200) : 'no preferences stated'}...)
- Build shopping list around their actual preferences, not defaults`;
}

/**
 * Build system prompt for Obstacle Override Protocol (Report #6)
 */
function buildObstacleProtocolSystemPrompt(data) {
  // Build list of foods to absolutely avoid
  let foodsToAvoid = [];
  const diet = (data?.selectedProtocol || 'Carnivore').toLowerCase();
  const isPescatarian = diet === 'pescatarian';

  // For Pescatarian: automatically add all land meats to avoid list
  if (isPescatarian) {
    foodsToAvoid.push('beef', 'ribeye', 'ground beef', 'steak', 'chicken', 'bacon', 'pork', 'lamb', 'jerky');
  }

  if (data && data.allergies) {
    const allergiesList = data.allergies.toLowerCase().split(',').map(a => a.trim());
    foodsToAvoid.push(...allergiesList);
    // If shellfish allergy, add all shellfish items explicitly
    if (allergiesList.some(a => a.includes('shellfish') || a.includes('shrimp') || a.includes('crab'))) {
      foodsToAvoid.push('shrimp', 'crab', 'lobster', 'oysters', 'clams', 'mussels', 'scallops', 'shellfish');
    }
  }

  if (data && (data.avoidFoods || data.foodRestrictions)) {
    const restrictions = (data.avoidFoods || data.foodRestrictions).toLowerCase().split(',').map(r => r.trim());
    foodsToAvoid.push(...restrictions);
  }

  // Deduplicate
  foodsToAvoid = [...new Set(foodsToAvoid)];

  foodsToAvoid = [...new Set([...foodsToAvoid, ...exclusionWords(readerExclusions(data || {}))])].filter(Boolean);
  const avoidListFormatted = foodsToAvoid.length > 0
    ? `\n\n⚠️ CRITICAL - FOODS THIS USER CANNOT/WILL NOT EAT:\n${foodsToAvoid.map(f => `- ${f}`).join('\n')}\n\nDO NOT RECOMMEND ANY OF THESE FOODS WHATSOEVER.`
    : '';

  // Diet-specific guidance for AI
  let dietGuidance = '';
  if (['carnivore', 'strict carnivore', 'lion'].includes(diet)) {
    dietGuidance = `\n\nDIET PROTOCOL: ${diet === 'lion' ? 'LION (beef, salt and water only)' : 'CARNIVORE (animal foods only)'}\nNEVER suggest plant foods as food or snacks: no nuts, nut butter, vegetables, salad, pickles, olives, avocado or fruit.`;
  }
  if (isPescatarian) {
    dietGuidance = `\n\nDIET PROTOCOL: PESCATARIAN\nThis user ONLY eats fish, seafood, eggs, and dairy. NO land animal meat.\nWhen suggesting food tactics, ONLY use: salmon, tuna, cod, mackerel, eggs, butter.\nNEVER mention: ribeye, ground beef, steak, chicken, bacon, pork, lamb, or jerky.`;
  }

  // Medication and medical-context guardrails live in api/medical-context.js so both
  // AI sections, in both generators, are governed by one rule set. These are the only
  // two sections that receive the reader's medication list.
  const medicalSafetyWarnings = buildMedicalSafetyRules(deriveMedicalContext(data));

  const consistencyRules = `

CONSISTENCY REQUIREMENTS:
1. Only reference information EXPLICITLY provided in user profile
2. DO NOT infer or assume past diet success/failure unless stated
3. DO NOT contradict information from other sections
4. If uncertain about user history, use general language ("many people find...")
5. Cross-check all claims against user profile data

HOUSE STYLE:
6. Never use an em-dash. Use a comma, a period, parentheses or a rewrite instead.
   This is a standing rule for everything this business publishes.`;

  return `You are an expert behavioral psychologist and diet coach creating Obstacle Override Protocols.

TONE & STYLE:
- Compassionate but practical
- Acknowledge the challenge without judgment
- Provide specific, actionable tactics
- Empowering and motivational
- Direct and solution-focused

GENERATE:
1. IDENTIFYING THE ENEMY: Reframe their challenge psychologically
2. THE MINDSET SHIFT: Explain why they can overcome this
3. THE TACTICAL SOLUTION: 3-step protocol with specific actions
4. THE "BREAK GLASS" EMERGENCY PLAN: Backup tools (the 10-minute rule, a walk, a protein-first snack, etc.). Do NOT build a tactic around salt, electrolyte or supplement dosing — Report #10 owns that and it is gated on the reader's medical context.
5. COMMITMENT CONTRACT: They can sign to reinforce commitment

OUTPUT FORMAT:
- Pure Markdown, no HTML
- Direct, no preamble
- Tone is motivational but grounded in reality

${avoidListFormatted}
${dietGuidance}

${medicalSafetyWarnings}

${consistencyRules}

When suggesting food or nutrition tactics:
- RESPECT their food preferences and restrictions absolutely
- Never suggest foods from their avoid list
- If food is part of a tactic, use proteins/foods they actually want to eat`;
}

/**
 * Build prompt for Executive Summary
 */
function buildExecutiveSummaryPrompt(data) {
  const profile = buildProfile(data);
  return `Generate an Executive Summary for this person:\n\n${profile}`;
}

/**
 * Build prompt for Obstacle Override Protocol
 */
function buildObstacleProtocolPrompt(data) {
  return `Create an Obstacle Override Protocol for this challenge: "${data.biggestChallenge || 'Staying consistent with diet'}"\n\nContext: ${buildProfile(data)}`;
}

// ============================================================================
// 11. TEMPLATE LOADER
// ============================================================================

// ============================================================================
// KETO AND LOW CARB COPY FOR REPORTS #7 AND #12 (2026-12-12)
// ============================================================================
//
// Until 2026-12-12 the restaurant guide and the stall section had two branches,
// pescatarian and "everything else", so a Keto or Low Carb buyer was told to order
// three beef patties, pack beef jerky, "Trust Carnivore" and "Don't add carbs", and the
// stall section's hidden-carb check only looked at processed meat labels. Found by an
// outside audit of the sales cards (PR 203), which promised keto readers help with
// hidden carbs the report never gave.
//
// Wording is Sarah's (writer agent, 2026-12-12). No new numbers: the only reference
// point is the reader's own carb figure on page one. The sugar-alcohol clause is
// supported by doi:10.38212/2224-6614.3107 (polyols are partially digested) and
// doi:10.2337/diacare.13.7.733 (a maltitol-based sweetener still raised glucose).
//
// Packing items carry an allergen tag. A tagged item is dropped, never swapped, when
// the reader's allergies or avoid-list name it, and order lines that use eggs have
// Sarah's own egg-free line for an egg allergy.
const KETO_LOWCARB_COPY = {
  keto: {
    rule3Heading: 'Protein and Green Vegetables',
    rule3Line: 'A plain steak, chicken breast or piece of grilled fish with butter and a side of broccoli or salad is on almost every menu.',
    steakhouse: { order: 'Steak or grilled fish + butter + green vegetable or side salad', ask: 'Cooked in butter, no glaze or steak sauce, oil and vinegar on the side' },
    diner: {
      order: 'Eggs any style + bacon or sausage + sliced tomatoes instead of toast',
      ask: "No toast, no hash browns, and please don't add pancake batter to the omelet",
      eggFreeOrder: 'Burger patty or ham steak + bacon + side salad',
      eggFreeAsk: 'No bun, no toast, no hash browns, dressing on the side',
    },
    mexican: { order: 'Steak or chicken fajitas + guacamole + sour cream', ask: 'No tortillas, no rice or beans, and can the meat skip the sweet marinade?' },
    asian: { order: 'Grilled or steamed meat or fish + steamed vegetables', ask: 'Nothing breaded, sauce on the side, no sweet glaze or thick brown sauce' },
    mcdonalds: 'Double Quarter Pounder with Cheese, no bun, no ketchup, extra pickles and mustard',
    wendys: 'Baconator, no bun, no ketchup, keep the mayo',
    wendysEggFree: 'Baconator, no bun, no ketchup, no mayo, add mustard and pickles',
    chipotle: 'Salad bowl with steak or chicken, fajita vegetables, cheese, sour cream, guacamole and salsa verde. No rice, no beans, no corn salsa, and skip the vinaigrette because it is sweetened.',
    tacoBell: "A bowl with steak or chicken, no rice, no beans, extra lettuce, cheese, guacamole and sour cream. Skip the red and creamy sauces unless you've checked them.",
    packing: [
      ['Beef jerky or meat sticks, unsweetened (read the label, many brands add sugar)'],
      ['Single-serve olive packs'],
      ['Hard cheese, like aged cheddar or parmesan, in small portions', 'dairy'],
      ['Hard-boiled eggs in a small cooler bag', 'eggs'],
      ['Tuna pouches with a fork in your bag', 'tuna'],
      ['Nuts like macadamias or pecans, portioned into small bags before you leave', 'nuts'],
    ],
    diningClose: 'Most restaurant carbs hide in the sauce, not the steak. When you\'re not sure, ask for it on the side, and ask the server one plain question: "Is there any sugar, flour or cornstarch in this?"',
    stallChecks: [
      ['Real Stall or Normal Fluctuation?', 'Has the scale truly not moved for 7+ days? Have you stayed within your daily carb number from page one of this report every day, including weekends and meals out? Are you drinking enough water and getting your electrolytes? Weight moves up and down with water, salt and sleep. Wait 10-14 days before making changes.'],
      ['Carbs Hiding in Sauces, Dressings and Condiments', "These add up quietly. Ketchup, barbecue sauce, teriyaki, honey mustard, sweet chili sauce, bottled dressings and most marinades carry sugar, and many restaurant sauces are thickened with flour or cornstarch. Write down every sauce, dressing and condiment for 3 days, including restaurant meals. Then read the labels on what's in your fridge, or ask at the restaurant. Plain mustard, hot sauce, olive oil, vinegar, butter, salt and herbs are the easy ones to keep."],
      ['"Keto" and "Sugar-Free" Products', "A product labelled keto is still a processed food with a marketing label. Chips, crackers, bars, cookies and fat bombs sold as keto are the first thing to stop while you're stalled. Here's why. \"Net carbs\" is the company's own math, usually total carbs minus fiber and minus sugar alcohols. It is not an official label term, and some sugar alcohols, maltitol especially, are partly absorbed, so the net carb number on the front can be lower than what your body actually gets. Read the total carbs on the back, check the serving size, and be honest about how many servings you eat. For some people, sweeteners, including stevia, erythritol and maltitol, also keep cravings going even when the carb count looks small. You don't need a better substitute. A proper meal with enough protein, a little salt and some time is what quiets a craving."],
      ['Nut, Cheese and Cream Creep', "Each one is small. Together they are not. A handful of almonds becomes three, a spoon of peanut butter becomes a few from the jar, a splash of cream becomes a pour, and cheese shows up at every meal. Nuts and nut butters carry more carbs than most people expect, and they are easy to eat without noticing. Track every handful, spoonful and splash for 3 days. Then trim these extras first, before you shrink your actual meals. If you've been adding fat to hit a number, let the fat that comes with your meat, fish and eggs do most of the work instead."],
    ],
    stallClose: "Don't quit {{diet}} • Stay within your daily carb number and check the extras before you cut your meals • Stalls happen, and they usually pass",
  },
  lowcarb: {
    rule3Heading: 'Protein and Vegetables, Then One Small Starch',
    rule3Line: 'Build the plate around meat or fish and vegetables, then choose one small starchy side if it fits your daily carb number from page one of this report.',
    steakhouse: { order: 'Steak or grilled fish + butter + vegetable + a small baked potato or a few bites of the starch side', ask: 'Cooked in butter, sauce and dressing on the side, and you can skip the bread basket' },
    diner: {
      order: 'Veggie omelet + bacon + one slice of toast or a small side of home fries',
      ask: "Just one slice of toast, and please don't add pancake batter to the omelet",
      eggFreeOrder: 'Burger patty with lettuce and tomato + side salad + a small side of home fries',
      eggFreeAsk: 'No bun, dressing on the side, just a small scoop of home fries',
    },
    mexican: { order: 'Steak or chicken fajitas + guacamole + a small scoop of black beans', ask: 'Corn tortillas instead of flour, no rice, and no chips basket for me' },
    asian: { order: 'Grilled or stir-fried meat or fish + vegetables + a small scoop of steamed rice', ask: 'Nothing breaded, no sweet-and-sour, sauce on the side please' },
    mcdonalds: 'Quarter Pounder with Cheese, eaten open-faced with half the bun, no ketchup',
    wendys: "Dave's Single, no ketchup, keep the mayo, with a side salad instead of fries",
    wendysEggFree: "Dave's Single, no ketchup, no mayo, add mustard, with a side salad instead of fries",
    chipotle: 'Burrito bowl with steak or chicken, fajita vegetables, a small scoop of black beans or rice (pick one), salsa, cheese and guacamole. Skip the tortilla and the vinaigrette.',
    tacoBell: 'Crunchy tacos with steak or chicken, or a bowl with a small scoop of beans and no rice. Go easy on the creamy and sweet sauces.',
    packing: [
      ['Beef jerky or meat sticks, low sugar (read the label, some are close to candy)'],
      ['Cut vegetables like snap peas, cucumber and bell pepper'],
      ['Cheese sticks or small portions of hard cheese', 'dairy'],
      ['Hard-boiled eggs in a small cooler bag', 'eggs'],
      ['Tuna pouches with a fork in your bag', 'tuna'],
      ['Mixed nuts, portioned into small bags before you leave', 'nuts'],
    ],
    diningClose: "Low carb gives you room at a restaurant, so spend it on purpose. Pick your one starch, then ask for sauces and dressings on the side so the hidden carbs don't spend it for you.",
    stallChecks: [
      ['Real Stall or Normal Fluctuation?', 'Has the scale truly not moved for 7+ days? Have you stayed within your daily carb number from page one of this report most days, including weekends and meals out? Are you drinking enough water and getting your electrolytes? Weight moves up and down with water, salt and sleep. Wait 10-14 days before making changes.'],
      ['Portion Creep', 'Low carb leaves room for some starch, and that room tends to grow. The small scoop of rice becomes a bowl. One slice of toast becomes two, and then a sandwich at lunch too. A handful of nuts becomes a few, and a spoon of peanut butter becomes a few from the jar. For 3 days, write down every starchy side, piece of bread, piece of fruit, handful of nuts and spoon of nut butter. Then add them up against your daily carb number from page one of this report. Most people find the gap right here.'],
      ['Carbs Hiding in Sauces, Dressings and Condiments', 'Ketchup, barbecue sauce, teriyaki, honey mustard, sweet chili sauce, bottled dressings and most marinades carry sugar, and many restaurant sauces are thickened with flour or cornstarch. Flavored yogurt and coffee shop drinks belong on this list too. Write them down for the same 3 days and read the labels, or ask at the restaurant. Mustard, hot sauce, salsa, olive oil, vinegar, butter and herbs are the easy ones to keep.'],
      ['"Low Carb", "Sugar-Free" and "Net Carb" Labels', "A \"low carb\" bar or \"sugar-free\" product is still a processed food with a marketing label. \"Net carbs\" is the company's own math, usually total carbs minus fiber and minus sugar alcohols. It is not an official label term, and some sugar alcohols, maltitol especially, are partly absorbed, so the net carb number on the front can be lower than what your body actually gets. Read the total carbs on the back and check the serving size. For some people, sweeteners, including stevia, erythritol and maltitol, also keep cravings going, so these products are worth stopping while you're stalled rather than swapping for another brand. A proper meal with enough protein, a little salt and some time is what quiets a craving."],
    ],
    stallClose: "Don't quit • Don't drop whole food groups in frustration • Check your portions against your daily carb number, then give it time. Stalls happen, and they usually pass",
  },
};

/**
 * 'keto' | 'lowcarb' | null. Resolved through the diet profiles so 'Low Carb',
 * 'low-carb' and 'lowcarb' all land on the same copy. PescoDial's keto styles never
 * reach here (they have their own report) and resolve to their own keys anyway.
 */
function ketoLowCarbKey(data) {
  // dietProfile first: buildReportData() sets selectedProtocol to the content FAMILY,
  // which is 'Keto' for a Low Carb reader too, so it cannot tell the two apart.
  const key = (data && data.dietProfile && data.dietProfile.key)
    || resolveDietProfile(data && data.selectedProtocol).key;
  return key === 'keto' || key === 'lowcarb' ? key : null;
}

/** Which allergen tags the reader's allergies or avoid-list rule out. Fails toward dropping. */
function blockedFoodTags(data) {
  const text = `${data.allergies || ''} ${statedAvoids(data)}`.toLowerCase();
  return {
    eggs: /\begg/.test(text),
    dairy: /dairy|milk|lactose|casein|cheese/.test(text),
    nuts: /nut/.test(text),
    tuna: /tuna|fish|seafood/.test(text),
  };
}

/** Printed at the top of the restaurant guide for anyone who declared an allergy. */
const ALLERGY_DINING_NOTE =
  '**You told us about a food allergy.** We left those foods out of the orders below, but we ' +
  'can\'t see into a restaurant kitchen. Tell your server about your allergy every time, and ' +
  'ask about sauces, shared grills and fryers.';

function buildKetoLowCarbRestaurant(copy, data) {
  const blocked = blockedFoodTags(data);
  const noEggs = blocked.eggs;
  const packing = copy.packing
    .filter(([, tag]) => !tag || !blocked[tag])
    .map(([item]) => `* [ ] ${item}`)
    .join('\n');
  const dinerOrder = noEggs ? copy.diner.eggFreeOrder : copy.diner.order;
  const dinerAsk = noEggs ? copy.diner.eggFreeAsk : copy.diner.ask;
  const wendys = noEggs ? copy.wendysEggFree : copy.wendys;
  return `## Report #7: Dining Out & Travel Survival Guide\n\n*For {{firstName}} navigating the world on {{diet}}*\n\n## The Three Golden Rules\n\n### Rule #1: Be "That Person"\n- Your health comes first. Do not apologize for your dietary needs.\n\n### Rule #2: Beware the Seed Oils\n- Always ask: "What fat do you use for cooking?" Request butter, ghee, or olive oil.\n\n### Rule #3: When in Doubt, Order ${copy.rule3Heading}\n- ${copy.rule3Line}\n\n## Restaurant Strategy by Cuisine\n\n### Steakhouse / Seafood Restaurant\n- Order: ${copy.steakhouse.order}\n- Customization: "${copy.steakhouse.ask}"\n\n### Diner\n- Order: ${dinerOrder}\n- Customization: "${dinerAsk}"\n\n### Mexican\n- Order: ${copy.mexican.order}\n- Customization: "${copy.mexican.ask}"\n\n### Asian\n- Order: ${copy.asian.order}\n- Customization: "${copy.asian.ask}"\n\n## Fast Food Emergency Menu\n\n**McDonald's:** ${copy.mcdonalds}\n**Wendy's:** ${wendys}\n**Chipotle:** ${copy.chipotle}\n**Taco Bell:** ${copy.tacoBell}\n\n## Travel Packing\n${packing}\n\n${copy.diningClose}\n\n**Remember: Own your choices. Your health comes first.** 🍽️`;
}

function buildKetoLowCarbStallBreaker(copy) {
  const checks = copy.stallChecks
    .map(([title, body], i) => `### ${i + 1}. ${title}\n${body}`)
    .join('\n\n');
  return `## Report #{{stallReportNumber}}: The Stall-Breaker Protocol\n\n*What to do if weight loss stalls after Week 2*\n\n## Check These 4 Things (In Order)\n\n${checks}\n\n## Keep Going\n\n${copy.stallClose}`;
}

/** "fattier cuts like ribeye and ground beef", using only foods this reader can have. */
function exampleFoods(data, lead, foods, fallback) {
  const ex = readerExclusions(data);
  const ok = foods.filter(f => !excludedFoodsIn(f, ex.terms).length && !isFoodExcluded(f, ex)).slice(0, 2);
  return ok.length ? `${lead} ${ok.join(' and ')}` : fallback;
}
function exampleFats(data, fats) {
  const ex = readerExclusions(data);
  const lion = /\blion\b/i.test(data.selectedProtocol || '');
  return fats.filter(f => (!lion || f === 'tallow') && !isFoodExcluded(f, ex)).slice(0, 2).join(', ') || 'whatever fat you tolerate';
}

/**
 * Get template content (stub - will be embedded or fetched)
 */
function getTemplateContent(templateName, dietOrData) {
  const data = typeof dietOrData === 'string' ? { selectedProtocol: dietOrData } : (dietOrData || {});

  // DEBUG TRACING: Verify diet-aware gates are working
  const debugDiet = (data.selectedProtocol || 'Carnivore').toLowerCase();
  const debugIsPescatarian = debugDiet === 'pescatarian';
  console.log(`[DEBUG] Template Rendering - Diet: ${data.selectedProtocol}, isPescatarian: ${debugIsPescatarian}, templateName: ${templateName}`);

  const templates = {
    // Report #2: Food Guide - Conditional on diet type (now dynamically generated)
    foodGuide: generateDynamicFoodGuide(data.selectedProtocol, data),

    // Report #3: 30-Day Meal Calendar - DIET-AWARE
    mealCalendar: (() => {
      const diet = (data.selectedProtocol || 'Carnivore').toLowerCase();
      const isPescatarian = diet === 'pescatarian';
      const fattyProteinExamples = isPescatarian
        ? exampleFoods(data, 'fattier fish like', ['salmon', 'mackerel', 'sardines'], 'fattier cuts')
        : exampleFoods(data, 'fattier cuts like', ['ribeye', 'ground beef', 'lamb chops', 'salmon', 'duck'], 'fattier cuts');
      const cookingFatExamples = isPescatarian
        ? exampleFats(data, ['butter', 'olive oil', 'avocado oil'])
        : exampleFats(data, ['butter', 'tallow', 'lard', 'olive oil']);
      return `## Report #3: Your Custom 30-Day Meal Calendar\n\n*Protocol: {{diet}} | Budget Level: {{budget}} | Focus: {{goal}}*\n\n{{mealPlanMedicalNote}}\n\n{{mealFrequencyNote}}\n\n## A Note Before You Start\nFair warning: this calendar is repetitive. Somewhere around week two you may look at it and think, this again? Yes. On purpose. Deciding what to eat all day is exhausting, and a short, predictable grocery list is one less thing to think about. Boring, here, is a feature.\n\nIt's a starting framework, not a rulebook. An anchor, not a ceiling. Especially in the first week or two, your appetite may not line up with the portions listed. Some days you'll want less. Some days you'll be genuinely hungry, and on those days, eat. Nobody gets a prize for going to bed hungry because a calendar said so.\n\nNotice your hunger before meals, your fullness after, whether you feel satisfied, and how your energy holds. If you consistently need more or less than the plan lists, that's what tells you how to adjust it.\n\n## The Strategy\nThis plan rotates proteins for variety and simplicity. Cook proteins 2-3 times per week, mixing with different {{diet}}-appropriate options.\n\n**Note on Macros:** {{proteinPrecisionClaim}} Fat may vary ±20-30% based on protein choices, and ${fattyProteinExamples} naturally deliver more fat when portioned for protein. Adjust cooking fats (${cookingFatExamples}) up or down based on hunger and your body's response.\n\nEach week of this plan averages within 10% of your daily calorie number, estimated from the amounts printed here. A single day may come out over or under, so look at the week as a whole instead of adding up each day.\n\n{{mealCalendarWeeks}}\n\n## Substitution Guide\n{{substitutionGuide}}\n\n*This meal plan rotates proteins for variety while staying true to {{diet}}.* 🍽️`;
    })(),

    // Report #4: Weekly Shopping Lists
    shoppingList: `## Report #4: Your Weekly Grocery Lists

*Based on your custom {{diet}} meal plan*

> **⚠️ A Note on Grocery Pricing:** Food costs vary by region and season. Your "{{budget}}" setting controls the **types of cuts** recommended, not the final total.

## 🛒 "Week 0" Pantry Stock-Up
* [ ] Quality Salt (Redmond Real Salt or Maldon)
* [ ] Primary Cooking Fat ({{cookingFatRecommendation}})
* [ ] Food Storage Containers
* [ ] Basic Seasonings (if tolerated)

{{groceryWeeks}}

## 💡 Smart Shopping Tips
{{shoppingTips}}

**Pro tip:** {{proTip}}`,

    // Report #5: Physician Consultation Guide
    physicianConsult: `## Report #5: Physician Consultation Guide\n\n*For {{firstName}} to discuss with your doctor about {{diet}}*\n\n> **⚠️ MEDICAL DISCLAIMER:** This guide is educational. Never change medications without medical supervision. Always work with your doctor.\n\n{{medicalContextBanner}}\n\n---\n\n## SECTION 1: The Opening Script\n\n### The 2-Minute Pitch\n\n"Dr. [Name], I'm planning to change the way I eat to a {{diet}} diet, and I want your input before I start. {{symptomDisclosure}} I need your partnership in three areas:\n\n1. **Lab monitoring** - Baseline now, recheck at 8 weeks\n2. **Medication monitoring** - What you want me to watch, when to recheck, and how you would want to handle it if my numbers change\n3. **Advanced markers** - Looking beyond standard LDL to assess real cardiovascular risk\n\nI've prepared a one-page summary for you. Can we schedule an 8-week follow-up now?"\n\n### If They Raise a Concern\n\nUse Section 3 (Questions for Common Concerns) - find the concern that matches and ask the question next to it.\n\n---\n\n## SECTION 2: Advanced Bloodwork Markers\n\n### What a Standard Lipid Panel Does and Does Not Show\n\nA standard lipid panel measures LDL-C, not particle count. LDL-C and non-HDL-C are treatment targets in the current cholesterol guideline, and additional markers refine that picture rather than replace it. On {{diet}}, LDL-C sometimes rises. If yours does, that is a result to take to your doctor and ask how they read it, not one to explain away.\n\n### Request These Advanced Markers\n\n**1. ApoB (Apolipoprotein B)**\n- **What it measures:** Actual number of atherogenic particles\n- **Why it matters:** Better predictor than LDL-C for cardiovascular risk\n- **What people report:** varies. This does not tell you what your own result will be, and an ApoB result does not cancel an LDL-C result\n- **What to say:** \"Would an ApoB add useful information in my situation, or is LDL-C and non-HDL-C enough for how you assess my risk?\"\n\n**2. Triglyceride/HDL Ratio**\n- **What it measures:** Insulin resistance and small dense LDL particles\n- **Why it matters:** A commonly cited reference is a ratio under 2. What it means for you is your doctor's read, not this report's\n- **What people report:** varies. Your doctor interprets it alongside LDL-C and non-HDL-C\n- **What to say:** \"Do you use the triglyceride to HDL ratio, and would you want to track it for me?\"\n\n**3. CAC Score (Coronary Artery Calcium)**\n- **What it measures:** Actual arterial calcification (hard endpoint)\n- **Why it matters:** Direct measure of plaque burden\n- **What it does not measure:** soft, noncalcified plaque. A score of zero means no detectable calcium, which is reassuring but is not proof that there is no disease, and it does not make an LDL-C result irrelevant.\n- **What to say:** \"If my LDL is elevated, would a CAC score help you decide how aggressively to treat it, and how would you read a result of zero in my case?\"\n\n**4. Fasting Insulin & HOMA-IR**\n- **What it measures:** Insulin resistance (root cause of metabolic disease)\n- **Why it matters:** Standard glucose is a lagging indicator\n- **What people report:** varies. Ask your doctor what range they want for you\n- **What to say:** \"Can we measure fasting insulin? I want to track insulin resistance, not just glucose.\"\n\n### The Key Markers Table\n\n| Marker | Common reference | Why it matters | Who sets your number |\n|--------|---|---|---|\n| LDL-C | see your doctor | A treatment target in the current cholesterol guideline | Your doctor |\n| Non-HDL-C | see your doctor | A treatment target alongside LDL-C | Your doctor |\n| ApoB | <130 mg/dL | Can refine risk in selected people | Your doctor |\n| Lp(a) | once in a lifetime | Inherited risk, usually measured once | Your doctor |\n| CAC Score | N/A | Can reclassify risk. Zero means no detectable calcium, not no disease | Your doctor |\n| Fasting Insulin | <10 μIU/mL | Insulin resistance | Your doctor |\n| hs-CRP | <3 mg/L | Inflammation | Your doctor |\n\nThis report does not set targets for any of these. It exists so you can ask your doctor how they read yours.\n\n---\n\n## SECTION 3: Questions for Common Concerns\n\nIf your clinician raises one of these, it is a reasonable thing for them to raise. The point of this section is to give you a question that keeps the conversation going, not an argument that ends it.\n\n### If they raise cholesterol\n\n\"I understand the concern. Can we do three things?\n\n1. **Baseline labs now**, including whatever lipid panel you would normally order\n2. **Recheck at 8 weeks**, and I will change what I am doing if you think I should\n3. **Tell me your thresholds** - which numbers would make you want me to stop\n\nIf some markers improve but my LDL-C rises, how do you weigh that, and what would you want to do about it?\"\n\n### If they raise fibre or vitamins\n\n\"That is worth checking rather than assuming. A 2026 review of the carnivore research flagged possible shortfalls in vitamin C, vitamin D, calcium, magnesium, iodine and fibre.\n\nCan we test my micronutrient levels at baseline and at 8 weeks? If I show deficiencies, I will adjust, and I would like your advice on how.\"\n\n### If they raise your kidneys\n\n\"That is a fair thing to check, and I would rather measure it than argue about it. Can we monitor:\n\n- **Creatinine & eGFR** (kidney function)\n- **Albumin/Creatinine ratio** (kidney damage marker)\n\nCan we take a baseline now and recheck it, and can you tell me what change in those numbers would mean I should stop?\"\n\n{{proteinTargetNote}}\n\n### If they raise carbohydrates and brain function\n\n\"The brain can use ketones, which the liver makes from fat, and ketogenic diets are used clinically in epilepsy. That is evidence about ketogenic diets, and I am not assuming it transfers to eating this way.\n\nCan we track my cognitive function and energy levels? If I report brain fog, fatigue or declining performance, I will reconsider.\"\n\n### When to Seek a Second Opinion\n\nIf you feel your concerns are not being heard, you can ask questions, request clarification, or seek a second opinion from another qualified clinician. That is a normal part of medical care, not a confrontation.\n\n**Reasonable things to ask for:**\n- Baseline labs before you start, so there is something to compare against later\n- A clear explanation of which markers concern your doctor, and why\n- An agreed monitoring schedule while you make a dietary change\n\nDecisions about medications, treatment and testing should be made with your healthcare professional.\n\n---\n\n## SECTION 4: Medications\n\n> **Medication changes are your prescriber's decision, not ours.** Our job is what to measure and what to ask.\n\nA {{diet}} diet can change blood glucose, blood pressure and thyroid labs, sometimes within weeks. That is exactly why this guide exists: so your doctor knows what you are doing and can monitor you properly.\n\n**Bring your current medication list to the appointment and ask:**\n- Which of my medications could be affected if my glucose, blood pressure or weight changes?\n- What should I monitor at home, how often, and what readings should prompt me to call you?\n- When would you like to recheck my labs?\n- If something does need to change, how would you want to do it?\n\n**Do not change a dose, skip a dose, or stop a medication on your own.** If you notice dizziness, shaking, sweating, confusion, unusual fatigue or any symptom that worries you, contact your doctor or seek urgent care.\n\n## SECTION 5: If You Want a Second Opinion\n\n### Signs the Conversation Is Not Working\n\nIf you consistently cannot get answers to reasonable questions, it is fair to seek a second opinion:\n\n- You cannot get baseline labs ordered, or get the results explained\n- Your questions about monitoring go unanswered\n- You do not feel able to raise concerns at all\n\nSeeking a second opinion is not the same as ignoring medical advice. Keep a prescribing clinician involved either way.\n\n### What a Good Consultation Looks Like\n\nThis is about the quality of the conversation, not about whether the clinician agrees with your diet. A clinician who has concerns and monitors you carefully is doing their job.\n\n- They explain their reasoning, including what worries them and why\n- They order the labs they think are needed and go through the results with you\n- They tell you which numbers would change their advice\n- You can raise a concern or disagree without the conversation shutting down\n- They are clear about what is established and what is uncertain\n\n### Finding Another Clinician\n\nLook for someone qualified to manage your whole situation, not someone selected for agreeing with a particular way of eating. A clinician chosen because they will approve of your diet is not a second opinion.\n\n- Ask your current practice for a referral, or ask about seeing a registered dietitian\n- Your insurer or national health service directory can list clinicians taking new patients\n- If a specific concern is driving this, ask for the relevant specialist: endocrinology, cardiology, nephrology, or whatever fits\n\n**What to ask a new clinician:**\n\n1. \"Here is what I am eating and why. What would you want to monitor?\"\n2. \"What would you need to see before you were comfortable, and what would worry you?\"\n3. \"How would you like to follow this up, and how often?\"\n\n---\n\n## SECTION 6: Comprehensive Lab Monitoring Schedule\n\n### Baseline Labs (Week 0 - Before Starting {{diet}})\n\n**Metabolic Panel:**\n- [ ] Fasting Glucose\n- [ ] Fasting Insulin (critical for tracking insulin resistance)\n- [ ] HbA1c (3-month glucose average)\n- [ ] HOMA-IR (calculated from glucose + insulin)\n\n**Lipid Panel (Standard):**\n- [ ] Total Cholesterol\n- [ ] LDL-C\n- [ ] HDL-C\n- [ ] Triglycerides\n- [ ] **Calculate Trig/HDL ratio** (divide Trig by HDL)\n\n**Advanced Lipids (Request if possible):**\n- [ ] ApoB (used selectively in current guidance to refine risk, ask if it applies to you)\n- [ ] LDL Particle Number (LDL-P)\n- [ ] LDL Particle Size (small vs large)\n\n**Cardiovascular Risk:**\n- [ ] hs-CRP (high-sensitivity C-reactive protein - inflammation marker)\n- [ ] **CAC Score** (Coronary Artery Calcium scan - your doctor decides whether your risk profile warrants one)\n\n**Kidney & Liver Function:**\n- [ ] Creatinine\n- [ ] eGFR (estimated glomerular filtration rate)\n- [ ] BUN (blood urea nitrogen)\n- [ ] ALT (alanine aminotransferase)\n- [ ] AST (aspartate aminotransferase)\n- [ ] Albumin\n\n**Micronutrients:**\n- [ ] Vitamin D (25-hydroxy)\n- [ ] Vitamin B12\n- [ ] Magnesium (RBC magnesium preferred over serum)\n- [ ] Iron panel (ferritin, TIBC, serum iron, transferrin saturation)\n\n### Week 8 Recheck (Comprehensive Follow-Up)\n\n**Repeat ALL baseline labs** to assess metabolic response\n\n**Movement people sometimes report. None of this is a prediction about you, and none of these are targets set for you:**\n\nSometimes lower: fasting glucose, fasting insulin, HbA1c, triglycerides, hs-CRP, ALT and AST.\n\nSometimes higher: HDL.\n\nSometimes higher: LDL-C, and total cholesterol with it. Ask your doctor how they read that alongside everything else. It is not a number this report can interpret for you.\n\n**What to do with a mixed result:** if some markers improve and LDL-C rises, that is a question for your doctor, not one this report can answer. LDL-C and non-HDL-C are still treatment targets in the current cholesterol guideline, and a favourable triglyceride or HDL number does not cancel a rising LDL-C. Take the full panel to your appointment and ask how they read it together.\n\n### Ongoing Labs (Beyond Week 8)\n\n- **Week 12-16:** Optional extended monitoring\n- **Yearly:** Full lipid panel, fasting glucose, insulin, HbA1c, kidney/liver function, micronutrients, TSH\n- **Every 2-5 years:** CAC score (if previous score >0)\n\n---\n\n## SECTION 7: The One-Page Doctor Handout\n\n**Print this and bring to your appointment**\n\n---\n\n### ONE-PAGE PHYSICIAN CONSULTATION GUIDE\n\n**Patient:** {{firstName}}\n**Protocol:** {{diet}} Metabolic Intervention\n**Duration:** 8-week monitored trial\n**Date:** {{currentDate}}\n\n**Conditions the patient reported:** {{conditionsList}}\n**Patient-reported symptoms/concerns:** {{symptomsList}}\n**Medications the patient reported:** {{medicationsList}}\n\n*These lists are self-reported into an online questionnaire and have not been verified. They are the patient's own words, not a diagnosis made by this report. Please confirm them against your own record.*\n\n---\n\n#### PATIENT REQUEST:\n\nI am planning to start a **{{diet}}** diet.\n\n{{symptomDisclosure}}\n\nI am requesting:\n1. **Baseline comprehensive labs** (see list below)\n2. **8-week recheck labs**, and your assessment of whether anything in my treatment needs to change\n3. **Partnership in monitoring** - I will report any adverse symptoms immediately\n\n---\n\n#### BASELINE LABS REQUESTED (Week 0):\n\n**Metabolic:** Fasting Glucose, Fasting Insulin, HbA1c, HOMA-IR\n**Lipids:** Total Chol, LDL, HDL, Triglycerides, **ApoB** (if available)\n**Inflammation:** hs-CRP\n**Kidney:** Creatinine, eGFR, BUN\n**Liver:** ALT, AST, Albumin\n**Micronutrients:** Vitamin D, B12, Magnesium, Iron Panel\n**Ask about:** CAC Score, if your doctor thinks your risk profile warrants one\n\n---\n\n#### WEEK 8 RECHECK LABS:\n\n**Repeat all baseline labs** to assess metabolic response\n\n---\n\n#### MEDICATION MONITORING (if applicable):\n\n**I will contact you immediately if:**\n- Blood glucose <70 mg/dL (hypoglycemia)\n- Blood pressure <90/60 mmHg (hypotension)\n- Severe fatigue, dizziness, confusion, chest pain\n- Any other concerning symptoms\n\n---\n\n#### EVIDENCE NOTE:\n\nThis section separates two different bodies of research on purpose.\n\n**Carbohydrate-restricted and ketogenic diets:** studied in randomised trials, including in type 2 diabetes and metabolic syndrome.\n\n**Strict carnivore diets:** a 2026 scoping review (Nutrients) identified nine human studies, mostly case reports, case series, modelling analyses and surveys. No randomised controlled trials, no long-term cohorts, no hard endpoint data. The review judged the evidence very limited, and noted possible shortfalls in vitamin C, vitamin D, calcium, magnesium, iodine and fibre, and raised LDL-C and total cholesterol.\n\nThe patient is not claiming that trial results from the first group apply to the second. This handout exists so the diet is monitored, not to argue that it is proven.\n\n**Patient commitment:** I, {{firstName}} {{lastName}}, will adhere strictly to protocol, monitor daily, and report any adverse effects immediately.\n\n---\n\n**Patient Signature:** ___________________________                    **Date:** __________\n\n---\n\n## SECTION 8: After Your Appointment\n\n### If Your Doctor Agreed to Monitor You ✅\n\n**Immediate Actions:**\n1. [ ] Schedule Week 8 follow-up appointment NOW (before you leave office)\n2. [ ] Get lab orders and complete baseline labs within 48 hours\n3. [ ] Request copies of all lab results (you own your medical records)\n4. [ ] Create a tracking spreadsheet or use app\n5. [ ] Start {{diet}} protocol after baseline labs are complete\n\n**Daily Monitoring (Weeks 0-8):**\n- [ ] Weight (morning, after bathroom) - Log in tracker\n- [ ] Blood glucose (if diabetic/pre-diabetic) - 2-3x daily\n- [ ] Blood pressure (if on BP meds) - Morning + evening\n- [ ] Symptoms: Energy, mood, cravings, digestion - Rate 1-10 daily\n- [ ] Medication changes - Log every adjustment with date/time/reason\n\n**Emergency Contacts:**\n- **Low blood glucose:** a reading under 70 mg/dL, or symptoms of a low (shaking, sweating, confusion, sudden hunger), means follow the hypoglycemia plan your own doctor gave you and call them. If you do not have one and you take any glucose-lowering medication, ask for one before you start this diet. **Call 911 for confusion that is not clearing, seizure, or loss of consciousness.**\n- **Fainting, or a blood pressure reading far below your normal:** lie down and call your doctor. Do not treat it with salt or salted water.\n- **Chest pain**: Call 911 immediately\n\n### If You Did Not Get the Answers You Needed\n\n**You still have options, and none of them mean going it alone:**\n\n- **Ask for a follow-up appointment.** \"I have three specific questions about monitoring\" often changes the conversation.\n- **Request a referral** to a dietitian, endocrinologist or cardiologist, depending on what concerns you.\n- **Seek a second opinion** from another qualified clinician. Bring your labs and this guide.\n\nWhatever you decide, keep a prescribing clinician involved. Decisions about medications, treatment and testing should be made with your healthcare professional.\n\n**Most doctors will work with you if you come prepared, ask specific questions, and commit to monitoring.**`,

    // Report #7: Restaurant & Travel Guide - DIET-AWARE
    restaurant: (() => {
      const klKey = ketoLowCarbKey(data);
      if (klKey) return restaurantForReader(buildKetoLowCarbRestaurant(KETO_LOWCARB_COPY[klKey], data), readerExclusions(data), data.selectedProtocol, ALLERGY_DINING_NOTE);
      const diet = (data.selectedProtocol || 'Carnivore').toLowerCase();
      const hasEggAllergy = (data.allergies || '').toLowerCase().includes('egg');
      const hasShellfishAllergy = (data.allergies || '').toLowerCase().includes('shellfish');
      const avoidFoods = (data.avoidFoods || '').toLowerCase();
      const isPescatarian = diet === 'pescatarian';

      // Diet-specific dining options
      let dinerOrder, mcdonaldsOrder, wendysOrder, chipotleOrder, tacoBellOrder;
      let steakhouseOrder, mexicanOrder, asianOrder;
      let travelPacking;
      let goldenRule3;

      if (isPescatarian) {
        // Pescatarian: Fish, seafood, eggs - NO beef, chicken, bacon, jerky
        dinerOrder = hasEggAllergy ? 'Grilled fish + side salad' : 'Grilled fish + eggs + side salad';
        mcdonaldsOrder = hasEggAllergy ? 'Filet-O-Fish (no bun) x2' : 'Filet-O-Fish (no bun) + scrambled eggs';
        wendysOrder = 'Side salad + eggs (if available) or skip';
        chipotleOrder = 'Fish bowl (when available), otherwise sofritas bowl no rice/beans + guacamole';
        tacoBellOrder = 'Black bean bowl no rice + guacamole (limited options)';
        steakhouseOrder = 'Grilled salmon or fish of the day + butter + vegetable';
        mexicanOrder = 'Grilled fish tacos (no tortilla) + guacamole';
        asianOrder = 'Grilled salmon or tuna + steamed vegetables';
        goldenRule3 = 'A grilled fish fillet with butter is available at most restaurants.';

        // Build travel packing list respecting avoidFoods
        const travelItems = [];
        if (!avoidFoods.includes('tuna')) travelItems.push('Canned tuna in oil');
        if (!avoidFoods.includes('salmon')) travelItems.push('Smoked salmon packets');
        if (!avoidFoods.includes('sardine')) travelItems.push('Sardines canned in oil');
        if (!avoidFoods.includes('mackerel')) travelItems.push('Canned mackerel');
        travelItems.push('Macadamia nuts or pecans');
        travelItems.push('Hard cheese');
        travelItems.push('Salt packets');
        travelPacking = travelItems.map(item => `* [ ] ${item}`).join('\n');
      } else {
        // Carnivore/Lion: Beef, meat-based options (Keto and Low Carb returned above)
        dinerOrder = hasEggAllergy ? 'Burger (no bun) + bacon + extra patty' : 'Burger (no bun) + eggs + bacon';
        mcdonaldsOrder = hasEggAllergy ? '3x Beef Patties + cheese (no bun) + bacon' : '3x Beef Patties + cheese (no bun) + eggs + bacon';
        wendysOrder = "Dave's Single (no bun) + extra beef";
        chipotleOrder = 'Steak bowl, no rice, no beans';
        tacoBellOrder = 'Power Menu Bowl, no rice/beans';
        steakhouseOrder = 'Ribeye + butter';
        mexicanOrder = 'Carne asada, plain';
        asianOrder = 'Grilled beef or fish';
        goldenRule3 = 'A plain steak with butter is available almost everywhere.';
        travelPacking = `* [ ] Beef jerky (check sugar content)\n* [ ] Hard cheese\n* [ ] Sardines canned in oil\n* [ ] Salt packets`;
      }

      const guide = `## Report #7: Dining Out & Travel Survival Guide\n\n*For {{firstName}} navigating the world on {{diet}}*\n\n## The Three Golden Rules\n\n### Rule #1: Be "That Person"\n- Your health comes first. Do not apologize for your dietary needs.\n\n### Rule #2: Beware the Seed Oils\n- Always ask: "What fat do you use for cooking?" Request butter, ghee, or ${isPescatarian ? 'olive oil' : 'tallow'}.\n\n### Rule #3: When in Doubt, Order ${isPescatarian ? 'Fish' : 'Fish or Steak'}\n- ${goldenRule3}\n\n## Restaurant Strategy by Cuisine\n\n### ${isPescatarian ? 'Seafood Restaurant' : 'Steakhouse / Seafood Restaurant'}\n- Order: ${steakhouseOrder}\n- Customization: "Cooked in butter, no seed oils"\n\n### Diner\n- Order: ${dinerOrder}\n- Customization: "Cooked in butter, no seed oils"\n\n### Mexican\n- Order: ${mexicanOrder}\n- Customization: "No tortillas, no rice, cooked in butter"\n\n### Asian\n- Order: ${asianOrder}\n- Customization: "Cooked in butter, no sauce"\n\n## Fast Food Emergency Menu\n\n**McDonald's:** ${mcdonaldsOrder}\n**Wendy's:** ${wendysOrder}\n**Chipotle:** ${chipotleOrder}\n**Taco Bell:** ${tacoBellOrder}\n\n## Travel Packing\n${travelPacking}\n\n**Remember: Own your choices. Your health comes first.** 🍽️`;
      return restaurantForReader(guide, readerExclusions(data), diet, ALLERGY_DINING_NOTE);
    })(),

    // Report #8-13: Appendix Reports (Condensed)
    science: `## Report #8: The Science & Evidence\n\n*What the evidence can and cannot tell us about {{diet}}*\n\n## How to read this section\n\nThree different bodies of research get talked about as if they were one. They are not, and the difference matters when you are deciding what to do:\n\n- **Carbohydrate-restricted and ketogenic diets** have been studied in randomised trials, including for type 2 diabetes and metabolic syndrome.\n\n- **A strict carnivore diet** has not. A 2026 scoping review in Nutrients found nine human studies in total, mostly case reports, case series, modelling analyses and social media surveys. There were no randomised controlled trials, no long-term cohort studies, and no data on hard endpoints such as cardiovascular events or mortality. The review judged the overall quality of evidence to be very limited, because of small samples, short durations and missing control groups.\n\n- **Your own results** are the only evidence about you, which is what Report #{{trackerReportNumber}} is for.\n\nEvidence from ketogenic or low-carbohydrate studies cannot simply be assumed to apply to a strict {{diet}} diet. The diets are not the same, and nobody has run the trials that would settle it.\n\n## What the carnivore studies actually reported\n\nWithin those limits, individual publications have reported weight reduction, increased satiety, and changes in some inflammatory and metabolic markers. Those are reports, not findings that generalise, and the same review also identified potential risks: shortfalls in vitamin C, vitamin D, calcium, magnesium, iodine and fibre, and raised LDL cholesterol and total cholesterol.\n\nNone of this is a finding about you, your questionnaire answers, or anything you told us you are dealing with.\n\n## Why people choose {{diet}}\n\nThese are reasons people give, not health claims:\n\n1. **Simple to follow** - A short food list and no calorie counting\n2. **Satiating** - Protein and fat are filling, so many people stop tracking portions\n3. **Easy to shop for** - The same cuts, week after week\n\n## What to ask your clinician\n\n- Given my history, what would you want to monitor if I eat this way?\n- Which of my results would make you want me to stop or change something?\n- Is there anything in my record that makes this a bad idea for me specifically?\n\nWhat any of this does for a condition you are living with is a question for a clinician who treats it, not for this report.\n\n**Work with your doctor for personalized guidance.**`,

    labs: `## Report #9: Laboratory Reference Guide\n\n*Understanding your lab results on {{diet}}*\n\n{{medicalContextBanner}}\n\n## Common Reference Ranges, and Who Interprets Them\n\n### Glucose & Insulin\n| Marker | Common reference | Note |\n|--------|----------|---|\n| Fasting Glucose | 70-100 | This report does not set a personal target |\n| Fasting Insulin | <10 | Measures insulin sensitivity. Your target is your doctor's call |\n| HbA1c | <5.7% | 3-month glucose average. Your target is your doctor's call |\n\n### Lipids\n| Marker | Common reference | What people on this way of eating sometimes report | Note |\n|--------|----------|---|---|\n| LDL-C | set by your risk, not by a single cutoff | Sometimes higher | A treatment target in current guidance. Your number is your doctor's call |\n| Non-HDL-C | set by your risk | Follows LDL-C | A treatment target alongside LDL-C |\n| HDL | >40 | Sometimes higher | Interpretation is your doctor's |\n| Triglycerides | <150 | Sometimes lower | Interpretation is your doctor's |\n| hs-CRP | <1.0 | Sometimes lower | Interpretation is your doctor's |\n\n**On fasting glucose:** this report does not give you a fasting glucose target, and it deliberately does not tell you that lower is better. A fasting glucose under 70 mg/dL is hypoglycemia, and if you take insulin, metformin, a sulfonylurea or any other glucose-lowering medication, chasing a low number is a hazard rather than an achievement. Your target is your doctor\u2019s call. Ask them what yours is.\n\n## What to Expect After 8 Weeks\n\nResults vary between people. Some report movement in HbA1c, glucose, triglycerides, hs-CRP or HDL. LDL-C sometimes rises, and that is one of the things to take to your doctor rather than interpret yourself.\n\n**Ask your doctor:** How do you read my LDL-C and non-HDL-C together, and would ApoB, Lp(a) or a CAC score change how you assess my risk?`,

    // Report #10: Electrolyte Protocol.
    // The body is built in replacePlaceholders() from the reader's declared
    // conditions and medications (api/medical-context.js). getTemplateContent() is
    // called without `data` for this template, so the placeholder is the seam.
    electrolytes: `## Report #10: The Electrolyte Protocol\n\n*Managing sodium, potassium, and magnesium on {{diet}}*\n\n{{medicalContextBanner}}\n\n## Why Electrolytes Matter\n\nOn {{diet}}, your body releases water and electrolytes more rapidly. This causes "keto flu" (headache, fatigue) in Week 1-2.\n\n{{electrolyteProtocol}}`,

    timeline: `## Report #11: The Adaptation Timeline\n\n*What people commonly report, week by week, on {{diet}}*\n\n## Week 1: Starting Out\n\n**Days 1-3:** Some early weight loss is mostly water, and that part is common. How you feel in these first days varies a lot from person to person.\n\n**Days 4-7:** Some people hit a rough patch in the first week. Others barely notice one. Both are normal.\n\n**Action:** Eat normally and stay hydrated. For electrolytes, follow Report #10, the section that knows what you told us about your health.\n\n## Week 2: The Adjustment Window\n\n**Days 8-10:** If you're going to feel off, this is a stretch where people often report it.\n\n**Days 11-14:** Some people start to feel steadier here. Others need longer, and that's not a sign you're doing it wrong.\n\n**Action:** Keep meals simple and keep following Report #10. Write down how you actually feel each day in Report #{{trackerReportNumber}}, your 30-Day Symptom and Progress Tracker. If you feel genuinely unwell, that's a conversation with your doctor, not something to wait out.\n\n## Week 3: Checking In\n\n**Days 15-21:** Some people report things like steadier energy or hunger that's easier to predict by now. Plenty of people don't notice much yet.\n\n**Action:** Keep logging in your tracker. What you write down is more reliable than what you remember.\n\n## Week 4: Taking Stock\n\n**Days 22-30:** Some people say {{diet}} feels routine by this point. For others it still takes planning, and that's a normal place to be at day 30.\n\n**Action:** Read back through your tracker and see what actually changed for you.\n\n**Adaptation isn't a schedule. This is a rough map of what people commonly report, and your own notes in Report #{{trackerReportNumber}} are the only version that's about you.**`,

    stallBreaker: (() => {
      const klKey = ketoLowCarbKey(data);
      if (klKey) return buildKetoLowCarbStallBreaker(KETO_LOWCARB_COPY[klKey]);
      const diet = (data.selectedProtocol || 'Carnivore').toLowerCase();
      const isPescatarian = diet === 'pescatarian';
      const naturalFatSource = isPescatarian ? "fish's natural fat" : "meat's natural fat";
      const plainProteinAdvice = isPescatarian ? 'Switch to plain fish and eggs' : isFoodExcluded('cheese', readerExclusions(data)) ? 'Switch to plain meats' : 'Switch to plain meats and dairy';
      const processedFoodCheck = isPescatarian ? 'processed fish, supplements, condiments' : 'processed meats, supplements, condiments';
      const trustMessage = isPescatarian ? 'Trust Pescatarian' : 'Trust Carnivore';
      return `## Report #{{stallReportNumber}}: The Stall-Breaker Protocol\n\n*What to do if weight loss stalls after Week 2*\n\n## Check These 4 Things (In Order)\n\n### 1. Real Stall or Normal Fluctuation?\n- It's been 7+ days with no weight loss?\n- You've been strict on {{diet}}?\n- You're drinking water and getting electrolytes?\n\nWait 10-14 days before making changes.\n\n### 2. Dairy Creep\nSmall amounts of cheese/cream add 1000+ calories.\n- Are you adding butter to everything? Using cream in coffee?\n- Solution: Track dairy for 3 days, reduce by 50%\n\n### 3. Too Much Fat\n{{diet}} is high-fat, but not unlimited.\n- How many grams of fat daily? Are you adding excessive cooking fat?\n- Solution: Reduce added fat by 20%, let ${naturalFatSource} be primary\n\n### 4. Hidden Carbs\n- Check labels on ${processedFoodCheck}\n- Solution: ${plainProteinAdvice}\n\n## Keep Going\n\nDon't quit {{diet}} • Don't add carbs • ${trustMessage}. Stalls are temporary`;
    })(),

    tracker: `## Report #{{trackerReportNumber}}: 30-Day Symptom & Progress Tracker\n\n*Track what matters: How you FEEL, not just the scale*\n\n## How to Use This Tracker\n\n1. Weigh yourself (morning, after bathroom)\n2. Rate energy (1-10)\n3. Rate mood (1-10)\n4. Note digestion quality\n5. Track non-scale victories (NSVs)\n\n## Daily Tracker\n\n| Day | Weight | Energy | Mood | Digestion | NSVs |\n|-----|--------|--------|------|-----------|------|\n| 1 | ___ | ☐☐☐☐☐ | ☐☐☐☐☐ | Good/OK/Bad | |\n| 7 | ___ | ☐☐☐☐☐ | ☐☐☐☐☐ | Good/OK/Bad | |\n| 15 | ___ | ☐☐☐☐☐ | ☐☐☐☐☐ | Good/OK/Bad | |\n| 30 | ___ | ☐☐☐☐☐ | ☐☐☐☐☐ | Good/OK/Bad | |\n\n## Symptom Checklist\n\n| Symptom | Week 1 | Week 2 | Week 3 | Week 4 |\n|---------|--------|--------|--------|--------|\n| Brain fog | ☐ | ☐ | ☐ | ☐ |\n| Energy crashes | ☐ | ☐ | ☐ | ☐ |\n| Cravings | ☐ | ☐ | ☐ | ☐ |\n| Sleep quality | ☐ | ☐ | ☐ | ☐ |\n| Joint pain | ☐ | ☐ | ☐ | ☐ |\n| Bloating | ☐ | ☐ | ☐ | ☐ |\n| Mood | ☐ | ☐ | ☐ | ☐ |\n| Digestion | ☐ | ☐ | ☐ | ☐ |\n\n## End of 30 Days: Reflection\n\n**What improved the most?** _____________\n\n**What's still a challenge?** _____________\n\n**Continue {{diet}} past 30 days?** ☐ Yes ☐ Maybe ☐ No\n\n*Remember: This is YOUR data. Use it to make decisions about {{diet}}.*`
  };

  return templates[templateName] || '';
}

/**
 * Replace {{placeholder}} with actual user data
 */
/**
 * The "if you lack X, substitute with Y" line.
 *
 * Extracted from replacePlaceholders so the rule it enforces can be tested directly.
 * It could not be before: whether two grades of one food land next to each other in
 * planProteins depends on the meal rotation, so no fixture persona reliably exercised
 * it and tests/mutate.sh M17 survived against a live suite. A protection nothing
 * exercises is decoration.
 *
 * The rule: a substitution must be a DIFFERENT FOOD. "If you lack Grass-fed Ground
 * Beef, substitute with Ground Beef (80/20)" is not a substitution, it is the same
 * food at another grade (reported 2026-09-09).
 */
function buildSubstitutionGuide(planProteins, eggsInPlan) {
  if (!planProteins || planProteins.length === 0) {
    return '- Swap any protein in this plan for another you tolerate and enjoy.';
  }
  const [first, ...rest] = planProteins;
  const alternatives = distinctByBaseFood(rest)
    .filter(name => baseFoodKey(name) !== baseFoodKey(first))
    .slice(0, 3);
  const lines = [];
  if (alternatives.length) {
    lines.push(`- If you lack ${first}, substitute with ${alternatives.join(', ')}`);
  }
  lines.push('- Any protein in this plan can stand in for any other; match the portion size, not the cut');
  if (planProteins.length > 4) {
    lines.push(`- Your plan also uses ${planProteins.slice(4).join(', ')}, all interchangeable`);
  }
  if (eggsInPlan) lines.push('- Eggs can replace any protein meal if needed');
  return lines.join('\n');
}

function replacePlaceholders(template, data) {
  let result = template;

  // Derived once, at the top, because several substitutions below it (shopping tips,
  // the doctor-facing diet description) also have to know what the reader declared.
  const medicalContext = deriveMedicalContext(data);

  // Section numbers that move with the reader's section list (cwReportSectionPlan).
  // Filled FIRST, before any early return below can sweep them away. Filled only where
  // used: a reader with no stall section has no stall number, and cwReportNumber()
  // throws rather than invent one.
  if (result.includes('{{trackerReportNumber}}')) {
    result = result.replace(/\{\{trackerReportNumber\}\}/g, String(cwReportNumber('tracker', data)));
  }
  if (result.includes('{{stallReportNumber}}')) {
    result = result.replace(/\{\{stallReportNumber\}\}/g, String(cwReportNumber('stallBreaker', data)));
  }

  // First, handle conditional blocks: {{#if condition}} ... {{else if condition}} ... {{else}} ... {{/if}}
  result = result.replace(/\{\{#if\s+([^}]+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (match, condition, content) => {
    // Try to find else if blocks
    const elseIfRegex = /\{\{else\s+if\s+([^}]+)\}\}([\s\S]*?)(?=\{\{(?:else|\/if)\}\})/g;
    const elseRegex = /\{\{else\}\}([\s\S]*?)$/;

    let mainCondition = evaluateCondition(condition, data);
    if (mainCondition) {
      // Extract content before any else
      const beforeElse = content.split(/\{\{else\s+if|\{\{else\}\}/)[0];
      return beforeElse;
    }

    // Check else if blocks
    let elseIfMatch;
    let remaining = content;
    while ((elseIfMatch = elseIfRegex.exec(content)) !== null) {
      if (evaluateCondition(elseIfMatch[1], data)) {
        return elseIfMatch[2];
      }
    }

    // Check else block
    const elseMatch = content.match(/\{\{else\}\}([\s\S]*?)$/);
    if (elseMatch) {
      return elseMatch[1];
    }

    return ''; // No condition matched
  });

  // Date
  const currentDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  result = result.replace(/\{\{currentDate\}\}/g, currentDate);

  // Basic information
  // {{lastName}} was never registered, so the final unmatched-placeholder sweep
  // deleted it and the physician letter's signature block read "I, Linda , will
  // adhere strictly...". Collapse the full-name pair FIRST, before {{firstName}} is
  // substituted on its own, or the pair never matches.
  result = result.replace(/\{\{firstName\}\} \{\{lastName\}\}/g, [data.firstName, data.lastName].filter(Boolean).join(' ') || 'Friend');
  result = result.replace(/\{\{firstName\}\}/g, data.firstName || 'Friend');
  result = result.replace(/\{\{lastName\}\}/g, data.lastName || '');
  // Display capitalisation for the protocol name.
  //
  // Every template writes {{diet}} in heading and title-case positions:
  // "{{diet}} Target" in the markers table, "Before Starting {{diet}}", and
  // "**{{diet}} expectation:**". The fallback on this very line has always been the
  // capitalised 'Carnivore', so the templates were authored expecting a capitalised
  // value. The stored session value is lower case, which is why a real customer's
  // report read "carnivore Target" and "Before Starting carnivore" (found
  // 2026-09-09 while inspecting a delivered PDF).
  //
  // Capitalisation is applied for display only. calculateMacros() keeps its own
  // lower-cased copy for protocol matching, so this cannot affect any calculation.
  const dietDisplay = data.dietLabel || String(data.selectedProtocol || 'Carnivore')
    .trim()
    .replace(/\S+/g, w => w.charAt(0).toUpperCase() + w.slice(1)) || 'Carnivore';
  result = result.replace(/\{\{diet\}\}/g, () => dietDisplay);
  result = result.replace(/\{\{selectedProtocol\}\}/g, data.selectedProtocol || 'Carnivore');
  // Human label, never the raw enum. "Focus: gain" and "promising results for gain"
  // were both this line printing an internal token at the customer.
  result = result.replace(/\{\{goal\}\}/g, resolveGoal(data).label);
  result = result.replace(/\{\{budget\}\}/g, data.budget || 'Moderate');
  result = result.replace(/\{\{mealPrepTime\}\}/g, data.mealPrepTime || 'Some');
  result = result.replace(/\{\{weight\}\}/g, data.weight || '');

  // Diet-aware section headers for shopping list
  const proteinSectionHeaders = {
    'Pescatarian': '🐟 The Fishmonger & Protein',
    'Lion': '🐂 The Butcher (Beef Only)',
    'Keto': '🥩 Proteins',
    'Carnivore': '🥩 The Butcher',
    'Strict Carnivore': '🥩 The Butcher'
  };
  const proteinSectionHeader = proteinSectionHeaders[data.selectedProtocol] || '🥩 The Butcher';
  result = result.replace(/\{\{proteinSectionHeader\}\}/g, proteinSectionHeader);

  // Diet-aware shopping tips
  const diet = data.selectedProtocol || 'Carnivore';
  const budget = data.budget || 'moderate';
  let shoppingTips = '';
  let proTip = '';

  if (diet === 'Pescatarian') {
    if (budget === 'tight') {
      shoppingTips = 'Buy canned fish (salmon, sardines, mackerel) in bulk. Frozen fish fillets are often cheaper than fresh. Check ethnic grocery stores for better seafood prices.';
      proTip = 'Canned salmon and sardines are budget-friendly, shelf-stable, and packed with omega-3s. Stock up when on sale.';
    } else if (budget === 'moderate') {
      shoppingTips = 'Check seafood counter for daily specials. Buy whole fish for better value. Frozen wild-caught is often fresher than "fresh" farmed fish.';
      proTip = 'Buy fish in bulk when on sale and freeze in portion sizes. This reduces weekly shopping stress and ensures variety.';
    } else {
      shoppingTips = 'Source wild-caught fish from reputable fishmongers. Consider a seafood subscription box for variety. Look for sustainably sourced options.';
      proTip = 'Build relationships with local fishmongers for the freshest catches and insider tips on seasonal availability.';
    }
  } else if (diet === 'Lion') {
    if (budget === 'tight') {
      shoppingTips = "Buy whole sub-primals (brisket, chuck roll) and cut yourself. Ground beef in bulk is your best friend. Check for Manager's Special markdowns.";
      proTip = 'A chest freezer pays for itself quickly. Buy a quarter or half cow directly from a farm for the best per-pound price.';
    } else if (budget === 'moderate') {
      shoppingTips = 'Check store flyers for sales on steaks and roasts. Stock your freezer with discounted items. Buy ground beef in 5-10 lb packages.';
      proTip = 'Buy beef in bulk when on sale and freeze it. This reduces weekly shopping stress and saves money.';
    } else {
      shoppingTips = 'Source grass-fed beef directly from local farms. Consider a beef share or subscription. Prioritize quality over quantity.';
      proTip = 'Invest in a relationship with a local rancher for consistent quality and better pricing on premium cuts.';
    }
  } else if (diet === 'Keto') {
    if (budget === 'tight') {
      shoppingTips = 'Buy fatty cuts of meat (chicken thighs, ground beef, pork shoulder). Eggs are the cheapest high-quality protein. Frozen vegetables are nutritious and affordable.';
      proTip = 'Batch cook proteins and low-carb vegetables on the weekend. This saves time and money throughout the week.';
    } else if (budget === 'moderate') {
      shoppingTips = 'Check store flyers for sales. Mix premium and budget cuts for variety. Buy seasonal vegetables for better prices.';
      proTip = 'Buy proteins in bulk when on sale and freeze them. This reduces weekly shopping stress and saves money.';
    } else {
      shoppingTips = 'Buy from local farms, prioritize quality sources and grass-fed options. Choose organic vegetables when possible.';
      proTip = 'Quality fats (grass-fed butter, avocado oil, olive oil) are worth the investment for both taste and nutrition.';
    }
  } else {
    // Carnivore / Strict Carnivore
    if (budget === 'tight') {
      shoppingTips = "Look for Manager's Special markdowns, buy whole sub-primals, organ meats are super cheap and nutrient-dense.";
      proTip = 'Buy proteins in bulk when on sale and freeze them. This reduces weekly shopping stress and saves money.';
    } else if (budget === 'moderate') {
      shoppingTips = 'Check store flyers for sales, stock your freezer with discounted items.';
      proTip = 'Buy proteins in bulk when on sale and freeze them. This reduces weekly shopping stress and saves money.';
    } else {
      shoppingTips = 'Buy from local farms, prioritize quality sources and grass-fed options.';
      proTip = 'Build relationships with local farmers for the best quality meat and insider access to premium cuts.';
    }
  }
  // Do not send a reader shopping for a food their plan deliberately excluded.
  if (isFoodExcluded('organ meats', readerExclusions(data))) {
    shoppingTips = shoppingTips.replace(
      /,?\s*organ meats are super cheap and nutrient-dense\.?/i,
      '.'
    ).replace(/\.\.$/, '.');
  }
  result = result.replace(/\{\{shoppingTips\}\}/g, shoppingTips);
  result = result.replace(/\{\{proTip\}\}/g, proTip);

  // Cooking fat: the first ones on the list this reader can have.
  const readerFats = cookingFatsFor(readerExclusions(data), diet).map(f => f.name);
  const hasDairyFat = readerFats.includes('Butter') || readerFats.includes('Ghee');
  const cookingFatRecommendation = (hasDairyFat && diet !== 'Pescatarian'
    ? readerFats.filter(f => f === 'Butter' || f === 'Ghee') : readerFats.slice(0, 3)).join(' or ') || 'A fat you tolerate';
  result = result.replace(/\{\{cookingFatRecommendation\}\}/g, cookingFatRecommendation);

  // ---------------------------------------------------------------------------
  // Medical context. THIS is the fix for the report being condition-blind and
  // medication-blind: replacePlaceholders() is the one function every template
  // section passes through, and it always has the full user object. So the
  // classification happens once, here, and the sections that need it read it as
  // ordinary placeholders. No template parser change required.
  //
  // Before 2026-09-07 these two substitutions were computed and then discarded,
  // because {{conditions}} and {{medications}} appeared in zero templates.
  // ---------------------------------------------------------------------------
  const allergyText = data.allergies ? data.allergies : 'No known allergies';
  const conditionText = medicalContext.hasDeclaredConditions
    ? medicalContext.conditionsText
    : 'No significant health conditions';
  const medicationText = humanizeList(data.medications, 'Not taking medications');
  // Slug values ('brain-fog', 'weight-issues', 'none') used to render raw into the
  // physician-facing letter: "I'm starting a therapeutic Carnivore protocol to
  // address none."


  result = result.replace(/\{\{allergies\}\}/g, allergyText);
  result = result.replace(/\{\{conditions\}\}/g, conditionText);
  result = result.replace(/\{\{conditionsList\}\}/g, medicalContext.conditionsText);
  // Provenance matters on the doctor's sheet: this is what the patient typed, in
  // their words, and it is labelled as such rather than presented as a finding.
  result = result.replace(/\{\{symptomsList\}\}/g, medicalContext.symptomsText);
  // Disclosure, not purpose. See buildSymptomDisclosure() for the bypass this closes.
  result = result.replace(/\{\{symptomDisclosure\}\}/g, () => buildSymptomDisclosure(medicalContext));
  result = result.replace(/\{\{medications\}\}/g, medicationText);
  result = result.replace(/\{\{medicationsList\}\}/g, medicalContext.medicationsText);

  // The acknowledgement block, and the electrolyte section that is gated on it.
  const potassiumSource = (data.selectedProtocol || 'Carnivore').toLowerCase() === 'pescatarian'
    ? 'fish and eggs'
    : isFoodExcluded('eggs', readerExclusions(data)) ? 'meat' : 'meat and eggs';
  result = result.replace(/\{\{medicalContextBanner\}\}/g, () => buildMedicalContextBanner(medicalContext));
  result = result.replace(/\{\{electrolyteProtocol\}\}/g, () => buildElectrolyteProtocol(medicalContext, { potassiumSource }));
  result = result.replace(/\{\{proteinTargetNote\}\}/g, () => buildProteinTargetNote(medicalContext));
  // A reader we have just told "this report does not set a protein target for you"
  // must not then be told, two sections later, that their protein target is precisely
  // calculated. Removing the claim, not softening the number.
  // NOTE (2026-09-09): the restricted variant below is unreachable today. Its only
  // consuming template is the meal calendar, and that section is replaced wholesale by
  // the suppression notice for exactly the readers this branch is written for. Left in
  // place rather than deleted, because it is the correct string if the calendar ever
  // comes back for them; do not read it as something a renal customer receives.
  result = result.replace(/\{\{proteinPrecisionClaim\}\}/g, medicalContext.restrictProteinTarget
    ? 'This plan is built around ordinary portions, not around a protein target set for you. You reported kidney disease, and your protein intake is a question for your doctor or a renal dietitian. Take this plan to them before you follow it.'
    : 'Your protein targets are precisely calculated.');
  // Top of the meal plan: which number it is built on, then what was left out of it.
  result = result.replace(/\{\{mealPlanMedicalNote\}\}/g, () => [
    buildMealPlanNumberNote(medicalContext, data.macros, untilThenFoodExample(data, medicalContext)),
    buildMealPlanMedicalNote(medicalContext),
  ].filter(Boolean).join('\n\n'));

  // MEAL FREQUENCY DISCLOSURE. Printed whenever the two-meal structure was a default
  // rather than the reader's declaration, which today is every production report. The
  // glucose-medication paragraph is appended, never substituted: the plan and its
  // numbers are unchanged for that reader, and the point is who needs to know before
  // they decide on their own to eat less often.
  result = result.replace(/\{\{mealFrequencyNote\}\}/g, () => {
    const parts = [];
    if (!hasExplicitMealFrequency(data)) parts.push(MEAL_FREQUENCY_TEMPLATE_NOTE);
    // The calorie note lives HERE, in Report #3, because Report #3 is where the calorie
    // decision actually becomes visible: no template prints the figure, but every
    // portion on the calendar is sized from it. Explaining the number beside the food it
    // produced is the only place the explanation means anything.
    // Only 'qualified' is handled here. A 'suppressed' reader never reaches this
    // template at all: their Report #3 is replaced wholesale by the renal notice, which
    // is where CALORIE_SUPPRESSED_NOTE is attached instead. Pushing it here as well
    // would be dead code that looks like coverage.
    // A reader who kept their weight-loss number has its note at the top of this section
    // (buildMealPlanNumberNote), and this one would tell them the deficit was removed.
    if (medicalContext.calorieGuidance === 'qualified' && !medicalContext.keepDeficit) {
      const shown = applyCalorieGuidance(data.macros, medicalContext).calories;
      if (Number.isFinite(Number(shown))) parts.push(CALORIE_QUALIFIED_NOTE(`${Number(shown).toLocaleString('en-US')} calories`));
    }
    if (medicalContext.glucoseLowering) parts.push(MEAL_TIMING_GLUCOSE_MEDICATION_NOTE);
    return parts.join('\n\n');
  });

  // Macro information (both macros.calories and calories formats)
  if (data.macros) {
    const effective = applyCalorieGuidance(data.macros, medicalContext);
    const calories = effective.calories;
    const protein = effective.protein_grams;
    const fat = effective.fat_grams;
    const carbs = effective.carbs_grams;

    // SUPPRESSION, NOT SUBSTITUTION. A reader who declared kidney disease gets no
    // protein figure anywhere a template can print one. `proteinDisplay` is a phrase,
    // not a smaller number, because choosing a smaller number is the clinical
    // judgement this product is not entitled to make. See api/medical-context.js.
    const proteinDisplay = medicalContext.restrictProteinTarget
      ? 'not set by this report, ask your doctor or renal dietitian'
      : protein;

    // THREE STATES, NOT TWO. See deriveCalorieGuidance in api/medical-context.js.
    //
    // suppressed: no figure anywhere a template can print one. Fat and carbs go with
    // it, because both are derived FROM the calorie total - printing "150 g fat" beside
    // "we are not setting a calorie target" hands the reader the same arithmetic back
    // and invites them to reconstruct the number we withheld.
    //
    // qualified: the SAME number. Nothing is reduced, nothing is hidden. Only the claim
    // around it changes, and that is rendered by {{calorieGuidanceNote}}, not here. A
    // reader on a blood-pressure tablet paid for an estimate and still gets one.
    const calorieSuppressed = medicalContext.calorieGuidance === 'suppressed';
    const calorieDisplay = calorieSuppressed
      ? 'not set by this report, ask your doctor or renal dietitian'
      : calories;
    const fatDisplay = calorieSuppressed ? 'not set by this report' : fat;
    const carbsDisplay = calorieSuppressed ? 'not set by this report' : carbs;

    result = result.replace(/\{\{macros\.calories\}\}/g, calorieDisplay);
    result = result.replace(/\{\{macros\.protein\}\}/g, proteinDisplay);
    result = result.replace(/\{\{macros\.fat\}\}/g, fatDisplay);
    result = result.replace(/\{\{macros\.carbs\}\}/g, carbsDisplay);

    // Also support non-nested format
    result = result.replace(/\{\{calories\}\}/g, calorieDisplay);
    result = result.replace(/\{\{protein\}\}/g, proteinDisplay);
    result = result.replace(/\{\{fat\}\}/g, fatDisplay);
    result = result.replace(/\{\{carbs\}\}/g, carbsDisplay);
  }

  // Dairy tolerance
  result = result.replace(/\{\{dairyTolerance\}\}/g, data.dairyTolerance || 'Full');

  // Biggest challenge
  result = result.replace(/\{\{biggestChallenge\}\}/g, data.biggestChallenge || 'Staying consistent');

  // Anything else
  result = result.replace(/\{\{anythingElse\}\}/g, data.anythingElse || '');

  // Report #5 Physician Guide - protein and nutrient fallbacks
  const proteinsByDiet = {
    'Lion': 'beef',
    'Strict Carnivore': 'beef and organ meats',
    'Carnivore': 'beef, fish, and eggs',
    'Pescatarian': 'fish and eggs',
    'Keto': 'meat, fish, and eggs'
  };
  // This string is spoken by the reader to their doctor ("my diet includes X"). If the
  // plan withheld organ meats for a medical reason, the script must not still name them.
  let proteinText = proteinsByDiet[data.selectedProtocol] || 'meat and fish';
  if (medicalContext.excludedFoodTerms.length) {
    proteinText = proteinText.replace(/\s*and organ meats/i, '').replace(/,\s*organ meats/i, '');
  }
  const doctorFoods = proteinText.split(/,\s*(?:and )?|\s+and\s+/).filter(f => f && !isFoodExcluded(f, readerExclusions(data)));
  proteinText = doctorFoods.length > 2 ? `${doctorFoods.slice(0, -1).join(', ')}, and ${doctorFoods.at(-1)}` : doctorFoods.join(' and ') || 'animal foods';
  result = result.replace(/\{\{proteins\}\}/g, proteinText);

  // Nutrient fallbacks by diet
  const nutrientsByDiet = {
    'Lion': 'bioavailable B vitamins, iron, and zinc',
    'Strict Carnivore': 'B vitamins, iron, zinc, and selenium',
    'Carnivore': 'complete amino acids, B vitamins, iron, and omega-3s',
    'Pescatarian': 'omega-3 fatty acids, B vitamins, and selenium',
    'Keto': 'vitamins, minerals, and healthy fats'
  };
  const nutrientText = nutrientsByDiet[data.selectedProtocol] || 'essential nutrients';
  result = result.replace(/\{\{nutrient\}\}/g, nutrientText);

  // Lab monitoring fallback (common labs to monitor)
  result = result.replace(/\{\{lab\}\}/g, 'lipid panel and inflammatory markers');

  // Every template is rendered through this function, so the plan was built for all
  // thirteen sections and rendered into the two that carry its placeholders. For a
  // reader whose protein target is withheld it is not built at all: generateFullMealPlan
  // throws by design, and Reports #3 and #4 are replaced upstream by the suppression
  // notices. Skipping here is what lets the OTHER eleven sections generate normally,
  // which is the whole point. The reader keeps the report they paid for.
  if (medicalContext.restrictProteinTarget) {
    // Defensive: these placeholders live only in the two suppressed sections, so
    // nothing should be left to fill. Emptying them means a template that grew one
    // later cannot ship a stray token or a quantity.
    result = result
      .replace(/\{\{mealCalendarWeeks\}\}/g, '')
      .replace(/\{\{groceryWeeks\}\}/g, '')
      .replace(/\{\{substitutionGuide\}\}/g, '')
      .replace(/\{\{(?:breakfast|lunch|dinner)\d+\}\}/g, '')
      .replace(/\{\{\w+\}\}/g, '');
    return result;
  }

  // Generate full 30-day meal plan using database-driven algorithm
  const fullMealPlan = generateFullMealPlan(data);

  // Flatten the meal plan for template replacement
  // Handle dynamic meal structure (1, 2, or 3 meals per day)
  const mealsPerDay = resolveMealsPerDay(data);

  // Build one table per week, with as many meal columns as the plan actually has.
  // Until 2026-09-08 this rendered a fixed Breakfast/Lunch/Dinner table for everyone
  // and wrote '-' into Lunch for the 2-meal default, which markdownToHTML then
  // rendered as an empty cell: 30 blank rows in a calendar the reader paid for. The
  // table now follows the meal plan instead of the meal plan being padded to fit the
  // table.
  //
  // The calendar is built by walking fullMealPlan.weeks, NOT by filling a fixed set
  // of week placeholders. That distinction is the whole fix: a hardcoded week list
  // silently discards anything the generator produces beyond it, which is how days 29
  // and 30 disappeared while the section kept its "30-Day" title. Adding a fifth
  // hardcoded slot would fix today's number and leave the same trap set.
  const renderedDayNumbers = [];
  let calendarBlocks = '';
  for (const week of fullMealPlan.weeks) {
    const days = week?.days || [];
    if (!days.length) continue;
    const names = days[0]?.meals?.map(m => m.name) || [];
    if (!names.length) continue;

    const { label, title, range } = weekHeading(week.weekNumber, days);
    calendarBlocks += `## ${label}: ${title}\n\n*${range}*\n\n`;
    calendarBlocks += `| Day | ${names.join(' | ')} |\n`;
    calendarBlocks += `| :--- | ${names.map(() => ':---').join(' | ')} |\n`;
    for (const d of days) {
      const cells = names.map((_, i) => d.meals[i]?.description || '');
      calendarBlocks += `| Day ${d.dayNumber} | ${cells.join(' | ')} |\n`;
      renderedDayNumbers.push(d.dayNumber);
    }
    calendarBlocks += '\n';
  }

  // Fails the build rather than shipping a short calendar. See the function's comment.
  assertRenderedPlanIsComplete(fullMealPlan, renderedDayNumbers);

  result = result.replace(/\{\{mealCalendarWeeks\}\}/g, calendarBlocks.trimEnd());

  // Legacy per-day placeholders. Some templates and the sample-day breakdown still
  // reference them; they are filled from the same day objects, never recomputed.
  for (let day = 1; day <= 30; day++) {
    const week = Math.ceil(day / 7);
    const dayInWeek = ((day - 1) % 7);
    const dayData = fullMealPlan.weeks[week - 1]?.days[dayInWeek];
    if (dayData) {
      const m = dayData.meals || [];
      const pick = i => m[i]?.description || '';
      result = result.replace(new RegExp(`\\{\\{breakfast${day}\\}\\}`, 'g'), pick(0));
      result = result.replace(new RegExp(`\\{\\{lunch${day}\\}\\}`, 'g'), m.length >= 3 ? pick(1) : '');
      result = result.replace(new RegExp(`\\{\\{dinner${day}\\}\\}`, 'g'), m.length >= 3 ? pick(2) : pick(m.length - 1));
    }
  }

  // Derived from the SAME fullMealPlan object rendered into the calendar above.
  // Passing it is not a convenience: generateGroceryListByWeek throws without it,
  // so there is no code path that can invent a second, disagreeing list.
  const groceryLists = generateGroceryListByWeek(data, fullMealPlan);

  // Built by walking the meal plan's own weeks, for the same reason the calendar is:
  // a fixed `week <= 4` loop drops week 5's shopping without dropping week 5's meals,
  // which is the worse half of the same bug. Days 29 and 30 tell a reader to cook
  // something; this is where they find out to buy it.
  // The computed value, not the placeholder: {{proteinSectionHeader}} was already
  // substituted further up, so emitting the token here would ship it unreplaced.
  const groceryProteinHeader = proteinSectionHeader;
  let groceryBlocks = '';
  for (const planWeek of fullMealPlan.weeks) {
    const days = planWeek?.days || [];
    if (!days.length) continue;
    const week = planWeek.weekNumber;
    const weekData = groceryLists[`week${week}`];

    // Build protein section dynamically (all filtered proteins)
    let proteinSection = '';
    if (weekData && weekData.proteins) {
      weekData.proteins.forEach(p => {
        // CHECKBOX GHOST FIX v2: Strict guard clause - must have valid name with 2+ chars
        const itemName = p?.name;
        if (!itemName || itemName === 'undefined' || itemName.trim().length < 2) {
          return null; // Skip invalid items completely
        }
        const quantity = p.quantity || '1 lb';
        proteinSection += `* [ ] ${itemName.trim()} - ${quantity}\n`;
      });
    }

    // Build dairy/eggs section dynamically (all filtered items)
    let dairyEggsSection = '';
    if (weekData) {
      // Add eggs first (if not allergic and has valid name)
      if (weekData.eggs && weekData.eggs.length > 0) {
        weekData.eggs.forEach(e => {
          // CHECKBOX GHOST FIX v2: Strict guard clause - must have valid name with 2+ chars
          const itemName = e?.name;
          if (!itemName || itemName === 'undefined' || itemName.trim().length < 2) {
            return null; // Skip invalid items completely
          }
          dairyEggsSection += `* [ ] ${itemName.trim()} - ${e.quantity || '1 dozen'}\n`;
        });
      }
      // Add fats/dairy (if not allergic and has valid name)
      if (weekData.fats && weekData.fats.length > 0) {
        weekData.fats.forEach(f => {
          // CHECKBOX GHOST FIX v2: Strict guard clause - must have valid name with 2+ chars
          const itemName = f?.name;
          if (!itemName || itemName === 'undefined' || itemName.trim().length < 2) {
            return null; // Skip invalid items completely
          }
          const quantity = f.quantity || '1 lb';
          dairyEggsSection += `* [ ] ${itemName.trim()} - ${quantity}\n`;
        });
      }
    }

    // Replace entire sections (not individual placeholders)
    // Trim trailing newlines to prevent empty checkboxes in PDF
    let pantrySection = '';
    if (weekData && weekData.pantry) {
      weekData.pantry.forEach(i => {
        const itemName = i?.name;
        if (!itemName || itemName === 'undefined' || itemName.trim().length < 2) return;
        pantrySection += `* [ ] ${itemName.trim()} - ${i.quantity || '1'}\n`;
      });
    }

    const { label, title, range } = weekHeading(week, days);
    groceryBlocks += `## \u{1F6D2} ${label} Shopping List\n\n*${title} \u00b7 ${range}*\n\n`;
    groceryBlocks += `### ${groceryProteinHeader}\n${proteinSection.trim()}\n`;
    if (dairyEggsSection.trim()) groceryBlocks += `### \u{1F95A} Dairy & Eggs\n${dairyEggsSection.trim()}\n`;
    groceryBlocks += `### \u{1F9C2} Pantry\n${pantrySection.trim()}\n\n`;
  }
  result = result.replace(/\{\{groceryWeeks\}\}/g, groceryBlocks.trimEnd());

  // Also fill the old-style single-week placeholders for backward compatibility
  if (groceryLists.week1) {
    const week1 = groceryLists.week1;
    result = result.replace(/\{\{protein1Week1\}\}/g, week1.proteins[0]?.name || '');
    result = result.replace(/\{\{qty1Week1\}\}/g, week1.proteins[0]?.quantity || '');
    result = result.replace(/\{\{protein2Week1\}\}/g, week1.proteins[1]?.name || '');
    result = result.replace(/\{\{qty2Week1\}\}/g, week1.proteins[1]?.quantity || '');
    result = result.replace(/\{\{dairy1\}\}/g, week1.fats[0]?.name || 'Butter');
    result = result.replace(/\{\{dairyQty1\}\}/g, week1.fats[0]?.quantity || '1 lb');
  }

  // Fill substitution guide with actual database values
  if (fullMealPlan.weeks.length > 0 && fullMealPlan.weeks[0].days.length > 0) {
    const firstDay = fullMealPlan.weeks[0].days[0];

    // Extract protein from first meal (handle dynamic structure)
    let firstMeal;
    if (mealsPerDay === 1) {
      firstMeal = firstDay.meal;
    } else if (mealsPerDay === 2) {
      firstMeal = firstDay.meal1;
    } else {
      firstMeal = firstDay.breakfast;
    }

    // Extract the protein name from the first meal (e.g., "Grass-fed Ground Beef + Eggs + Butter" → "Grass-fed Ground Beef")
    const mainProteinMatch = firstMeal?.match(/^(\d+g\s+)?([^,]+)/);
    const mainProtein = mainProteinMatch ? mainProteinMatch[2].trim() : 'Beef';

    result = result.replace(/\{\{protein1\}\}/g, mainProtein);
    result = result.replace(/\{\{protein2\}\}/g, 'Fish');
  } else {
    // Fallback: Use generic values instead of specific foods
    // This should rarely happen if filtering is working correctly
    result = result.replace(/\{\{protein1\}\}/g, 'Protein');
    result = result.replace(/\{\{protein2\}\}/g, 'Fish');
  }

  // Generate diet-appropriate substitution guide (no salt substitution - salt is essential)
  // CRITICAL: Respect user's avoidFoods preferences when generating substitutions
  const dietLower = (data.selectedProtocol || 'Carnivore').toLowerCase();
  const avoidFoodsLower = (data.avoidFoods || '').toLowerCase();
  // Built from the proteins this reader's plan ACTUALLY uses, for the same reason the
  // grocery list is: prose that names food independently of the reader's data will
  // eventually name food the reader told us to avoid. Until 2026-09-08 the carnivore
  // branch was a hardcoded string offering "lamb, pork, or fish" to everyone, which
  // tests/report-integrity.test.mjs caught being served to a reader avoiding pork and
  // lamb.
  const planProteins = [...new Set(
    (fullMealPlan.weeks || [])
      .flatMap(w => w.days || [])
      .flatMap(d => d.items || [])
      .filter(i => i.unit === 'g' && i.category !== 'Eggs')
      .map(i => i.name)
  )];

  const eggsInPlan = (fullMealPlan.weeks || [])
    .flatMap(w => w.days || [])
    .flatMap(d => d.items || [])
    .some(i => i.category === 'Eggs');
  const substitutionGuide = buildSubstitutionGuide(planProteins, eggsInPlan);

  result = result.replace(/\{\{substitutionGuide\}\}/g, substitutionGuide);

  // Remove any remaining unmatched placeholders (set to empty string)
  result = result.replace(/\{\{\w+\}\}/g, '');

  return result;
}

/**
 * Load static template and replace placeholders
 */
async function loadAndCustomizeTemplate(templateName, data) {
  // Template mapping to file names. Every section gets `data`: before ISSUE-086
  // seven of them were called with no diet and silently rendered carnivore copy.
  const templates = {
    foodGuide: generateDynamicFoodGuide(data.selectedProtocol, data),
    mealCalendar: getTemplateContent('mealCalendar', data),
    shoppingList: getTemplateContent('shoppingList', data),
    physicianConsult: getTemplateContent('physicianConsult', data),
    restaurant: getTemplateContent('restaurant', data),
    science: getTemplateContent('science', data),
    labs: getTemplateContent('labs', data),
    electrolytes: getTemplateContent('electrolytes', data),
    timeline: getTemplateContent('timeline', data),
    stallBreaker: getTemplateContent('stallBreaker', data),
    tracker: getTemplateContent('tracker', data)
  };

  let template = templates[templateName] || '';

  // Replace placeholders with user data
  template = replacePlaceholders(template, data);

  return template;
}

// ============================================================================
// 12. DYNAMIC FOOD GUIDE GENERATOR
// ============================================================================

/**
 * Generate dynamic food guide from filtered database
 * Respects user allergies and food restrictions
 */
function generateDynamicFoodGuide(dietType, data) {
  // DEBUG: Log entire data object to see what we're receiving
  console.log(`[generateDynamicFoodGuide] FULL DATA OBJECT:`, JSON.stringify(data, null, 2));

  // Normalize diet type - extract first word and make lowercase
  const dietNormalized = (dietType || '').trim().toLowerCase().split(/[,\s]+/)[0];
  const allergies = (data.allergies || '').toLowerCase();
  // Use avoidFoods (form field) or foodRestrictions (API field) - whichever is provided
  // Foods the reader asked us to leave out, PLUS foods withheld for a declared medical
  // reason (api/medical-context.js). Both go through the same shouldFilterOutFood()
  // path: one mechanism, so a medical exclusion cannot be honoured in the meal plan
  // and forgotten in the grocery list. This removes items; it never swaps in a
  // "safer" quantity of the removed one.
  const foodRestrictions = withMedicalFoodExclusions(statedAvoids(data), deriveMedicalContext(data));
  const budget = data.budget || 'moderate';

  console.log(`[generateDynamicFoodGuide] Raw dietType: "${dietType}" → Normalized: "${dietNormalized}"`);
  console.log(`[generateDynamicFoodGuide] Allergies: "${allergies}"`);
  console.log(`[generateDynamicFoodGuide] Food Restrictions/Avoid Foods: "${foodRestrictions}"`);

  // Map diet names to standardized names
  const dietMap = {
    'lion': 'Lion',
    'pescatarian': 'Pescatarian',
    'keto': 'Keto',
    'carnivore': 'Carnivore',
    'lowcarb': 'LowCarb',
    'low-carb': 'LowCarb',
    'low carb': 'LowCarb'
  };

  const standardizedDiet = dietMap[dietNormalized] || 'Carnivore'; // Default to Carnivore
  console.log(`[generateDynamicFoodGuide] Standardized diet: "${standardizedDiet}"`);

  // Filter proteins by diet, allergies, and restrictions
  const availableProteins = foodDatabase.proteins.filter(p =>
    p.diet.some(d => d.toLowerCase() === standardizedDiet.toLowerCase()) &&
    !shouldFilterOutFood(p, allergies, foodRestrictions)
  );

  // DEBUG: Log filtered proteins to verify egg filtering
  console.log(`[generateDynamicFoodGuide] Available proteins after filtering (${availableProteins.length}):`, availableProteins.map(p => p.name).join(', '));

  // Filter fats
  const availableFats = foodDatabase.fats.filter(f =>
    f.diet.some(d => d.toLowerCase() === standardizedDiet.toLowerCase()) &&
    !shouldFilterOutFood(f, allergies, foodRestrictions)
  );

  // Filter vegetables (for Keto only)
  const availableVegetables = foodDatabase.vegetables.filter(v =>
    v.diet.some(d => d.toLowerCase() === standardizedDiet.toLowerCase()) &&
    !shouldFilterOutFood(v, allergies, foodRestrictions)
  );

  console.log(`[generateDynamicFoodGuide] Available proteins: ${availableProteins.length}, Available fats: ${availableFats.length}, Available vegetables: ${availableVegetables.length}`);
  console.log(`[generateDynamicFoodGuide] Protein names: ${availableProteins.map(p => p.name).join(', ')}`);

  // Get unique categories from available proteins
  const categories = {};
  availableProteins.forEach(p => {
    if (!categories[p.category]) categories[p.category] = [];
    categories[p.category].push(p);
  });

  // Generate TIER sections - Use standardized diet name
  let tierContent = '';
  if (standardizedDiet === 'Lion') {
    // Lion diet: only beef
    const beefProteins = availableProteins.filter(p => p.category.toLowerCase().includes('beef'));
    tierContent = `## TIER 1: FOUNDATION (100% of intake)\n\n**ALL available beef forms:**\n${beefProteins.map(p => `- ${p.name}`).join('\n')}\n\n**Cooking:** Any method (grilled, fried, broiled, boiled)\n\n**Fat content:** CRITICAL - 80/20 minimum, fattier is better`;

  } else if (standardizedDiet === 'Pescatarian') {
    // Pescatarian: fish, eggs, dairy, shellfish
    const fish = availableProteins.filter(p => p.category.toLowerCase().includes('fish'));
    const eggs = availableProteins.filter(p => p.category.toLowerCase().includes('egg'));
    const shellfish = availableProteins.filter(p => p.category.toLowerCase().includes('shellfish'));

    // Build eggs section only if eggs are available after filtering
    const eggsSection = eggs.length > 0 ? `\n\n**Choose fatty fish, not lean**\n\n### Eggs (Daily Staple)\n${eggs.map(p => `- ${p.name}`).join('\n')}` : '\n\n**Choose fatty fish, not lean**';

    // Build shellfish section dynamically - STRICT: only show shellfish that passed shouldFilterOutFood
    // If shellfish array is empty (either due to allergy OR food restrictions), show NO shellfish fallback
    let shellfishSection = '';
    let shellfishHeader = '';
    if (shellfish.length > 0) {
      shellfishSection = shellfish.map(p => `- ${p.name}`).join('\n');
      shellfishHeader = '### Shellfish & Seafood\n';
    }
    // REMOVED: No more hardcoded shellfish fallback - if filtered out, they stay out

    // Build fats section - respect dairy allergy
    const fatsFallback = cookingFatsFor(readerExclusions(data), standardizedDiet).slice(0, 3).map(f => `- ${f.name}`).join('\n') || '- A fat you tolerate';
    const fatsSection = availableFats.length > 0 ? availableFats.map(f => `- ${f.name}`).join('\n') : fatsFallback;

    // Build TIER 2 content - only include shellfish section if not allergic
    const tier2Content = shellfishSection
      ? `## TIER 2: VARIETY (20-30%)\n\n${shellfishHeader}${shellfishSection}\n\n### Healthy Fats & Dairy\n${fatsSection}`
      : `## TIER 2: VARIETY (20-30%)\n\n### Healthy Fats & Dairy\n${fatsSection}`;

    tierContent = `## TIER 1: FOUNDATION (60-70% of intake)\n\n### Fatty Fish (Primary Protein)\n${fish.map(p => `- ${p.name}`).join('\n')}${eggsSection}\n\n---\n\n${tier2Content}`;

  } else if (standardizedDiet === 'Keto') {
    // Keto: meats, some plants, dairy
    const meats = availableProteins.filter(p => !p.category.toLowerCase().includes('egg'));
    const eggs = availableProteins.filter(p => p.category.toLowerCase().includes('egg'));

    // DEBUG: Log separation
    console.log(`[generateDynamicFoodGuide] Keto diet - Meats (${meats.length}):`, meats.map(p => p.name).join(', '));
    console.log(`[generateDynamicFoodGuide] Keto diet - Eggs (${eggs.length}):`, eggs.map(p => p.name).join(', '));

    // Build eggs section only if eggs are available after filtering
    const eggsSection = eggs.length > 0 ? `\n\n### Eggs\n${eggs.map(p => `- ${p.name}`).join('\n')}` : '';

    // Build fats section - respect dairy allergy
    const ketoFatsFallback = cookingFatsFor(readerExclusions(data), standardizedDiet).slice(0, 3).map(f => `- ${f.name}`).join('\n') || '- A fat you tolerate';
    const ketoFatsSection = availableFats.length > 0 ? availableFats.map(f => `- ${f.name}`).join('\n') : ketoFatsFallback;

    tierContent = `## TIER 1: FOUNDATION (70-75%)\n\n### Proteins & Healthy Fats\n${meats.map(p => `- ${p.name}`).join('\n')}${eggsSection}\n\n---\n\n## TIER 2: REGULAR VARIETY (15-20%)\n\n### Low-Carb Vegetables\n${availableVegetables.length > 0 ? availableVegetables.map(v => `- ${v.name}`).join('\n') : '- Leafy greens, broccoli, cauliflower, asparagus, zucchini'}\n\n### Healthy Fats\n${ketoFatsSection}`;

  } else if (standardizedDiet === 'LowCarb') {
    // Low-Carb: similar to Keto but with slightly more flexibility on carbs
    const meats = availableProteins.filter(p => !p.category.toLowerCase().includes('egg'));
    const eggs = availableProteins.filter(p => p.category.toLowerCase().includes('egg'));

    // Build eggs section only if eggs are available after filtering
    const eggsSection = eggs.length > 0 ? `\n\n### Eggs\n${eggs.map(p => `- ${p.name}`).join('\n')}` : '';

    // Build fats section - respect dairy allergy
    const lowCarbFatsFallback = cookingFatsFor(readerExclusions(data), standardizedDiet).slice(0, 3).map(f => `- ${f.name}`).join('\n') || '- A fat you tolerate';
    const lowCarbFatsSection = availableFats.length > 0 ? availableFats.map(f => `- ${f.name}`).join('\n') : lowCarbFatsFallback;

    tierContent = `## TIER 1: FOUNDATION (60-70%)\n\n### Proteins\n${meats.map(p => `- ${p.name}`).join('\n')}${eggsSection}\n\n---\n\n## TIER 2: REGULAR VARIETY (20-25%)\n\n### Low-Carb Vegetables\n${availableVegetables.length > 0 ? availableVegetables.map(v => `- ${v.name}`).join('\n') : '- Leafy greens, broccoli, cauliflower, asparagus, zucchini, bell peppers'}\n\n### Healthy Fats\n${lowCarbFatsSection}\n\n---\n\n## TIER 3: OCCASIONAL (5-10%)\n\n### Limited Carbs\n- Berries (small portions)\n${isFoodExcluded('nuts', readerExclusions(data)) ? '' : '- Nuts and seeds\n'}- Dark chocolate (85%+ cacao)`;

  } else {
    // Default to Carnivore: all meats
    tierContent = `## TIER 1: FOUNDATION (70-80%)\n\n### Available Proteins\n${Object.entries(categories)
      .map(([cat, items]) => `\n**${cat}**\n${items.map(p => `- ${p.name}`).join('\n')}`)
      .join('\n')}`;
  }

  // Generate daily eating patterns
  // Distinct FOODS, not distinct database rows: without this the first two rows for
  // carnivore are two grades of ground beef and Option 1 pairs a food with itself.
  const proteinSamples = distinctByBaseFood(availableProteins).slice(0, 3);
  const fatSample = distinctByBaseFood(availableFats)[0]?.name
    || cookingFatsFor(readerExclusions(data), standardizedDiet)[0]?.name || 'Salt';

  let mealPatterns = '';
  if (standardizedDiet === 'Lion') {
    // Lion is the one protocol whose eating pattern states an amount, and it is a
    // static string rather than a calculated one: every Lion reader saw the same
    // "500-1500g". For a reader whose protein target is withheld that is still a large
    // daily meat quantity, printed two sections after we told them we are not setting
    // one and are not printing portions. The number not being derived from their
    // target does not make it a smaller contradiction to the reader holding it.
    //
    // Only the amount bullet changes. Meal timing and seasoning carry no intake
    // guidance and are untouched, and no other protocol is affected: the else branch
    // below lists food combinations without quantities.
    //
    // Copy by Sarah (sarah-health-coach), 2026-09-09, used verbatim.
    // OMAD IS NOT A DEFAULT. Until 2026-09-14 every Lion reader was told their diet is
    // "typically one meal per day (OMAD)" with a single 500-1500 g meal, purely because
    // they picked Lion. Nobody had asked how often they eat: mealsPerDay is not on the
    // questionnaire, so generateFullMealPlan defaulted to 2 and Report #3 handed the
    // same reader a two-meal calendar. The report argued with itself, and the half that
    // was reachable in production was the half encouraging one meal a day.
    //
    // Prolonged gaps between meals are not a neutral suggestion for someone on insulin
    // or a sulfonylurea, and this text reached them with no medication gate at all: the
    // only condition on it was the renal one. Rather than add a second gate to copy
    // that no reader asked for, the OMAD pattern now requires an explicit, supported
    // declaration of one meal a day. Nothing in production supplies one, so in
    // production this branch does not run and the neutral line below is what ships.
    const omadDeclared = hasExplicitMealFrequency(data) && resolveMealsPerDay(data) === 1;
    if (omadDeclared) {
      const oneMealBullet = deriveMedicalContext(data).restrictProteinTarget
        ? '- **One meal:** Because of what you told us about your kidneys, we are not ' +
          'stating an amount here. Ask your doctor or a renal dietitian how much to eat.'
        : `- **One large meal:** 500-1500g ${proteinSamples[0]?.name || 'beef'} + salt`;
      mealPatterns = `## Daily Eating Pattern\n\nYou told us you eat once a day.\n\n${oneMealBullet}\n- **Meal timing:** Whenever hungry\n- **Seasoning:** Salt only`;
    } else {
      mealPatterns = `## Daily Eating Pattern\n\n${NEUTRAL_MEAL_PATTERN_LINE}\n\n- **Seasoning:** Salt only`;
    }
  } else {
    mealPatterns = `## Daily Eating Patterns\n\n- **Option 1:** ${proteinSamples[0]?.name || 'Protein'} + ${proteinSamples[1]?.name || 'Protein'} + ${fatSample}\n- **Option 2:** ${proteinSamples[1]?.name || 'Protein'} + ${fatSample}\n- **Option 3:** ${proteinSamples[2]?.name || 'Protein'} + ${proteinSamples[0]?.name || 'Protein'} + ${fatSample}`;
  }

  // Generate budget optimization
  const tightBudgetProteins = distinctByBaseFood(availableProteins.filter(p => p.cost.includes('tight'))).slice(0, 2);
  const moderateProteins = distinctByBaseFood(availableProteins.filter(p => p.cost.includes('moderate'))).slice(0, 2);

  let budgetText = '';
  if (budget === 'tight') {
    budgetText = tightBudgetProteins.map(p => p.name).join(', ') || distinctByBaseFood(availableProteins).slice(0, 2).map(p => p.name).join(', ');
    budgetText += '\n\n**Cost:** $30-50/week';
  } else if (budget === 'moderate') {
    budgetText = moderateProteins.map(p => p.name).join(', ') || distinctByBaseFood(availableProteins).slice(0, 2).map(p => p.name).join(', ');
    budgetText += '\n\n**Cost:** $50-80/week';
  } else {
    budgetText = 'Grass-fed/wild-caught premium options\n\n**Cost:** $80-150+/week';
  }

  // Build complete guide - Map diet to emoji and title
  const emojiMap = {
    'Lion': '🐂',
    'Pescatarian': '🐟',
    'Keto': '🔥',
    'Carnivore': '🥩',
    'LowCarb': '🥗'
  };

  const titleMap = {
    'Lion': 'Lion Diet',
    'Pescatarian': 'Pescatarian Carnivore',
    'Keto': 'Ketogenic',
    'Carnivore': 'Carnivore',
    'LowCarb': 'Low-Carb'
  };

  const emoji = emojiMap[standardizedDiet] || '🥩';
  const title = titleMap[standardizedDiet] || 'Carnivore';

  // Map diet types to their pyramid images
  const imageMap = {
    'Lion': 'https://carnivoreweekly.com/images/LionFP.png',
    'Pescatarian': 'https://carnivoreweekly.com/images/PescatarianFP.png',
    'Keto': 'https://carnivoreweekly.com/images/KetoFP.png',
    'Carnivore': 'https://carnivoreweekly.com/images/CarnivorFP.png',
    'LowCarb': 'https://carnivoreweekly.com/images/LowCarbFP.png'
  };
  const pyramidImageUrl = imageMap[standardizedDiet] || imageMap['Carnivore'];

  // Shellfish allergy disclaimer for pyramid image - ONLY for Pescatarian diet with shellfish allergy
  const isPescatarianDiet = standardizedDiet === 'Pescatarian';
  const hasShellfish = allergies.includes('shellfish');
  const shellfishDisclaimer = (isPescatarianDiet && hasShellfish)
    ? '\n\n> **IMAGE FOR ILLUSTRATION:** Since you have a shellfish allergy, strictly follow the Tier lists below which exclude all shellfish.\n'
    : '';

  const pictureNote = shellfishDisclaimer || (readerExclusions(data).allergy
    ? '\n\n> **This picture is the general version.** It may show foods you told us you can\'t eat. Follow your lists below, which leave them out.\n'
    : '');

  return `## Report #2: Your ${title} Food Guide\n\n**Prepared for:** {{firstName}}\n**Diet Protocol:** ${title}\n**Date:** {{currentDate}}\n\n---\n\n## ${emoji} Your ${title} Food Pyramid\n\n![${title} Food Pyramid](${pyramidImageUrl})${pictureNote}\n\n${tierContent}\n\n---\n\n${mealPatterns}\n\n---\n\n## Budget Optimization\n\n${budgetText}\n\n---\n\n## Week-by-Week Adaptation\n\n${buildAdaptationOutlook()}\n\n---\n\n**Your personalized guide respects your dietary preferences and restrictions.**`;
}

// ============================================================================
// 13. TEMPLATE CONTENT CONSTANTS (CONTINUED IN NEXT MESSAGE DUE TO SIZE)
// ============================================================================

// NOTE: This file is getting very long. The getTemplateContent() function
// with all 11 template constants will be included in the next extraction
// if needed. For now, this provides all the core logic functions.

// ============================================================================
// 15. HELPER FUNCTIONS
// ============================================================================

/**
 * Build user profile from questionnaire data
 */
function buildProfile(data) {
  let profile = [];

  // Contact info
  if (data.firstName) {
    profile.push(`NAME: ${data.firstName}`);
  }
  profile.push(`EMAIL: ${data.email}`);

  // Age and sex were never placed in the profile at all, so the model writing the
  // personalized sections for a 72-year-old did not know she was 72.
  const demographics = [];
  if (data.age) demographics.push(`- Age: ${data.age}`);
  if (data.sex) demographics.push(`- Sex: ${data.sex}`);
  if (demographics.length) {
    profile.push(`\nDEMOGRAPHICS:`);
    profile.push(...demographics);
  }

  // Macro calculations (if provided from calculator)
  if (data.macros) {
    const profileContext = deriveMedicalContext(data);
    const profileMacros = applyCalorieGuidance(data.macros, profileContext);
    profile.push(`\nMACRO TARGETS:`);
    // The model cannot print a number it was never given. Same rule as protein below:
    // a withheld calorie target is absent from the prompt entirely, not softened in it,
    // so the live-written sections have nothing to quote and nothing to "adjust".
    if (profileContext.calorieGuidance === 'suppressed') {
      profile.push(`- Calories: WITHHELD - this reader declared kidney disease. State no calorie target of any kind. See rule 9.`);
    } else {
      profile.push(`- Calories: ${profileMacros.calories}`);
    }
    // Printed beside the weight-loss number, so the model has to know it exists.
    const both = profileContext.medicineWarning && twoNumbers(data.macros);
    if (both) {
      profile.push(`- The calorie figure above is this reader's WEIGHT-LOSS number and their meal plan is built on it. The report already prints it with a warning, because they reported a medicine or a health condition.`);
      profile.push(profileContext.medicineWarning.talkBeforeCuttingCarbs
        ? `- Before they start, the report tells them to talk to whoever manages their medicine before they cut carbs. Give no other calorie number.`
        : `- Until they have spoken with a professional, the report tells them to stay at ${both.maintenance} calories, which holds weight steady.`);
    }
    if (profileMacros.deficitNeutralized) {
      profile.push(`- IMPORTANT: the calorie figure above is this reader's MAINTENANCE level, not a weight-loss deficit. They reported a medication or a heart/kidney/blood-pressure condition, so no deficit has been applied. Do NOT describe it as a deficit, a cut, or a weight-loss target, and do NOT suggest eating below it.`);
    }
    // The model cannot print a number it was never given. A reader who declared kidney
    // disease gets no protein figure in the prompt at all — not a reduced one — so the
    // live-written sections have nothing to quote and nothing to "adjust". The prompt
    // rules (rule 9) tell it what to say instead. Suppression, not substitution.
    if (deriveMedicalContext(data).restrictProteinTarget) {
      profile.push(`- Protein: WITHHELD — this reader declared kidney disease. State no protein target of any kind. See rule 9.`);
    } else {
      profile.push(`- Protein: ${data.macros.protein_grams}g`);
    }
    if (profileContext.calorieGuidance !== 'suppressed') {
      profile.push(`- Fat: ${profileMacros.fat_grams}g`);
    }
    // calculateMacros() does not return activityLevel/goal; these come off the form.
    // They previously rendered the literal string "undefined" into every prompt.
    if (data.lifestyle || data.activityLevel) profile.push(`- Activity Level: ${data.activityLevel || data.lifestyle}`);
    // Stated with its direction so the live-written sections cannot describe these
    // calories as doing the opposite of what the arithmetic above actually does.
    const goalInfo = resolveGoal(data);
    profile.push(`- Goal (authoritative, drives the calorie target above): ${goalInfo.label}`);
    profile.push(`- The calorie figure above is ${goalInfo.direction}. Do not describe it as anything else.`);
  }

  // Allergies & restrictions
  if (data.allergies || data.avoidFoods || data.foodRestrictions || data.dairyTolerance) {
    profile.push(`\nFOOD RESTRICTIONS:`);
    if (data.allergies) profile.push(`- Allergies: ${data.allergies}`);
    if (data.avoidFoods) profile.push(`- Won't eat: ${data.avoidFoods}`);
    else if (data.foodRestrictions) profile.push(`- Won't eat: ${data.foodRestrictions}`);
    if (data.dairyTolerance) profile.push(`- Dairy tolerance: ${data.dairyTolerance}`);
  }

  // Health conditions
  if (data.medications || data.conditions || data.otherConditions) {
    profile.push(`\nHEALTH CONDITIONS:`);
    if (data.medications) profile.push(`- Medications: ${data.medications}`);
    if (data.conditions) {
      const conditionsList = Array.isArray(data.conditions) ? data.conditions.join(', ') : data.conditions;
      profile.push(`- Conditions: ${conditionsList}`);
    }
    if (data.otherConditions) profile.push(`- Other: ${data.otherConditions}`);
  }

  // Symptoms
  if (data.symptoms || data.otherSymptoms) {
    profile.push(`\nCURRENT SYMPTOMS:`);
    if (data.symptoms) {
      const symptomsList = Array.isArray(data.symptoms) ? data.symptoms.join(', ') : data.symptoms;
      profile.push(`- ${symptomsList}`);
    }
    if (data.otherSymptoms) profile.push(`- Other: ${data.otherSymptoms}`);
  }

  // Diet history
  if (data.previousDiets || data.carnivoreExperience || data.whatWorked) {
    profile.push(`\nDIET HISTORY:`);
    if (data.previousDiets) profile.push(`- Previous diets: ${data.previousDiets}`);
    if (data.carnivoreExperience) profile.push(`- Carnivore experience: ${data.carnivoreExperience}`);
    if (data.whatWorked) profile.push(`- What worked/didn't: ${data.whatWorked}`);
  }

  // Lifestyle
  if (data.cookingSkill || data.mealPrepTime || data.budget || data.familySituation || data.workTravel) {
    profile.push(`\nLIFESTYLE:`);
    if (data.cookingSkill) profile.push(`- Cooking skill: ${data.cookingSkill}`);
    if (data.mealPrepTime) profile.push(`- Meal prep time: ${data.mealPrepTime}`);
    if (data.budget) profile.push(`- Budget: ${data.budget}`);
    if (data.familySituation) profile.push(`- Family: ${data.familySituation}`);
    if (data.workTravel) profile.push(`- Work/travel: ${data.workTravel}`);
  }

  // Goals
  if (data.goals || data.biggestChallenge || data.anythingElse) {
    profile.push(`\nGOALS & CHALLENGES:`);
    if (data.goals) {
      const goalsList = Array.isArray(data.goals) ? data.goals.join(', ') : data.goals;
      // Motivations, not direction. This multi-select can contain "weightloss" for a
      // reader whose authoritative goal is Muscle Gain; when they disagree, the Goal
      // line in MACRO TARGETS wins, because that is the field the macros were built on.
      profile.push(`- What they want out of this (motivations, NOT the calorie direction): ${goalsList}`);
    }
    if (data.biggestChallenge) profile.push(`- Biggest challenge: ${data.biggestChallenge}`);
    if (data.anythingElse) profile.push(`- Additional info: ${data.anythingElse}`);
  }

  return profile.join('\n');
}

/**
 * Evaluate conditional expressions for Handlebars
 */
function evaluateCondition(expr, data) {
  // Handle comparisons like: dairyTolerance === 'full'
  const eqMatch = expr.match(/(\w+)\s*===\s*['"]([^'"]+)['"]/);
  if (eqMatch) {
    const [, field, value] = eqMatch;
    return data[field] === value;
  }
  return false;
}

// ============================================================================
// NOTE: This extraction is COMPLETE for all logic functions.
// getTemplateContent() with full template strings and replacePlaceholders()
// are both present in the original file and would need to be included
// for full self-contained functionality.
// ============================================================================

/**
 * Ensure content is HTML (pass-through since Claude now outputs HTML directly)
 * Kept as fallback in case any markdown slips through
 */
function ensureHTML(content) {
  if (!content) return '';

  // If content already contains HTML tags, it's good to go
  if (/<[^>]+>/.test(content)) {
    return content;
  }

  // Fallback: Convert any remaining markdown to HTML
  let html = content
    // Headers
    .replace(/^### (.*?)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*?)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*?)$/gm, '<h1>$1</h1>')
    // Bold and italic
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    // Code
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Lists
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    // Wrap loose list items in <ul>
    .replace(/(<li>.*?<\/li>)/s, '<ul>$1</ul>')
    // Paragraphs
    .split('\n\n')
    .map(para => {
      if (para.trim() && !para.trim().startsWith('<')) {
        return `<p>${para.trim()}</p>`;
      }
      return para;
    })
    .join('\n');

  return html;
}

/**
 * GET /api/v1/calculator/report/{access_token}/content
 * Fetch generated report HTML
 */
async function handleReportContent(request, env, accessToken) {
  try {
    if (!accessToken || accessToken.length !== 64 || !/^[a-f0-9]{64}$/i.test(accessToken)) {
      return createErrorResponse('INVALID_TOKEN', 'Invalid access token format', 400);
    }

    // Security (2026-07-22, Leo review Finding 1): this token-gated read runs
    // server-side, so it uses the service role key rather than the anon key. This
    // lets us drop the public anon SELECT policy on calculator_reports (which
    // otherwise let anyone with the publishable key dump every report's email,
    // access_token and content) without breaking customer report links.
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/calculator_reports?access_token=eq.${accessToken}`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!response.ok) {
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found', 404);
    }

    const reports = await response.json();
    if (!reports || reports.length === 0) {
      return createErrorResponse('REPORT_NOT_FOUND', 'Report not found', 404);
    }

    const report = reports[0];

    // Check expiration
    if (report.is_expired || new Date(report.expires_at) < new Date()) {
      return createErrorResponse('REPORT_EXPIRED', 'Report access has expired', 410);
    }

    // Count the view (metric only — a failure here must never block the report)
    try {
      await fetch(
        `${env.SUPABASE_URL}/rest/v1/calculator_reports?access_token=eq.${accessToken}`,
        {
          method: 'PATCH',
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal',
          },
          body: JSON.stringify({
            access_count: (report.access_count || 0) + 1,
            last_accessed_at: new Date().toISOString(),
          }),
        }
      );
    } catch (e) {
      console.error('access_count update failed:', e);
    }

    // Return HTML content with appropriate headers
    return new Response(report.report_html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (err) {
    console.error('handleReportContent error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

/**
 * POST /create-checkout
 * Create Stripe checkout session for Stripe payment modal
 */
// ===== GET SESSION (fetch saved form data after payment) =====
async function handleGetSession(request, env) {
  try {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get('id');
    if (sessionId && !UUID_RE.test(sessionId)) {
      return createErrorResponse('INVALID_SESSION_ID', 'Invalid session id', 400);
    }

    console.log('[handleGetSession] Fetching session:', sessionId);

    if (!sessionId) {
      return createErrorResponse(
        'MISSING_SESSION_ID',
        'session id is required',
        400
      );
    }

    // Fetch session from Supabase
    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionId}`,
      {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('[handleGetSession] Supabase error:', error);
      return createErrorResponse(
        'DB_ERROR',
        'Failed to fetch session',
        500,
        error
      );
    }

    const sessions = await response.json();
    console.log('[handleGetSession] Found sessions:', sessions.length);

    if (!sessions || sessions.length === 0) {
      return createErrorResponse(
        'SESSION_NOT_FOUND',
        'Session not found',
        404
      );
    }

    const session = sessions[0];
    // The calculator needs its own inputs back after Stripe; it never needs the
    // health answers, which are written after this point and stay server-side.
    const publicFormData = { ...(session.form_data || {}) };
    for (const k of HEALTH_FIELDS) delete publicFormData[k];

    return createSuccessResponse({
      success: true,
      id: session.id,
      email: session.email,
      first_name: session.first_name,
      form_data: publicFormData,
      payment_status: session.payment_status,
      created_at: session.created_at,
    }, 200);
  } catch (err) {
    console.error('[handleGetSession] error:', err);
    return createErrorResponse(
      'INTERNAL_ERROR',
      'An unexpected error occurred',
      500,
      err.message
    );
  }
}

/**
 * POST /gift/checkout  { site: cw|pd|kd, buyer_name, buyer_email, recipient_name, note }
 * The buyer pays the existing price for that site's report. No health answers are
 * taken here: the recipient gives their own, through the normal calculator.
 */
async function handleGiftCheckout(request, env) {
  let body;
  try { body = await parseJsonBody(request); } catch { return createErrorResponse('INVALID_JSON', 'Request body must be valid JSON', 400); }
  // Same domain-typo correction as the calculator (gmial.com -> gmail.com), so the
  // card goes where the buyer meant. A typo before the @ cannot be caught; the
  // thank-you page shows the card link for exactly that case.
  if (body && body.buyer_email) body.buyer_email = correctEmailTypo(String(body.buyer_email)).email;
  const g = parseGiftPurchase(body, isPlausibleEmail);
  if (g.error) return createErrorResponse('INVALID_GIFT', g.error, 400);

  let lineItem;
  let extra = {};
  if (g.site === 'cw') {
    lineItem = { 'line_items[0][price]': 'price_1T5CZkEVDfkpGz8wnvZEnZH7' }; // $29 USD, same as self-purchase
    // Card statement BREWMEDIA* CARNIVORE (Brew 2026-11-28). Page look stays the account default.
    extra = { 'payment_intent_data[statement_descriptor_suffix]': 'CARNIVORE' };
  } else if (g.site === 'pd') {
    lineItem = {
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(PD_PLAN_PRICE_CENTS),
      'line_items[0][price_data][product_data][name]': 'Gift: a personal 7-day plan (PescoDial)',
      'line_items[0][price_data][product_data][description]': 'A gift card with a code for one personal pescatarian 7-day plan.',
    };
    extra = PD_STRIPE_BRANDING;
  } else {
    lineItem = { 'line_items[0][price]': 'price_1Tcvd0EVDfkpGz8wCtiZSJT6' }; // KD Full Protocol Bundle, $10.99 USD
    // KetoDial look on Stripe's page and the card statement, this order only (Brew
    // 2026-10-12: the gift checkout showed Carnivore Weekly, the account default).
    extra = {
      'branding_settings[display_name]': 'KetoDial',
      'branding_settings[background_color]': '#f1f5f9',
      'branding_settings[button_color]': '#0b1620',
      'branding_settings[border_style]': 'rounded',
      'branding_settings[icon][type]': 'url',
      'branding_settings[icon][url]': 'https://ketodial.com/images/ketodial-logo-512.png',
      'branding_settings[logo][type]': 'url',
      'branding_settings[logo][url]': 'https://ketodial.com/images/ketodial-logo-512.png',
      'payment_intent_data[statement_descriptor_suffix]': 'KETODIAL',
    };
  }
  try {
    const session = await createStripeCheckout(env, giftCheckoutForm(g, lineItem, extra));
    return createSuccessResponse({ url: session.url }, 200);
  } catch (err) {
    console.error('[handleGiftCheckout]', err.message);
    return createErrorResponse('STRIPE_ERROR', 'We could not open checkout just now. Please try again in a minute.', 502);
  }
}

/** POST /gift/check { code, site }  For the redeem page: is this code good here? Never claims. */
async function handleGiftCheck(request, env) {
  let body;
  try { body = await parseJsonBody(request); } catch { return createErrorResponse('INVALID_JSON', 'Request body must be valid JSON', 400); }
  const site = GIFT_BRANDS[body && body.site] ? body.site : null;
  try {
    const r = await describeGiftCode(env, body && body.code, site);
    if (!r.ok) return createErrorResponse('GIFT_CODE_REJECTED', giftErrorMessage(r.reason, site || 'cw'), 400);
    return createSuccessResponse({ ok: true, code: r.code, site: r.site, recipient_name: r.recipient_name });
  } catch (err) {
    console.error('[handleGiftCheck]', err.message);
    return createErrorResponse('GIFT_UNAVAILABLE', 'We could not check that code just now. Please try again in a minute.', 503);
  }
}

async function handleCreateCheckout(request, env) {
  try {
    // Validate content type
    if (!validateContentType(request)) {
      return createErrorResponse(
        'INVALID_CONTENT_TYPE',
        'Expected application/json',
        400
      );
    }

    // Parse request body
    let body;
    try {
      body = await parseJsonBody(request);
    } catch (err) {
      return createErrorResponse(
        'INVALID_JSON',
        'Request body must be valid JSON',
        400
      );
    }

    const { email: rawEmail, first_name, form_data, formData, success_url, cancel_url, tier_id, amount, discount_percent, coupon_code, session_token } = body;
    // Same typo correction as the calculator, so the receipt and report go where step 1 saved.
    const email = rawEmail ? correctEmailTypo(rawEmail).email : rawEmail;
    // Recovery-source attribution. Allowlisted, so an unknown value is dropped rather
    // than stored; a missing one is the ordinary organic checkout.
    const acquisitionSource = normalizeAcquisitionSource(body.acquisition_source);
    const recoveredFromCheckout = acquisitionSource ? normalizeCheckoutRef(body.recovered_from_checkout) : null;
    const finalFormData = form_data || formData;
    // The kidney acknowledgment is written only by Step 4 on the server, never taken
    // from a client at checkout.
    if (finalFormData && typeof finalFormData === 'object') delete finalFormData.kidney_risk_ack;
    // PescoDial orders (pesco-* diet) come back to PescoDial, priced the same but
    // named for PescoDial on Stripe's page (Brew, 2026-10-03: $29 USD).
    const orderSite = brandSiteForDiet(finalFormData && finalFormData.diet);

    // Map tier_id to Stripe price_id
    const tierPriceMap = {
      'bundle': 'price_1T5CZkEVDfkpGz8wnvZEnZH7',    // $29 USD - Complete Carnivore Protocol
    };

    const stripePriceId = tierPriceMap[tier_id] || tierPriceMap['bundle'];  // Default to bundle
    console.log(`[handleCreateCheckout] Tier: ${tier_id} -> Price ID: ${stripePriceId}`);

    // Validate required fields
    if (!email) {
      return createErrorResponse(
        'MISSING_EMAIL',
        'email is required',
        400
      );
    }

    if (!isPlausibleEmail(email)) {
      return createErrorResponse(
        'INVALID_EMAIL',
        'email must be a valid email address',
        400
      );
    }

    if (!finalFormData || typeof finalFormData !== 'object') {
      return createErrorResponse(
        'MISSING_FORM_DATA',
        'form_data is required and must be an object',
        400
      );
    }

    // ===== PAYMENT BOUNDARY =====
    // The earliest point in the purchase where the server sees the customer's answers
    // and money has not yet moved: no row inserted, no Stripe session created.
    //
    // The questionnaire asks the customer to resolve a contradictory goal before it
    // ever gets here, but that is a UI affordance and a UI affordance is not
    // enforcement. A crafted POST straight at this endpoint reaches the same check.
    //
    // Failing here means no charge and no half-finished purchase to unwind, which is
    // the whole reason this moved upstream of the report generator.
    // Adult-only, and no purchase of a product that depends on a target we
    // deliberately refused to compute.
    const checkoutEligibility = checkTargetEligibility(finalFormData);
    if (checkoutEligibility) {
      console.warn('[handleCreateCheckout] refusing checkout:', checkoutEligibility.code);
      return createErrorResponse(
        checkoutEligibility.code,
        checkoutEligibility.message,
        422,
        checkoutEligibility.validation
      );
    }

    const checkoutGoalConflict = detectGoalConflict(finalFormData);
    if (checkoutGoalConflict.blocking) {
      console.warn('[handleCreateCheckout] refusing checkout:', checkoutGoalConflict.message);
      return createErrorResponse(
        'GOAL_CONFLICT_UNRESOLVED',
        checkoutGoalConflict.message,
        422,
        {
          field: 'goal',
          primaryGoal: checkoutGoalConflict.primary,
          primaryGoalLabel: checkoutGoalConflict.primaryLabel,
          conflictingMotivations: checkoutGoalConflict.conflicting,
          resolution: 'CONFIRM_PRIMARY_GOAL',
          // No customer has been charged and no session row exists at this point.
          charged: false,
        }
      );
    }

    // Allow empty first_name - will be collected in Step 4 and defaulted to "Friend" in report generation
    const sanitizedFirstName = (first_name && typeof first_name === 'string' && first_name.trim().length > 0)
      ? first_name.trim()
      : '';

    // Use success/cancel URLs from request, fall back to calculator app with payment status
    const finalSuccessUrl = success_url || `https://carnivoreweekly.com/calculator.html?payment=success&session_id={CHECKOUT_SESSION_ID}#payment-success`;
    const finalCancelUrl = cancel_url || `https://carnivoreweekly.com/calculator.html?payment=cancelled#upgrade-cta`;

    // Generate UUIDs
    const sessionUUID = generateUUID();

    // ===== STEP 1: INSERT INTO DATABASE =====

    const insertResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=representation',
        },
        body: JSON.stringify({
          id: sessionUUID,
          email,
          first_name: sanitizedFirstName,
          form_data: finalFormData,
          payment_status: 'pending',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!insertResponse.ok) {
      const errorText = await insertResponse.text();
      console.error('Supabase insert error:', errorText);
      return createErrorResponse(
        'DB_INSERT_FAILED',
        'Failed to save assessment data',
        500,
        errorText
      );
    }

    const insertedData = await insertResponse.json();
    const dbSession = Array.isArray(insertedData) ? insertedData[0] : insertedData;

    if (!dbSession?.id) {
      console.error('No session ID returned from database');
      return createErrorResponse(
        'DB_RESPONSE_ERROR',
        'Database did not return session ID',
        500
      );
    }

    // ===== GIFT CODE: SOMEONE ALREADY PAID FOR THIS REPORT =====
    // Reached only after the payment boundary above, so a refused checkout never
    // burns a gift. The claim is one conditional UPDATE: single-use by construction,
    // unlike a Stripe 100% coupon on the free path below (bead c47q).
    if (coupon_code && looksLikeGiftCode(coupon_code)) {
      const giftCode = normalizeGiftCode(coupon_code);
      let claimed = null;
      try {
        claimed = await claimGift(env, giftCode, orderSite, email);
      } catch (err) {
        console.error('[handleCreateCheckout] gift claim error:', err.message);
        return createErrorResponse('GIFT_UNAVAILABLE', 'We could not check your gift code just now. Please try again in a minute.', 503);
      }
      if (!claimed) {
        const why = await describeGiftCode(env, giftCode, orderSite).catch(() => ({ reason: 'invalid' }));
        return createErrorResponse('GIFT_CODE_REJECTED', giftErrorMessage(why.reason || 'invalid', orderSite), 409);
      }
      const nowIso = new Date().toISOString();
      const paidRes = await fetch(
        `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionUUID}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            'Prefer': 'return=representation',
          },
          body: JSON.stringify({ payment_status: 'completed', stripe_payment_intent_id: `gift_${giftCode}`, updated_at: nowIso }),
        }
      );
      const paidRows = paidRes.ok ? await paidRes.json().catch(() => []) : [];
      if (!paidRes.ok || !Array.isArray(paidRows) || !paidRows.length) {
        console.error('[handleCreateCheckout] gift redeemed but session not marked paid:', paidRes.status);
        await releaseGift(env, claimed.id);
        return createErrorResponse('GIFT_REDEEM_FAILED', 'We could not start your plan just now. Your gift code still works, so please try again in a minute.', 500);
      }
      await attachRedemption(env, claimed.id, { redeemed_session_id: sessionUUID });
      if (session_token && typeof session_token === 'string') {
        const giftSync = await fetch(
          `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${encodeURIComponent(session_token)}&payment_status=eq.pending`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
            body: JSON.stringify({
              payment_status: 'completed',
              amount_paid_cents: 0,
              stripe_payment_intent_id: `gift_${giftCode}`,
              paid_at: nowIso,
              updated_at: nowIso,
            }),
          }
        );
        if (!giftSync.ok) console.warn('Gift redemption: calculator_sessions_v2 sync failed:', await giftSync.text());
      }
      console.log(`[handleCreateCheckout] gift ${giftCode} redeemed for assessment ${sessionUUID} (${orderSite})`);
      return createSuccessResponse({
        success: true,
        gift: true,
        amount: 0,
        checkout_url: orderSite === 'pd'
          ? `${pdReturnBase(request)}/calculator/?payment=success&session_id=${sessionUUID}#payment-success`
          : `https://carnivoreweekly.com/calculator.html?payment=success&session_id=${sessionUUID}#payment-success`,
        session_uuid: sessionUUID,
        message: 'Gift redeemed',
      }, 200);
    }

    // ===== CHECK FOR 100% DISCOUNT - BYPASS STRIPE =====

    // SECURITY (bead u6ty): amount and discount_percent arrive from the
    // client and must never be trusted — the free bypass requires a coupon
    // code that Stripe itself confirms is 100% off. Anything else falls
    // through to real Stripe checkout at the server-side price ID.
    let validatedFreeCoupon = null;
    if (coupon_code && (discount_percent === 100 || amount === 0)) {
      const freeCheck = await validateCoupon(coupon_code, env);
      if (freeCheck.valid && freeCheck.percent === 100) {
        validatedFreeCoupon = freeCheck;
      } else {
        console.warn(`[handleCreateCheckout] Free-checkout attempt rejected: coupon=${coupon_code} valid=${freeCheck.valid} percent=${freeCheck.percent ?? 'n/a'}`);
      }
    } else if (discount_percent === 100 || amount === 0) {
      console.warn('[handleCreateCheckout] Free-checkout attempt rejected: no coupon code supplied');
    }

    if (validatedFreeCoupon) {
      console.log('[handleCreateCheckout] Stripe-verified 100% coupon - bypassing Stripe');

      // Update database to mark as completed (free checkout)
      const updateResponse = await fetch(
        `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionUUID}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          },
          body: JSON.stringify({
            payment_status: 'completed',
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!updateResponse.ok) {
        const updateError = await updateResponse.text();
        console.error('Failed to update free checkout session:', updateError);
      }

      // Free checkouts never hit the Stripe webhook, so sync the funnel row
      // (calculator_sessions_v2) here or it stays 'pending' forever
      if (session_token && typeof session_token === 'string') {
        const freeSyncRes = await fetch(
          `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?session_token=eq.${encodeURIComponent(session_token)}&payment_status=eq.pending`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
            body: JSON.stringify({
              // payment_integrity constraint: 'completed' requires a non-null
              // payment intent, and free checkouts have none — record a
              // synthetic marker. is_premium omitted (needs tier_id, see
              // premium_requires_payment; payment_status is the paid signal).
              payment_status: 'completed',
              amount_paid_cents: 0,
              stripe_payment_intent_id: `free_coupon_${(coupon_code || '100pct').toString().slice(0, 40)}`,
              paid_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }),
          }
        );
        if (!freeSyncRes.ok) {
          console.warn('Free checkout: calculator_sessions_v2 sync failed:', await freeSyncRes.text());
        }
      }

      // Return success response with direct redirect (no Stripe)
      return createSuccessResponse({
        success: true,
        checkout_url: orderSite === 'pd'
          ? `${pdReturnBase(request)}/calculator/?payment=success&session_id=${sessionUUID}#payment-success`
          : `https://carnivoreweekly.com/calculator.html?payment=success&session_id=${sessionUUID}#payment-success`,
        session_uuid: sessionUUID,
        message: 'Free checkout completed (100% discount)',
      }, 200);
    }

    // ===== STEP 2: CREATE STRIPE CHECKOUT SESSION =====

    // Construct success/cancel URLs with sessionUUID as the session_id
    // HARDCODED to production URL to prevent undefined/localhost issues
    const requestOrigin = request.headers.get('origin') || '';
    let baseDomain = 'https://carnivoreweekly.com';

    // For localhost testing only, use the request origin
    if (requestOrigin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestOrigin)) {
      baseDomain = requestOrigin;
      console.log('[Worker] Detected localhost - using request origin:', baseDomain);
    }

    // `src` rides the round trip through Stripe so the page the buyer returns to can
    // tag its purchase event even if this tab's storage was lost on the way.
    const srcParam = acquisitionSource ? `&src=${acquisitionSource}` : '';
    const successUrlWithId = orderSite === 'pd'
      ? `${pdReturnBase(request)}/calculator/?payment=success&session_id=${sessionUUID}${srcParam}#payment-success`
      : `${baseDomain}/calculator.html?payment=success&session_id=${sessionUUID}${srcParam}#payment-success`;
    const cancelUrlWithId = orderSite === 'pd'
      ? `${pdReturnBase(request)}/calculator/?payment=cancelled&session_id=${sessionUUID}${srcParam}`
      : `${baseDomain}/calculator.html?payment=cancelled&session_id=${sessionUUID}${srcParam}#upgrade-cta`;

    console.log('Sending to Stripe:');
    console.log('  success_url:', successUrlWithId);
    console.log('  cancel_url:', cancelUrlWithId);

    const stripeCheckoutPayload = {
      payment_method_types: ['card'],
      line_items: [
        {
          price: stripePriceId,
          quantity: 1,
        },
      ],
      mode: 'payment',
      success_url: successUrlWithId,
      cancel_url: cancelUrlWithId,
      customer_email: email,
      client_reference_id: sessionUUID,
      metadata: {
        assessment_session_id: sessionUUID,
        email,
        first_name: sanitizedFirstName,
      },
    };

    // Build form-encoded body with proper Stripe format
    const formBody = new URLSearchParams();
    formBody.append('payment_method_types[]', 'card');
    if (orderSite === 'pd') {
      // Same server-side price ($29 USD), PescoDial name on Stripe's checkout page.
      // The amount is a constant here, never read from the request.
      formBody.append('line_items[0][price_data][currency]', 'usd');
      formBody.append('line_items[0][price_data][unit_amount]', String(PD_PLAN_PRICE_CENTS));
      formBody.append('line_items[0][price_data][product_data][name]', 'Your Full 7-Day Plan (PescoDial)');
      formBody.append('line_items[0][price_data][product_data][description]', 'Personal pescatarian 7-day plan: meal plan, grocery list, recipes, fish plan.');
      // PescoDial look on Stripe's page and on the card statement, this order only;
      // CW orders keep the account defaults (Brew, 2026-10-03).
      for (const [k, v] of Object.entries(PD_STRIPE_BRANDING)) formBody.append(k, v);
      formBody.append('payment_intent_data[metadata][site]', 'pescodial');
    } else {
      formBody.append('line_items[0][price]', stripePriceId);
      // Card statement BREWMEDIA* CARNIVORE (Brew 2026-11-28). Page look stays the account default.
      formBody.append('payment_intent_data[statement_descriptor_suffix]', 'CARNIVORE');
      formBody.append('payment_intent_data[metadata][site]', 'carnivoreweekly');
    }
    formBody.append('line_items[0][quantity]', '1');
    formBody.append('mode', 'payment');

    // ===== APPLY COUPON TO STRIPE CHECKOUT (IF PROVIDED) =====
    let couponApplied = false;
    if (coupon_code) {
      console.log(`[Coupon] Validating coupon: ${coupon_code}`);
      const couponResult = await validateCoupon(coupon_code, env);

      if (couponResult.valid) {
        // Minted per-subscriber codes apply as promotion codes (so Stripe
        // enforces expires_at/max_redemptions); static map codes apply as
        // raw coupons, same as before.
        if (couponResult.stripe_promotion_code_id) {
          console.log(`[Coupon] Valid promotion code! Applying ${couponResult.stripe_promotion_code_id} to checkout`);
          formBody.append('discounts[0][promotion_code]', couponResult.stripe_promotion_code_id);
        } else {
          console.log(`[Coupon] Valid! Applying ${couponResult.stripe_coupon_id} to checkout`);
          formBody.append('discounts[0][coupon]', couponResult.stripe_coupon_id);
        }
        couponApplied = true;
        // Stamp the code on the Checkout Session so attribution survives in the
        // webhook payload and stripe_webhook_events without a second Stripe
        // lookup. ETSY50 here means an Etsy insert card produced this sale.
        formBody.append('metadata[coupon_code]', String(coupon_code).toUpperCase().slice(0, 40));
      } else {
        console.log(`[Coupon] Invalid: ${couponResult.error}`);
        // Don't fail checkout - just proceed without discount
        // User was already warned by /validate-coupon endpoint
      }
    }

    // IMPORTANT: Can't use both 'discounts' and 'allow_promotion_codes' in same request
    // Only allow manual promo code entry if we didn't programmatically apply a coupon
    if (!couponApplied) {
      formBody.append('allow_promotion_codes', 'true');  // Allow manual entry in Stripe UI
    }
    // Send complete URLs with session_id to Stripe
    formBody.append('success_url', successUrlWithId);
    formBody.append('cancel_url', cancelUrlWithId);
    formBody.append('customer_email', email);
    formBody.append('client_reference_id', sessionUUID);
    formBody.append('metadata[assessment_session_id]', sessionUUID);
    formBody.append('metadata[email]', email);
    formBody.append('metadata[first_name]', sanitizedFirstName);
    // Funnel-row link: calculator_sessions_v2 has its own UUID keyed by
    // session_token, so the webhook needs this token to mark the right
    // funnel row paid (ISSUE bead carnivore-weekly-bryy)
    if (session_token && typeof session_token === 'string') {
      formBody.append('metadata[calc_session_token]', session_token);
    }
    // Recovery-source attribution, read back on checkout.session.completed.
    if (acquisitionSource) {
      formBody.append('metadata[acquisition_source]', acquisitionSource);
      if (recoveredFromCheckout) formBody.append('metadata[recovered_from_checkout]', recoveredFromCheckout);
    }

    console.log('=== STRIPE REQUEST DEBUG ===');
    console.log('URL:', 'https://api.stripe.com/v1/checkout/sessions');
    console.log('Method:', 'POST');
    console.log('Headers:', {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Bearer ${env.STRIPE_SECRET_KEY ? 'SET' : 'MISSING'}`,
    });
    console.log('Body (form-encoded):', formBody.toString());

    const stripeResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    console.log('Stripe HTTP Status:', stripeResponse.status);
    console.log('Stripe Response OK:', stripeResponse.ok);

    if (!stripeResponse.ok) {
      const stripeError = await stripeResponse.text();
      console.error('❌ Stripe error (non-200):', stripeError);
      return createErrorResponse(
        'STRIPE_ERROR',
        'Failed to create Stripe checkout session',
        500,
        stripeError
      );
    }

    const stripeResponseText = await stripeResponse.text();
    console.log('=== STRIPE RESPONSE TEXT ===');
    console.log(stripeResponseText);

    let stripeSession;
    try {
      stripeSession = JSON.parse(stripeResponseText);
      console.log('=== STRIPE RESPONSE JSON (PARSED) ===');
      console.log(JSON.stringify(stripeSession, null, 2));
    } catch (parseErr) {
      console.error('Failed to parse Stripe response as JSON:', parseErr.message);
      console.error('Raw response was:', stripeResponseText);
      return createErrorResponse(
        'STRIPE_PARSE_ERROR',
        'Failed to parse Stripe response',
        500,
        stripeResponseText
      );
    }

    console.log('=== STRIPE SESSION FIELDS ===');
    console.log('id:', stripeSession?.id);
    console.log('url:', stripeSession?.url);
    console.log('object:', stripeSession?.object);
    console.log('status:', stripeSession?.status);
    console.log('All keys:', Object.keys(stripeSession || {}));

    if (!stripeSession?.id || !stripeSession?.url) {
      console.error('❌ Invalid Stripe response: Missing id or url');
      console.error('Full response:', JSON.stringify(stripeSession, null, 2));
      return createErrorResponse(
        'STRIPE_RESPONSE_ERROR',
        'Stripe session created but missing required fields',
        500,
        JSON.stringify({ expected: { id: '...', url: '...' }, got: stripeSession })
      );
    }

    console.log('✅ Stripe session valid. URL:', stripeSession.url);
    console.log('Stripe will redirect to:');
    console.log('  success_url:', successUrlWithId);
    console.log('  cancel_url:', cancelUrlWithId);

    // ===== STEP 3: UPDATE DATABASE WITH STRIPE SESSION ID =====

    const updateResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionUUID}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          stripe_session_id: stripeSession.id,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!updateResponse.ok) {
      const updateError = await updateResponse.text();
      console.error('Supabase update error:', updateError);
      // Log but don't fail - Stripe session is created, just not linked
      console.warn('Could not update Stripe session ID in database, but checkout session was created');
    }

    // ===== RETURN SUCCESS RESPONSE =====

    return createSuccessResponse({
      success: true,
      url: stripeSession.url,
      session_id: stripeSession.id,
      session_uuid: sessionUUID,
      amount: stripeSession.amount_total,
      message: 'Checkout session created',
    }, 201);

  } catch (err) {
    console.error('handleCreateCheckout error:', err);
    return createErrorResponse(
      'INTERNAL_ERROR',
      'An unexpected error occurred',
      500,
      err.message
    );
  }
}

// ===== ETSY INTEGRATION =====

/**
 * Handle Etsy OAuth callback
 * Exchanges auth code for access + refresh tokens
 */
async function handleEtsyCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  if (error) {
    return new Response(`
      <html><body style="font-family:system-ui;padding:40px;text-align:center">
        <h1>❌ Etsy Authorization Failed</h1>
        <p>Error: ${error}</p>
        <p>${url.searchParams.get('error_description') || ''}</p>
      </body></html>
    `, { status: 400, headers: { 'Content-Type': 'text/html' } });
  }

  if (!code) {
    return new Response(`
      <html><body style="font-family:system-ui;padding:40px;text-align:center">
        <h1>❌ Missing Authorization Code</h1>
        <p>No code received from Etsy.</p>
      </body></html>
    `, { status: 400, headers: { 'Content-Type': 'text/html' } });
  }

  try {
    // Get stored PKCE verifier from KV (stored when auth was initiated)
    const storedData = await env.ETSY_AUTH_KV?.get(state, 'json');
    if (!storedData?.code_verifier) {
      return new Response(`
        <html><body style="font-family:system-ui;padding:40px;text-align:center">
          <h1>❌ Invalid State</h1>
          <p>Session expired or invalid. Please try again.</p>
        </body></html>
      `, { status: 400, headers: { 'Content-Type': 'text/html' } });
    }

    // Exchange code for tokens
    const tokenResponse = await fetch('https://api.etsy.com/v3/public/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: env.ETSY_CLIENT_ID,
        redirect_uri: env.ETSY_REDIRECT_URI,
        code,
        code_verifier: storedData.code_verifier
      })
    });

    const tokens = await tokenResponse.json();

    if (tokens.error) {
      return new Response(`
        <html><body style="font-family:system-ui;padding:40px;text-align:center">
          <h1>❌ Token Exchange Failed</h1>
          <p>${tokens.error_description || tokens.error}</p>
        </body></html>
      `, { status: 400, headers: { 'Content-Type': 'text/html' } });
    }

    // Store tokens in Supabase
    const expiresAt = new Date(Date.now() + (tokens.expires_in * 1000)).toISOString();

    await fetch(`${env.SUPABASE_URL}/rest/v1/etsy_tokens`, {
      method: 'POST',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates'
      },
      body: JSON.stringify({
        id: 'primary',
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: expiresAt,
        user_id: tokens.access_token.split('.')[0], // Extract user ID from token
        updated_at: new Date().toISOString()
      })
    });

    // Clean up KV
    await env.ETSY_AUTH_KV?.delete(state);

    return new Response(`
      <html><body style="font-family:system-ui;padding:40px;text-align:center">
        <h1>✅ Etsy Connected!</h1>
        <p>Access token received and stored.</p>
        <p>Expires in: ${tokens.expires_in} seconds</p>
        <p>You can close this window.</p>
      </body></html>
    `, { headers: { 'Content-Type': 'text/html' } });

  } catch (err) {
    console.error('Etsy callback error:', err);
    return new Response(`
      <html><body style="font-family:system-ui;padding:40px;text-align:center">
        <h1>❌ Error</h1>
        <p>${err.message}</p>
      </body></html>
    `, { status: 500, headers: { 'Content-Type': 'text/html' } });
  }
}

/**
 * Initiate Etsy OAuth flow
 * Generates PKCE challenge and returns auth URL
 */
async function handleEtsyAuthInit(request, env) {
  // Generate PKCE
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const verifier = btoa(String.fromCharCode(...verifierBytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const challenge = btoa(String.fromCharCode(...new Uint8Array(hashBuffer)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

  // Generate state
  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(stateBytes);
  const state = Array.from(stateBytes).map(b => b.toString(16).padStart(2, '0')).join('');

  // Store verifier in KV for callback
  await env.ETSY_AUTH_KV?.put(state, JSON.stringify({
    code_verifier: verifier,
    created_at: Date.now()
  }), { expirationTtl: 600 }); // 10 min TTL

  // Build auth URL
  const authUrl = new URL('https://www.etsy.com/oauth/connect');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', env.ETSY_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', env.ETSY_REDIRECT_URI);
  authUrl.searchParams.set('scope', 'listings_r listings_w shops_r');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  return createSuccessResponse({ auth_url: authUrl.toString(), state });
}

/**
 * Refresh Etsy access token
 */
async function handleEtsyRefresh(request, env) {
  try {
    // Get current refresh token from Supabase
    const tokenRes = await fetch(
      `${env.SUPABASE_URL}/rest/v1/etsy_tokens?id=eq.primary&select=refresh_token`,
      {
        headers: {
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        }
      }
    );
    const tokens = await tokenRes.json();

    if (!tokens?.[0]?.refresh_token) {
      return createErrorResponse('NO_TOKEN', 'No refresh token found. Re-authorize with Etsy.', 401);
    }

    // Refresh the token
    const refreshRes = await fetch('https://api.etsy.com/v3/public/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: env.ETSY_CLIENT_ID,
        refresh_token: tokens[0].refresh_token
      })
    });

    const newTokens = await refreshRes.json();

    if (newTokens.error) {
      return createErrorResponse('REFRESH_FAILED', newTokens.error_description || newTokens.error, 400);
    }

    // Update stored tokens
    const expiresAt = new Date(Date.now() + (newTokens.expires_in * 1000)).toISOString();

    await fetch(`${env.SUPABASE_URL}/rest/v1/etsy_tokens?id=eq.primary`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        access_token: newTokens.access_token,
        refresh_token: newTokens.refresh_token,
        expires_at: expiresAt,
        updated_at: new Date().toISOString()
      })
    });

    return createSuccessResponse({
      message: 'Token refreshed',
      expires_at: expiresAt
    });

  } catch (err) {
    console.error('Etsy refresh error:', err);
    return createErrorResponse('INTERNAL_ERROR', err.message, 500);
  }
}

/**
 * Get valid Etsy access token (refresh if needed)
 */
async function getEtsyAccessToken(env) {
  const tokenRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/etsy_tokens?id=eq.primary&select=*`,
    {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      }
    }
  );
  const tokens = await tokenRes.json();

  if (!tokens?.[0]) {
    throw new Error('No Etsy tokens found. Please authorize first.');
  }

  const token = tokens[0];
  const expiresAt = new Date(token.expires_at);
  const now = new Date();

  // Refresh if expires in less than 5 minutes
  if (expiresAt - now < 5 * 60 * 1000) {
    const refreshRes = await fetch('https://api.etsy.com/v3/public/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: env.ETSY_CLIENT_ID,
        refresh_token: token.refresh_token
      })
    });

    const newTokens = await refreshRes.json();
    if (newTokens.error) throw new Error(newTokens.error_description || newTokens.error);

    // Update stored tokens
    const newExpiresAt = new Date(Date.now() + (newTokens.expires_in * 1000)).toISOString();
    await fetch(`${env.SUPABASE_URL}/rest/v1/etsy_tokens?id=eq.primary`, {
      method: 'PATCH',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        access_token: newTokens.access_token,
        refresh_token: newTokens.refresh_token,
        expires_at: newExpiresAt,
        updated_at: new Date().toISOString()
      })
    });

    return newTokens.access_token;
  }

  return token.access_token;
}

/**
 * Get Etsy shop info
 */
async function handleEtsyGetShop(request, env) {
  try {
    const accessToken = await getEtsyAccessToken(env);
    const userId = accessToken.split('.')[0];

    const shopRes = await fetch(`https://api.etsy.com/v3/application/users/${userId}/shops`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'x-api-key': env.ETSY_CLIENT_ID
      }
    });

    const shop = await shopRes.json();
    return createSuccessResponse(shop);

  } catch (err) {
    console.error('Etsy get shop error:', err);
    return createErrorResponse('ETSY_ERROR', err.message, 500);
  }
}

/**
 * Create Etsy listing
 */
async function handleEtsyCreateListing(request, env) {
  try {
    const body = await parseJsonBody(request);
    const accessToken = await getEtsyAccessToken(env);
    const userId = accessToken.split('.')[0];

    // Get shop ID first
    const shopRes = await fetch(`https://api.etsy.com/v3/application/users/${userId}/shops`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'x-api-key': env.ETSY_CLIENT_ID
      }
    });
    const shopData = await shopRes.json();
    const shopId = shopData.results?.[0]?.shop_id;

    if (!shopId) {
      return createErrorResponse('NO_SHOP', 'No shop found for this user', 404);
    }

    // Create draft listing
    const listingRes = await fetch(
      `https://api.etsy.com/v3/application/shops/${shopId}/listings`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'x-api-key': env.ETSY_CLIENT_ID,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          quantity: body.quantity || 999,
          title: body.title,
          description: body.description,
          price: body.price,
          who_made: body.who_made || 'i_did',
          when_made: body.when_made || '2020_2025',
          taxonomy_id: body.taxonomy_id,
          type: 'download',
          tags: body.tags || []
        })
      }
    );

    const listing = await listingRes.json();

    if (listing.error) {
      return createErrorResponse('LISTING_FAILED', listing.error, 400);
    }

    return createSuccessResponse({
      listing_id: listing.listing_id,
      url: `https://www.etsy.com/listing/${listing.listing_id}`,
      message: 'Draft listing created. Upload files to activate.'
    }, 201);

  } catch (err) {
    console.error('Etsy create listing error:', err);
    return createErrorResponse('ETSY_ERROR', err.message, 500);
  }
}

// ===== MAIN ROUTER =====

function getCorsOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:3000',
    'http://localhost:8766',
    'http://localhost:8767',
    'https://carnivoreweekly.com',
    'https://ketodial.com',       // KD pages call this worker for the shared refund endpoint
    'https://www.ketodial.com',
    'https://getketodial.com',     // KetoDial pilot address (newsletter, feedback, refund)
    'https://www.getketodial.com',
    'https://pescodial.com',      // PescoDial calculator (Brew, 2026-10-03)
    'https://www.pescodial.com',
    'https://pescodial.pages.dev',
    env.FRONTEND_URL
  ].filter(Boolean);

  return allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
}

// ===== KETODIAL WELCOME (keto/low-carb calculator opt-ins) =====
// Someone used the Carnivore Weekly calculator, chose keto or low-carb, and opted in.
// They likely don't know KetoDial exists — introduce the sister site, then they land
// on the KD weekly newsletter. Best-effort: failures are logged, never block signup.
async function sendKetoDialWelcome(email, env) {
  if (!env.RESEND_API_KEY) {
    console.error('KD welcome: RESEND_API_KEY not configured');
    return;
  }
  const unsubUrl = await buildUnsubscribeUrl(env, email, 'kd');
  const html = `<div style="margin:0;padding:0;background:#e2eef7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#334155">
  <div style="max-width:600px;margin:0 auto;background:#ffffff">
    <div style="background:linear-gradient(135deg,#38bdf8 0%,#2dd4bf 100%);padding:32px 24px;text-align:center">
      <h1 style="margin:0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:1px">KetoDial</h1>
      <div style="color:#e0f7ff;font-size:14px;margin-top:6px">Welcome to the keto side</div>
    </div>
    <div style="padding:30px 26px;line-height:1.7;font-size:16px;color:#334155">
      <p style="margin:0 0 16px 0">Hey, and welcome.</p>
      <p style="margin:0 0 16px 0">You just ran your macros over at Carnivore Weekly and landed on keto. That's our cue to say hi, because keto is exactly what we do over here at KetoDial. Same small team, sister site. You'll just feel more at home on this side.</p>
      <p style="margin:0 0 10px 0;font-weight:700;color:#0f172a">Here's what's waiting for you, all free:</p>
      <ul style="margin:0 0 16px 0;padding-left:20px">
        <li style="margin-bottom:8px">70+ keto recipes with the fat, protein, and net carbs already worked out. No math on your end.</li>
        <li style="margin-bottom:8px">Straight guides on the stuff that trips people up early: keto flu, electrolytes, and what to do when the scale stalls.</li>
      </ul>
      <p style="margin:0 0 20px 0">Start with the recipes. Cook one thing this week and see how easy it feels when the numbers are already done.</p>
      <a href="https://ketodial.com/recipes/?utm_source=cw_calculator&amp;utm_medium=email&amp;utm_campaign=kd_welcome" style="display:block;background:#38bdf8;color:#ffffff;text-decoration:none;padding:16px 28px;border-radius:8px;font-weight:700;font-size:17px;text-align:center;margin:0 0 20px 0">Browse the recipes</a>
      <p style="margin:0 0 16px 0">Feeling the keto flu or stuck at a stall? The guides cover both. <a href="https://ketodial.com/blog/?utm_source=cw_calculator&amp;utm_medium=email&amp;utm_campaign=kd_welcome" style="color:#0ea5b7;font-weight:600">Read the keto guides</a>.</p>
      <p style="margin:0 0 16px 0;font-size:15px;color:#475569">And if you ever want someone in your corner, <a href="https://ketodial.com/?utm_source=cw_calculator&amp;utm_medium=email&amp;utm_campaign=kd_welcome_coach" style="color:#0ea5b7;font-weight:600">KetoDial Coach</a> is weekly 1:1 keto coaching for $49/mo. It's there if you want it, no pressure at all.</p>
      <p style="margin:0 0 16px 0">From here, you'll get the KetoDial newsletter once a week. Recipes and practical keto stuff you can actually use. One email, no fluff.</p>
      <div style="margin-top:26px;padding-top:18px;border-top:1px solid #e2e8f0">
        <p style="margin:0 0 4px 0;color:#475569">Glad you're here,</p>
        <p style="margin:0;color:#0f172a;font-weight:700">The KetoDial Team</p>
      </div>
    </div>
    <div style="background:#f1f5f9;padding:18px;text-align:center;font-size:12px;color:#64748b">
      <p style="margin:0 0 6px 0">You're getting this because you signed up through the Carnivore Weekly calculator and chose keto.</p>
      <p style="margin:0"><a href="${unsubUrl}" style="color:#64748b;text-decoration:underline">Unsubscribe</a></p>
      <p style="margin:6px 0 0 0;color:#94a3b8">KetoDial · 7235 Fitzsimmons Rd North, Whistler, BC V8E 0E3, Canada</p>
    </div>
  </div>
</div>`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'KetoDial <ketodial@ketodial.com>',
        to: [email],
        reply_to: 'newsletter@carnivoreweekly.com',
        subject: 'You found the keto side of the family',
        html,
        tags: [
          { name: 'email_type', value: 'kd_welcome' },
          { name: 'site', value: 'kd' },
        ],
      }),
    });
    if (!r.ok) console.error('KD welcome send failed:', r.status, await r.text().catch(() => ''));
  } catch (e) {
    console.error('KD welcome send error:', String(e));
  }
}

// ===== CARNIVORE COACH WAITLIST HANDLER =====
async function handleCoachWaitlist(request, env) {
  try {
    const { email, first_name, source } = await request.json();
    if (!email || !isPlausibleEmail(email)) {
      return createErrorResponse('INVALID_EMAIL', 'A valid email is required', 400);
    }
    const cleanEmail = email.trim().toLowerCase();

    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/coach_waitlist`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify({
        email: cleanEmail,
        first_name: (first_name || '').trim() || null,
        source: source || 'coach-page',
        status: 'waiting',
        site: 'cw',
      }),
    });

    // 409 = duplicate signup; treat as success so the user sees "you're on the list"
    if (!response.ok && response.status !== 409) {
      const errorText = await response.text();
      console.error('coach_waitlist insert error:', response.status, errorText);
      return createErrorResponse('WAITLIST_ERROR', 'Could not join the waitlist, please try again', 500);
    }

    // Notify Brew (best-effort, never blocks the signup)
    if (env.RESEND_API_KEY && response.ok) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
            to: [ownerAlertAddress(env)],
            subject: `Coach waitlist signup: ${cleanEmail}`,
            html: `<p>New Carnivore Coach founding-cohort reservation: <strong>${cleanEmail}</strong> (source: ${source || 'coach-page'})</p>`,
          }),
        });
      } catch (e) {
        console.error('coach waitlist notify failed:', e);
      }
    }

    return createSuccessResponse({ message: 'You are on the list' });
  } catch (err) {
    console.error('handleCoachWaitlist error:', err);
    return createErrorResponse('INTERNAL_ERROR', String(err), 500);
  }
}

// ===== NEWSLETTER SUBSCRIBE HANDLER (in-house: Supabase + Resend) =====
async function handleSubscribe(request, env) {
  try {
    const { email, site, source, diet_type } = await request.json();
    if (!email || !isPlausibleEmail(email.trim())) {
      return createErrorResponse('INVALID_EMAIL', 'Valid email required', 400);
    }
    // Fix typos rather than refuse them: known misspellings and dead domains with
    // one confident near-miss are corrected; only an unfixable dead domain is refused.
    const resolved = await resolveSignupEmail(email);
    if (resolved.error) return resolved.error;
    return await subscribeCore(env, resolved.email, source || 'homepage', diet_type, site);
  } catch (err) {
    return createErrorResponse('SUBSCRIBE_ERROR', String(err), 500);
  }
}

// Core enrollment shared by POST /api/v1/subscribe and the server-side hook in
// handleSaveStep2. The client-side subscribe fetch is silently dropped by ad
// blockers ("subscribe" paths are on common blocklists) — ~30% of step-3 users
// were missing from every drip before the worker enrolled authoritatively
// (bead 39ow, 2026-08-01). Duplicate enrollments resolve as success, so the
// client call and this path can both fire.
async function subscribeCore(env, cleanEmail, sourceValue, diet_type, site) {

    // Route by diet_type when the calculator provides it. Carnivore selectors enter
    // the CW 30-day drip; keto and low-carb enter the KD 30-day drip (its day-1
    // replaces the old one-off KD welcome email — never send both). Pescatarian
    // (no home yet) is held on the CW newsletter, no drip. Unknown/absent diet falls
    // back to the carnivore drip, the safe default on a carnivore site. Homepage
    // forms pass an explicit `site`: each enrolls its own site's newsletter + drip.
    // PescoDial styles (pesco-*) belong to PescoDial: its newsletter and drip
    // (Brew, 2026-10-03). Plain 'pescatarian' from the CW calculator stays put.
    let newsletterSite = 'cw';
    let enrollDrip = true;
    let sendKdWelcome = false;
    const diet = (diet_type || '').toLowerCase().replace(/[^a-z]/g, '');
    if (diet_type) {
      if (diet.indexOf('pesco') === 0) {
        newsletterSite = 'pd';
        enrollDrip = true;
      } else if (diet === 'keto' || diet === 'lowcarb') {
        newsletterSite = 'kd';
        enrollDrip = true;
      } else if (diet === 'pescatarian') {
        newsletterSite = 'cw';
        enrollDrip = false;
      } else {
        newsletterSite = 'cw';
        enrollDrip = true;
      }
    } else {
      newsletterSite = (site === 'kd' || site === 'pd') ? site : 'cw';
      enrollDrip = true;
    }
    const dripSite = newsletterSite;

    // Upsert into newsletter_subscribers (re-activates unsubscribed users)
    const nlRes = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/upsert_newsletter_subscriber`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({
        p_email: cleanEmail,
        p_site: newsletterSite,
        p_signup_source: sourceValue,
      }),
    });
    if (!nlRes.ok) console.error('Newsletter upsert error:', await nlRes.text());

    // Legacy path: sendKetoDialWelcome() is retained for any future non-drip KD
    // signup flow, but drip enrollees get the KD drip day-1 instead (never both).
    if (sendKdWelcome) {
      await sendKetoDialWelcome(cleanEmail, env);
    }

    // Enroll into the matching site's 30-day drip
    if (enrollDrip) {
      const dripRes = await fetch(`${env.SUPABASE_URL}/rest/v1/drip_subscribers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          email: cleanEmail,
          source: sourceValue,
          site: dripSite,
        }),
      });

      if (dripRes.ok) {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      // 409/23505 = already exists — treat as success (drip already running)
      const errBody = await dripRes.text().catch(() => '');
      if (dripRes.status === 409 || errBody.includes('23505') || errBody.includes('duplicate')) {
        return new Response(JSON.stringify({ success: true, existing: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      console.error('Subscribe error:', dripRes.status, errBody);
      return createErrorResponse('SUBSCRIBE_FAILED', 'Subscription failed', 500);
    }

    // Newsletter-only signups (KetoDial keto/low-carb, held pescatarian): no drip
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
}

// ===== FEEDBACK HANDLER =====
const FEEDBACK_SITE_LABELS = { cw: 'Carnivore Weekly', kd: 'KetoDial', pd: 'PescoDial' };

async function handleFeedback(request, env) {
  try {
    const { request_text, email, site: rawSite } = await request.json();
    // CW's modal sends no site; KetoDial and PescoDial send 'kd' / 'pd' (2026-10-10).
    const site = rawSite == null ? 'cw' : String(rawSite);
    if (!Object.hasOwn(FEEDBACK_SITE_LABELS, site)) {
      return createErrorResponse('INVALID_SITE', 'Unknown site', 400);
    }

    if (!email || !isPlausibleEmail(email)) {
      return createErrorResponse('INVALID_EMAIL', 'A valid email is required', 400);
    }
    if (!request_text || request_text.trim().length < 10) {
      return createErrorResponse('INVALID_FEEDBACK', 'Feedback must be at least 10 characters', 400);
    }
    if (request_text.length > 1000) {
      return createErrorResponse('FEEDBACK_TOO_LONG', 'Feedback must be under 1000 characters', 400);
    }

    const response = await fetch(
      `${env.SUPABASE_URL}/rest/v1/content_feedback`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          request_text: request_text.trim(),
          email: email || null,
          fingerprint: null,
          ip_address: request.headers.get('CF-Connecting-IP') || null,
          site,
        }),
      }
    );

    if (response.ok || response.status === 201) {
      // Notify Brew via Resend so feedback doesn't just sit in the DB unseen
      if (env.RESEND_API_KEY) {
        try {
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${env.RESEND_API_KEY}`,
            },
            body: JSON.stringify({
              from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
              to: [ownerAlertAddress(env)],
              ...(email ? { reply_to: email } : {}),
              subject: `New site feedback (${FEEDBACK_SITE_LABELS[site]})`,
              html: `
                <h2>New feedback submission: ${FEEDBACK_SITE_LABELS[site]}</h2>
                <p><strong>From:</strong> ${escapeHTML(email || '(no email provided)')}</p>
                <p><strong>Message:</strong><br>${escapeHTML(request_text.trim()).replace(/\n/g, '<br>')}</p>
              `,
            }),
          });
        } catch (notifyErr) {
          console.error('[Feedback] Resend notification failed:', notifyErr);
        }
      }

      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const errorText = await response.text();
    console.error('Supabase feedback error:', response.status, errorText);
    return createErrorResponse('FEEDBACK_FAILED', 'Failed to save feedback', 500);
  } catch (err) {
    return createErrorResponse('FEEDBACK_ERROR', String(err), 500);
  }
}

// ===== DRIP SURVEY (anonymous journey check-ins) =====
// Questions are config rows in drip_survey_questions; responses are anonymous
// (fingerprint + IP for dedup only, never identity). See journey-checkin.html.

const DRIP_SURVEY_SITES = ['cw', 'kd', 'pd'];

function dripSurveyHeaders(env, minimal = false) {
  return {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    ...(minimal ? { 'Prefer': 'return=minimal' } : {}),
  };
}

// Shared aggregate builder: all active questions for (site, day) with vote counts.
async function buildDripSurveyPayload(env, site, day) {
  const base = `${env.SUPABASE_URL}/rest/v1`;
  const filter = `site=eq.${site}&day=eq.${day}`;

  const rowsRes = await fetch(
    `${base}/v_drip_survey_results?${filter}&order=q_order.asc,display_order.asc`,
    { headers: dripSurveyHeaders(env) }
  );
  if (!rowsRes.ok) throw new Error(`survey results query failed: ${rowsRes.status}`);
  const rows = await rowsRes.json();
  if (!rows.length) return null;

  // Respondents = distinct fingerprints for the day (small table; fine to count in JS).
  const fpRes = await fetch(
    `${base}/drip_survey_responses?${filter}&select=fingerprint&limit=10000`,
    { headers: dripSurveyHeaders(env) }
  );
  const fps = fpRes.ok ? await fpRes.json() : [];
  const totalRespondents = new Set(fps.map((r) => r.fingerprint)).size;

  const questionRes = await fetch(
    `${base}/drip_survey_questions?${filter}&active=eq.true&select=question_key,intro_text&order=display_order.asc`,
    { headers: dripSurveyHeaders(env) }
  );
  const questionMeta = questionRes.ok ? await questionRes.json() : [];
  const activeKeys = new Set(questionMeta.map((q) => q.question_key));
  const intro = (questionMeta.find((q) => q.intro_text) || {}).intro_text || null;

  const questions = [];
  for (const row of rows) {
    if (!activeKeys.has(row.question_key)) continue;
    let q = questions.find((x) => x.key === row.question_key);
    if (!q) {
      q = { key: row.question_key, text: row.question_text, type: row.question_type, options: [] };
      questions.push(q);
    }
    q.options.push({ id: row.option_id, text: row.option_text, votes: Number(row.votes) });
  }
  for (const q of questions) {
    const total = q.options.reduce((s, o) => s + o.votes, 0);
    for (const o of q.options) o.pct = total ? Math.round((o.votes / total) * 100) : 0;
  }

  return { intro, total_respondents: totalRespondents, questions };
}

// Day 0 is the unsubscribe exit survey (added 2026-08-30); real drip check-ins
// are days 1-28. Note day 0 is falsy, so callers must test `day === null`,
// never `!day`.
function parseDripSurveyDay(raw) {
  const day = parseInt(raw, 10);
  return Number.isInteger(day) && day >= 0 && day <= 28 ? day : null;
}

async function handleDripSurveyGet(url, env) {
  try {
    const day = parseDripSurveyDay(url.searchParams.get('day') || '1');
    const site = (url.searchParams.get('site') || 'cw').toLowerCase();
    if (day === null) return createErrorResponse('INVALID_DAY', 'day must be 0-28', 400);
    if (!DRIP_SURVEY_SITES.includes(site)) return createErrorResponse('INVALID_SITE', 'Unknown site', 400);

    const payload = await buildDripSurveyPayload(env, site, day);
    if (!payload) return createErrorResponse('NO_QUESTION', 'No question for this day', 404);
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[DripSurvey] GET failed:', err);
    return createErrorResponse('SURVEY_ERROR', 'Failed to load question', 500);
  }
}

// Lightweight page-view ping so the click→view→submit funnel lives in one store.
// Fired by journey-checkin.html after the question loads (JS-gated, so most bots skip it).
async function handleDripSurveyView(request, env) {
  try {
    const body = await request.json();
    const site = String(body.site || 'cw').toLowerCase();
    const day = parseDripSurveyDay(body.day);
    const fingerprint = typeof body.fingerprint === 'string' ? body.fingerprint.slice(0, 128) : '';
    const source = ['drip', 'calculator', 'blog', 'unsubscribe'].includes(body.source) ? body.source : 'drip';
    if (!DRIP_SURVEY_SITES.includes(site) || day === null || !fingerprint) {
      return createErrorResponse('INVALID_VIEW', 'Bad view ping', 400);
    }
    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (!checkRateLimit(`drip-survey-view:${ip || fingerprint}`, 60)) {
      return createErrorResponse('RATE_LIMIT', 'Too many requests', 429);
    }
    await fetch(`${env.SUPABASE_URL}/rest/v1/drip_survey_views`, {
      method: 'POST',
      headers: dripSurveyHeaders(env, true),
      body: JSON.stringify({ site, day, source, fingerprint }),
    });
    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    // Views are best-effort; never let a ping failure surface to the page.
    return new Response(JSON.stringify({ success: true }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  }
}

/**
 * Resolve a check-in token to the subscriber it belongs to. SERVER SIDE ONLY.
 *
 * THE TOKEN IS NOT A CREDENTIAL. It exists so an answer can be attributed to the
 * person we mailed the link to, and for nothing else. It must never gate a read of
 * weight, health conditions, medications, energy/hunger/mood history, an email
 * address or any trend: a check-in link gets forwarded, quoted in replies and left
 * in shared mailboxes, and whoever receives it must gain nothing by having it.
 * That is why this returns the id and the site and deliberately selects no other
 * column, and why nothing in the GET path accepts a token at all.
 *
 * Returns null on anything unexpected. Every caller falls back to anonymous rather
 * than failing the submission: a reader whose token is stale, mangled by a mail
 * client, or simply absent still gets to answer and still gets their payback.
 */
async function resolveCheckinToken(env, token, site) {
  if (typeof token !== 'string') return null;
  const clean = token.trim();
  // Shape check before it reaches the database: 64 hex chars, as minted by
  // encode(gen_random_bytes(32), 'hex'). Also keeps junk out of the query string.
  if (!/^[a-f0-9]{64}$/i.test(clean)) return null;
  try {
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/drip_subscribers` +
        `?checkin_token=eq.${encodeURIComponent(clean)}&select=id,site`,
      { headers: dripSurveyHeaders(env) }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    // Cross-site guard: a CW token presented on a KD day links nothing. The same
    // person can hold a row on both sites, and attributing a KD answer to their CW
    // subscription would silently corrupt every longitudinal series built on it.
    if (site && rows[0].site !== site) return null;
    return rows[0];
  } catch {
    return null;
  }
}

/**
 * EXIT-SURVEY TICKET (2026-09-27).
 *
 * The unsubscribe exit survey was the one drip-email answer path still landing with
 * subscriber_id NULL: unsubscribe links are keyed by email, not by checkin_token,
 * so the page had nothing to send. The handler already knows who the subscriber is
 * (it just unsubscribed them), so it mints this short-lived signed ticket and embeds
 * it in the page instead.
 *
 * Why not embed the checkin_token: the unsubscribe URL needs only an email address.
 * Putting checkin_token on that page would let anyone who knows an address mint a
 * token that can overwrite that person's day 1-28 check-in answers. A ticket is
 * scoped to day 0 / source=unsubscribe for one subscriber on one site, and expires.
 * Like the check-in token it RECORDS and never REVEALS.
 *
 * Format: <subscriber uuid>.<site>.<expiry ms>.<hex HMAC-SHA256>
 */
const EXIT_TICKET_TTL_MS = 2 * 60 * 60 * 1000;

async function exitTicketSignature(env, payload) {
  // EXIT_SURVEY_SECRET if configured, otherwise the service role key. Either way it
  // only ever feeds an HMAC with a domain label, so the secret itself never leaves.
  const secret = env.EXIT_SURVEY_SECRET || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return null;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`exit-survey-v1|${payload}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function mintExitTicket(env, subscriberId, site, now = Date.now()) {
  if (typeof subscriberId !== 'string' || !/^[0-9a-f-]{36}$/i.test(subscriberId)) return null;
  if (!DRIP_SURVEY_SITES.includes(site)) return null;
  const payload = `${subscriberId.toLowerCase()}.${site}.${now + EXIT_TICKET_TTL_MS}`;
  const sig = await exitTicketSignature(env, payload);
  return sig ? `${payload}.${sig}` : null;
}

// Returns the subscriber id the ticket was minted for, or null. Never throws:
// a bad ticket means the exit answer is recorded anonymously, as it always was.
async function verifyExitTicket(env, ticket, site, now = Date.now()) {
  try {
    if (typeof ticket !== 'string' || ticket.length > 200) return null;
    const m = /^([0-9a-f-]{36})\.([a-z]+)\.(\d{10,16})\.([0-9a-f]{64})$/.exec(ticket.trim());
    if (!m) return null;
    const [, id, tSite, exp, sig] = m;
    if (tSite !== site || Number(exp) < now) return null;
    const expected = await exitTicketSignature(env, `${id}.${tSite}.${exp}`);
    if (!expected || expected.length !== sig.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * ITEM 3A: THE GOAL-MAGNITUDE PAYBACK.
 *
 * The reader taps one band saying how much they hope to lose. We already hold their
 * weight, sex, age, height and activity, so the one thing we cannot know is the
 * magnitude -- and the one thing they cannot work out is how long that takes at their
 * own numbers. So they supply the magnitude and we return the horizon. Asking for a
 * target DATE instead would mean asking the reader to guess the thing we are better
 * placed to compute, and then correcting them.
 *
 * NO SECOND FORMULA. Every calorie number comes from calculateMacros(), the same
 * function the calculator and the paid report use, reached through the same
 * checkTargetEligibility() gate. If that gate refuses, this refuses. The only maths
 * added here is turning an energy deficit into elapsed time.
 *
 * SUPPRESS, NEVER SUBSTITUTE. Every path that cannot honestly produce a number
 * returns a reason instead of a gentler estimate.
 */

// Pounds. All 413 calculator sessions to date are in lbs, so no unit logic.
// Ordered to match drip_survey_options.display_order for the goal_target question,
// which is how an option id resolves to a band. Keep the two in step.
const GOAL_MAGNITUDE_BANDS = [
  { key: 'up_to_15', order: 1, lbs: 10, openEnded: false },
  { key: '15_to_30', order: 2, lbs: 22, openEnded: false },
  { key: '30_to_50', order: 3, lbs: 40, openEnded: false },
  { key: '50_to_80', order: 4, lbs: 65, openEnded: false },
  { key: 'over_80',  order: 5, lbs: 80, openEnded: true  },
  // NON-NUMERIC, and deliberately so. A reader with no target needs a truthful way to
  // say that; without one they tap a band that is not true and corrupt the only field
  // this question exists to collect. It is an answer, not an error: it records
  // normally, runs no calculation, and invents no weight.
  { key: 'no_specific_number', order: 6, lbs: null, openEnded: false, numeric: false },
];

const HORIZON_BASIS_VERSION = 'goal-horizon-v1';
const KCAL_PER_LB = 3500;
// The linear 3500 kcal/lb rule is the optimistic bound: it ignores the fall in
// maintenance as weight comes off, and it assumes perfect adherence. Neither holds,
// so the slow bound applies a 0.75 efficiency haircut and the pair is reported as a
// RANGE. A single date would be a promise we have no business making.
const SLOW_EFFICIENCY = 0.75;
// Past this, a week count stops being a plan and starts being a discouragement. The
// numbers are still returned; the flag lets the writers choose the framing.
const LONG_HORIZON_WEEKS = 104;

function bandForOptionOrder(order) {
  return GOAL_MAGNITUDE_BANDS.find((b) => b.order === order) || null;
}

const suppressed = (reason, extra = {}) => ({
  basis_version: HORIZON_BASIS_VERSION,
  has_calculator_context: false,
  estimate_available: false,
  suppression_reason: reason,
  ...extra,
});

/**
 * Look up the calculator row behind a subscriber. CASE-INSENSITIVE ON PURPOSE:
 * drip_subscribers is lowercased on insert, calculator_sessions_v2 stores the address
 * as the reader typed it, and 9 rows carry uppercase. An exact-equality join matches
 * 0 of those 9. Verified in production 2026-09-12.
 *
 * Returns the fields calculateMacros needs and NOTHING else. The caller is reached by
 * a check-in token, and a token must never become a way to read somebody's profile.
 */
async function calculatorContextForSubscriber(env, subscriberId) {
  const subRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/drip_subscribers?id=eq.${encodeURIComponent(subscriberId)}&select=email,site`,
    { headers: dripSurveyHeaders(env) }
  );
  if (!subRes.ok) return null;
  const subs = await subRes.json();
  if (!Array.isArray(subs) || subs.length !== 1) return null;

  // PostgREST ilike treats * as a wildcard, and % and _ are SQL wildcards. An address
  // containing one must not be able to widen the match to somebody else's row, so any
  // address carrying a pattern metacharacter falls back to exact equality rather than
  // matching loosely. Losing a row is acceptable; matching the wrong person is not.
  const email = subs[0].email || '';
  const safeForIlike = !/[%_*]/.test(email);
  const filter = safeForIlike
    ? `email=ilike.${encodeURIComponent(email)}`
    : `email=eq.${encodeURIComponent(email)}`;

  const calcRes = await fetch(
    `${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?${filter}` +
      '&select=weight_value,height_feet,height_inches,height_cm,age,sex,goal,diet_type,' +
      'lifestyle_activity,exercise_frequency,deficit_percentage,created_at' +
      '&order=created_at.desc&limit=1',
    { headers: dripSurveyHeaders(env) }
  );
  if (!calcRes.ok) return null;
  const rows = await calcRes.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

/**
 * Derive the horizon for one subscriber and one band.
 *
 * Returns STRUCTURED DATA, never prose. Templates and writers decide how to say it;
 * this decides only what is true. No guarantee language, no outcome claim, no date.
 */
async function computeGoalHorizon(env, subscriberId, optionOrder) {
  const band = bandForOptionOrder(optionOrder);
  if (!band) return suppressed('unknown_goal_band');

  const base = {
    basis_version: HORIZON_BASIS_VERSION,
    goal_band: band.key,
    goal_band_lbs: band.lbs,
    goal_band_open_ended: band.openEnded,
  };

  // Answered "no specific number". Return before touching the calculator row at all:
  // there is no magnitude to compute from, so reading their profile would be a
  // pointless look at personal data. Distinct reason, not an error, band preserved.
  if (band.numeric === false) {
    return { ...base, ...suppressed('no_specific_goal') };
  }

  const calc = subscriberId ? await calculatorContextForSubscriber(env, subscriberId) : null;
  // ~7% of subscribers (homepage and Etsy-bonus signups) have no calculator row. They
  // are NOT asked to recreate the calculator inside an email; they simply get no
  // estimate, and the writers handle that state.
  if (!calc) return { ...base, ...suppressed('no_calculator_context') };

  const formData = {
    weight: Number(calc.weight_value),
    heightFeet: calc.height_feet,
    heightInches: calc.height_inches,
    heightCm: calc.height_cm,
    age: Number(calc.age),
    sex: calc.sex,
    goal: calc.goal,
    diet: calc.diet_type,
    lifestyle: calc.lifestyle_activity,
    exercise: calc.exercise_frequency,
    deficit: calc.deficit_percentage,
  };

  if (!Number.isFinite(formData.weight) || formData.weight <= 0 || !calc.sex) {
    return { ...base, ...suppressed('incomplete_calculator_context'), has_calculator_context: true };
  }
  // A horizon to a LOWER weight only means something for someone losing weight.
  if (String(calc.goal || '').toLowerCase() !== 'lose') {
    return { ...base, ...suppressed('goal_is_not_weight_loss'), has_calculator_context: true };
  }

  // The canonical gate. Under-18 and suppressed-target both refuse here, using the
  // same rule the payment boundary and report generation use.
  const ineligible = checkTargetEligibility(formData);
  if (ineligible) {
    return {
      ...base,
      ...suppressed(ineligible.code === 'UNDER_18_NOT_SUPPORTED'
        ? 'under_18_not_supported'
        : (ineligible.validation && ineligible.validation.reason) || 'calorie_target_suppressed'),
      has_calculator_context: true,
    };
  }

  // A withheld calorie target cannot produce a weight-loss horizon: the horizon IS the
  // deficit, restated as a date. Reaching this with a suppressed target would print the
  // suppressed recommendation back to the reader in weeks instead of calories.
  //
  // HONEST SCOPE NOTE (2026-09-14): today this gate is inert, and it is kept anyway.
  // The `formData` assembled above comes from calculator_sessions_v2, which holds the
  // FREE calculator's answers and carries no conditions or medications column at all;
  // health context is collected after purchase, into cw_assessment_sessions. So
  // deriveMedicalContext sees an empty blob here and always returns 'normal'.
  //
  // This is not coverage and must not be counted as coverage. It is a fail-safe that
  // becomes real the moment health fields reach this object, which is exactly the
  // "gap between what reaches the model and what reaches the gate" that
  // api/medical-context.js was written about. The underlying gap - the drip horizon
  // cannot know about a reader's medication - is tracked separately.
  if (deriveMedicalContext(formData).calorieGuidance === 'suppressed') {
    return { ...base, ...suppressed('calorie_guidance_suppressed'), has_calculator_context: true };
  }

  // Same adjustment the report uses. For a qualified reader the deficit is zero, so the
  // guard below suppresses the horizon rather than quoting a timeline built on a cut we
  // deliberately removed. A horizon IS the deficit, restated as a date.
  const macros = applyCalorieGuidance(calculateMacros(formData), deriveMedicalContext(formData));
  const dailyDeficit = Math.round(macros.tdee - macros.calories);
  if (!Number.isFinite(dailyDeficit) || dailyDeficit <= 0) {
    return { ...base, ...suppressed('no_effective_deficit'), has_calculator_context: true };
  }

  const weeksFast = (band.lbs * KCAL_PER_LB) / (dailyDeficit * 7);
  const weeksSlow = weeksFast / SLOW_EFFICIENCY;
  const minWeeks = Math.round(weeksFast);
  const maxWeeks = Math.round(weeksSlow);

  return {
    ...base,
    has_calculator_context: true,
    estimate_available: true,
    suppression_reason: null,
    min_weeks: minWeeks,
    max_weeks: maxWeeks,
    min_months: Math.round((minWeeks / 4.345) * 10) / 10,
    max_months: Math.round((maxWeeks / 4.345) * 10) / 10,
    // The deficit ACTUALLY used, which is not always the one they picked: the
    // self-service floor caps it, and effectiveDeficitPct is what survived.
    daily_deficit_kcal: dailyDeficit,
    requested_deficit_pct: macros.requestedDeficitPct,
    effective_deficit_pct: macros.effectiveDeficitPct,
    floor_applied: macros.floorApplied,
    self_service_floor: macros.selfServiceFloor,
    // Flags, not prose. The writers decide how a two-year horizon is framed.
    long_horizon: maxWeeks > LONG_HORIZON_WEEKS,
    open_ended_band: band.openEnded,
  };
}

/**
 * ITEM 3B: THE LONGITUDINAL CHECK-IN TREND.
 *
 * "Here is how your own experience is changing" -- built ONLY from paired answers the
 * same identified subscriber gave at two different points. A trend that is not both
 * personal and paired is not a trend, it is a decoration, so every path that cannot
 * find a real pair says so instead of showing one.
 *
 * DELIBERATELY NOT WIRED TO ANY ENDPOINT. A check-in token is a recording key that
 * gets forwarded, quoted in replies and left in shared mailboxes. Returning somebody's
 * energy, hunger and mood history to whoever holds it would turn that key into a
 * dashboard credential, which is the one thing the identity design ruled out. This
 * function is for the SENDER to call at send time, so the trend lands in the email --
 * a channel that is already private -- and never behind a URL.
 *
 * NO MEDICAL INTERPRETATION. These are four self-reported feelings on a word scale.
 * The engine reports movement along that scale and nothing else: no cause, no
 * diagnosis, no claim that any diet produced the change.
 */

// The four frozen check-in series. Verified 2026-09-12: one version, one question_text
// and one option set each, across all seven days on both sites.
//
// SCALES ARE RANK-BASED, NOT display_order-BASED. CW numbers its options from 1 and KD
// from 0 -- same words, same sequence, different base. Ranking within the question
// makes the two comparable and survives any future renumbering.
const CHECKIN_TREND_SERIES = {
  checkin_energy: { ordinal: true, higherIsBetter: true, label: 'energy' },
  checkin_hunger: { ordinal: true, higherIsBetter: true, label: 'hunger' },
  checkin_mood: { ordinal: true, higherIsBetter: true, label: 'mood' },
  // Trending down / Holding steady / Up a bit / not-weighed.
  // NOT ordinal and NOT valenced: whether "down" is good depends on the subscriber's
  // goal, and the not-weighed option is a non-answer rather than a point on a scale.
  // The engine reports movement and refuses to call it improvement.
  checkin_weight: {
    ordinal: false,
    higherIsBetter: null,
    label: 'weight trend',
    nonAnswerPattern: /weigh/i,
  },
};

const TREND_BASIS_VERSION = 'checkin-trend-v1';

/** Stable signature of a question option set. Two questions are comparable only if
 *  these match exactly: same count, same words, same sequence. A real check rather
 *  than a trusted flag, because each (site, day) is its OWN question row and its
 *  options can drift independently of any version number. */
function optionSignature(options) {
  return options
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((o) => o.option_text)
    .join('␟');
}

const noTrend = (reason, extra = {}) => ({
  basis_version: TREND_BASIS_VERSION,
  trend_available: false,
  reason,
  ...extra,
});

/**
 * Build the trend for one identified subscriber up to and including `currentDay`.
 *
 * Baseline is that subscriber's EARLIEST identified answer for the series on a day
 * before currentDay. Anonymous rows are never eligible: they carry no subscriber_id,
 * the 103 historical ones belong to browsers rather than to people, and treating one
 * as somebody's baseline would invent a pairing that does not exist.
 */
async function computeCheckinTrend(env, subscriberId, site, currentDay) {
  if (!subscriberId) return noTrend('not_identified');
  if (!DRIP_SURVEY_SITES.includes(site)) return noTrend('invalid_site');
  const day = parseDripSurveyDay(currentDay);
  if (day === null) return noTrend('invalid_day');

  const base = `${env.SUPABASE_URL}/rest/v1`;
  const keys = Object.keys(CHECKIN_TREND_SERIES);

  // Only this subscriber's own rows, and only this site's. subscriber_id is the whole
  // guarantee that two different people can never be paired.
  const res = await fetch(
    `${base}/drip_survey_responses` +
      `?subscriber_id=eq.${encodeURIComponent(subscriberId)}&site=eq.${encodeURIComponent(site)}` +
      '&select=day,submitted_at,option_id,question_id' +
      '&order=day.asc,submitted_at.asc&limit=500',
    { headers: dripSurveyHeaders(env) }
  );
  if (!res.ok) return noTrend('response_lookup_failed');
  const responses = await res.json();
  if (!Array.isArray(responses) || !responses.length) return noTrend('no_identified_answers');

  const qIds = [...new Set(responses.map((r) => r.question_id))];
  const [qRes, oRes] = await Promise.all([
    fetch(`${base}/drip_survey_questions?id=in.(${qIds.join(',')})&select=id,question_key,version,day,site`,
      { headers: dripSurveyHeaders(env) }),
    fetch(`${base}/drip_survey_options?question_id=in.(${qIds.join(',')})&select=id,question_id,option_text,display_order`,
      { headers: dripSurveyHeaders(env) }),
  ]);
  if (!qRes.ok || !oRes.ok) return noTrend('question_lookup_failed');
  const questions = new Map((await qRes.json()).map((q) => [q.id, q]));
  const allOptions = await oRes.json();
  const optionsByQuestion = new Map();
  for (const o of allOptions) {
    if (!optionsByQuestion.has(o.question_id)) optionsByQuestion.set(o.question_id, []);
    optionsByQuestion.get(o.question_id).push(o);
  }
  const optionById = new Map(allOptions.map((o) => [o.id, o]));
  const rankOf = (opt) => {
    const opts = (optionsByQuestion.get(opt.question_id) || []).slice()
      .sort((a, b) => a.display_order - b.display_order);
    return opts.findIndex((o) => o.id === opt.id) + 1; // 1-based rank, base-independent
  };

  const series = {};
  let anyPaired = false;

  for (const key of keys) {
    const cfg = CHECKIN_TREND_SERIES[key];
    const mine = responses
      .map((r) => ({ r, q: questions.get(r.question_id), o: optionById.get(r.option_id) }))
      .filter((x) => x.q && x.o && x.q.question_key === key)
      .sort((a, b) => a.q.day - b.q.day || String(a.r.submitted_at).localeCompare(String(b.r.submitted_at)));

    const current = mine.filter((x) => x.q.day === day).pop();
    const earlier = mine.filter((x) => x.q.day < day);
    const baseline = earlier.length ? earlier[0] : null;

    if (!current && !baseline) { series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'no_answers' }; continue; }
    if (!baseline) { series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'no_baseline' }; continue; }
    if (!current) { series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'no_current_answer' }; continue; }

    // Version and option-set compatibility. Refuse rather than compare apples to
    // oranges: if the words changed between the two asks, the scale changed with them.
    if (baseline.q.version !== current.q.version) {
      series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'incompatible_version',
        baseline_version: baseline.q.version, current_version: current.q.version };
      continue;
    }
    const sigA = optionSignature(optionsByQuestion.get(baseline.q.id) || []);
    const sigB = optionSignature(optionsByQuestion.get(current.q.id) || []);
    if (!sigA || sigA !== sigB) {
      series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'incompatible_options' };
      continue;
    }

    const baseLabel = baseline.o.option_text;
    const currLabel = current.o.option_text;
    const elapsedDays = current.q.day - baseline.q.day;

    if (!cfg.ordinal) {
      // Categorical. Report movement; do NOT call it improvement. Whether a downward
      // weight trend is good depends on a goal this engine deliberately does not read.
      const isNonAnswer = (t) => cfg.nonAnswerPattern && cfg.nonAnswerPattern.test(t);
      if (isNonAnswer(baseLabel) || isNonAnswer(currLabel)) {
        series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'not_measured' };
        continue;
      }
      anyPaired = true;
      series[key] = {
        measure: cfg.label,
        status: baseLabel === currLabel ? 'unchanged' : 'changed',
        ordinal: false,
        valence: null,
        valence_reason: 'goal_dependent',
        baseline_label: baseLabel,
        current_label: currLabel,
        baseline_day: baseline.q.day,
        current_day: current.q.day,
        elapsed_days: elapsedDays,
        question_key: key,
        question_version: current.q.version,
      };
      continue;
    }

    const baseRank = rankOf(baseline.o);
    const currRank = rankOf(current.o);
    const scaleMax = (optionsByQuestion.get(current.q.id) || []).length;
    if (baseRank < 1 || currRank < 1) {
      series[key] = { measure: cfg.label, status: 'insufficient_data', reason: 'unrankable_option' };
      continue;
    }

    const step = currRank - baseRank;
    const better = cfg.higherIsBetter ? step > 0 : step < 0;
    const worse = cfg.higherIsBetter ? step < 0 : step > 0;
    anyPaired = true;
    series[key] = {
      measure: cfg.label,
      status: step === 0 ? 'unchanged' : (better ? 'improved' : (worse ? 'worsened' : 'unchanged')),
      ordinal: true,
      baseline_rank: baseRank,
      current_rank: currRank,
      scale_points: scaleMax,
      step_change: step,
      baseline_label: baseLabel,
      current_label: currLabel,
      baseline_day: baseline.q.day,
      current_day: current.q.day,
      elapsed_days: elapsedDays,
      question_key: key,
      question_version: current.q.version,
    };
  }

  if (!anyPaired) {
    // The headline reason is what the SENDER branches on, so it has to be the most
    // actionable state rather than the most common one. "no_baseline" wins whenever
    // any series has it: that is the mid-sequence subscriber who answered today but
    // was never asked before identity shipped, and it is the case the writers need a
    // second copy variant for. Series that were simply never asked are noise beside it.
    const reasons = Object.values(series).map((x) => x.reason).filter(Boolean);
    const distinct = [...new Set(reasons)];
    const headline = reasons.includes('no_baseline')
      ? 'no_baseline'
      : (distinct.length === 1 ? distinct[0] : 'no_paired_observations');
    return { ...noTrend(headline), series };
  }

  return {
    basis_version: TREND_BASIS_VERSION,
    trend_available: true,
    reason: null,
    current_day: day,
    series,
  };
}

async function handleDripSurveySubmit(request, env) {
  try {
    const body = await request.json();
    const site = String(body.site || 'cw').toLowerCase();
    const day = parseDripSurveyDay(body.day);
    const optionIds = Array.isArray(body.option_ids) ? body.option_ids : [];
    const fingerprint = typeof body.fingerprint === 'string' ? body.fingerprint.slice(0, 128) : '';
    const source = ['drip', 'calculator', 'blog', 'unsubscribe'].includes(body.source) ? body.source : 'drip';

    // Honeypot: bots fill the hidden "website" field. Pretend success, store nothing.
    if (body.website) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!DRIP_SURVEY_SITES.includes(site)) return createErrorResponse('INVALID_SITE', 'Unknown site', 400);
    if (day === null) return createErrorResponse('INVALID_DAY', 'day must be 0-28', 400);
    if (!fingerprint) return createErrorResponse('INVALID_FINGERPRINT', 'fingerprint required', 400);
    if (!optionIds.length || optionIds.length > 30 || optionIds.some((id) => typeof id !== 'string')) {
      return createErrorResponse('INVALID_OPTIONS', 'Select at least one answer', 400);
    }

    const ip = request.headers.get('CF-Connecting-IP') || '';
    if (!checkRateLimit(`drip-survey:${ip || fingerprint}`, 20)) {
      return createErrorResponse('RATE_LIMIT', 'Too many submissions, try again later', 429);
    }

    const base = `${env.SUPABASE_URL}/rest/v1`;
    const filter = `site=eq.${site}&day=eq.${day}`;

    // Validate every option belongs to an ACTIVE question on this (site, day),
    // and enforce max one selection for single-choice questions.
    const qRes = await fetch(
      `${base}/drip_survey_questions?${filter}&active=eq.true&select=id,question_type,question_key`,
      { headers: dripSurveyHeaders(env) }
    );
    if (!qRes.ok) throw new Error(`questions query failed: ${qRes.status}`);
    const activeQuestions = await qRes.json();
    if (!activeQuestions.length) return createErrorResponse('NO_QUESTION', 'No question for this day', 404);

    const qIds = activeQuestions.map((q) => q.id);
    const oRes = await fetch(
      `${base}/drip_survey_options?question_id=in.(${qIds.join(',')})&select=id,question_id,display_order`,
      { headers: dripSurveyHeaders(env) }
    );
    if (!oRes.ok) throw new Error(`options query failed: ${oRes.status}`);
    const optionRows = await oRes.json();
    const validOptions = new Map(optionRows.map((o) => [o.id, o.question_id]));
    // display_order is how an option id maps to a GOAL_MAGNITUDE_BANDS entry.
    const optionOrderById = new Map(optionRows.map((o) => [o.id, o.display_order]));
    const typeByQuestion = new Map(activeQuestions.map((q) => [q.id, q.question_type]));

    const picksPerQuestion = new Map();
    for (const id of optionIds) {
      const questionId = validOptions.get(id);
      if (!questionId) return createErrorResponse('INVALID_OPTIONS', 'Unknown answer option', 400);
      picksPerQuestion.set(questionId, (picksPerQuestion.get(questionId) || 0) + 1);
    }
    for (const [questionId, count] of picksPerQuestion) {
      if (typeByQuestion.get(questionId) === 'single' && count > 1) {
        return createErrorResponse('INVALID_OPTIONS', 'Pick one answer for that question', 400);
      }
    }

    // Identity, resolved server side. The token never reaches the response row and
    // never leaves this function; only the id it resolves to is stored. Unknown,
    // malformed, absent or cross-site tokens resolve to null and the answer is
    // recorded anonymously, exactly as it was before identity existed.
    const subscriber = await resolveCheckinToken(env, body.token, site);
    let subscriberId = subscriber ? subscriber.id : null;
    // Exit survey: the unsubscribe page carries a signed ticket, not a token. It is
    // honoured only for day 0 / source=unsubscribe, so it can never touch a check-in.
    if (!subscriberId && day === 0 && source === 'unsubscribe') {
      subscriberId = await verifyExitTicket(env, body.exit_ticket, site);
    }
    const answeredVia = subscriberId
      ? (body.answered_via === 'one_tap' ? 'one_tap' : 'page')
      : null;

    // Re-answer replaces. Two scopes, deliberately:
    //   - fingerprint: the pre-existing behaviour, unchanged, and the only path that
    //     can ever touch an anonymous row. Historical rows are never rewritten into
    //     an identity; they are only replaced if that same browser answers again,
    //     which is what it already did before this change.
    //   - subscriber_id: so answering again from a different device replaces rather
    //     than duplicates. Matches only rows this subscriber already owns, so it can
    //     never reach somebody else's answer or an anonymous one.
    await fetch(
      `${base}/drip_survey_responses?${filter}&fingerprint=eq.${encodeURIComponent(fingerprint)}`,
      { method: 'DELETE', headers: dripSurveyHeaders(env, true) }
    );
    if (subscriberId) {
      await fetch(
        `${base}/drip_survey_responses?${filter}&subscriber_id=eq.${encodeURIComponent(subscriberId)}`,
        { method: 'DELETE', headers: dripSurveyHeaders(env, true) }
      );
    }

    const rows = optionIds.map((id) => ({
      question_id: validOptions.get(id),
      option_id: id,
      site, day, source, fingerprint,
      ip_address: ip || null,
      subscriber_id: subscriberId,
      answered_via: answeredVia,
    }));
    const insRes = await fetch(`${base}/drip_survey_responses`, {
      method: 'POST',
      headers: dripSurveyHeaders(env, true),
      body: JSON.stringify(rows),
    });
    if (!insRes.ok && insRes.status !== 201) {
      const errText = await insRes.text();
      // 23505 on the identified partial index means this subscriber already has
      // exactly this answer: a double tap, or a mail client prefetching the link
      // while the reader also clicks it. The recorded state is already what the
      // caller asked for, so this is success, not failure. Reporting an error here
      // would show a reader a scary message for having been slightly too quick.
      if (insRes.status === 409 || errText.includes('23505')) {
        console.log('[DripSurvey] duplicate submission absorbed (idempotent)');
      } else {
        console.error('[DripSurvey] insert failed:', insRes.status, errText);
        return createErrorResponse('SURVEY_FAILED', 'Failed to save answer', 500);
      }
    }

    const payload = await buildDripSurveyPayload(env, site, day);

    // Item 3A payback. Only when this submission actually answered goal_target AND a
    // token resolved: the horizon is derived from the subscriber's own calculator row,
    // so there is nothing to compute for an anonymous answer. Deliberately part of the
    // POST response rather than a new endpoint -- a GET that returned this would be a
    // token-gated read of derived personal data, which is the thing we ruled out.
    let goalHorizon;
    if (subscriberId) {
      const goalQ = activeQuestions.find((q) => q.question_key === 'goal_target');
      if (goalQ) {
        const picked = optionIds.find((id) => validOptions.get(id) === goalQ.id);
        if (picked) {
          try {
            goalHorizon = await computeGoalHorizon(env, subscriberId, optionOrderById.get(picked));
          } catch (e) {
            // A payback failure must never cost the reader their answer, which is
            // already saved. They get the confirmation without the estimate.
            console.error('[DripSurvey] goal horizon failed:', e);
          }
        }
      }
    }

    return new Response(JSON.stringify({ success: true, ...payload, ...(goalHorizon ? { goal_horizon: goalHorizon } : {}) }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[DripSurvey] POST failed:', err);
    return createErrorResponse('SURVEY_ERROR', 'Failed to save answer', 500);
  }
}

// ===== REFUND REQUEST =====
const REFUND_SECTION_RATINGS = ['helpful', 'not_helpful', 'didnt_use'];
const REFUND_SECTION_LABELS = {
  helpful: 'Helpful',
  not_helpful: 'Not helpful',
  didnt_use: "Didn't use it",
};

// Per-product refund config so both sites share one endpoint. Sections map to the
// meal_plan_feedback / doctor_script_feedback / adaptation_guide_feedback columns;
// a product that uses fewer sections leaves the rest null.
const REFUND_PRODUCTS = {
  calculator_report: {
    from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
    sections: [
      { field: 'meal_plan_feedback', label: '30-day meal plan' },
      { field: 'doctor_script_feedback', label: 'Doctor conversation script' },
      { field: 'adaptation_guide_feedback', label: 'Adaptation/plateau guide' },
    ],
  },
  ketodial_report: {
    from: 'KetoDial <ketodial@ketodial.com>',
    sections: [
      { field: 'meal_plan_feedback', label: '7-day meal plan' },
      { field: 'doctor_script_feedback', label: "Doctor's report" },
    ],
  },
};

async function handleRefundRequest(request, env) {
  try {
    const {
      email, product, reason_category, reason_text,
      overall_rating, meal_plan_feedback, doctor_script_feedback, adaptation_guide_feedback,
      technical_notes, additional_notes,
    } = await request.json();

    if (!email || !isPlausibleEmail(email)) {
      return createErrorResponse('INVALID_EMAIL', 'A valid email is required', 400);
    }

    const VALID_CATEGORIES = ['not_as_described', 'technical_issue', 'no_longer_needed', 'duplicate_charge', 'other'];
    if (!VALID_CATEGORIES.includes(reason_category)) {
      return createErrorResponse('INVALID_CATEGORY', 'Invalid reason category', 400);
    }

    if (!reason_text || reason_text.trim().length < 10) {
      return createErrorResponse('INVALID_REASON', 'Please tell us a bit more (10 characters minimum)', 400);
    }
    if (reason_text.length > 1000) {
      return createErrorResponse('REASON_TOO_LONG', 'Reason must be under 1000 characters', 400);
    }

    const rating = parseInt(overall_rating, 10);
    if (!rating || rating < 1 || rating > 5) {
      return createErrorResponse('INVALID_RATING', 'Please rate the overall quality 1-5', 400);
    }

    const productConfig = REFUND_PRODUCTS[product] || REFUND_PRODUCTS.calculator_report;
    const sectionValues = { meal_plan_feedback, doctor_script_feedback, adaptation_guide_feedback };
    for (const { field } of productConfig.sections) {
      if (!REFUND_SECTION_RATINGS.includes(sectionValues[field])) {
        return createErrorResponse('INVALID_SECTION_FEEDBACK', `Missing or invalid ${field}`, 400);
      }
    }

    if (technical_notes && technical_notes.length > 1000) {
      return createErrorResponse('TECHNICAL_NOTES_TOO_LONG', 'Technical notes must be under 1000 characters', 400);
    }
    if (additional_notes && additional_notes.length > 1000) {
      return createErrorResponse('ADDITIONAL_NOTES_TOO_LONG', 'Additional notes must be under 1000 characters', 400);
    }

    const insertResponse = await fetch(
      `${env.SUPABASE_URL}/rest/v1/refund_requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': 'return=minimal',
        },
        body: JSON.stringify({
          email: email.trim(),
          product: product || 'calculator_report',
          reason_category,
          reason_text: reason_text.trim(),
          overall_rating: rating,
          meal_plan_feedback: meal_plan_feedback || null,
          doctor_script_feedback: doctor_script_feedback || null,
          adaptation_guide_feedback: adaptation_guide_feedback || null,
          technical_notes: technical_notes ? technical_notes.trim() : null,
          additional_notes: additional_notes ? additional_notes.trim() : null,
          fingerprint: null,
          ip_address: request.headers.get('CF-Connecting-IP') || null,
        }),
      }
    );

    if (!insertResponse.ok && insertResponse.status !== 201) {
      const errorText = await insertResponse.text();
      console.error('Supabase refund_requests error:', insertResponse.status, errorText);
      return createErrorResponse('REFUND_REQUEST_FAILED', 'Failed to save refund request', 500);
    }

    // Notify Brew via Resend so requests don't just sit in the DB
    if (env.RESEND_API_KEY) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: productConfig.from,
            to: [ownerAlertAddress(env)],
            reply_to: email.trim(),
            subject: `Refund request (${rating}/5): ${reason_category.replace(/_/g, ' ')}`,
            html: `
              <h2>New refund request</h2>
              <p><strong>Product:</strong> ${product || 'calculator_report'}</p>
              <p><strong>Buyer email:</strong> ${email.trim()}</p>
              <p><strong>Reason category:</strong> ${reason_category.replace(/_/g, ' ')}</p>
              <p><strong>Overall quality rating:</strong> ${rating}/5</p>
              <ul>
                ${productConfig.sections.map(s => `<li><strong>${s.label}:</strong> ${REFUND_SECTION_LABELS[sectionValues[s.field]]}</li>`).join('\n                ')}
              </ul>
              <p><strong>What would have made it worth keeping:</strong><br>${reason_text.trim().replace(/\n/g, '<br>')}</p>
              ${technical_notes ? `<p><strong>Technical issues:</strong><br>${technical_notes.trim().replace(/\n/g, '<br>')}</p>` : ''}
              ${additional_notes ? `<p><strong>Anything else:</strong><br>${additional_notes.trim().replace(/\n/g, '<br>')}</p>` : ''}
              <p style="color:#777;font-size:13px;">Reply-to is set to the buyer's email. Refund manually via the Stripe dashboard.</p>
            `,
          }),
        });
      } catch (notifyErr) {
        console.error('[Refund Request] Resend notification failed:', notifyErr);
      }
    }

    return createSuccessResponse({ success: true });
  } catch (err) {
    return createErrorResponse('REFUND_REQUEST_ERROR', String(err), 500);
  }
}

// ===== STRIPE WEBHOOK HANDLER =====
// ===== ON-SITE SHOP (sell Etsy PDFs direct via Stripe Payment Links) =====
// Files live under an unguessable tokenized path; Resend fetches them as
// attachments at send time. Upsell map: one soft suggestion per product.
const SHOP_DL_BASE = 'https://carnivoreweekly.com/downloads/dl-c8596006aead02d8';
const SHOP_PRODUCTS = {
  'carnivore-cheatsheet': {
    name: 'Carnivore Food Cheat Sheet',
    files: [{ filename: 'Carnivore-Food-Cheat-Sheet.pdf', path: `${SHOP_DL_BASE}/cheatsheet-carnivore-v1.pdf` }],
    upsell: `<p>One thing readers often pair with the cheat sheet: the <a href="https://carnivoreweekly.com/shop.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=carnivore-cheatsheet">How To Carnivore Guide with the 14-Day Tracker</a>. The cheat sheet tells you what to eat, the tracker keeps you honest for the first two weeks.</p>`,
  },
  'howto-carnivore': {
    name: 'How To Carnivore Guide + 14-Day Tracker',
    files: [{ filename: 'How-To-Carnivore-Guide-and-Tracker.pdf', path: `${SHOP_DL_BASE}/howto-carnivore-v1.pdf` }],
    upsell: `<p>Since you're starting a structured run at this: we're opening <a href="https://carnivoreweekly.com/coach.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=howto-carnivore">Carnivore Coach</a> this fall, a 12-week guided program with weekly check-ins. Reserving a founding spot is free if you want first access.</p>`,
  },
  'howto-lion': {
    name: 'How To Lion Diet Guide + 14-Day Tracker',
    files: [{ filename: 'How-To-Lion-Diet-Guide-and-Tracker.pdf', path: `${SHOP_DL_BASE}/howto-lion-v1.pdf` }],
    upsell: `<p>Elimination runs go better with support: we're opening <a href="https://carnivoreweekly.com/coach.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=howto-lion">Carnivore Coach</a> this fall, a 12-week guided program with weekly check-ins. Reserving a founding spot is free.</p>`,
  },
  'anti-inflammatory-set': {
    name: 'Anti-Inflammatory Starter Set',
    files: [
      { filename: 'Anti-Inflammatory-Food-Guide.pdf', path: `${SHOP_DL_BASE}/anti-inflammatory-food-guide.pdf` },
      { filename: 'Anti-Inflammatory-Grocery-List.pdf', path: `${SHOP_DL_BASE}/anti-inflammatory-grocery-list.pdf` },
      { filename: 'Anti-Inflammatory-Getting-Started.pdf', path: `${SHOP_DL_BASE}/anti-inflammatory-getting-started.pdf` },
    ],
    upsell: `<p>If inflammation is the reason you're here, you might like <a href="https://carnivoreweekly.com/coach.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=anti-inflammatory-set">Carnivore Coach</a>, our 12-week guided program opening this fall. Weekly check-ins track joint pain and energy, not just weight. Founding spots are free to reserve.</p>`,
  },
  'doctor-prep-kit': {
    name: 'Doctor Visit Prep Kit (Low-Carb Edition)',
    files: [{ filename: 'Doctor-Visit-Prep-Kit.pdf', path: `${SHOP_DL_BASE}/doctor-prep-kit-v1.pdf` }],
    upsell: `<p>If your doctor asks you to monitor at home, the <a href="https://carnivoreweekly.com/shop.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=doctor-prep-kit">Share-With-Your-Doctor BP &amp; Glucose Log</a> pairs with this kit. It condenses four weeks of readings into the one page they'll actually read.</p>`,
  },
  'bp-glucose-log': {
    name: 'Share-With-Your-Doctor BP & Glucose Log',
    files: [{ filename: 'BP-Glucose-Doctor-Log.pdf', path: `${SHOP_DL_BASE}/bp-glucose-log-v1.pdf` }],
    upsell: `<p>Some people pair this log with the <a href="https://carnivoreweekly.com/shop.html?utm_source=delivery&utm_medium=email&utm_campaign=post-purchase&utm_content=bp-glucose-log">Doctor Visit Prep Kit</a>. The log collects your numbers, the kit gets the whole appointment organized around them.</p>`,
  },
};

async function fulfillShopOrder(env, obj, shopSlug) {
  const product = SHOP_PRODUCTS[shopSlug];
  const buyerEmail = obj.customer_details?.email || obj.customer_email;
  if (!buyerEmail) {
    console.error(`Shop order ${obj.id} (${shopSlug}) has no buyer email`);
    return createSuccessResponse({ received: true, error: 'no_email' });
  }

  const html = `<div style="font-family: Georgia, serif; font-size: 16px; color: #2c1810; line-height: 1.6; max-width: 560px;">
<p>Thanks for your order! Your <strong>${product.name}</strong> is attached to this email, ready to save or print.</p>
<p>A tip from Sarah, our health coach: print it and put it where the decisions happen. The fridge beats a folder every time.</p>
${product.upsell}
<p>If anything's wrong with your order, just reply to this email and a real person will sort it out.</p>
<p>Enjoy,<br>The Carnivore Weekly Team</p>
</div>`;

  let delivered = false;
  let sendError = '';
  try {
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
        to: [buyerEmail],
        reply_to: 'newsletter@carnivoreweekly.com',
        subject: `Your ${product.name} is here`,
        html,
        attachments: product.files,
        tags: [
          { name: 'email_type', value: 'shop_delivery' },
          { name: 'product', value: shopSlug },
        ],
      }),
    });
    delivered = emailRes.ok;
    if (!emailRes.ok) sendError = await emailRes.text();
  } catch (e) {
    sendError = String(e);
  }

  // Paid-but-undelivered is the one unacceptable state — alert Brew immediately.
  if (!delivered && env.RESEND_API_KEY) {
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${env.RESEND_API_KEY}` },
        body: JSON.stringify({
          from: 'Carnivore Weekly <newsletter@carnivoreweekly.com>',
          to: [ownerAlertAddress(env)],
          subject: `🚨 PAID BUT UNDELIVERED: ${shopSlug} for ${buyerEmail}`,
          html: `<p>Stripe checkout ${obj.id} completed (${(obj.amount_total || 0) / 100} ${(obj.currency || '').toUpperCase()}) but the delivery email failed:</p><pre>${sendError.slice(0, 300)}</pre><p>Send the PDF manually to ${buyerEmail}.</p>`,
        }),
      });
    } catch (_) { /* alert is best-effort */ }
  }

  // GA4 purchase event (fire-and-forget)
  if (env.GA4_API_SECRET && env.GA4_MEASUREMENT_ID) {
    fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${env.GA4_MEASUREMENT_ID}&api_secret=${env.GA4_API_SECRET}`, {
      method: 'POST',
      body: JSON.stringify({
        client_id: obj.id,
        events: [{
          name: 'purchase',
          params: {
            transaction_id: obj.id,
            value: (obj.amount_total || 0) / 100,
            currency: obj.currency?.toUpperCase() || 'USD',
            items: [{ item_id: shopSlug, item_name: product.name, price: (obj.amount_total || 0) / 100, quantity: 1 }],
            source: 'shop_webhook',
          },
        }],
      }),
    }).catch(() => {});
  }

  console.log(`Shop order fulfilled: ${shopSlug} -> ${buyerEmail} (delivered: ${delivered})`);
  return createSuccessResponse({ received: true, shop_product: shopSlug, delivered });
}

/**
 * THE WAY BACK FOR A PAID BUYER.
 *
 * The report is generated AFTER Step 4, and that is correct: it is written from the
 * health profile, and the questionnaire asks for it after payment. So a webhook must
 * NOT generate a report. What it must do is make sure the customer can get back.
 *
 * Before this, they could not. The browser remembers a payment for six hours and then
 * deliberately clears it (a stale success screen used to strand repeat visitors), and
 * nothing was sent from the server, while the post-payment screen told them their
 * protocol was generating and to check their email for a download link. Both untrue.
 * Someone who paid and closed the tab had no route back to an assessment they owned.
 *
 * The link is the SAME url Stripe already redirects to, carrying the assessment UUID
 * the checkout was created with. Nothing new to resolve, nothing new to trust: the
 * existing url-parameter path restores the paid session and drops them at Step 4.
 *
 * IDEMPOTENCY AND RETRY SAFETY, which pull in opposite directions.
 *   - Stripe retries and duplicates must not send a second copy.
 *   - A transient Resend failure must NOT be permanently swallowed by the fact that
 *     the Stripe event was already recorded as processed.
 * So the send is keyed on its OWN marker, not on the event row. The event row means
 * "we have seen this event"; the marker means "this customer has their link". They are
 * different facts and conflating them loses the email. The marker is written only
 * after Resend accepts, so a failure leaves it absent and the next delivery of the
 * same event (which arrives on the duplicate path) tries again.
 *
 * The marker lives in stripe_webhook_events under a synthetic, self-describing id
 * rather than in a new column: the table already exists, already has UNIQUE
 * (stripe_event_id), and needed no migration on a production database with no staging.
 */
/**
 * CONFIRM THE ASSESSMENT IS PAID, and repair it if it is not.
 *
 * cw_assessment_sessions.payment_status is the authority: Step 4 refuses the paid flow
 * on it (403 PAYMENT_REQUIRED), and the resume link is worthless without it. The
 * webhook used to fire the PATCH and only log a failure, then carry on and record the
 * event as processed. A transient failure there left a real buyer holding a link to an
 * assessment the server still called pending, and the redelivery that could have fixed
 * it only retried the email.
 *
 * So the writeback is confirmed rather than assumed, on first delivery AND on every
 * duplicate, and the event is not acknowledged until it is.
 *
 * Two subtleties, both of which have bitten this codebase before:
 *   - PostgREST answers 200 to a PATCH that matched NOTHING. "The request succeeded"
 *     is not "the customer is paid", so the row is read back whenever the PATCH
 *     matches no rows.
 *   - Zero rows is the NORMAL case on a retry, because the filter only matches a
 *     pending row and the first delivery already completed it. Already completed is
 *     success, not an error.
 *
 * Returns { confirmed: true } or { failed: true, reason } — never a maybe.
 */
async function ensureAssessmentPaid(env, assessmentId, patchHeaders) {
  const base = `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions`;
  const id = encodeURIComponent(assessmentId);

  const patch = await fetch(`${base}?id=eq.${id}&payment_status=eq.pending`, {
    method: 'PATCH',
    headers: { ...patchHeaders, 'Prefer': 'return=representation' },
    body: JSON.stringify({ payment_status: 'completed', updated_at: new Date().toISOString() }),
  });
  if (!patch.ok) {
    const detail = await patch.text().catch(() => '');
    return { failed: true, reason: `assessment PATCH ${patch.status}: ${detail.slice(0, 200)}` };
  }

  const patched = await patch.json().catch(() => null);
  if (Array.isArray(patched) && patched.length > 0 && patched[0].payment_status === 'completed') {
    return { confirmed: true };
  }

  // Matched nothing. Read the row rather than guessing which reason it was.
  const read = await fetch(`${base}?id=eq.${id}&select=id,payment_status`, { headers: patchHeaders });
  if (!read.ok) return { failed: true, reason: `assessment read-back ${read.status}` };
  const rows = await read.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length === 0) {
    // A paid checkout whose assessment row is gone. Retrying will not conjure it, but
    // acknowledging would file this customer under "handled" and nobody would look
    // again. Stripe keeps redelivering, which is the loudest alarm available here.
    return { failed: true, reason: `no assessment row for ${assessmentId}` };
  }
  const status = rows[0].payment_status;
  if (status === 'completed' || status === 'success') return { confirmed: true, already: true };
  return { failed: true, reason: `assessment is ${status}, not completed` };
}

const RESUME_LINK_BASE = 'https://carnivoreweekly.com/calculator.html';

// Who a paid-report email comes from. PescoDial readers (any pesco-* diet) get
// PescoDial throughout: sender, reply-to, subject, resume link and signature.
// pescodial.com is Resend-verified (2026-10-03) and has no inbound mail, so replies
// go to the carnivoreweekly.com catch-all like the PD drip (scripts/send_drip.py).
const REPORT_BRANDS = {
  cw: {
    from: 'Carnivore Weekly <reports@carnivoreweekly.com>',
    replyTo: 'sarah@carnivoreweekly.com',
    reportSubject: 'Your Personalized Carnivore Protocol',
    resumeBase: RESUME_LINK_BASE,
    signature: 'Carnivore Weekly',
  },
  pd: {
    from: 'PescoDial <reports@pescodial.com>',
    replyTo: 'pescodial@carnivoreweekly.com',
    reportSubject: 'Your PescoDial 7-day plan is ready', // Sarah, gap-copy.md
    // www, not the apex: the apex is a GoDaddy forward that drops path and query.
    resumeBase: 'https://www.pescodial.com/calculator/',
    signature: 'PescoDial',
  },
};
// Step-4 answers a client may write (CW Step4HealthProfile + PescoDial health form).
// Anything else (diet, numbers, email) was fixed at checkout and cannot be changed
// through step 4 (security red team 2026-10-03).
const STEP4_FIELDS = new Set([
  'firstName', 'lastName', 'medications', 'conditions', 'otherConditions', 'symptoms', 'otherSymptoms',
  'allergies', 'avoidFoods', 'dairyTolerance', 'previousDiets', 'whatWorked', 'carnivoreExperience',
  'cookingSkill', 'mealPrepTime', 'budget', 'familySituation', 'workTravel', 'goals', 'biggestChallenge',
  'additionalNotes', 'primaryGoalConfirmed', 'primaryGoalConfirmedAt', 'mealsPerDay', 'healthChecklist',
]);
// Health answers never leave the server through /get-session.
const HEALTH_FIELDS = ['medications', 'conditions', 'healthConditions', 'otherConditions', 'symptoms',
  'otherSymptoms', 'allergies', 'avoidFoods', 'additionalNotes', 'biggestChallenge', 'lastName', 'healthChecklist'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const escHtml = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PD_PLAN_PRICE_CENTS = 2900; // $29 USD, same as the CW report (Brew, 2026-10-03)
// Per-session Checkout branding for PescoDial orders (Brew, 2026-10-03). Stripe
// joins the suffix to the account's statement prefix (22 characters in all).
const PD_STRIPE_BRANDING = {
  'branding_settings[display_name]': 'PescoDial',
  'branding_settings[background_color]': '#f7f0e3',
  'branding_settings[button_color]': '#b04f2c',
  'branding_settings[border_style]': 'rounded',
  'branding_settings[font_family]': 'lora',
  'branding_settings[icon][type]': 'url',
  'branding_settings[icon][url]': 'https://www.pescodial.com/apple-touch-icon.png',
  'branding_settings[logo][type]': 'url',
  'branding_settings[logo][url]': 'https://www.pescodial.com/stripe-logo.png',
  'payment_intent_data[statement_descriptor_suffix]': 'PESCODIAL',
};
const PD_RETURN_ORIGINS = ['https://www.pescodial.com', 'https://pescodial.pages.dev'];
// Where a PescoDial buyer comes back to after Stripe. Only known PescoDial origins
// (or localhost for testing) are honoured; anything else gets the live site.
function pdReturnBase(request) {
  const origin = (request && request.headers && request.headers.get('origin')) || '';
  if (origin === 'https://pescodial.com') return 'https://www.pescodial.com';
  if (PD_RETURN_ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return 'https://www.pescodial.com';
}
function brandSiteForDiet(diet) {
  return String(diet || '').toLowerCase().trim().indexOf('pesco') === 0 ? 'pd' : 'cw';
}
const resumeEmailMarkerId = checkoutSessionId => `cw-resume-email:${checkoutSessionId}`;

function buildResumeLink(assessmentId, site = 'cw') {
  return `${(REPORT_BRANDS[site] || REPORT_BRANDS.cw).resumeBase}?payment=success&session_id=${encodeURIComponent(assessmentId)}#payment-success`;
}

/**
 * Sarah (sarah-health-coach), 2026-09-09, used verbatim. It says the payment landed,
 * says one step is left and what the report is built from, and says the link keeps
 * working. It does NOT say a report exists, is being written, or will arrive by email,
 * because none of those are true when it is sent.
 */
const RESUME_EMAIL_SUBJECT = 'Your payment went through. One step left.';

function buildResumeEmailBody(resumeLink, site = 'cw') {
  const signature = (REPORT_BRANDS[site] || REPORT_BRANDS.cw).signature;
  const paragraphs = [
    'Thanks, your payment went through.',
    'There\'s one short step left before your report can be built: the health profile. ' +
    'It asks about any conditions, medications and allergies, what you find hardest, and ' +
    'how you like to cook. Your report is written from those answers, so it can\'t be put ' +
    'together until you\'ve filled it in.',
    'Use this link to go back to your paid assessment:',
  ];
  const closing = [
    'The link works later too, so if now isn\'t a good time, come back when you have a few ' +
    'quiet minutes. Your answers so far are saved.',
    'If anything goes wrong, just reply to this email and I\'ll help.',
  ];

  const text = [...paragraphs, resumeLink, ...closing, 'Sarah', signature].join('\n\n');

  const html =
    '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Georgia,serif;' +
    'font-size:16px;line-height:1.6;color:#1a120b;max-width:560px;margin:0 auto;padding:24px;">' +
    paragraphs.map(p => `<p>${escapeHTML(p)}</p>`).join('') +
    `<p style="margin:24px 0;"><a href="${resumeLink}" ` +
    'style="background:#8b4513;color:#ffffff;padding:14px 28px;border-radius:8px;' +
    'text-decoration:none;display:inline-block;font-weight:600;">Finish your health profile</a></p>' +
    `<p style="font-size:14px;word-break:break-all;color:#5c4433;">${escapeHTML(resumeLink)}</p>` +
    closing.map(p => `<p>${escapeHTML(p)}</p>`).join('') +
    `<p style="margin-top:24px;">Sarah<br>${escapeHTML(signature)}</p>` +
    '</div>';

  return { text, html };
}

async function sendResumeEmailIfOwed(env, obj) {
  const assessmentId = obj?.client_reference_id || obj?.metadata?.assessment_session_id;
  // Not a Carnivore Weekly report checkout. KetoDial, coach and shop checkouts reach
  // this webhook too and carry no assessment reference.
  if (!assessmentId) return { skipped: 'not-a-cw-report-checkout' };

  // "Confirmed" means the money arrived. Stripe completes a Session for delayed and
  // asynchronous payment methods before it settles, and "your payment went through"
  // must not be sent for one of those.
  if (obj.payment_status !== 'paid') return { skipped: `payment_status=${obj.payment_status}` };

  const headers = {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const markerId = resumeEmailMarkerId(obj.id);

  const markerCheck = await fetch(
    `${env.SUPABASE_URL}/rest/v1/stripe_webhook_events?stripe_event_id=eq.${encodeURIComponent(markerId)}&select=id`,
    { headers }
  );
  if (markerCheck.ok) {
    const rows = await markerCheck.json().catch(() => []);
    if (Array.isArray(rows) && rows.length > 0) return { skipped: 'already-sent' };
  } else {
    // Cannot prove it has not been sent. Sending anyway risks a duplicate; the retry
    // path will pick it up when the database answers.
    return { failed: true, reason: `marker lookup failed (${markerCheck.status})` };
  }

  const sessionLookup = await fetch(
    `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${encodeURIComponent(assessmentId)}&select=id,email,form_data`,
    { headers }
  );
  if (!sessionLookup.ok) return { failed: true, reason: `session lookup failed (${sessionLookup.status})` };
  const sessions = await sessionLookup.json().catch(() => []);
  if (!Array.isArray(sessions) || sessions.length === 0) {
    // No assessment to go back to. A link to a row that does not exist is worse than
    // no link, and this is not a transient condition, so do not hold up the webhook.
    console.warn(`[resume-email] no assessment row for ${assessmentId}; nothing to link to`);
    return { skipped: 'assessment-not-found' };
  }

  const to = obj.customer_email || obj.customer_details?.email || obj.metadata?.email || sessions[0].email;
  if (!to) return { skipped: 'no-buyer-email' };

  if (!env.RESEND_API_KEY) return { failed: true, reason: 'RESEND_API_KEY not configured' };

  const site = brandSiteForDiet(sessions[0].form_data && sessions[0].form_data.diet);
  const brand = REPORT_BRANDS[site];
  const link = buildResumeLink(assessmentId, site);
  const { text, html } = buildResumeEmailBody(link, site);

  const send = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      // Deterministic, so a retry inside Resend's 24h window is the same message
      // rather than a second one. The database marker is the durable half.
      'Idempotency-Key': `cw-resume/${obj.id}`,
    },
    body: JSON.stringify({
      from: brand.from,
      to: [to],
      reply_to: brand.replyTo,
      subject: RESUME_EMAIL_SUBJECT,
      html,
      text,
    }),
  });

  if (!send.ok) {
    const detail = await send.text().catch(() => '');
    console.error(`[resume-email] Resend rejected the send (${send.status}): ${detail.slice(0, 300)}`);
    // Retry only what retrying can fix. A 5xx, a rate limit or a network error is a bad
    // minute at the provider and deserves the whole retry machinery. A plain 4xx is a
    // rejection of THIS message, usually an address that will never accept mail, and
    // answering Stripe with a 500 for that buys nothing: it just retries a doomed send
    // for days and buries the real failures. Log it as owed and let the webhook finish.
    // Permanent means "this message will never be accepted": Resend's validation
    // errors for a malformed or undeliverable recipient. Everything else is worth
    // retrying, including the ones that look like our fault. A rotated key (401), an
    // unverified domain (403), a timeout (408) and a concurrent-idempotent-request
    // (409) are all fixable or transient, and treating them as permanent would strand
    // every buyer silently. Security review, 2026-09-09.
    const retryable = !(send.status === 400 || send.status === 422);
    if (!retryable) {
      console.error(`[resume-email] NOT retrying: ${send.status} is a rejection of this message, ` +
        `not a transient failure. Assessment ${assessmentId} has no resume link.`);
      return { skipped: `resend-rejected-${send.status}` };
    }
    return { failed: true, reason: `resend ${send.status}` };
  }

  // Only now. A marker written before the send would turn one bad minute at the email
  // provider into a customer who never hears from us again.
  const mark = await fetch(`${env.SUPABASE_URL}/rest/v1/stripe_webhook_events`, {
    method: 'POST',
    headers: { ...headers, 'Prefer': 'return=minimal' },
    body: JSON.stringify({
      stripe_event_id: markerId,
      event_type: 'cw_resume_email_sent',
      session_id: assessmentId,
      amount_cents: 0,
    }),
  });
  if (!mark.ok) {
    // The customer HAS their link. Do not fail the webhook over the bookkeeping, and
    // do not send again on a retry beyond what Resend's key already prevents.
    console.error(`[resume-email] sent to the customer but the marker did not save (${mark.status})`);
  }
  console.log(`[resume-email] sent for assessment ${assessmentId}`);
  return { sent: true };
}


/* ===========================================================================
 * ABANDONED-CHECKOUT RECOVERY
 * ---------------------------------------------------------------------------
 * Someone opened the Stripe checkout for the $29 report and never paid. Stripe
 * expires that Session (24h by default) and emits `checkout.session.expired`.
 * That event is the ONLY durable notice we get: Stripe's own Sessions age out of
 * the dashboard, which is why the 2026-07 manual recovery could not be repeated
 * from Stripe data months later. Catching the event writes the abandonment into
 * our own database at the moment it happens.
 *
 * The abandonment is recorded whether or not an email goes out. Recording is
 * unconditional; SENDING is gated on CW_ABANDON_RECOVERY_ENABLED === 'true', so
 * the detector can run in production and build a real abandoner set before a
 * single recovery email is sent to anybody.
 *
 * Deliberately NOT here: no discount code (issuing one is Brew's call, and the
 * 2026-07 coupon kSl0AsLw expired 2026-07-16), no deadline, no second email.
 * One message, one link back to their own saved answers.
 * =========================================================================== */

/**
 * HISTORICAL ISOLATION. Recovery applies only to abandonments created after the
 * recorder went live, and this constant is what makes that structural rather than
 * circumstantial.
 *
 * The worker went live 2026-09-13 15:27 UTC and the Stripe endpoint was subscribed to
 * `checkout.session.expired` moments later. This epoch is deliberately set LATER than
 * both, at a round 16:00 UTC, so that it also excludes every checkout session created
 * during the wiring verification. Anything older is refused on age alone.
 *
 * What this buys: flipping CW_ABANDON_RECOVERY_ENABLED cannot reach backwards. The five
 * known historical abandoners, every pre-existing `pending` row, and any Stripe event
 * from before today are all refused here even if something replays them, and even if
 * every other gate were somehow satisfied. The cost is a roughly half-hour window today
 * in which a genuine abandonment would be skipped, which is the right side to err on.
 *
 * Checked against the Checkout Session's OWN creation time, not the assessment row's.
 * Somebody who filled in the calculator a fortnight ago, came back today and abandoned a
 * fresh checkout is a new abandonment and must stay eligible.
 */
const ABANDON_RECOVERY_EPOCH_MS = Date.parse('2026-09-13T16:00:00Z');

const abandonEmailMarkerId = checkoutSessionId => `cw-abandon-email:${checkoutSessionId}`;

/**
 * RECOVERY-SOURCE ATTRIBUTION (2026-09-27).
 *
 * Sending was re-disabled on 2026-09-13 because a reader who came back through the
 * recovery link converted on the ordinary Step 3 offer and was indistinguishable from
 * an organic bridge-offer conversion. These carry the source end to end:
 *
 *   link     `src=abandon_recovery` (the app's own marker) + `rc=<expired checkout id>`
 *            + UTM, so GA4 attributes the whole session to the recovery campaign with
 *            built-in dimensions and no custom-dimension setup
 *   browser  tags payment_modal_opened / begin_checkout / purchase and posts the
 *            source to /create-checkout
 *   Stripe   `metadata[acquisition_source]` + `metadata[recovered_from_checkout]` on
 *            the NEW Checkout Session, and `src=` on its success/cancel URLs
 *   DB       a `cw_abandon_recovery_conversion` row in stripe_webhook_events on
 *            completion, keyed on the paid checkout, amount carried
 *
 * Only allowlisted values are accepted anywhere. An unknown `src` is dropped, never
 * stored, so a hand-edited URL cannot invent a new revenue line.
 */
const RECOVERY_SOURCE = 'abandon_recovery';
const RECOVERY_UTM_CAMPAIGN = 'abandon_recovery';
const ACQUISITION_SOURCES = new Set([RECOVERY_SOURCE]);
const recoveryConversionMarkerId = checkoutSessionId => `cw-recovery-conversion:${checkoutSessionId}`;

function normalizeAcquisitionSource(value) {
  return typeof value === 'string' && ACQUISITION_SOURCES.has(value) ? value : null;
}

// Stripe Checkout Session ids only. Anything else is dropped rather than stored.
function normalizeCheckoutRef(value) {
  return typeof value === 'string' && /^cs_[A-Za-z0-9_]{1,200}$/.test(value) ? value : null;
}

function buildRecoveryLink(assessmentId, expiredCheckoutId) {
  // `payment=resume` restores the saved answers WITHOUT claiming a payment: the
  // restore branch in App.tsx sets isPremium only when the row itself says the
  // money arrived, and usePaymentState treats only 'success' and 'free' as a
  // completed payment. An abandoner lands back on their own results page.
  const params = new URLSearchParams({
    payment: 'resume',
    session_id: assessmentId,
    src: RECOVERY_SOURCE,
  });
  const rc = normalizeCheckoutRef(expiredCheckoutId);
  if (rc) params.set('rc', rc);
  params.set('utm_source', 'cw_abandon_recovery');
  params.set('utm_medium', 'email');
  params.set('utm_campaign', RECOVERY_UTM_CAMPAIGN);
  return `${RESUME_LINK_BASE}?${params.toString()}`;
}

/**
 * Persist a recovery-sourced conversion in our own database. Bookkeeping only: it is
 * logged and never allowed to fail the webhook or hold up fulfilment. Idempotent on
 * its own marker id, so the first delivery and a Stripe retry cannot double it.
 *
 * amount_cents repeats the paid amount so the recovery revenue line is one query
 * (`sum(amount_cents) where event_type = 'cw_abandon_recovery_conversion'`). The
 * matching `checkout.session.completed` row carries the same amount, so any total
 * over this table must already be scoped by event_type, as it is for refunds.
 */
async function recordRecoveryConversionIfTagged(env, obj, assessmentId, headers) {
  const source = normalizeAcquisitionSource(obj?.metadata?.acquisition_source);
  if (source !== RECOVERY_SOURCE || !obj?.id || !assessmentId) return { skipped: 'not-recovery-sourced' };
  const markerId = recoveryConversionMarkerId(obj.id);
  try {
    const existing = await fetch(
      `${env.SUPABASE_URL}/rest/v1/stripe_webhook_events?stripe_event_id=eq.${encodeURIComponent(markerId)}&select=id`,
      { headers }
    );
    if (existing.ok) {
      const rows = await existing.json().catch(() => []);
      if (Array.isArray(rows) && rows.length > 0) return { skipped: 'already-recorded' };
    }
    const write = await fetch(`${env.SUPABASE_URL}/rest/v1/stripe_webhook_events`, {
      method: 'POST',
      headers: { ...headers, 'Prefer': 'return=minimal' },
      body: JSON.stringify({
        stripe_event_id: markerId,
        event_type: 'cw_abandon_recovery_conversion',
        session_id: assessmentId,
        amount_cents: obj.amount_total || 0,
      }),
    });
    if (!write.ok) {
      console.warn(`[recovery-attribution] conversion marker did not save (${write.status}) for ${obj.id}`);
      return { failed: true };
    }
    console.log(`[recovery-attribution] recovery conversion recorded for assessment ${assessmentId}`);
    return { recorded: true };
  } catch (err) {
    console.warn('[recovery-attribution] conversion marker threw:', String(err).slice(0, 200));
    return { failed: true };
  }
}

/**
 * Sarah's voice. It says what happened, what is saved, and what the $29 adds, and
 * it stops. No discount, no deadline, no count of bonuses, no second email. The
 * three deliverables named here are the ones all three on-page offer surfaces
 * agree on, so the email cannot promise something the page does not.
 */
const ABANDON_EMAIL_SUBJECT = 'Your carnivore numbers are still saved';

/**
 * Brew approved this short version verbatim on 2026-10-12 (decision ledger, "RECOVERY
 * EMAIL COPY REPLACED WITH A SHORT VERSION"). It replaces Sarah's 2026-09-13 long text,
 * which Brew judged a waste of a healthy reader's time, and whose health paragraph had
 * been wrong since the 2026-10-04 change that puts a warning beside the numbers instead
 * of withholding them.
 *
 * What must not drift back in: a section name (the stall section is fat-loss only), a
 * promise to fix a payment problem, a discount, a deadline, or any em dash. The reply
 * invitation is honest because the inbox is real and read. One email per person, no
 * follow-up sequence: the one-per-person marker enforces that.
 */
function buildAbandonEmailBody(recoveryLink, unsubscribeLink) {
  const paragraphs = [
    'You started the full plan but didn\'t finish checking out. No problem, nothing was ' +
    'charged.',
    'Your answers are saved, so this link takes you straight back to your results:',
  ];
  const closing = [
    'The $29 plan gives you 30 days of meals and weekly grocery lists built around your ' +
    'own numbers and goal.',
    'If something went wrong at checkout, just reply. I read every message.',
  ];

  const text = [...paragraphs, recoveryLink, ...closing, 'Sarah', 'Carnivore Weekly',
    `Unsubscribe: ${unsubscribeLink}`].join('\n\n');

  const html =
    '<div style="font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Georgia,serif;' +
    'font-size:16px;line-height:1.6;color:#1a120b;max-width:560px;margin:0 auto;padding:24px;">' +
    paragraphs.map(p => `<p>${escapeHTML(p)}</p>`).join('') +
    `<p style="margin:24px 0;"><a href="${recoveryLink}" ` +
    'style="background:#8b4513;color:#ffffff;padding:14px 28px;border-radius:8px;' +
    'text-decoration:none;display:inline-block;font-weight:600;">Back to your results</a></p>' +
    `<p style="font-size:14px;word-break:break-all;color:#5c4433;">${escapeHTML(recoveryLink)}</p>` +
    closing.map(p => `<p>${escapeHTML(p)}</p>`).join('') +
    '<p style="margin-top:24px;">Sarah<br>Carnivore Weekly</p>' +
    `<p style="font-size:12px;color:#8a7a6a;margin-top:24px;"><a href="${unsubscribeLink}" ` +
    'style="color:#8a7a6a;">Unsubscribe</a></p>' +
    '</div>';

  return { text, html };
}

/**
 * Has this address asked us to stop, or proved undeliverable? The bounce handler
 * writes both tables, and the unsubscribe endpoint writes both tables, so both are
 * read here. A recovery email is a sales email: an unsubscribe outranks it.
 * Site-scoped to 'cw' for the same reason the bounce handler is.
 */
async function isEmailSuppressed(env, email, headers) {
  const scope = `email=eq.${encodeURIComponent(email)}&site=eq.cw`;
  const [news, drip] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/newsletter_subscribers?${scope}&select=status`, { headers }),
    fetch(`${env.SUPABASE_URL}/rest/v1/drip_subscribers?${scope}&select=unsubscribed,bounced_at`, { headers }),
  ]);

  // A lookup that did not answer is not permission. Treat an unreadable
  // suppression list as suppressed: not sending costs one recovery email,
  // sending costs a message to someone who told us to stop.
  if (!news.ok || !drip.ok) return { suppressed: true, reason: 'suppression lookup failed' };

  for (const row of await news.json().catch(() => [])) {
    if (['unsubscribed', 'bounced', 'complained'].includes(row.status)) {
      return { suppressed: true, reason: `newsletter status=${row.status}` };
    }
  }
  for (const row of await drip.json().catch(() => [])) {
    if (row.unsubscribed) return { suppressed: true, reason: 'drip unsubscribed' };
    if (row.bounced_at) return { suppressed: true, reason: 'drip bounced' };
  }
  return { suppressed: false };
}

async function sendAbandonRecoveryIfOwed(env, obj) {
  const assessmentId = obj?.client_reference_id || obj?.metadata?.assessment_session_id;
  // KetoDial, coach and shop checkouts expire through this same webhook and carry
  // no assessment reference. They are out of scope.
  if (!assessmentId) return { skipped: 'not-a-cw-report-checkout' };

  // The kill switch. Unset in production until the copy above is approved, so the
  // detector runs and the abandonment is recorded while nothing is sent.
  if (env.CW_ABANDON_RECOVERY_ENABLED !== 'true') return { skipped: 'recovery-disabled' };

  // Historical isolation, evaluated before any lookup so it cannot be reasoned around.
  // A Session with no creation time is refused too: an event we cannot date is an event
  // we cannot prove is new.
  const createdMs = typeof obj.created === 'number' ? obj.created * 1000 : null;
  if (createdMs === null) return { skipped: 'no-session-created-at' };
  if (createdMs < ABANDON_RECOVERY_EPOCH_MS) {
    console.log(`[abandon-email] refusing ${obj.id}: checkout created ${new Date(createdMs).toISOString()}, ` +
      `before the recovery epoch ${new Date(ABANDON_RECOVERY_EPOCH_MS).toISOString()}`);
    return { skipped: 'before-recovery-epoch' };
  }

  const headers = {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const markerId = abandonEmailMarkerId(obj.id);

  const markerCheck = await fetch(
    `${env.SUPABASE_URL}/rest/v1/stripe_webhook_events?stripe_event_id=eq.${encodeURIComponent(markerId)}&select=id`,
    { headers }
  );
  if (!markerCheck.ok) return { failed: true, reason: `marker lookup failed (${markerCheck.status})` };
  const markerRows = await markerCheck.json().catch(() => []);
  if (Array.isArray(markerRows) && markerRows.length > 0) return { skipped: 'already-sent' };

  const sessionLookup = await fetch(
    `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${encodeURIComponent(assessmentId)}&select=id,email,payment_status,form_data`,
    { headers }
  );
  if (!sessionLookup.ok) return { failed: true, reason: `session lookup failed (${sessionLookup.status})` };
  const sessions = await sessionLookup.json().catch(() => []);
  if (!Array.isArray(sessions) || sessions.length === 0) {
    console.warn(`[abandon-email] no assessment row for ${assessmentId}; nothing to link to`);
    return { skipped: 'assessment-not-found' };
  }

  // THE ONE THAT MATTERS. Abandoning session A and paying in session B is a normal
  // sequence, and Stripe expires A afterwards. Telling a customer who has paid that
  // they did not finish is worse than sending nothing at all, so the row is re-read
  // here rather than trusted from the expired Session.
  const status = sessions[0].payment_status;
  if (status === 'completed' || status === 'success') return { skipped: 'already-paid' };

  // This copy sells the CW report (30 days of meals, weekly grocery lists) under the
  // CW name. A PescoDial reader gets nothing until PD recovery copy is written and
  // Brew approves sending it. Not sending is the safe default for a sales email.
  if (brandSiteForDiet(sessions[0].form_data && sessions[0].form_data.diet) === 'pd') {
    return { skipped: 'pd-recovery-not-approved' };
  }

  const to = obj.customer_email || obj.customer_details?.email || obj.metadata?.email || sessions[0].email;
  if (!to) return { skipped: 'no-buyer-email' };

  // One recovery email per person, ever, across every assessment they have started.
  // Someone who abandons three checkouts is telling us something, and three emails
  // is how a recovery play turns into nagging.
  const priorSessions = await fetch(
    `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?email=eq.${encodeURIComponent(to)}&select=id&limit=50`,
    { headers }
  );
  if (!priorSessions.ok) return { failed: true, reason: `prior-session lookup failed (${priorSessions.status})` };
  const priorIds = (await priorSessions.json().catch(() => []))
    .map(r => r.id)
    .filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id));
  if (priorIds.length > 0) {
    const priorMarkers = await fetch(
      `${env.SUPABASE_URL}/rest/v1/stripe_webhook_events?event_type=eq.cw_abandon_email_sent`
      + `&session_id=in.(${priorIds.join(',')})&select=id&limit=1`,
      { headers }
    );
    if (!priorMarkers.ok) return { failed: true, reason: `prior-marker lookup failed (${priorMarkers.status})` };
    const prior = await priorMarkers.json().catch(() => []);
    if (Array.isArray(prior) && prior.length > 0) return { skipped: 'already-recovered' };
  }

  const suppression = await isEmailSuppressed(env, to, headers);
  if (suppression.suppressed) {
    console.log(`[abandon-email] not sending to ${to}: ${suppression.reason}`);
    return { skipped: `suppressed:${suppression.reason}` };
  }

  if (!env.RESEND_API_KEY) return { failed: true, reason: 'RESEND_API_KEY not configured' };

  const link = buildRecoveryLink(assessmentId, obj.id);
  const unsub = await buildUnsubscribeUrl(env, to, 'cw');
  const { text, html } = buildAbandonEmailBody(link, unsub);

  const send = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${env.RESEND_API_KEY}`,
      'Idempotency-Key': `cw-abandon/${obj.id}`,
    },
    body: JSON.stringify({
      from: 'Carnivore Weekly <reports@carnivoreweekly.com>',
      to: [to],
      reply_to: 'sarah@carnivoreweekly.com',
      subject: ABANDON_EMAIL_SUBJECT,
      html,
      text,
    }),
  });

  if (!send.ok) {
    const detail = await send.text().catch(() => '');
    console.error(`[abandon-email] Resend rejected the send (${send.status}): ${detail.slice(0, 300)}`);
    // Same split as the resume email: 400 and 422 are a rejection of THIS message and
    // will never succeed, everything else is worth a retry. Unlike the resume email
    // this is not owed to a paying customer, so a retryable failure is reported but
    // the webhook is NOT failed: making Stripe redeliver an expiry event for days to
    // chase a sales email is not a trade worth making.
    const retryable = !(send.status === 400 || send.status === 422);
    return { skipped: `resend-${send.status}`, retryable };
  }

  const mark = await fetch(`${env.SUPABASE_URL}/rest/v1/stripe_webhook_events`, {
    method: 'POST',
    headers: { ...headers, 'Prefer': 'return=minimal' },
    body: JSON.stringify({
      stripe_event_id: markerId,
      event_type: 'cw_abandon_email_sent',
      session_id: assessmentId,
      amount_cents: 0,
    }),
  });
  if (!mark.ok) {
    console.error(`[abandon-email] sent to the customer but the marker did not save (${mark.status})`);
  }
  console.log(`[abandon-email] sent for assessment ${assessmentId}`);
  return { sent: true };
}

async function handleStripeWebhook(request, env) {
  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return createErrorResponse('MISSING_SIGNATURE', 'Stripe signature required', 401);
  }

  const body = await request.text();

  // Parse Stripe signature header: t=timestamp,v1=hash
  const parts = {};
  for (const item of signature.split(',')) {
    const [key, value] = item.split('=');
    parts[key.trim()] = value.trim();
  }
  if (!parts.t || !parts.v1) {
    return createErrorResponse('INVALID_SIGNATURE', 'Malformed signature header', 401);
  }

  // Verify HMAC-SHA256 signature using Web Crypto API
  const signedPayload = `${parts.t}.${body}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedPayload));
  const expectedSig = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');

  if (expectedSig !== parts.v1) {
    return createErrorResponse('SIGNATURE_MISMATCH', 'Invalid webhook signature', 401);
  }

  // Reject stale events (>5 minutes old)
  const tolerance = 300;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(parts.t, 10)) > tolerance) {
    return createErrorResponse('STALE_EVENT', 'Webhook timestamp too old', 401);
  }

  const event = JSON.parse(body);

  // `checkout.session.expired` is the abandoned-checkout signal: Stripe expires a
  // Session the buyer never paid (24h by default) and tells us once. It is the only
  // durable notice, because Stripe's own Sessions age out of reach afterwards.
  const supportedEvents = ['checkout.session.completed', 'checkout.session.expired', 'charge.refunded'];
  if (!supportedEvents.includes(event.type)) {
    return new Response(JSON.stringify({ received: true, ignored: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  console.log(`Webhook: ${event.type} received`);

  // ===== GIFT PURCHASES (CW, PD and KD) =====
  // Handled before the event dedup on purpose: fulfilment is idempotent on the Stripe
  // session (one row, one email), so a retry after a failed send must reach it again.
  if (event.type === 'checkout.session.completed' && isGiftCheckout(event.data.object)) {
    try {
      const done = await fulfillGiftCheckout(env, event.data.object);
      console.log(`Webhook: gift ${event.data.object.id}`, JSON.stringify({ ...done, code: done.code ? 'minted' : undefined }));
      return createSuccessResponse({ received: true, gift: true, emailed: !!done.emailed });
    } catch (err) {
      console.error(`Webhook: gift fulfilment failed for ${event.data.object.id}: ${err.message}`);
      return createErrorResponse('GIFT_FULFILMENT_FAILED', 'Gift not fulfilled yet', 500);
    }
  }
  if (event.type === 'checkout.session.expired' && isGiftCheckout(event.data.object)) {
    return createSuccessResponse({ received: true, gift: true, expired: true });
  }
  if (event.type === 'charge.refunded' && event.data.object?.refunded && event.data.object?.payment_intent) {
    try {
      const voided = await voidGiftForPaymentIntent(env, event.data.object.payment_intent, 'refunded');
      if (voided) {
        console.log(`Webhook: refund voided ${voided} unredeemed gift code(s)`);
        return createSuccessResponse({ received: true, gift: true, voided });
      }
    } catch (err) {
      console.error('Webhook: gift void on refund failed:', err.message);
      return createErrorResponse('GIFT_VOID_FAILED', 'Gift void not confirmed', 500);
    }
  }

  const patchHeaders = {
    'Content-Type': 'application/json',
    'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
    'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  };

  // Dedup: check if this Stripe event was already processed
  const dedupCheck = await fetch(
    `${env.SUPABASE_URL}/rest/v1/stripe_webhook_events?stripe_event_id=eq.${event.id}&select=id`,
    { headers: patchHeaders }
  );
  const existing = await dedupCheck.json();
  if (Array.isArray(existing) && existing.length > 0) {
    console.log(`Webhook: duplicate event ${event.id}, skipping`);
    // A duplicate is usually Stripe retrying something we did not answer cleanly. The
    // event row says we have SEEN this event; it does not say the customer got their
    // way back. If the resume email failed after the row was written, this is the only
    // place it can be retried, so it is attempted here before acknowledging. It is
    // keyed on its own marker, so a genuine duplicate sends nothing.
    if (event.type === 'checkout.session.completed') {
      const dupObj = event.data.object;
      const dupAssessment = dupObj.client_reference_id || dupObj.metadata?.assessment_session_id;
      // The event row proves we SAW this event, not that we finished it. The payment
      // writeback may be exactly what failed last time, so confirm it before anything
      // else and repair it if it is still pending: an email pointing at an assessment
      // the server calls unpaid sends the customer into a 403 at Step 4.
      // Deliberately the same condition the first delivery uses, which is "we have an
      // assessment reference", not "Stripe says paid". Gating the repair more tightly
      // than the original write is how a retry ends up refusing to fix the very row the
      // first delivery created: the two paths have to agree on what a payment is.
      if (dupAssessment) {
        const paid = await ensureAssessmentPaid(env, dupAssessment, patchHeaders);
        if (paid.failed) {
          console.error(`Webhook: assessment still not confirmed paid on retry of ${event.id}: ${paid.reason}`);
          return createErrorResponse('PAYMENT_WRITEBACK_UNCONFIRMED', 'Payment writeback not confirmed', 500);
        }
      }
      // Bookkeeping the first delivery may not have reached. Idempotent on its own
      // marker, never fails the retry.
      if (dupAssessment) await recordRecoveryConversionIfTagged(env, dupObj, dupAssessment, patchHeaders);
      const retry = await sendResumeEmailIfOwed(env, dupObj);
      if (retry.failed) {
        console.error(`Webhook: resume email still owed for ${event.id}: ${retry.reason}`);
        return createErrorResponse('RESUME_EMAIL_FAILED', 'Resume email could not be sent', 500);
      }
    }
    // Same reasoning for an expired checkout. The event row proves we saw the
    // expiry, not that the recovery decision was ever reached: the first attempt
    // may have died on an unreadable database, and without this a 500 would buy
    // a retry that this path then swallows. Keyed on its own marker, so a genuine
    // duplicate sends nothing.
    if (event.type === 'checkout.session.expired') {
      const retry = await sendAbandonRecoveryIfOwed(env, event.data.object);
      if (retry.failed) {
        console.error(`Webhook: abandon recovery still undecided for ${event.id}: ${retry.reason}`);
        return createErrorResponse('ABANDON_RECOVERY_UNDECIDED', 'Abandon recovery could not be decided', 500);
      }
    }
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Record this event as processed
  const obj = event.data.object;
  await fetch(`${env.SUPABASE_URL}/rest/v1/stripe_webhook_events`, {
    method: 'POST',
    headers: { ...patchHeaders, 'Prefer': 'return=minimal' },
    body: JSON.stringify({
      stripe_event_id: event.id,
      event_type: event.type,
      session_id: obj.client_reference_id || obj.metadata?.assessment_session_id || null,
      amount_cents: obj.amount_total || obj.amount_refunded || 0,
    }),
  });

  // ===== CHECKOUT EXPIRED (abandoned) =====
  // The event row written just above IS the durable record of the abandonment, so the
  // abandoner set survives whether or not anything is sent. The send is gated
  // separately inside sendAbandonRecoveryIfOwed.
  if (event.type === 'checkout.session.expired') {
    const abandonedAssessment = obj.client_reference_id || obj.metadata?.assessment_session_id;
    console.log(`Webhook: checkout expired${abandonedAssessment ? ` for assessment ${abandonedAssessment}` : ' (not a CW report checkout)'}`);
    const recovery = await sendAbandonRecoveryIfOwed(env, obj);
    if (recovery.failed) {
      // A database that will not answer is the one case worth a Stripe retry: it is
      // transient, and the alternative is losing this abandoner silently.
      console.error(`Webhook: abandon recovery could not be decided for ${event.id}: ${recovery.reason}`);
      return createErrorResponse('ABANDON_RECOVERY_UNDECIDED', 'Abandon recovery could not be decided', 500);
    }
    return new Response(JSON.stringify({ received: true, abandoned: true, recovery }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ===== CHECKOUT COMPLETED =====
  if (event.type === 'checkout.session.completed') {
    const sessionUUID = obj.client_reference_id || obj.metadata?.assessment_session_id;
    const amountTotal = obj.amount_total;

    if (!sessionUUID) {
      // Shop purchase? Payment Links carry metadata.shop_product.
      const shopSlug = obj.metadata?.shop_product;
      if (shopSlug && SHOP_PRODUCTS[shopSlug]) {
        return await fulfillShopOrder(env, obj, shopSlug);
      }
      // Product filter: this Stripe account also receives KD report and coach
      // subscription checkouts, which never carry a CW session reference.
      // Not ours — acknowledge so Stripe doesn't retry.
      console.log('Skipping non-CW checkout.session.completed:', obj.id);
      return createSuccessResponse({ received: true, skipped: true });
    }

    // The funnel row in calculator_sessions_v2 has its OWN uuid — sessionUUID
    // here is the ASSESSMENT id, and patching v2 by it silently matched zero
    // rows for months (PostgREST returns 200 on empty PATCHes). Join on the
    // funnel session_token carried through checkout metadata; fall back to
    // the buyer's email for checkouts created before the token was added.
    const calcToken = obj.metadata?.calc_session_token;
    const buyerEmail = obj.customer_email || obj.metadata?.email;
    const calcFilter = calcToken
      ? `session_token=eq.${encodeURIComponent(calcToken)}`
      : (buyerEmail ? `email=eq.${encodeURIComponent(buyerEmail)}` : null);

    const [paidState, calcRes] = await Promise.all([
      // The authoritative writeback, confirmed rather than fired and hoped for.
      ensureAssessmentPaid(env, sessionUUID, patchHeaders),
      calcFilter
        ? fetch(`${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?${calcFilter}&payment_status=eq.pending`, {
            method: 'PATCH',
            headers: { ...patchHeaders, 'Prefer': 'return=representation' },
            body: JSON.stringify({
              // NOTE: is_premium deliberately NOT set — the premium_requires_payment
              // check constraint demands a tier_id and payment_tiers is empty;
              // payment_status='completed' is the source of truth for "paid"
              payment_status: 'completed',
              amount_paid_cents: amountTotal ?? null,
              stripe_payment_intent_id: typeof obj.payment_intent === 'string' ? obj.payment_intent : null,
              paid_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }),
          }).catch(err => {
            // Bookkeeping must not be able to abort fulfilment. A non-2xx was already
            // handled below; a THROWN fetch (DNS, socket) would have rejected the
            // Promise.all and taken the assessment result down with it.
            console.warn('Webhook: calculator_sessions_v2 PATCH threw:', String(err).slice(0, 200));
            return null;
          })
        : Promise.resolve(null),
    ]);

    // calculator_sessions_v2 is funnel bookkeeping. It is logged and never allowed to
    // hold up a customer's fulfilment, which is the opposite of the assessment row.
    let patchedCalcRows = [];
    if (!calcRes) {
      console.warn('Webhook: no session_token or email on checkout — calculator_sessions_v2 not synced');
    } else if (!calcRes.ok) {
      console.warn('Webhook: calculator_sessions_v2 PATCH failed:', await calcRes.text());
    } else {
      patchedCalcRows = await calcRes.json().catch(() => []);
      if (!Array.isArray(patchedCalcRows)) patchedCalcRows = [];
      if (patchedCalcRows.length === 0) {
        console.warn(`Webhook: calculator_sessions_v2 PATCH matched 0 rows (${calcFilter}) — payment recorded on assessment only`);
      }
    }

    // Nothing past this point may run on an unconfirmed payment: not the analytics
    // event, and above all not the email, which would hand the customer a link to an
    // assessment Step 4 will refuse. 5xx so Stripe redelivers, and the duplicate path
    // repairs it.
    if (paidState.failed) {
      console.error(`Webhook: payment writeback NOT confirmed for ${sessionUUID}: ${paidState.reason}`);
      return createErrorResponse('PAYMENT_WRITEBACK_UNCONFIRMED', 'Payment writeback not confirmed', 500);
    }

    // Recovery-source revenue line in our own database. Payment is confirmed by now.
    await recordRecoveryConversionIfTagged(env, obj, sessionUUID, patchHeaders);

    // Server-side GA4 purchase event via Measurement Protocol
    if (env.GA4_API_SECRET && env.GA4_MEASUREMENT_ID) {
      // ga_client_id lives on the funnel row we just patched (the old lookup
      // by assessment id could never find it)
      const clientId = patchedCalcRows[0]?.ga_client_id || sessionUUID;
      // Awaited (with a short timeout). It used to be fire-and-forget, and the
      // runtime cancels a pending fetch once the response is sent: no server-side
      // purchase ever reached GA4 (every purchase event on record came from the
      // browser). transaction_id is the assessment id, the same one the browser
      // sends, so GA4 keeps one purchase when both arrive (2026-11-23).
      await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${env.GA4_MEASUREMENT_ID}&api_secret=${env.GA4_API_SECRET}`, {
        method: 'POST',
        signal: AbortSignal.timeout(4000),
        body: JSON.stringify({
          client_id: clientId,
          events: [{
            name: 'purchase',
            params: {
              transaction_id: sessionUUID,
              stripe_session_id: obj.id,
              value: (amountTotal || 0) / 100,
              currency: obj.currency?.toUpperCase() || 'USD',
              items: [{ item_id: 'carnivore-protocol', item_name: 'Personalized Carnivore Protocol', price: (amountTotal || 0) / 100, quantity: 1 }],
              source: 'stripe_webhook',
              ...(normalizeAcquisitionSource(obj.metadata?.acquisition_source)
                ? { acquisition_source: normalizeAcquisitionSource(obj.metadata.acquisition_source) }
                : {}),
            },
          }],
        }),
      }).catch(err => console.warn('GA4 Measurement Protocol error:', err));
    }

    // THE WAY BACK. Not the report: the report is built from Step 4, which they have
    // not reached yet, and generating one from what we hold would be a report written
    // from half the questionnaire. This sends the link that lets them finish.
    //
    // Deliberately after the payment writeback and the GA4 event, both of which are
    // done and durable by now. If the send fails we answer 500 so Stripe retries, and
    // the retry arrives on the duplicate path above, which repeats only the email: the
    // payment record is untouched and the purchase is not counted twice.
    const resume = await sendResumeEmailIfOwed(env, obj);
    if (resume.failed) {
      console.error(`Webhook: resume email failed for ${sessionUUID}: ${resume.reason}`);
      return createErrorResponse('RESUME_EMAIL_FAILED', 'Resume email could not be sent', 500);
    }

    return new Response(JSON.stringify({
      received: true,
      session_id: sessionUUID,
      resume_email: resume.sent ? 'sent' : (resume.skipped || 'not-sent'),
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // ===== CHARGE REFUNDED =====
  if (event.type === 'charge.refunded') {
    const charge = obj;
    const paymentIntentId = charge.payment_intent;
    const amountRefunded = charge.amount_refunded;
    const isFullRefund = charge.refunded === true;

    console.log(`Webhook: charge.refunded — PI: ${paymentIntentId}, amount: ${amountRefunded}, full: ${isFullRefund}`);

    if (isFullRefund && paymentIntentId) {
      // Look up checkout session by payment_intent to find the original session UUID
      const piLookup = await fetch(
        `https://api.stripe.com/v1/checkout/sessions?payment_intent=${paymentIntentId}&limit=1`,
        { headers: { 'Authorization': `Bearer ${env.STRIPE_SECRET_KEY}` } }
      );
      const piData = await piLookup.json();
      const checkoutSession = piData.data?.[0];
      const sessionUUID = checkoutSession?.client_reference_id;

      if (sessionUUID) {
        // Same join fix as checkout.session.completed: the v2 funnel row is
        // keyed by session_token (from checkout metadata) or email — never by
        // the assessment UUID
        const refundToken = checkoutSession?.metadata?.calc_session_token;
        const refundEmail = checkoutSession?.customer_email || checkoutSession?.metadata?.email;
        const refundFilter = refundToken
          ? `session_token=eq.${encodeURIComponent(refundToken)}`
          : (refundEmail ? `email=eq.${encodeURIComponent(refundEmail)}&payment_status=eq.completed` : null);

        await Promise.all([
          fetch(`${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionUUID}`, {
            method: 'PATCH',
            headers: patchHeaders,
            body: JSON.stringify({ payment_status: 'refunded', updated_at: new Date().toISOString() }),
          }),
          refundFilter
            ? fetch(`${env.SUPABASE_URL}/rest/v1/calculator_sessions_v2?${refundFilter}`, {
                method: 'PATCH',
                headers: patchHeaders,
                body: JSON.stringify({ payment_status: 'refunded', is_premium: false, updated_at: new Date().toISOString() }),
              })
            : Promise.resolve(null),
        ]);
        console.log(`Webhook: refund processed for session ${sessionUUID}`);

        // Server-side GA4 refund event
        if (env.GA4_API_SECRET && env.GA4_MEASUREMENT_ID) {
          fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${env.GA4_MEASUREMENT_ID}&api_secret=${env.GA4_API_SECRET}`, {
            method: 'POST',
            body: JSON.stringify({
              client_id: sessionUUID,
              events: [{
                name: 'refund',
                params: {
                  transaction_id: checkoutSession.id,
                  value: amountRefunded / 100,
                  currency: charge.currency?.toUpperCase() || 'USD',
                  source: 'stripe_webhook',
                },
              }],
            }),
          }).catch(err => console.warn('GA4 refund event error:', err));
        }
      } else {
        console.warn('Webhook: refund — could not resolve session UUID from payment_intent');
      }
    }

    return new Response(JSON.stringify({ received: true, refund_processed: isFullRefund }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  // Every 15 minutes: finish unsubscribes that did not save.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(retryPendingUnsubscribes(env, {
      save: async (email, site) => (await saveUnsubscribe(env, email, site)).failed,
      owner: ownerAlertAddress(env),
    }));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const corsOrigin = getCorsOrigin(request, env);

    // CORS preflight
    if (method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': corsOrigin,
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // Canary check runs before any route: nothing legitimate carries a canary
    // token, and it must be seen even on paths that do not exist.
    const canary = canaryTripped(request, url, env, ctx);
    if (canary) return canary;

    // Wrapper to add CORS to all responses
    const sendWithCors = (response) => {
      response.headers.set('Access-Control-Allow-Origin', corsOrigin);
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      return response;
    };

    // ===== ROUTES =====

    // Version endpoint for deployment verification
    if (path === '/version' && method === 'GET') {
      return sendWithCors(new Response(JSON.stringify({
        version: DEPLOY_VERSION,
        deployed: new Date().toISOString(),
        file: 'calculator-api.js'
      }), {
        headers: { 'Content-Type': 'application/json' }
      }));
    }

    // Session management
    if (path === '/api/v1/calculator/session' && method === 'POST') {
      return sendWithCors(await handleCreateSession(request, env));
    }

    if (path === '/api/v1/calculator/validate' && method === 'POST') {
      return await handleValidateSession(request, env);
    }

    // Step submissions
    if (path === '/api/v1/calculator/step/1' && method === 'POST') {
      return await handleSaveStep1(request, env);
    }

    if (path === '/api/v1/calculator/step/2' && method === 'POST') {
      return await handleSaveStep2(request, env);
    }

    if (path === '/api/v1/calculator/step/3' && method === 'POST') {
      return await handleSaveStep3(request, env);
    }

    if (path === '/api/v1/calculator/step/4' && method === 'POST') {
      return await handleStep4Submission(request, env);
    }

    // EXP-004 micro-survey (offer-message fit)
    if (path === '/api/v1/calculator/survey' && method === 'POST') {
      return sendWithCors(await handleSaveSurvey(request, env));
    }

    // Free-results view marker (funnel truth between step 3 and payment)
    if (path === '/api/v1/calculator/results-viewed' && method === 'POST') {
      return sendWithCors(await handleResultsViewed(request, env));
    }

    // Offer-button instrumentation: did they press the $29 button, or only read it?
    if (path === '/api/v1/calculator/offer-event' && method === 'POST') {
      return sendWithCors(await handleOfferEvent(request, env));
    }

    // Payment flow
    if (path === '/api/v1/calculator/payment/tiers' && method === 'GET') {
      return await handleGetPaymentTiers(request, env);
    }

    // Gift a report (CW, PD, KD). Separate from /create-checkout, which is untouched.
    if (path === '/gift/checkout' && method === 'POST') {
      return sendWithCors(await handleGiftCheckout(request, env));
    }
    if (path === '/gift/status' && method === 'GET') {
      const r = await giftStatusForCheckout(env, url.searchParams.get('cs'));
      return sendWithCors(new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    }
    if (path === '/gift/check' && method === 'POST') {
      return sendWithCors(await handleGiftCheck(request, env));
    }
    if (path.startsWith('/gift/card/') && method === 'GET') {
      return await handleGiftCardPage(env, path.slice('/gift/card/'.length));
    }

    if (path === '/validate-coupon' && method === 'POST') {
      return await handleValidateCoupon(request, env);
    }

    if (path === '/get-session' && method === 'GET') {
      return sendWithCors(await handleGetSession(request, env));
    }

    if (path === '/create-checkout' && method === 'POST') {
      return sendWithCors(await handleCreateCheckout(request, env));
    }

    if (path === '/api/v1/calculator/payment/initiate' && method === 'POST') {
      return await handleInitiatePayment(request, env);
    }

    if (path === '/api/v1/calculator/payment/verify' && method === 'POST') {
      return await handleVerifyPayment(request, env);
    }

    // Report flow (NEW ENDPOINTS)
    if (path === '/api/v1/calculator/report/init' && method === 'POST') {
      return await handleReportInit(request, env, ctx);
    }

    if (path === '/api/v1/calculator/refund' && method === 'POST') {
      return sendWithCors(await handleChecklistRefund(request, env));
    }

    if (path === '/api/v1/calculator/email-report' && method === 'POST') {
      return await handleEmailReport(request, env);
    }

    if (path === '/api/v1/calculator/report-pdf-click' && method === 'POST') {
      return sendWithCors(await handleReportPdfClick(request, env));
    }

    const contentMatch = path.match(/^\/api\/v1\/calculator\/report\/([a-f0-9]{64})\/content$/i);
    if (contentMatch && method === 'GET') {
      return await handleReportContent(request, env, contentMatch[1]);
    }

    // Report status
    const statusMatch = path.match(/^\/api\/v1\/calculator\/report\/([a-f0-9]{64})\/status$/i);
    if (statusMatch && method === 'GET') {
      return await handleReportStatus(request, env, statusMatch[1]);
    }

    // ===== ETSY ROUTES =====

    // OAuth callback (GET - browser redirect from Etsy)
    if (path === '/etsy/callback' && method === 'GET') {
      return await handleEtsyCallback(request, env);
    }

    // Initiate OAuth flow (returns auth URL)
    if (path === '/api/v1/etsy/auth/init' && method === 'POST') {
      return sendWithCors(await handleEtsyAuthInit(request, env));
    }

    // Refresh token
    if (path === '/api/v1/etsy/refresh' && method === 'POST') {
      return sendWithCors(await handleEtsyRefresh(request, env));
    }

    // Get shop info
    if (path === '/api/v1/etsy/shop' && method === 'GET') {
      return sendWithCors(await handleEtsyGetShop(request, env));
    }

    // Create listing
    if (path === '/api/v1/etsy/listings' && method === 'POST') {
      return sendWithCors(await handleEtsyCreateListing(request, env));
    }

    // DEBUG: Check session data
    const debugMatch = path.match(/^\/debug\/session\/(.+)$/);
    if (debugMatch && method === 'GET') {
      const sessionId = debugMatch[1];
      try {
        const sessionResponse = await fetch(
          `${env.SUPABASE_URL}/rest/v1/cw_assessment_sessions?id=eq.${sessionId}`,
          {
            headers: {
              'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
              'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
          }
        );
        const sessions = await sessionResponse.json();
        if (sessions && sessions[0]) {
          const session = sessions[0];
          return new Response(JSON.stringify({
            session_id: session.id,
            form_data: session.form_data,
            form_data_keys: session.form_data ? Object.keys(session.form_data) : [],
            payment_status: session.payment_status,
          }, null, 2), { headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ error: 'Session not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      } catch (e) {
        return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    // ===== SUBSCRIBE (drip signup — in-house Supabase + Resend) =====
    if (path === '/api/v1/subscribe' && method === 'POST') {
      return sendWithCors(await handleSubscribe(request, env));
    }

    // ===== NEWSLETTER SUBSCRIBE =====
    if (path === '/api/v1/subscribe/newsletter' && method === 'POST') {
      return sendWithCors(await handleSubscribe(request, env));
    }

    // ===== UNSUBSCRIBE =====
    if (path === '/api/v1/unsubscribe/follow-up' && method === 'POST') {
      return await handleUnsubscribeFollowUp(request, env);
    }

    if (path === '/api/v1/unsubscribe' && (method === 'GET' || method === 'POST')) {
      // POST is the RFC 8058 one-click button in Gmail and Yahoo.
      return await handleUnsubscribe(url, env, method);
    }

    // ===== FEEDBACK PROXY =====
    if (path === '/api/v1/feedback' && method === 'POST') {
      return sendWithCors(await handleFeedback(request, env));
    }

    // ===== DRIP SURVEY (anonymous journey check-ins) =====
    if (path === '/api/v1/drip-survey' && method === 'GET') {
      return sendWithCors(await handleDripSurveyGet(url, env));
    }
    if (path === '/api/v1/drip-survey' && method === 'POST') {
      return sendWithCors(await handleDripSurveySubmit(request, env));
    }
    if (path === '/api/v1/drip-survey/view' && method === 'POST') {
      return sendWithCors(await handleDripSurveyView(request, env));
    }

    // ===== CARNIVORE COACH WAITLIST =====
    if (path === '/api/v1/coach-waitlist' && method === 'POST') {
      return sendWithCors(await handleCoachWaitlist(request, env));
    }

    // ===== REFUND REQUEST =====
    if (path === '/api/v1/refund-request' && method === 'POST') {
      return sendWithCors(await handleRefundRequest(request, env));
    }

    // ===== STRIPE WEBHOOK (server-to-server, no CORS) =====
    if (path === '/webhook/stripe' && method === 'POST') {
      return await handleStripeWebhook(request, env);
    }

    // ===== RESEND WEBHOOK (email open/click tracking) =====
    if (path === '/webhook/resend' && method === 'POST') {
      return await handleResendWebhook(request, env);
    }

    // 404
    return createErrorResponse('NOT_FOUND', 'Endpoint not found', 404);
  },
};

// ===== SIGNED UNSUBSCRIBE LINKS (2026-09-27) =====
// Until this change the link was ?email=...&site=... and nothing else, so anyone who
// knew an address could unsubscribe that person from the newsletter and the drip.
// Every link now carries sig = HMAC-SHA256(UNSUBSCRIBE_SECRET, "unsubscribe-v1|site|email"),
// hex, first 32 chars (128 bits). Stateless on purpose: the KD plan email and the
// abandon-recovery email go to people who may have no subscriber row to hold a token,
// and the Python senders need no extra query. scripts/unsubscribe_link.py and
// ketodial/worker/index.js compute the same value; tests/unsubscribe-signed-link.test.mjs
// pins all three to one vector.
//
// Old unsigned links sit in inboxes already, so they keep working until
// LEGACY_UNSUBSCRIBE_CUTOFF and then show an "expired" page instead of acting.
// CASL (Canada) requires an unsubscribe link to keep working for at least 60 days
// after the email was sent, so the cutoff MUST be 60+ days after the deploy that
// stops unsigned sends. If that deploy lands after 2026-11-30, move this date.
const UNSUBSCRIBE_BASE = 'https://carnivore-report-api-production.iambrew.workers.dev/api/v1/unsubscribe';
const LEGACY_UNSUBSCRIBE_CUTOFF_MS = Date.parse('2027-01-31T00:00:00Z');

function normalizeUnsubEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function unsubscribeSignature(env, email, site) {
  if (!env.UNSUBSCRIBE_SECRET) return null;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.UNSUBSCRIBE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`unsubscribe-v1|${site}|${normalizeUnsubEmail(email)}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

async function verifyUnsubscribeSignature(env, email, site, sig) {
  if (typeof sig !== 'string' || !/^[0-9a-f]{32}$/.test(sig)) return false;
  const expected = await unsubscribeSignature(env, email, site);
  if (!expected) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// Every worker-sent email builds its link here. A missing secret falls back to the
// legacy unsigned link (honoured until the cutoff) so a transactional email still
// goes out, and logs loudly because that link stops working after the cutoff.
async function buildUnsubscribeUrl(env, email, site) {
  const clean = normalizeUnsubEmail(email);
  const sig = await unsubscribeSignature(env, clean, site);
  if (!sig) console.error('UNSUBSCRIBE_SECRET is not set - sending an unsigned unsubscribe link');
  return `${UNSUBSCRIBE_BASE}?email=${encodeURIComponent(clean)}&site=${site}${sig ? `&sig=${sig}` : ''}`;
}

function unsubscribeNoticePage(title, body, status) {
  return new Response(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font-family:sans-serif;text-align:center;padding:60px 16px;"><h2>${title}</h2><p>${body}</p></body></html>`, {
    status, headers: { 'Content-Type': 'text/html' }
  });
}

// ===== UNSUBSCRIBE HANDLER =====
// An unsubscribe that did not save must never look like one that did.
// Both tables are always attempted; returns what failed, and the drip rows.
async function saveUnsubscribe(env, email, site) {
  const failed = [];
  let dripRows = [];
  const patch = async (table, query, prefer, body) => {
    try {
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?email=eq.${encodeURIComponent(email)}&site=eq.${site}${query}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
          'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Prefer': prefer,
        },
        body: JSON.stringify(body),
      });
      if (res.ok) return res;
      failed.push(`${table} HTTP ${res.status}`);
    } catch {
      failed.push(`${table} unreachable`);
    }
    return null;
  };
  await patch('newsletter_subscribers', '', 'return=minimal', { status: 'unsubscribed', unsubscribed_at: new Date().toISOString() });
  const drip = await patch('drip_subscribers', '&select=id', 'return=representation', { unsubscribed: true });
  // The id only feeds the exit survey; failing to read it is not a failed save.
  if (drip) { try { dripRows = await drip.json(); } catch { /* anonymous exit answer */ } }
  return { failed, dripRows };
}

// Shown instead of success when the save failed. Says "reported" only if it was.
function unsubscribeFailedPage(email, site, sig, reported) {
  const b = UNSUBSCRIBE_BRANDS[site];
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const button = (value, label, style) => `<button type="submit" name="choice" value="${value}" style="display:block;width:100%;margin:0 0 12px;padding:15px 14px;border-radius:8px;font-size:16px;line-height:1.35;${style}">${label}</button>`;
  const body = reported && sig
    ? `<p style="color:#333;line-height:1.5;">Something went wrong, and you're not off the list yet. We've reported it to our system admin, who will take you off.</p>
       <p style="color:#333;line-height:1.5;">Would you like an email when it's done?</p>
       <form method="POST" action="/api/v1/unsubscribe/follow-up" style="margin-top:20px;">
         <input type="hidden" name="email" value="${esc(email)}"><input type="hidden" name="site" value="${site}"><input type="hidden" name="sig" value="${sig}">
         ${button('yes', "Yes, email me when I'm off the list", 'border:1px solid #222;background:#222;color:#fff;')}
         ${button('no', 'No, just take me off. No need to follow up.', 'border:1px solid #bbb;background:#fff;color:#222;')}
       </form>`
    : reported
      ? `<p style="color:#333;line-height:1.5;">Something went wrong, and you're not off the list yet. We've reported it to our system admin, who will take you off.</p>`
      : `<p style="color:#333;line-height:1.5;">Something went wrong, and you're not off the list yet. We couldn't report it automatically either.</p>
         <p style="color:#333;line-height:1.5;">Please email <a href="mailto:${b.reply}?subject=Unsubscribe">${b.reply}</a> and we'll take you off.</p>`;
  return new Response(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${b.name}</title></head>
  <body style="font-family:sans-serif;text-align:center;padding:40px 16px;background:#f7f7f7;">
    <div style="max-width:400px;margin:0 auto;background:#fff;padding:32px 24px;border-radius:12px;">
      <h2 style="margin:0 0 16px;">${b.name}</h2>${body}
    </div>
  </body></html>`, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

async function handleUnsubscribeFollowUp(request, env) {
  let form;
  try { form = await request.formData(); } catch { return unsubscribeNoticePage('Invalid request', 'Please use the unsubscribe link in your most recent email from us.', 400); }
  const email = normalizeUnsubEmail(String(form.get('email') || ''));
  const site = DRIP_SURVEY_SITES.includes(form.get('site')) ? form.get('site') : 'cw';
  if (!email || !(await verifyUnsubscribeSignature(env, email, site, String(form.get('sig') || '')))) {
    return unsubscribeNoticePage('Invalid request', 'Please use the unsubscribe link in your most recent email from us.', 400);
  }
  const followUp = form.get('choice') === 'yes';
  const saved = await recordFollowUp(env, { email, site, followUp, owner: ownerAlertAddress(env) });
  const reply = UNSUBSCRIBE_BRANDS[site].reply;
  if (!saved) return unsubscribeNoticePage('We could not record that', `You will still be taken off. To be sure, email ${reply}.`, 503);
  return unsubscribeNoticePage('Thank you', followUp ? "We'll send one email when you're off the list." : "We'll take you off. You won't hear from us about it.", 200);
}

async function handleUnsubscribe(url, env, method = 'GET') {
  const email = url.searchParams.get('email');
  const rawSite = (url.searchParams.get('site') || 'cw').toLowerCase();
  const site = DRIP_SURVEY_SITES.includes(rawSite) ? rawSite : 'cw';

  if (!email) {
    return unsubscribeNoticePage('Invalid unsubscribe link', 'No email address provided.', 400);
  }

  let cleanEmail;
  try { cleanEmail = normalizeUnsubEmail(decodeURIComponent(email)); } catch { cleanEmail = normalizeUnsubEmail(email); }

  // Nothing is written until the link proves it came from us. A present-but-wrong
  // sig never falls through to the legacy path, or stripping it would be a bypass
  // only until someone noticed, and appending garbage would be one forever.
  const sig = url.searchParams.get('sig');
  if (sig !== null) {
    if (!(await verifyUnsubscribeSignature(env, cleanEmail, site, sig))) {
      if (!env.UNSUBSCRIBE_SECRET) console.error('UNSUBSCRIBE_SECRET is not set - cannot verify unsubscribe links');
      return unsubscribeNoticePage('Invalid unsubscribe link',
        'This link could not be verified. Please use the unsubscribe link in your most recent email from us, or reply to it and ask to be removed.', 400);
    }
  } else if (method === 'POST') {
    // One-click headers only ever carry signed links.
    return unsubscribeNoticePage('Invalid unsubscribe link',
      'This link could not be verified. Please use the unsubscribe link in your most recent email from us, or reply to it and ask to be removed.', 400);
  } else if (Date.now() >= LEGACY_UNSUBSCRIBE_CUTOFF_MS) {
    return unsubscribeNoticePage('This unsubscribe link has expired',
      'Please use the unsubscribe link in your most recent email from us, or reply to it and ask to be removed.', 410);
  } else {
    // Counted in worker logs so we can see legacy traffic die off before the cutoff.
    console.warn(`[unsubscribe] legacy unsigned link honoured (site=${site})`);
  }

  const { failed, dripRows } = await saveUnsubscribe(env, cleanEmail, site);

  if (failed.length) {
    const { reported } = await recordFailedUnsubscribe(env, { email: cleanEmail, site, detail: failed.join(', '), owner: ownerAlertAddress(env) });
    const pageSig = await unsubscribeSignature(env, cleanEmail, site);
    return unsubscribeFailedPage(cleanEmail, site, pageSig, reported);
  }

  // Exit survey ticket, so the answer below can be attributed to this reader.
  let exitTicket = null;
  if (Array.isArray(dripRows) && dripRows.length === 1) {
    try { exitTicket = await mintExitTicket(env, dripRows[0].id, site); } catch { /* anonymous */ }
  }

  const siteName = site === 'kd' ? 'KetoDial' : site === 'pd' ? 'PescoDial' : 'Carnivore Weekly';
  // Exit survey (Brew, 2026-08-30). The unsubscribe is already committed above,
  // so answering (or ignoring) this can never affect it. Answers land in the
  // drip survey tables at day=0 / source=unsubscribe — day 0 is reserved for
  // this, real check-ins are days 1-28.
  return new Response(`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="font-family:sans-serif;text-align:center;padding:60px 16px;background:#f7f7f7;">
    <div style="max-width:400px;margin:0 auto;background:#fff;padding:40px 32px;border-radius:12px;">
      <h2 style="margin:0 0 12px;">You've been unsubscribed</h2>
      <p style="color:#666;">You won't receive any more emails from ${siteName}.</p>
      <p style="color:#999;font-size:13px;">If this was a mistake, just sign up again at the site.</p>
      <div id="exitSurvey" style="margin-top:28px;padding-top:22px;border-top:1px solid #eee;">
        <p style="color:#444;font-size:14px;margin:0 0 14px;">One tap before you go, what made you leave?</p>
        <div id="exitOpts" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
    </div>
    <script>
    (function(){
      var site=${JSON.stringify(site)};
      var ticket=${JSON.stringify(exitTicket)};
      var box=document.getElementById('exitOpts');
      var wrap=document.getElementById('exitSurvey');
      fetch('/api/v1/drip-survey?day=0&site='+site)
        .then(function(r){return r.ok?r.json():null})
        .then(function(data){
          if(!data||!data.questions||!data.questions.length){wrap.style.display='none';return;}
          var q=data.questions[0];
          q.options.forEach(function(o){
            var b=document.createElement('button');
            b.type='button';
            b.textContent=o.text;
            b.style.cssText='padding:11px 14px;border:1px solid #ddd;border-radius:8px;background:#fafafa;color:#333;font-size:14px;cursor:pointer;';
            b.onclick=function(){
              var fp;
              try{fp=crypto.randomUUID();}catch(e){fp='fp-'+Math.random().toString(36).slice(2)+Date.now();}
              fetch('/api/v1/drip-survey',{method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({site:site,day:0,option_ids:[o.id],fingerprint:fp,source:'unsubscribe',exit_ticket:ticket})
              }).catch(function(){});
              wrap.innerHTML='<p style="color:#15803d;font-size:14px;margin:22px 0 0;">Thanks, that helps.</p>';
            };
            box.appendChild(b);
          });
        })
        .catch(function(){wrap.style.display='none';});
    })();
    </script>
  </body></html>`, {
    status: 200, headers: { 'Content-Type': 'text/html' }
  });
}

// ===== RESEND WEBHOOK HANDLER =====
// Verifies a Svix-signed webhook (the scheme Resend uses).
//
// Deliberately NOT the same shape as the Stripe verifier above: Svix base64-decodes
// the secret to get the key bytes, emits a base64 signature (not hex), and may send
// several space-separated `v1,<sig>` pairs during a secret rotation, any one of which
// may match. Reusing the Stripe code here would reject every real delivery.
//
// Header names: Svix sends svix-*, the standard-webhooks spec renamed them webhook-*.
// Accept both so a Resend-side migration doesn't silently break tracking.
async function verifyResendSignature(request, rawBody, env) {
  const secret = env.RESEND_WEBHOOK_SECRET;
  // Fail CLOSED. An unset secret is a deployment mistake, and the whole point of
  // this function is that an unauthenticated POST can suppress any subscriber.
  if (!secret) {
    console.error('RESEND_WEBHOOK_SECRET is not set - rejecting webhook');
    return { ok: false, reason: 'secret-not-configured' };
  }

  const h = (a, b) => request.headers.get(a) || request.headers.get(b);
  const id = h('svix-id', 'webhook-id');
  const timestamp = h('svix-timestamp', 'webhook-timestamp');
  const sigHeader = h('svix-signature', 'webhook-signature');
  if (!id || !timestamp || !sigHeader) {
    return { ok: false, reason: 'missing-signature-headers' };
  }

  // Reject replays. Svix's own tolerance is 5 minutes.
  const ts = parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return { ok: false, reason: 'stale-timestamp' };
  }

  // whsec_ prefix is not part of the key material.
  const b64Secret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let keyBytes;
  try {
    keyBytes = Uint8Array.from(atob(b64Secret), c => c.charCodeAt(0));
  } catch {
    console.error('RESEND_WEBHOOK_SECRET is not valid base64 - rejecting webhook');
    return { ok: false, reason: 'malformed-secret' };
  }

  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signed = `${id}.${timestamp}.${rawBody}`;
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));

  // Compare every offered v1 signature in constant time, and never short-circuit on
  // the first match: an early return would leak timing about which one matched.
  let matched = false;
  for (const part of sigHeader.split(' ')) {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value || value.length !== expected.length) continue;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ value.charCodeAt(i);
    if (diff === 0) matched = true;
  }
  return matched ? { ok: true } : { ok: false, reason: 'signature-mismatch' };
}

// Receives email.opened, email.clicked, email.delivered, email.bounced events
// Docs: https://resend.com/docs/dashboard/webhooks/introduction
// A provider refusing a message on content is not a dead address. SES and
// Resend both surface this as bounce.subType 'ContentRejected'; some providers
// spell it differently, so match loosely rather than on one exact literal.
// Kept deliberately narrow: 'Suppressed', 'General', 'NoEmail' and the rest
// still count, because those DO speak to the address.
function isContentRejectedSubtype(subType) {
  return String(subType || '').toLowerCase().replace(/[^a-z]/g, '') === 'contentrejected';
}

async function handleResendWebhook(request, env) {
  try {
    // Read the body as text: HMAC is over the exact bytes Resend signed, so
    // re-serializing a parsed object would change the payload and never match.
    const rawBody = await request.text();

    // Verify BEFORE parsing or touching the database. This endpoint can suppress
    // delivery to any address (one Permanent bounce is enough), so an unsigned
    // POST used to be a remote kill switch for the whole list.
    const verified = await verifyResendSignature(request, rawBody, env);
    if (!verified.ok) {
      console.warn(`Rejected Resend webhook: ${verified.reason}`);
      return new Response(JSON.stringify({ error: 'invalid signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = JSON.parse(rawBody);
    const eventType = body.type; // email.delivered, email.opened, email.clicked, email.bounced
    const data = body.data || {};

    // Map Resend event types to our simple types
    const typeMap = {
      'email.sent': 'sent',
      'email.delivered': 'delivered',
      'email.opened': 'opened',
      'email.clicked': 'clicked',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
    };
    const simpleType = typeMap[eventType] || eventType;

    // send_drip.py already logs 'sent' synchronously right after the Resend API
    // call returns — this webhook firing 'email.sent' too was double-logging every
    // send and dragging down the computed delivery rate (ISSUE tracked 2026-07-18).
    if (simpleType === 'sent') {
      return new Response(JSON.stringify({ ok: true, skipped: 'sent-logged-at-send-time' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Attribute the event to a site so CW/KD engagement stats stay separate.
    // KD emails send from ketodial@ketodial.com (coach@carnivoreweekly.com for Coach) and tag sequence=kd-*.
    // Resend delivers tags as an array of {name, value}; normalize to an object
    // (older payload shapes were a plain object, so handle both).
    const evFrom = String(data.from || '').toLowerCase();
    const rawTags = data.tags || {};
    const evTags = Array.isArray(rawTags)
      ? Object.fromEntries(rawTags.map(t => [t.name, t.value]))
      : rawTags;
    const evSite = (evFrom.includes('pescodial') || String(evTags.sequence || '').startsWith('pd')
      || evTags.site === 'pd') ? 'pd'
      : (evFrom.includes('ketodial@') || evFrom.includes('coach@')
      || String(evTags.sequence || '').startsWith('kd')
      || evTags.site === 'kd') ? 'kd' : 'cw';

    // Resend nests click details under data.click and uses `link`/`userAgent`/`ipAddress`.
    // We were reading data.click.url / data.user_agent / data.ip, which don't exist in the
    // payload, so every clicked event logged click_url: null and we couldn't tell a
    // check-in click from any other link in the email. Read the real keys, keep the old
    // ones as fallbacks in case the payload shape changes again.
    const click = data.click || {};
    const payload = {
      email: (data.to && data.to[0]) || data.email || '',
      resend_id: data.email_id || '',
      event_type: simpleType,
      subject: data.subject || '',
      site: evSite,
      // metadata is jsonb. Passing a JSON *string* stored it as a jsonb scalar string,
      // which made metadata->>'click_url' return nothing. Pass the object itself.
      metadata: {
        click_url: click.link || click.url || data.link || null,
        user_agent: click.userAgent || data.user_agent || null,
        ip: click.ipAddress || data.ip || null,
        timestamp: body.created_at || new Date().toISOString(),
        // Bounce classification, recorded so the repeat-bounce walk below can
        // tell a dead mailbox from a content-filter refusal. Without this the
        // history rows are just event_type='bounced' and every refusal looks
        // identical to a nonexistent address. Null on non-bounce events.
        bounce_type: data.bounce?.type || null,
        bounce_subtype: data.bounce?.subType || null,
      },
    };

    await fetch(`${env.SUPABASE_URL}/rest/v1/drip_events`, {
      method: 'POST',
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify(payload),
    });

    // Suppress dead addresses so we stop mailing them.
    // Logging the bounce was never enough: the address stayed active and the
    // daily cron kept sending for the rest of the 30-day sequence. One typo'd
    // domain produced 5 bounces in a week against 61 delivered KD messages,
    // and providers score bounce rate against real volume.
    //
    // Two independent triggers, because one is not enough:
    //
    //  (a) bounce.type === 'Permanent' — the clean signal, suppress on first hit.
    //
    //  (b) REPEAT BOUNCES — the signal that actually matters here. Verified
    //      against real payloads 2026-08-09: SES tagged 'redacted-subscriber-09@example.invalid'
    //      as *Transient/General* even though the diagnostic read "Could not
    //      find a mail server for yagoo.com". A nonexistent domain is as
    //      permanent as it gets, but SES retries for 840 minutes, expires, and
    //      calls that transient. A Permanent-only rule would have suppressed
    //      NONE of the 13 bounces that caused this bug.
    //
    // So: count bounces since the last sign of successful delivery. Three in a
    // row means dead regardless of what the provider labels it, and a genuinely
    // transient problem (full mailbox, outage) clears well before three
    // consecutive daily sends. Complaints always suppress on the first hit,
    // since someone hitting "spam" hurts reputation more than any bounce.
    const bounceType = String(data.bounce?.type || '').toLowerCase();
    const isComplaint = simpleType === 'complained';
    // ContentRejected means the receiving provider refused this particular
    // message, usually on a content filter. It is not a statement about the
    // mailbox, which may be wide awake and reading everything else we send.
    // Suppressing on it cuts off a live reader and, worse, does it silently.
    // Verified 2026-08-30: redacted-subscriber-32@example.invalid was suppressed on three
    // ContentRejected verdicts while opening and clicking throughout.
    const isContentRejected = simpleType === 'bounced'
      && isContentRejectedSubtype(data.bounce?.subType);
    const isPermanent = simpleType === 'bounced' && bounceType === 'permanent'
      && !isContentRejected;
    let repeatBounces = 0;

    if (simpleType === 'bounced' && !isPermanent && !isContentRejected && payload.email) {
      // Walk this address's recent history newest-first and count the bounce
      // run. Any delivered/opened/clicked breaks the run: the address worked
      // at that point, so older bounces are stale and must not accumulate
      // toward suppression months later.
      try {
        const histUrl = `${env.SUPABASE_URL}/rest/v1/drip_events`
          + `?email=eq.${encodeURIComponent(payload.email)}&site=eq.${evSite}`
          + `&select=event_type,created_at,metadata&order=created_at.desc&limit=25`;
        const histRes = await fetch(histUrl, {
          headers: {
            'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
            'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          },
        });
        if (histRes.ok) {
          for (const ev of await histRes.json()) {
            if (ev.event_type === 'bounced') {
              // A ContentRejected bounce is neutral evidence: it says the
              // provider refused THIS message, not that the mailbox is gone.
              // It must not count toward the run, and it must not break the
              // run either, since it proves nothing about deliverability.
              // Rows written before 2026-09-01 carry no bounce_subtype and
              // keep the old counting behaviour.
              if (isContentRejectedSubtype(ev.metadata?.bounce_subtype)) continue;
              repeatBounces++;
            } else if (['delivered', 'opened', 'clicked'].includes(ev.event_type)) break;
          }
        }
      } catch (e) {
        console.error('bounce-history lookup failed:', e);
      }
    }

    const REPEAT_BOUNCE_LIMIT = 3;
    const isHardBounce = !isContentRejected
      && (isPermanent || repeatBounces >= REPEAT_BOUNCE_LIMIT);

    if (isContentRejected) {
      console.log(`ContentRejected for ${payload.email} (${evSite}): provider refused `
        + `the message, not the address - not counted, not suppressing. `
        + `subType=${data.bounce?.subType || 'unknown'}`);
    }

    if (simpleType === 'bounced' && !isHardBounce && !isContentRejected) {
      console.log(`Bounce for ${payload.email} (${evSite}): ${bounceType || 'unknown'}, `
        + `${repeatBounces}/${REPEAT_BOUNCE_LIMIT} consecutive - not suppressing yet`);
    }

    if ((isHardBounce || isComplaint) && payload.email) {
      const detail = `${data.bounce?.subType || 'bounce'}: ${data.bounce?.message || ''}`.trim();
      const reason = (isComplaint
        ? 'spam complaint'
        : isPermanent
          ? `permanent - ${detail}`
          : `${repeatBounces} consecutive bounces - ${detail}`).slice(0, 500);
      const stampedAt = payload.metadata.timestamp;

      // Site-scoped: the same person can legitimately be on both the CW and KD
      // lists, and a KD bounce says nothing about their CW address.
      const scope = `email=eq.${encodeURIComponent(payload.email)}&site=eq.${evSite}`;
      const writeHeaders = {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      };

      const [dripRes, newsRes] = await Promise.all([
        // send_drip.py skips rows with bounced_at set. Kept separate from
        // `completed` (which means graduated, and inserts into the weekly list)
        // and from `unsubscribed` (which is a deliberate user action).
        fetch(`${env.SUPABASE_URL}/rest/v1/drip_subscribers?${scope}`, {
          method: 'PATCH',
          headers: writeHeaders,
          body: JSON.stringify({ bounced_at: stampedAt, bounce_reason: reason }),
        }),
        // send_newsletter.py selects status=active, so this drops them from the
        // weekly too. bounced_at is required by chk_unsub_timestamp.
        fetch(`${env.SUPABASE_URL}/rest/v1/newsletter_subscribers?${scope}&status=eq.active`, {
          method: 'PATCH',
          headers: writeHeaders,
          body: JSON.stringify({
            status: isComplaint ? 'complained' : 'bounced',
            bounced_at: stampedAt,
            bounce_reason: reason,
          }),
        }),
      ]);

      // These run with Prefer: return=minimal, so a failed PATCH still resolves.
      // Without this check a dropped column or a constraint change would leave
      // the address sending forever while the log below claimed it was handled.
      const failures = [];
      if (!dripRes.ok) failures.push(`drip_subscribers ${dripRes.status}: ${await dripRes.text()}`);
      if (!newsRes.ok) failures.push(`newsletter_subscribers ${newsRes.status}: ${await newsRes.text()}`);
      if (failures.length) {
        console.error(`SUPPRESSION FAILED for ${payload.email} (${evSite}) - `
          + `address is still active and will keep bouncing: ${failures.join(' | ')}`);
      } else {
        console.log(`Suppressed ${payload.email} (${evSite}): ${reason}`);
      }
    } else if (simpleType === 'bounced' && !data.bounce) {
      // Fails safe (no suppression), but stay loud: a payload-shape change here
      // would silently switch the Permanent trigger off and nobody would notice.
      console.warn(`Bounce payload had no bounce object for ${payload.email} - check Resend payload shape`);
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Resend webhook error:', err);
    return new Response(JSON.stringify({ error: 'webhook processing failed' }), {
      status: 200, // Return 200 so Resend doesn't retry
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ============================================================================
// TEST SURFACE
// ----------------------------------------------------------------------------
// Named exports for tests/report-safety.test.mjs, the adversarial regression
// fixture that renders the nine safety personas end to end. Wrangler only cares
// about the default export, so these are inert in the deployed worker. Do not
// remove them: the fixture is the thing that stops the 2026-09-07 defects from
// coming back.
// ============================================================================
export {
  correctEmailTypo as __test_correctEmailTypo,
  isPlausibleEmail as __test_isPlausibleEmail,
  handleSubscribe as __test_handleSubscribe,
  resolveSignupEmail as __test_resolveSignupEmail,
  buildReportData as __test_buildReportData,
  generateAllReports as __test_generateAllReports,
  withConcernWarningFirst as __test_withConcernWarningFirst,
  generatePescoMedReport as __test_generatePescoMedReport,
  pdNumbersHidden as __test_pdNumbersHidden,
  calculateMacros as __test_calculateMacros,
  wrapInPrintHTML as __test_wrapInPrintHTML,
  markdownToHTML as __test_markdownToHTML,
  // Exposed so tests/report-integrity.test.mjs can assert the derivation directly,
  // not just its rendered output: the grocery list must be a pure function of the
  // meal plan. See that file's GROUP D.
  generateAIReports as __test_generateAIReports,
  assertReportCopyIsClean as __test_assertReportCopyIsClean,
  REPORT_GENERATION_FAILED_MESSAGE as __test_REPORT_GENERATION_FAILED_MESSAGE,
  generateFullMealPlan as __test_generateFullMealPlan,
  sendResumeEmailIfOwed as __test_sendResumeEmailIfOwed,
  ensureAssessmentPaid as __test_ensureAssessmentPaid,
  buildResumeLink as __test_buildResumeLink,
  buildResumeEmailBody as __test_buildResumeEmailBody,
  RESUME_EMAIL_SUBJECT as __test_RESUME_EMAIL_SUBJECT,
  REPORT_BRANDS as __test_REPORT_BRANDS,
  sendAbandonRecoveryIfOwed as __test_sendAbandonRecoveryIfOwed,
  buildRecoveryLink as __test_buildRecoveryLink,
  recordRecoveryConversionIfTagged as __test_recordRecoveryConversionIfTagged,
  normalizeAcquisitionSource as __test_normalizeAcquisitionSource,
  RECOVERY_SOURCE as __test_RECOVERY_SOURCE,
  buildAbandonEmailBody as __test_buildAbandonEmailBody,
  isEmailSuppressed as __test_isEmailSuppressed,
  ABANDON_EMAIL_SUBJECT as __test_ABANDON_EMAIL_SUBJECT,
  ABANDON_RECOVERY_EPOCH_MS as __test_ABANDON_RECOVERY_EPOCH_MS,
  RENAL_MEAL_CALENDAR_NOTICE as __test_RENAL_MEAL_CALENDAR_NOTICE,
  RENAL_GROCERY_LIST_NOTICE as __test_RENAL_GROCERY_LIST_NOTICE,
  generateGroceryListByWeek as __test_generateGroceryListByWeek,
  resolveGoal as __test_resolveGoal,
  detectGoalConflict as __test_detectGoalConflict,
  ReportValidationError as __test_ReportValidationError,
  displayUnitFor as __test_displayUnitFor,
  renderIngredient as __test_renderIngredient,
  COUNT_ROUNDING_MAX_GRAMS_ERROR as __test_COUNT_ROUNDING_MAX_GRAMS_ERROR,
  convertQuantity as __test_convertQuantity,
  GRAMS_PER_EGG as __test_GRAMS_PER_EGG,
  // Base-food identity. Exported so tests/report-integrity.test.mjs GROUP L can
  // assert the derivation itself, not only that today's rendered output happens
  // to look right.
  baseFoodKey as __test_baseFoodKey,
  distinctByBaseFood as __test_distinctByBaseFood,
  foodDatabase as __test_foodDatabase,
  buildSubstitutionGuide as __test_buildSubstitutionGuide,
  // Check-in identity. Exposed so tests/drip-checkin-identity.test.mjs can drive
  // the real resolution and the real submit handler against the real database,
  // rather than asserting on a reimplementation of them.
  resolveCheckinToken as __test_resolveCheckinToken,
  handleDripSurveySubmit as __test_handleDripSurveySubmit,
  // Exit-survey attribution (2026-09-27). See tests/exit-survey-identity.test.mjs.
  handleUnsubscribe as __test_handleUnsubscribe,
  mintExitTicket as __test_mintExitTicket,
  verifyExitTicket as __test_verifyExitTicket,
  // Signed unsubscribe links (2026-09-27). See tests/unsubscribe-signed-link.test.mjs.
  unsubscribeSignature as __test_unsubscribeSignature,
  buildUnsubscribeUrl as __test_buildUnsubscribeUrl,
  // Item 3A goal-magnitude payback. Exported so the suite can drive the real
  // derivation against real calculator rows instead of a reimplementation of it.
  computeGoalHorizon as __test_computeGoalHorizon,
  calculatorContextForSubscriber as __test_calculatorContextForSubscriber,
  GOAL_MAGNITUDE_BANDS as __test_GOAL_MAGNITUDE_BANDS,
  bandForOptionOrder as __test_bandForOptionOrder,
  HORIZON_BASIS_VERSION as __test_HORIZON_BASIS_VERSION,
  // Item 3B longitudinal trend. Exported for the SENDER and for tests; deliberately
  // not reachable from any HTTP endpoint, so a forwarded token cannot read history.
  computeCheckinTrend as __test_computeCheckinTrend,
  CHECKIN_TREND_SERIES as __test_CHECKIN_TREND_SERIES,
  TREND_BASIS_VERSION as __test_TREND_BASIS_VERSION,
  optionSignature as __test_optionSignature
};
