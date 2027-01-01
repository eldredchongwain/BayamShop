import { handler, endedEarly } from './payments.ts';
import { createHmac } from 'node:crypto';
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' });
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const calls = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url); const m = init.method || 'GET'; calls.push([m, url, init.body]);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/rest/v1/shops?stripe_customer_id=eq.cus_9')) return J([{ id: 's9' }]);
  if (url.includes('/rest/v1/shops?id=eq.s9&select=stripe_subscription_id')) return J([{ stripe_subscription_id: 'sub_9' }]);
  if (url.includes('/rest/v1/payment_alerts')) return new Response('', { status: 201 });
  if (url.includes('/rest/v1/rpc/end_card_plan')) return J('s9');
  if (url.includes('/rest/v1/shops?stripe_subscription_id=eq.')) return new Response(null, { status: 204 });
  if (url === 'https://api.stripe.com/v1/subscriptions/sub_9' && m === 'DELETE') return J({ id: 'sub_9', status: 'canceled' });
  if (url.includes('/rest/v1/rpc/refund_order_payment')) return J(null);
  return J({ err: 'unmocked ' + url }, 500);
};
const send = async (ev) => { const b = JSON.stringify(ev), t = Math.floor(Date.now() / 1000);
  return handler(new Request('https://x/functions/v1/payments/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${createHmac('sha256', 'whsec_x').update(`${t}.${b}`).digest('hex')}` }, body: b })); };
const endCall = () => calls.filter(c => c[1].includes('rpc/end_card_plan')).map(c => JSON.parse(c[2]));
// 1 full refund
let r = await send({ type: 'charge.refunded', data: { object: { id: 'ch_9', customer: 'cus_9', refunded: true, amount_refunded: 2500, currency: 'xaf', refunds: { data: [{ reason: 'requested_by_customer' }] } } } });
ok(r.status === 200 && calls.some(c => c[0] === 'DELETE' && c[1].endsWith('/subscriptions/sub_9')), 'full refund cancels the subscription at Stripe');
let e = endCall(); ok(e.length === 1 && e[0].p_customer === 'cus_9' && e[0].p_subscription === 'sub_9' && e[0].p_refund === true, 'full refund ends the plan and marks the payment refunded');
ok(calls.some(c => c[1].includes('/payment_alerts')), 'refund still shows in Alerts');
// 2 partial refund
calls.length = 0;
r = await send({ type: 'charge.refunded', data: { object: { id: 'ch_8', customer: 'cus_9', refunded: false, amount_refunded: 1000, currency: 'xaf', refunds: { data: [{}] } } } });
ok(r.status === 200 && endCall().length === 0 && !calls.some(c => c[0] === 'DELETE') && calls.some(c => c[1].includes('/payment_alerts')), 'partial refund: alert only, plan kept');
// 3 cancelled at once
calls.length = 0; const now = Math.floor(Date.now() / 1000);
r = await send({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_7', customer: 'cus_7', ended_at: now, canceled_at: now, items: { data: [{ current_period_end: now + 20 * 86400 }] } } } });
e = endCall(); ok(r.status === 200 && e.length === 1 && e[0].p_subscription === 'sub_7' && e[0].p_customer === null && e[0].p_refund === false, 'immediate cancel ends the plan now');
// 4 cancelled at period end
calls.length = 0;
r = await send({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_6', ended_at: now, canceled_at: now - 86400 * 10, items: { data: [{ current_period_end: now }] } } } });
ok(r.status === 200 && endCall().length === 0 && calls.some(c => c[0] === 'PATCH' && c[1].includes('stripe_subscription_id=eq.sub_6')), 'cancel at period end: plan runs out on its own, renewal off');
ok(endedEarly({ ended_at: 100, current_period_end: 100 + 7200 }) && !endedEarly({ ended_at: 100, current_period_end: 200 }) && !endedEarly({}), 'endedEarly edges');
