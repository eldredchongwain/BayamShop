// Boutikwat plan payments: Pro / Premium by card, MTN MoMo or Orange Money.
// Providers: Stripe (card, monthly auto-renew), Notch Pay (MTN / Orange prompt on the phone),
// Flutterwave (hosted checkout: card and MTN / Orange, 1-12 months at once).
//
// Routes (all under https://<project>.supabase.co/functions/v1/payments):
//   POST /checkout          signed-in seller: { action: 'start'|'check'|'cancel', plan, months, method, phone, payment_id }
//   POST /stripe-webhook    Stripe events (signature checked with STRIPE_WEBHOOK_SECRET)
//   POST /notchpay-webhook  Notch Pay events (signature checked with NOTCHPAY_HASH)
//   POST /flutterwave-webhook Flutterwave events (verif-hash header checked with FLW_SECRET_HASH)
//   POST /order             buyer, no sign-in: { action: 'config'|'pay'|'check', code, phone, method, pay_phone, payment_id }
//                           Pay with Boutikwat: the order's money is held until delivery (off until the admin turns it on)
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, NOTCHPAY_PUBLIC_KEY, NOTCHPAY_HASH,
//   FLW_SECRET_KEY, FLW_SECRET_HASH, SITE_URL (optional)
//   MOBILE_PROVIDER = 'notchpay' | 'flutterwave' (optional: which one handles MTN / Orange when both are set)
// Which provider is used: card -> Stripe if set, else Flutterwave. MTN / Orange -> Notch Pay if set, else Flutterwave.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Prices come from the database (plan_price), never from the browser.

// deno-lint-ignore no-explicit-any
const g: any = globalThis;
export const env = (k: string): string => String((g.Deno ? g.Deno.env.get(k) : g.process?.env?.[k]) ?? '').trim(); // ignore stray spaces / line breaks in pasted keys
// Send sellers back to the Boutikwat address they paid from (only these are allowed).
const SITES = ['https://boutikwat.ayongnestudio.com', 'https://bayam.ayongnestudio.com', 'https://bayamshop.pages.dev'];
let reqOrigin = '';
const SITE = () => (SITES.includes(reqOrigin) ? reqOrigin : '') || env('SITE_URL') || SITES[0];
const PRICES: Record<string, number> = { pro: 2500, premium: 5000 };
const MONTHS = [1, 3, 6, 12];
// Boost prices for showing in the app; the database (ad_price) is what is charged.
const BOOST_PRICES = { product: { 7: 1000, 30: 3500 }, shop: { 7: 2500, 30: 8000 } };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ---------- database (service role) ----------
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: env('SUPABASE_SERVICE_ROLE_KEY'),
      Authorization: `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers || {}),
    },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`db ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => db(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });

// ---------- signatures ----------
const enc = new TextEncoder();
async function hmacHex(secret: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameHex(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
// Stripe-Signature: t=...,v1=...,v1=...  signed payload = `${t}.${body}`
export async function verifyStripe(body: string, header: string | null, secret: string, toleranceSec = 300, nowSec = Date.now() / 1000) {
  if (!header || !secret) return false;
  const parts = header.split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const v1s = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !v1s.length || Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  return v1s.some((v) => sameHex(v, expected));
}
export async function verifyNotch(body: string, header: string | null, secret: string) {
  if (!header || !secret) return false;
  return sameHex(header.trim().toLowerCase(), await hmacHex(secret, body));
}

// ---------- providers ----------
async function stripe(path: string, params: Record<string, string> = {}, method = 'POST') {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${env('STRIPE_SECRET_KEY')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : new URLSearchParams(params).toString(),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`stripe: ${data?.error?.message || r.status}`);
  return data;
}
async function notch(path: string, body?: unknown, method = 'POST') {
  const r = await fetch(`https://api.notchpay.co/${path}`, {
    method,
    headers: { Authorization: env('NOTCHPAY_PUBLIC_KEY'), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`notchpay: ${data?.message || r.status}`);
  return data;
}
async function flw(path: string, body?: unknown, method = 'POST') {
  const r = await fetch(`https://api.flutterwave.com/v3/${path}`, {
    method,
    headers: { Authorization: `Bearer ${env('FLW_SECRET_KEY')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data?.status === 'error') throw new Error(`flutterwave: ${data?.message || r.status}`);
  return data;
}
export function providers() {
  const has = (k: string) => !!env(k);
  const mobilePref = env('MOBILE_PROVIDER');
  const mobile = mobilePref === 'flutterwave' && has('FLW_SECRET_KEY') ? 'flutterwave'
    : has('NOTCHPAY_PUBLIC_KEY') ? 'notchpay' : has('FLW_SECRET_KEY') ? 'flutterwave' : null;
  const card = has('STRIPE_SECRET_KEY') ? 'stripe' : has('FLW_SECRET_KEY') ? 'flutterwave' : null;
  // Never mix real and test money: when card payments are live (a live Stripe key) but the mobile money
  // provider still has a test key, hide mobile money ("coming soon") until its live key is added.
  const isTest = (k: string) => /test/i.test(env(k) || '');
  const cardLive = card === 'stripe' ? !isTest('STRIPE_SECRET_KEY') : card === 'flutterwave' ? !isTest('FLW_SECRET_KEY') : false;
  const mobileTest = mobile === 'flutterwave' ? isTest('FLW_SECRET_KEY') : mobile === 'notchpay' ? isTest('NOTCHPAY_PUBLIC_KEY') : false;
  return { card, mobile: cardLive && mobileTest ? null : mobile, ...(cardLive && mobileTest ? { mobile_soon: true } : {}) };
}
// Test or live, per way to pay (shown on the admin page).
export function modes() {
  const P = providers(), test = (k: string) => (/test/i.test(env(k) || '') ? 'test' : 'live');
  const key = (p: string | null) => (p === 'stripe' ? 'STRIPE_SECRET_KEY' : p === 'flutterwave' ? 'FLW_SECRET_KEY' : p === 'notchpay' ? 'NOTCHPAY_PUBLIC_KEY' : '');
  return { card: P.card ? test(key(P.card)) : null, mobile: P.mobile ? test(key(P.mobile)) : null };
}
// Ways to pay the admin has switched off (admin page > Payments). If the table can't be read, nothing is off.
async function switchedOff(): Promise<string[]> {
  try { return ((await db('payment_methods?enabled=eq.false&select=method')) || []).map((r: { method: string }) => r.method); }
  catch (_e) { return []; }
}
// Ask Flutterwave whether a payment really went through, with the right amount and currency.
// kind 'order' = a buyer's protected payment (order_payments table), else Boutikwat's own (payments table).
const T = (kind?: string) => (kind === 'order' ? { table: 'order_payments', apply: 'apply_order_payment', fail: 'fail_order_payment' } : { table: 'payments', apply: 'apply_payment', fail: 'fail_payment' });
async function settleFlw(pay: { id: string; amount: number }, kind?: string) {
  const K = T(kind);
  let data;
  try { data = await flw(`transactions/verify_by_reference?tx_ref=${encodeURIComponent(pay.id)}`, undefined, 'GET'); }
  catch (_e) { return 'pending'; }
  const tx = data?.data || {};
  const st = String(tx.status || '').toLowerCase();
  if (st === 'successful' && String(tx.currency).toUpperCase() === 'XAF' && Number(tx.amount) >= pay.amount && tx.tx_ref === pay.id) {
    await db(`${K.table}?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: String(tx.id) }) });
    await rpc(K.apply, { p_payment: pay.id });
    return 'paid';
  }
  if (st === 'failed' || st === 'cancelled') { await rpc(K.fail, { p_payment: pay.id, p_error: st }); return 'failed'; }
  return 'pending';
}

// Cameroonian mobile number -> +2376XXXXXXXX, or null
export function cmPhone(raw: string) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00237')) d = d.slice(5);
  else if (d.startsWith('237')) d = d.slice(3);
  return /^6\d{8}$/.test(d) ? '+237' + d : null;
}
// Notch Pay statuses: complete = paid; failed / canceled / expired = not paid
const NOTCH_DONE = ['complete'], NOTCH_FAIL = ['failed', 'canceled', 'cancelled', 'expired', 'rejected'];

async function settleNotch(paymentId: string, ref: string, kind?: string) {
  const K = T(kind);
  const data = await notch(`payments/${encodeURIComponent(ref)}`, undefined, 'GET');
  const st = String(data?.transaction?.status || '').toLowerCase();
  if (NOTCH_DONE.includes(st)) { await rpc(K.apply, { p_payment: paymentId }); return 'paid'; }
  if (NOTCH_FAIL.includes(st)) { await rpc(K.fail, { p_payment: paymentId, p_error: st }); return 'failed'; }
  return 'pending';
}

// ---------- checkout (signed-in seller) ----------
async function currentUser(req: Request) {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: env('SUPABASE_ANON_KEY'), Authorization: auth } });
  return r.ok ? await r.json() : null;
}

async function checkout(req: Request) {
  const user = await currentUser(req);
  if (!user?.id) return json({ error: 'not_signed_in' }, 401);
  const body = await req.clone().json().catch(() => ({}));
  if (body.action === 'config') return json({ ...providers(), off: await switchedOff(), modes: modes(), boost_prices: BOOST_PRICES }); // no shop needed (admins too)
  const [shop] = await db(`shops?owner_id=eq.${user.id}&select=id,name,handle,phone,plan,plan_until,stripe_customer_id,stripe_subscription_id,auto_renew`);
  if (!shop) return json({ error: 'no_shop' }, 400);
  const b = await req.json().catch(() => ({}));
  const action = b.action || 'start';

  if (action === 'check') {
    const [p] = await db(`payments?id=eq.${encodeURIComponent(b.payment_id || '')}&shop_id=eq.${shop.id}&select=*`);
    if (!p) return json({ error: 'payment_not_found' }, 404);
    if (p.status === 'pending' && p.provider === 'flutterwave' && env('FLW_SECRET_KEY')) return json({ status: await settleFlw(p), plan: p.plan });
    if (p.status === 'pending' && p.provider === 'notchpay' && p.provider_ref && env('NOTCHPAY_PUBLIC_KEY')) {
      try { return json({ status: await settleNotch(p.id, p.provider_ref), plan: p.plan }); } catch (_e) { return json({ status: 'pending' }); }
    }
    return json({ status: p.status, plan: p.plan, plan_until: p.plan_until });
  }

  if (action === 'cancel') {
    if (!shop.stripe_subscription_id) return json({ error: 'no_subscription' }, 400);
    if (!env('STRIPE_SECRET_KEY')) return json({ error: 'not_configured' }, 501);
    await stripe(`subscriptions/${shop.stripe_subscription_id}`, { cancel_at_period_end: 'true' });
    await db(`shops?id=eq.${shop.id}`, { method: 'PATCH', body: JSON.stringify({ auto_renew: false }) });
    return json({ ok: true });
  }

  if (action === 'boost') return await startBoost(user, shop, b);

  // start
  const plan = String(b.plan), method = String(b.method), months = Number(b.months) || 1;
  if (!PRICES[plan]) return json({ error: 'bad_plan' }, 400);
  if (!['card', 'mtn', 'orange'].includes(method)) return json({ error: 'bad_method' }, 400);
  if (!MONTHS.includes(months)) return json({ error: 'bad_months' }, 400);
  const recent = await db(`payments?shop_id=eq.${shop.id}&status=eq.pending&created_at=gt.${new Date(Date.now() - 3600e3).toISOString()}&select=id`);
  if (recent.length >= 5) return json({ error: 'too_many_attempts' }, 429);

  if ((await switchedOff()).includes(method)) return json({ error: 'method_off' }, 400);
  const P = providers();
  const provider = method === 'card' ? P.card : P.mobile;
  if (!provider) return json({ error: 'not_configured' }, 501);

  if (provider === 'flutterwave') {
    let phone = null;
    if (method !== 'card') { phone = cmPhone(b.phone || shop.phone); if (!phone) return json({ error: 'bad_phone' }, 400); }
    const amount = PRICES[plan] * months;
    const [pay] = await db('payments', { method: 'POST', body: JSON.stringify({ shop_id: shop.id, plan, months, amount, method, provider: 'flutterwave', phone }) });
    try {
      const r = await flw('payments', {
        tx_ref: pay.id, amount, currency: 'XAF',
        payment_options: method === 'card' ? 'card' : 'mobilemoneyfranco',
        redirect_url: `${SITE()}/?sell&paid=${pay.id}`,
        customer: { email: user.email || `${shop.handle}@bayamshop.pages.dev`, name: shop.name, phonenumber: phone || undefined },
        customizations: { title: 'Boutikwat', description: `Boutikwat ${plan === 'premium' ? 'Premium' : 'Pro'} · ${months} mois · ${shop.name}`.slice(0, 120) },
        meta: { payment_id: pay.id, shop_id: shop.id, plan, months },
      });
      const link = r?.data?.link;
      if (!link) throw new Error('flutterwave: no link');
      return json({ payment_id: pay.id, url: link });
    } catch (e) {
      await rpc('fail_payment', { p_payment: pay.id, p_error: String((e as Error).message) });
      return json({ error: 'provider_error' }, 502);
    }
  }

  if (method === 'card') {
    if (shop.auto_renew && shop.stripe_subscription_id) return json({ error: 'already_subscribed' }, 400);
    const amount = PRICES[plan]; // card = monthly, renews by itself
    const [pay] = await db('payments', { method: 'POST', body: JSON.stringify({ shop_id: shop.id, plan, months: 1, amount, method, provider: 'stripe' }) });
    const name = plan === 'premium' ? 'Boutikwat Premium' : 'Boutikwat Pro';
    const params: Record<string, string> = {
      mode: 'subscription',
      client_reference_id: pay.id,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'xaf', // zero-decimal: 2500 means 2,500 FCFA
      'line_items[0][price_data][unit_amount]': String(amount),
      'line_items[0][price_data][recurring][interval]': 'month',
      'line_items[0][price_data][product_data][name]': name,
      'metadata[payment_id]': pay.id, 'metadata[shop_id]': shop.id, 'metadata[plan]': plan,
      'subscription_data[metadata][payment_id]': pay.id, 'subscription_data[metadata][shop_id]': shop.id, 'subscription_data[metadata][plan]': plan,
      success_url: `${SITE()}/?sell&paid=${pay.id}`,
      cancel_url: `${SITE()}/?sell&paycancel=1`,
    };
    if (shop.stripe_customer_id) params.customer = shop.stripe_customer_id;
    else if (user.email) params.customer_email = user.email;
    const s = await stripe('checkout/sessions', params);
    await db(`payments?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: s.id }) });
    return json({ payment_id: pay.id, url: s.url });
  }

  // MTN MoMo / Orange Money through Notch Pay: a prompt pops up on the phone
  const phone = cmPhone(b.phone || shop.phone);
  if (!phone) return json({ error: 'bad_phone' }, 400);
  const amount = PRICES[plan] * months;
  const [pay] = await db('payments', { method: 'POST', body: JSON.stringify({ shop_id: shop.id, plan, months, amount, method, provider: 'notchpay', phone }) });
  try {
    const init = await notch('payments', {
      amount, currency: 'XAF', reference: pay.id,
      description: `Boutikwat ${plan === 'premium' ? 'Premium' : 'Pro'} · ${months} mois · ${shop.name}`.slice(0, 120),
      customer: { name: shop.name, email: user.email || undefined, phone },
      callback: `${SITE()}/?sell&paid=${pay.id}`,
    });
    const ref = init?.transaction?.reference;
    if (!ref) throw new Error('notchpay: no reference');
    await db(`payments?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: ref }) });
    await notch(`payments/${encodeURIComponent(ref)}`, { channel: method === 'mtn' ? 'cm.mtn' : 'cm.orange', data: { phone } });
    return json({ payment_id: pay.id, status: 'pending' });
  } catch (e) {
    await rpc('fail_payment', { p_payment: pay.id, p_error: String((e as Error).message) });
    return json({ error: 'provider_error' }, 502);
  }
}

// ---------- boosts: a seller pays once to show a product or the shop as Sponsorisé for 7 or 30 days ----------
async function startBoost(user: any, shop: any, b: any) {
  const kind = String(b.kind), days = Number(b.days), method = String(b.method);
  if (!['product', 'shop'].includes(kind) || ![7, 30].includes(days)) return json({ error: 'bad_boost' }, 400);
  if (!['card', 'mtn', 'orange'].includes(method)) return json({ error: 'bad_method' }, 400);
  if ((await switchedOff()).includes(method)) return json({ error: 'method_off' }, 400);
  const P = providers(), provider = method === 'card' ? P.card : P.mobile;
  if (!provider) return json({ error: 'not_configured' }, 501);
  let phone: string | null = null;
  if (method !== 'card') { phone = cmPhone(b.phone || shop.phone); if (!phone) return json({ error: 'bad_phone' }, 400); }
  const recent = await db(`payments?shop_id=eq.${shop.id}&status=eq.pending&created_at=gt.${new Date(Date.now() - 3600e3).toISOString()}&select=id`);
  if (recent.length >= 5) return json({ error: 'too_many_attempts' }, 429);
  let started;
  try { [started] = await rpc('start_boost', { p_shop: shop.id, p_kind: kind, p_product: kind === 'product' ? (b.product_id || null) : null, p_days: days }); }
  catch (e) { const m = String((e as Error).message); return json({ error: /product_not_found/.test(m) ? 'product_not_found' : /shop_not_public/.test(m) ? 'shop_not_public' : 'bad_boost' }, 400); }
  const amount = started.price, adId = started.ad_id;
  const [pay] = await db('payments', { method: 'POST', body: JSON.stringify({ shop_id: shop.id, purpose: 'promo', ad_id: adId, amount, method, provider, phone }) });
  const label = `Boutikwat · ${kind === 'shop' ? 'Boutique à la une' : 'Produit sponsorisé'} · ${days} jours`;
  const back = `${SITE()}/?sell&paid=${pay.id}&boost=1`;
  try {
    if (provider === 'stripe') {
      const params: Record<string, string> = {
        mode: 'payment', client_reference_id: pay.id,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'xaf',
        'line_items[0][price_data][unit_amount]': String(amount),
        'line_items[0][price_data][product_data][name]': label,
        'metadata[payment_id]': pay.id, 'metadata[purpose]': 'promo', 'metadata[shop_id]': shop.id,
        'payment_intent_data[metadata][payment_id]': pay.id, 'payment_intent_data[metadata][purpose]': 'promo',
        success_url: back, cancel_url: `${SITE()}/?sell&paycancel=1`,
      };
      if (shop.stripe_customer_id) params.customer = shop.stripe_customer_id;
      else if (user.email) params.customer_email = user.email;
      const s = await stripe('checkout/sessions', params);
      await db(`payments?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: s.id }) });
      return json({ payment_id: pay.id, url: s.url });
    }
    if (provider === 'flutterwave') {
      const r = await flw('payments', {
        tx_ref: pay.id, amount, currency: 'XAF', payment_options: method === 'card' ? 'card' : 'mobilemoneyfranco', redirect_url: back,
        customer: { email: user.email || `${shop.handle}@bayamshop.pages.dev`, name: shop.name, phonenumber: phone || undefined },
        customizations: { title: 'Boutikwat', description: `${label} · ${shop.name}`.slice(0, 120) },
        meta: { payment_id: pay.id, shop_id: shop.id, purpose: 'promo' },
      });
      if (!r?.data?.link) throw new Error('flutterwave: no link');
      return json({ payment_id: pay.id, url: r.data.link });
    }
    const init = await notch('payments', { amount, currency: 'XAF', reference: pay.id, description: `${label} · ${shop.name}`.slice(0, 120),
      customer: { name: shop.name, email: user.email || undefined, phone }, callback: back });
    const ref = init?.transaction?.reference;
    if (!ref) throw new Error('notchpay: no reference');
    await db(`payments?id=eq.${pay.id}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: ref }) });
    await notch(`payments/${encodeURIComponent(ref)}`, { channel: method === 'mtn' ? 'cm.mtn' : 'cm.orange', data: { phone } });
    return json({ payment_id: pay.id, status: 'pending' });
  } catch (e) {
    await rpc('fail_payment', { p_payment: pay.id, p_error: String((e as Error).message) });
    return json({ error: 'provider_error' }, 502);
  }
}

// ---------- Pay with Boutikwat: a buyer pays an order to Boutikwat, held until delivery (off until the admin turns it on) ----------
// No sign-in: the buyer is known by the order's tracking code and phone number, as on the tracking page.
async function protectionCfg() {
  try { const [c] = await db('order_protection?id=eq.true&select=enabled,fee_percent,release_days'); return c || { enabled: false }; }
  catch (_e) { return { enabled: false }; }
}
async function orderRoute(req: Request) {
  const b = await req.json().catch(() => ({}));
  const cfg = await protectionCfg();
  const P = providers(), off = await switchedOff();
  const ways = { card: !!P.card && !off.includes('card'), mtn: !!P.mobile && !off.includes('mtn'), orange: !!P.mobile && !off.includes('orange') };
  if (b.action === 'config') {
    return json({ enabled: !!cfg.enabled && (ways.card || ways.mtn || ways.orange), fee_percent: cfg.fee_percent ?? 0, release_days: cfg.release_days ?? 3, ways });
  }
  const code = String(b.code || '').trim().toUpperCase(), phone = String(b.phone || '').replace(/\D/g, '');
  if (!/^[A-Z0-9]{4,12}$/.test(code) || phone.length < 8) return json({ error: 'order_not_found' }, 400);

  if (b.action === 'check') {
    const pid = uuidOrNil(b.payment_id);
    const [p] = await db(`order_payments?id=eq.${pid}&select=id,amount,status,provider,provider_ref,order_id,orders!inner(tracking_code,buyer_phone)&orders.tracking_code=eq.${code}&orders.buyer_phone=eq.${phone}`);
    if (!p) return json({ error: 'payment_not_found' }, 404);
    if (p.status === 'pending' && p.provider === 'flutterwave' && env('FLW_SECRET_KEY')) return json({ status: await settleFlw(p, 'order') });
    if (p.status === 'pending' && p.provider === 'notchpay' && p.provider_ref && env('NOTCHPAY_PUBLIC_KEY')) {
      try { return json({ status: await settleNotch(p.id, p.provider_ref, 'order') }); } catch (_e) { return json({ status: 'pending' }); }
    }
    return json({ status: p.status });
  }

  if (b.action !== 'pay') return json({ error: 'bad_action' }, 400);
  if (!cfg.enabled) return json({ error: 'protection_off' }, 400);
  const method = String(b.method);
  if (!['card', 'mtn', 'orange'].includes(method)) return json({ error: 'bad_method' }, 400);
  if (!(ways as Record<string, boolean>)[method]) return json({ error: 'method_off' }, 400);
  const provider = method === 'card' ? P.card : P.mobile;
  let payPhone: string | null = null;
  if (method !== 'card') { payPhone = cmPhone(b.pay_phone || phone); if (!payPhone) return json({ error: 'bad_phone' }, 400); }
  let started;
  try { [started] = await rpc('start_order_payment', { p_code: code, p_phone: phone, p_method: method, p_provider: provider, p_pay_phone: payPhone }); }
  catch (e) { const m = String((e as Error).message).match(/(order_not_found|order_not_payable|too_many_attempts|protection_off|bad_method)/); return json({ error: m ? m[1] : 'bad_order' }, 400); }
  const pid = started.payment_id, amount = started.amount;
  const label = `Boutikwat · ${started.product_name} · ${started.shop_name}`.slice(0, 120);
  const back = `${SITE()}/?t=${encodeURIComponent(code)}&opaid=${pid}`;
  try {
    if (provider === 'stripe') {
      const s = await stripe('checkout/sessions', {
        mode: 'payment', client_reference_id: pid,
        'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'xaf',
        'line_items[0][price_data][unit_amount]': String(amount), 'line_items[0][price_data][product_data][name]': label,
        'metadata[order_payment_id]': pid, 'metadata[purpose]': 'order', 'metadata[tracking_code]': code,
        'payment_intent_data[metadata][order_payment_id]': pid, 'payment_intent_data[metadata][purpose]': 'order',
        success_url: back, cancel_url: `${SITE()}/?t=${encodeURIComponent(code)}`,
      });
      await db(`order_payments?id=eq.${pid}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: s.id }) });
      return json({ payment_id: pid, url: s.url, amount });
    }
    if (provider === 'flutterwave') {
      const r = await flw('payments', {
        tx_ref: pid, amount, currency: 'XAF', payment_options: method === 'card' ? 'card' : 'mobilemoneyfranco', redirect_url: back,
        customer: { email: `${code.toLowerCase()}@boutikwat.ayongnestudio.com`, name: String(b.name || 'Client Boutikwat').slice(0, 60), phonenumber: payPhone || undefined },
        customizations: { title: 'Boutikwat', description: label },
        meta: { order_payment_id: pid, purpose: 'order' },
      });
      if (!r?.data?.link) throw new Error('flutterwave: no link');
      return json({ payment_id: pid, url: r.data.link, amount });
    }
    const init = await notch('payments', { amount, currency: 'XAF', reference: pid, description: label,
      customer: { name: String(b.name || 'Client Boutikwat').slice(0, 60), phone: payPhone }, callback: back });
    const ref = init?.transaction?.reference;
    if (!ref) throw new Error('notchpay: no reference');
    await db(`order_payments?id=eq.${pid}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: ref }) });
    await notch(`payments/${encodeURIComponent(ref)}`, { channel: method === 'mtn' ? 'cm.mtn' : 'cm.orange', data: { phone: payPhone } });
    return json({ payment_id: pid, status: 'pending', amount });
  } catch (e) {
    await rpc('fail_order_payment', { p_payment: pid, p_error: String((e as Error).message) });
    return json({ error: 'provider_error' }, 502);
  }
}

// ---------- webhooks ----------
const periodEnd = (sub: any) => sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end ?? null;
// A subscription that stopped more than an hour before its paid period would have ended.
export const endedEarly = (sub: any) => { const end = periodEnd(sub), at = sub?.ended_at ?? sub?.canceled_at; return !!(end && at && at < end - 3600); };
const iso = (sec: number | null) => (sec ? new Date(sec * 1000).toISOString() : null);

async function stripeWebhook(req: Request) {
  const body = await req.text();
  if (!(await verifyStripe(body, req.headers.get('stripe-signature'), env('STRIPE_WEBHOOK_SECRET')))) return json({ error: 'bad_signature' }, 400);
  const ev = JSON.parse(body), o = ev.data?.object || {};
  if (ev.type === 'checkout.session.completed' && o.mode === 'payment' && o.metadata?.purpose === 'order') {
    const pid = o.metadata?.order_payment_id || o.client_reference_id;
    if (pid && o.payment_status === 'paid') {
      // Keep the payment intent so a refund in Stripe finds this order.
      if (o.payment_intent) await db(`order_payments?id=eq.${pid}`, { method: 'PATCH', body: JSON.stringify({ provider_ref: o.payment_intent }) });
      await rpc('apply_order_payment', { p_payment: pid });
    }
  } else if (ev.type === 'checkout.session.completed' && o.mode === 'payment' && o.metadata?.purpose === 'promo') {
    const pid = o.metadata?.payment_id || o.client_reference_id;
    if (pid && o.payment_status === 'paid') {
      // Keep the payment's id at Stripe so a later refund finds this boost.
      if (o.payment_intent) await db(`payments?id=eq.${pid}&purpose=eq.promo`, { method: 'PATCH', body: JSON.stringify({ provider_ref: o.payment_intent }) });
      await rpc('apply_payment', { p_payment: pid });
    }
  } else if (ev.type === 'checkout.session.completed' && o.mode === 'subscription') {
    const pid = o.metadata?.payment_id || o.client_reference_id;
    if (pid && o.payment_status === 'paid') {
      const sub = o.subscription ? await stripe(`subscriptions/${o.subscription}`, {}, 'GET') : null;
      await rpc('apply_payment', { p_payment: pid, p_until: iso(periodEnd(sub)) });
      if (o.metadata?.shop_id) {
        await db(`shops?id=eq.${o.metadata.shop_id}`, { method: 'PATCH', body: JSON.stringify({ stripe_customer_id: o.customer, stripe_subscription_id: o.subscription, auto_renew: true }) });
      }
    }
  } else if (ev.type === 'invoice.paid' && o.billing_reason === 'subscription_cycle') {
    const subId = o.subscription ?? o.parent?.subscription_details?.subscription;
    const end = o.lines?.data?.[0]?.period?.end ?? null;
    if (subId) await rpc('record_card_renewal', { p_subscription: subId, p_invoice: o.id, p_amount: o.amount_paid, p_until: iso(end) });
  } else if (ev.type === 'customer.subscription.deleted' && endedEarly(o)) {
    // Cancelled at once (not at the end of the paid period): the plan ends now.
    await rpc('end_card_plan', { p_customer: null, p_subscription: o.id, p_refund: false });
  } else if (ev.type === 'customer.subscription.deleted' || (ev.type === 'customer.subscription.updated' && o.cancel_at_period_end)) {
    await db(`shops?stripe_subscription_id=eq.${o.id}`, { method: 'PATCH', body: JSON.stringify({ auto_renew: false }) });
  } else if (ev.type === 'charge.refunded' || ev.type === 'charge.dispute.created') {
    // Shown on the admin page's Alerts tab.
    const dispute = ev.type === 'charge.dispute.created';
    const charge = dispute ? await stripe(`charges/${o.charge}`, {}, 'GET').catch(() => null) : o;
    const customer = charge?.customer;
    const [shop] = customer ? await db(`shops?stripe_customer_id=eq.${encodeURIComponent(customer)}&select=id`) : [];
    await db('payment_alerts?on_conflict=kind,provider_ref', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ kind: dispute ? 'dispute' : 'refund', provider: 'stripe', provider_ref: o.id, shop_id: shop?.id ?? null,
        amount: dispute ? o.amount : o.amount_refunded, currency: o.currency, reason: dispute ? o.reason : (o.refunds?.data?.[0]?.reason ?? null) }),
    });
    // A refunded buyer's order: the order is cancelled and marked refunded (nothing else is touched).
    const orderRefunded = !dispute && o.refunded === true && o.payment_intent ? await rpc('refund_order_payment', { p_ref: o.payment_intent }) : null;
    if (orderRefunded) return json({ received: true });
    // A refunded boost ends the boost only (the seller's plan is not touched).
    const boostEnded = !dispute && o.refunded === true && o.payment_intent ? await rpc('end_boost_payment', { p_ref: o.payment_intent }) : null;
    // A full refund of a plan payment: stop the subscription and put the shop back on Free.
    if (!dispute && !boostEnded && o.refunded === true && customer && shop) {
      const [s] = await db(`shops?id=eq.${shop.id}&select=stripe_subscription_id`);
      if (s?.stripe_subscription_id) await stripe(`subscriptions/${s.stripe_subscription_id}`, {}, 'DELETE').catch(() => null);
      await rpc('end_card_plan', { p_customer: customer, p_subscription: s?.stripe_subscription_id ?? null, p_refund: true });
    }
  }
  return json({ received: true });
}

async function notchWebhook(req: Request) {
  const body = await req.text();
  if (!(await verifyNotch(body, req.headers.get('x-notch-signature'), env('NOTCHPAY_HASH')))) return json({ error: 'bad_signature' }, 400);
  const ev = JSON.parse(body), d = ev.data || {};
  const ourId = d.merchant_reference || d.trxref || d.reference;
  // Find our payment by our id or Notch Pay's reference, then ask Notch Pay for the real status.
  const rows = await db(`payments?or=(id.eq.${uuidOrNil(ourId)},provider_ref.eq.${encodeURIComponent('"' + String(d.reference || '-').replace(/["\\]/g, '') + '"')})&provider=eq.notchpay&select=id,provider_ref,status`);
  const p = rows[0];
  if (p && p.status === 'pending') await settleNotch(p.id, p.provider_ref || d.reference);
  if (!p) { // a buyer's protected order payment
    const [q] = await db(`order_payments?or=(id.eq.${uuidOrNil(ourId)},provider_ref.eq.${encodeURIComponent('"' + String(d.reference || '-').replace(/["\\]/g, '') + '"')})&provider=eq.notchpay&select=id,provider_ref,status`);
    if (q && q.status === 'pending') await settleNotch(q.id, q.provider_ref || d.reference, 'order');
  }
  return json({ received: true });
}
async function flwWebhook(req: Request) {
  const body = await req.text();
  // Flutterwave sends the secret hash you set in its dashboard in the verif-hash header.
  if (!env('FLW_SECRET_HASH') || !sameHex(String(req.headers.get('verif-hash') || ''), env('FLW_SECRET_HASH'))) return json({ error: 'bad_signature' }, 400);
  const ev = JSON.parse(body), d = ev.data || {};
  const ref = d.tx_ref || ev.txRef;
  if (ref && /^[0-9a-f-]{36}$/i.test(ref)) {
    const [p] = await db(`payments?id=eq.${ref}&provider=eq.flutterwave&select=id,amount,status`);
    if (p && p.status === 'pending') await settleFlw(p); // re-checked with Flutterwave, payload alone is not trusted
    if (!p) {
      const [q] = await db(`order_payments?id=eq.${ref}&provider=eq.flutterwave&select=id,amount,status`);
      if (q && q.status === 'pending') await settleFlw(q, 'order');
    }
  }
  return json({ received: true });
}
const uuidOrNil = (s: string) => (/^[0-9a-f-]{36}$/i.test(String(s)) ? s : '00000000-0000-0000-0000-000000000000');

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  reqOrigin = req.headers.get('origin') || '';
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  try {
    if (path.endsWith('/stripe-webhook')) return await stripeWebhook(req);
    if (path.endsWith('/notchpay-webhook')) return await notchWebhook(req);
    if (path.endsWith('/flutterwave-webhook')) return await flwWebhook(req);
    if (path.endsWith('/checkout')) return await checkout(req);
    if (path.endsWith('/order')) return await orderRoute(req);
    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
}

if (g.Deno) g.Deno.serve(handler);
