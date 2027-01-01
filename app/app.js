{
/* Boutikwat web app: seller dashboard (?), public shop (?s=handle), order tracking (?t=CODE). */
const cfg = window.BAYAM_CONFIG;
const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
const $ = id => document.getElementById(id);
const root = $('root');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = n => Math.round(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const fmt = n => num(n) + ' FCFA';
const COLORS = ['#e8452c','#2a7de1','#1f9d55','#b0368a','#e08a00','#3d3d9e'];
const CITIES = ['Douala','Yaoundé','Buea','Bamenda','Bafoussam','Limbe','Garoua','Kribi','Other'];
const STATUS = ['deposit_pending','deposit_paid','packed','rider_booked','delivered'];
const depOf = (price, pct) => Math.min(price, Math.ceil(price * (pct || 20) / 100 / 50) * 50);
const DEP_OPTS = [10, 20, 30, 50, 100];
const depSelect = (id, cur) => `<div class="row" style="gap:8px;flex-wrap:nowrap"><input id="${id}" type="number" inputmode="numeric" min="10" max="100" step="1" required value="${cur || 20}" style="max-width:120px"><span>%</span></div>
  <div class="chips" style="margin-top:6px">${DEP_OPTS.map(n => `<button type="button" class="ghost" data-dep-for="${id}" data-dep="${n}" style="min-height:34px;padding:0 12px;font-size:14px">${n}%</button>`).join('')}</div>`;
const depOk = v => Number.isInteger(+v) && +v >= 10 && +v <= 100;
document.addEventListener('click', e => { const b = e.target.closest('[data-dep-for]'); if (b) { const i = document.getElementById(b.dataset.depFor); if (i) i.value = b.dataset.dep; } });
/* plans */
const effPlan = s => s && ['pro', 'premium'].includes(s.plan) && (!s.plan_until || new Date(s.plan_until) > new Date()) ? s.plan : 'free';
const planName = p => p === 'premium' ? 'Premium' : p === 'pro' ? 'Pro' : t('free');
const isPaid = () => effPlan(me.shop) !== 'free';
const PAY = {mtn_momo:'MTN MoMo', orange_money:'Orange Money'};
Object.defineProperty(PAY, 'card', { get: () => (lang === 'fr' ? 'Carte' : 'Card'), enumerable: true });

/* ---------- language ---------- */
let lang = 'fr';
try { lang = localStorage.getItem('bayam.lang') || ((navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'fr'); } catch (e) {}
{ const ul = new URLSearchParams(location.search).get('lang'); if (ul === 'fr' || ul === 'en') { lang = ul; try { localStorage.setItem('bayam.lang', ul); } catch (e) {} } }
const t = (k, v = {}) => {
  const e = window.BAYAM_I18N[k];
  let s = e ? (lang === 'fr' ? e[1] : e[0]) : k;
  return s.replace(/\{(\w+)\}/g, (_, n) => v[n] ?? '');
};
const loc = () => lang === 'fr' ? 'fr-FR' : 'en-GB';
function setLang(l) {
  lang = l; try { localStorage.setItem('bayam.lang', l); } catch (e) {}
  document.documentElement.lang = l;
  $('l-fr').setAttribute('aria-pressed', l === 'fr'); $('l-en').setAttribute('aria-pressed', l === 'en');
  $('sign-out').textContent = t('signOut'); $('sign-out').title = t('signOut');
  route();
}
document.addEventListener('click', e => { if (e.target.closest('[data-rules]')) rulesDialog(); });
$('l-fr').onclick = () => setLang('fr');
$('l-en').onclick = () => setLang('en');

function errText(e) {
  const m = (e && (e.message || e.error_description || e.code)) || String(e);
  for (const k of ['protected_wait','too_late','reason_needed','ref_needed','pro_plan_limit','drop_limit','pick_variant','need_recipient','bad_recipient','order_limit','free_plan_limit','sold_out','product_unavailable','bad_phone','order_not_found','not_delivered','bad_transition'])
    if (m.includes(k)) return t('e_' + k);
  if (e && e.code === '23505') return t('e_taken');
  if (m.includes('shops_phone_cm')) return t('e_phone_cm');
  if (/rate limit/i.test(m)) return t('e_rate');
  return t('e_generic') + ' (' + m + ')';
}
const photoUrl = p => p ? sb.storage.from('product-photos').getPublicUrl(p).data.publicUrl : '';
const shopLink = h => location.origin + location.pathname + '?s=' + encodeURIComponent(h);
const productLink = id => location.origin + location.pathname + '?p=' + encodeURIComponent(id);
const trackLink = c => location.origin + location.pathname + '?t=' + encodeURIComponent(c);
const pDigits = v => { let d = String(v || '').replace(/\D/g, ''); if (/^00237\d{9}$/.test(d)) d = d.slice(5); else if (/^237\d{9}$/.test(d)) d = d.slice(3); return d; };
const isCmMobile = v => /^6\d{8}$/.test(pDigits(v));
const isBuyerPhone = v => isCmMobile(v) || (/^[1-9]\d{7,14}$/.test(pDigits(v)) && pDigits(v).length !== 9);
const waNumber = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 9 ? '237' + d : d; };
const waLink = (phone, text) => 'https://wa.me/' + waNumber(phone) + '?text=' + encodeURIComponent(text);
function thumb(p) {
  const u = photoUrl(p.photo_path);
  const c = COLORS[[...p.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  const ini = u ? '' : esc(p.name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase());
  return `<div class="thumb" style="${u ? `background-image:url('${esc(u)}')` : `background:${c}`}" role="img" aria-label="${esc(p.name)}">${ini}</div>`;
}
/* line icons (same set as the Figma file) */
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4',
  heart: 'M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9z',
  bag: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
  back: 'M15 5l-7 7 7 7',
  share: 'M12 15V3m0 0L8 7m4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  truck: 'M3 6h11v9H3zM14 9h4l3 3v3h-7M7 18.5a1.5 1.5 0 1 0 0-.01M17 18.5a1.5 1.5 0 1 0 0-.01',
  verified: 'M12 3l2.4 1.8 3-.2.9 2.9 2.4 1.8-1 2.8 1 2.8-2.4 1.8-.9 2.9-3-.2L12 21l-2.4-1.8-3 .2-.9-2.9L3.3 14.7l1-2.8-1-2.8 2.4-1.8.9-2.9 3 .2zM8.5 12l2.4 2.4 4.6-4.6',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  plus: 'M12 5v14M5 12h14',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 7l11-3v3M16 13h1',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5 12 12l9-4.5M12 12v9',
  menu: 'M4 7h16M4 12h16M4 17h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 2',
  money: 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  megaphone: 'M3 10v4h3l7 4V6L6 10zM16 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
};
const IC = (n, extra = '') => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" ${extra}><path d="${ICONS[n]}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const WA_IC = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.4.1-.7.3-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>`;
/* bottom bar on phones: buyer (home, search, favourites, orders) or seller */
function setBnav(kind, active, badge) {
  document.querySelector('.bnav')?.remove();
  document.body.classList.toggle('has-bnav', !!kind); document.body.classList.toggle('seller', kind === 'seller');
  if (!kind) return;
  const items = kind === 'buyer'
    ? [['home', './', 'home', t('navHome')], ['search', './#h-search', 'search', t('navSearch')], ['annonces', '?ads', 'megaphone', t('navAnnonces')], ['fav', '?fav', 'heart', t('favourites')], ['orders', '?t=', 'bag', t('navOrders')]]
    : [['today', 'today', 'sun', t('tab_today')], ['orders', 'orders', 'bag', t('tab_orders')], ['products', 'products', 'box', t('tab_products')], ['money', 'money', 'wallet', t('navMoney')], ['more', 'more', 'menu', t('navMore')]];
  const n = document.createElement('nav'); n.className = 'bnav'; n.setAttribute('aria-label', t('navMain'));
  n.innerHTML = items.map(([k, href, ic, label]) => {
    const b = k === 'orders' && badge ? `<span class="badge">${badge}</span>` : k === 'fav' && favs().length ? `<span class="badge">${favs().length}</span>` : '';
    return kind === 'buyer' ? `<a href="${href}" class="${k === active ? 'on' : ''}" ${k === active ? 'aria-current="page"' : ''} data-bn="${k}">${IC(ic)}${b}<span>${label}</span></a>`
      : `<button type="button" class="${k === active ? 'on' : ''}" ${k === active ? 'aria-current="page"' : ''} data-stab="${href}">${IC(ic)}${b}<span>${label}</span></button>`;
  }).join('');
  document.body.appendChild(n);
  if (kind === 'buyer') n.querySelector('[data-bn=search]').onclick = e => { const i = $('h-q'); if (i) { e.preventDefault(); i.focus(); i.scrollIntoView({ block: 'center' }); } };
}
document.addEventListener('click', e => {   // heart on product cards
  const b = e.target.closest('[data-fav]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const on = toggleFav(b.dataset.fav); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? t('unfav') : t('favourite'));
  const bn = document.querySelector('.bnav [data-bn=fav]'); if (bn) { bn.querySelector('.badge')?.remove(); if (favs().length) bn.insertAdjacentHTML('afterbegin', `<span class="badge">${favs().length}</span>`); }
}, true);
const skeletons = n => Array.from({ length: n }, () => '<div class="skel card-s" aria-hidden="true"></div>').join('');
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = t('copied'); } catch (e) { btn.textContent = t('copyFail'); }
}

/* ---------- routing ---------- */
let session = null, me = null, pollT = null;
async function route() {
  clearInterval(pollT);
  const q = new URLSearchParams(location.search);
  $('sign-out').hidden = true;
  setBnav(null);
  const { data } = await sb.auth.getSession();
  session = data.session;
  let goSell = false; try { goSell = !!localStorage.getItem('bayam.goSell'); } catch (e) {}
  const sell = q.has('sell') || (session && goSell);
  if (session && goSell) { try { localStorage.removeItem('bayam.goSell'); } catch (e) {} if (!q.has('sell')) history.replaceState(null, '', '?sell'); }
  $('to-sell').textContent = sell ? t('shopAsBuyer') : (session ? t('myShop') : t('startSelling'));
  $('to-sell').href = sell ? './' : '?sell';
  window.scrollTo(0, 0);
  if (q.get('s')) return renderShop(q.get('s'));
  if (q.get('p')) return renderProduct(q.get('p'));
  if (q.has('fav')) return renderFavs();
  if (q.has('ads')) return renderAnnonces();
  for (const k of ['terms', 'privacy', 'contact']) if (q.has(k)) return renderLegal(k);
  if (q.has('gift')) { try { sessionStorage.setItem('bayam.gift', '1'); } catch (e) {} return renderHome(true); }
  if (q.has('t')) return renderTrack(q.get('t'));
  if (q.has('admin')) { if (!session) return renderLanding(); $('sign-out').hidden = false; $('sign-out').textContent = t('signOut'); $('sign-out').title = t('signOut'); return renderAdmin(); }
  if (!sell) { if (!q.toString()) { try { sessionStorage.removeItem('bayam.gift'); } catch (e) {} } return renderHome(false); }
  if (!session) return renderLanding();
  $('sign-out').hidden = false; $('sign-out').textContent = t('signOut'); $('sign-out').title = t('signOut');
  const { data: shop, error } = await sb.from('shops').select('*').eq('owner_id', session.user.id).maybeSingle();
  if (error) { root.innerHTML = `<p class="wrap err" style="padding:30px 18px">${esc(errText(error))}</p>`; return; }
  if (!shop) { const { data: adm } = await sb.rpc('is_admin'); if (adm) return renderAdminHint(); return renderSignup(); }
  me = { shop, tab: me?.tab || 'today', products: [], orders: [], drops: [], stats: null, card: me?.card || { pid: null, style: 'new' } };
  return renderDashboard();
}
$('sign-out').onclick = async () => { await sb.auth.signOut(); me = null; history.replaceState(null, '', './'); route(); };
let lastUid;
sb.auth.onAuthStateChange((ev, ses) => {
  const uid = ses?.user?.id || null;
  if (uid === lastUid) return; const first = lastUid === undefined; lastUid = uid;
  if (!first && !new URLSearchParams(location.search).get('s')) route();
});

/* the admin email opened Sell: point to the admin page rather than making a shop */
function renderAdminHint() {
  setBnav(null);
  root.innerHTML = `<main class="wrap" style="max-width:560px;padding-top:32px"><div class="card" style="display:grid;gap:12px">
    <h2 style="margin:0">${t('adminHintTitle')}</h2><p class="muted" style="margin:0">${t('adminHintText')}</p>
    <a class="btn" href="?admin">${t('adminHintGo')}</a>
    <a class="btn ghost" href="./">${t('shopAsBuyer')}</a></div></main>${footer()}`;
}

/* ---------- landing + sign in ---------- */
function renderLanding() {
  root.innerHTML = `<section class="hero"><div class="wrap grid2" style="align-items:center">
    <div><h1>${t('heroTitle')}</h1><p>${t('heroText')}</p>
      <ul class="small" style="opacity:.95;padding-left:18px">${['f1','f2','f3','f4'].map(k => `<li>${t(k)}</li>`).join('')}</ul></div>
    <form class="card" id="signin">
      <h3>${t('signInTitle')}</h3><p class="small muted">${t('signInText')}</p>
      <label for="si-email">${t('email')}</label><input id="si-email" type="email" required autocomplete="email" placeholder="toi@exemple.com">
      <div id="si-code-box" hidden><label for="si-code">${t('code')}</label><input id="si-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>
      <p class="err" id="si-err"></p>
      <button type="submit" id="si-go">${t('sendCode')}</button>
      <p class="small muted" id="si-note"></p>
      <p class="small muted" style="margin:6px 0 0"><a href="?terms">${t('termsLink')}</a> · <a href="?privacy">${t('privacyLink')}</a> · <a href="?contact">${t('contactLink')}</a></p>
    </form></div></section>`;
  let sent = false;
  $('signin').onsubmit = async e => {
    e.preventDefault(); $('si-err').textContent = ''; $('si-go').disabled = true;
    const email = $('si-email').value.trim();
    if (!sent) {
      try { localStorage.setItem('bayam.goSell', '1'); } catch (x) {}
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + (new URLSearchParams(location.search).has('admin') ? '?admin' : '') } });
      $('si-go').disabled = false;
      if (error) { $('si-err').textContent = errText(error); return; }
      sent = true; $('si-code-box').hidden = false; $('si-go').textContent = t('verify'); $('si-note').textContent = t('codeSent');
      $('si-code').focus();
    } else {
      const { error } = await sb.auth.verifyOtp({ email, token: $('si-code').value.trim(), type: 'email' });
      $('si-go').disabled = false;
      if (error) $('si-err').textContent = t('e_code');
    }
  };
}

/* ---------- seller sign-up (create the shop) ---------- */
// A shop link typed or pasted as a whole web address ("https://boutikwat.ayongnestudio.com/?s=mimi") keeps only the part after it.
const stripSite = v => String(v || '').trim().replace(/^(https?:\/\/)?(www\.)?[a-z0-9.-]*(ayongnestudio\.com|pages\.dev|boutikwat[a-z0-9.-]*)\/?(\?s=)?/i, '').replace(/^(https?:\/\/|www\.)/i, '');
const badHandle = h => /^(https?|www)(-|$)/.test(h) || /ayongnestudio|pages-dev|boutikwat-com/.test(h);
function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30); }
function renderSignup() {
  root.innerHTML = `<main class="wrap"><div class="grid2">
    <div><h2>${t('suTitle')}</h2><p class="muted">${t('suText')}</p>
      <ol class="small">${['su1','su2','su3'].map(k => `<li>${t(k)}</li>`).join('')}</ol></div>
    <form class="card" id="su">
      <label for="su-name">${t('shopName')}</label><input id="su-name" required minlength="2" maxlength="60" placeholder="Mimi Styles">
      <label for="su-handle">${t('shopLink')}</label><input id="su-handle" required pattern="[a-z0-9][a-z0-9-]{2,29}" placeholder="mimistyles">
      <p class="small muted" id="su-link"></p>
      <label for="su-phone">${t('waPhone')}</label><input id="su-phone" type="tel" required placeholder="6 77 00 00 00"><p class="small muted">${t('phoneCmHint')}</p>
      <div class="grid2" style="gap:10px">
        <div><label for="su-city">${t('city')}</label><select id="su-city">${CITIES.map(c => `<option value="${c}">${c === 'Other' ? t('otherCity') : c}</option>`).join('')}</select></div>
        <div><label for="su-hood">${t('hood')}</label><input id="su-hood" required minlength="2" maxlength="60" placeholder="Bonamoussadi"></div>
      </div>
      <label for="su-dep">${t('depositPct')}</label>${depSelect('su-dep', 20)}<p class="small muted">${t('depositHelp')}</p>
      <label style="display:flex;gap:10px;align-items:flex-start;color:var(--ink);font-weight:400" class="small"><input id="su-ok" type="checkbox" required style="width:auto;min-height:0;margin-top:3px">
        <span>${t('consentSeller')} <a href="?terms" target="_blank" rel="noopener">${t('termsLink')}</a>, <a href="?privacy" target="_blank" rel="noopener">${t('privacyLink')}</a> ${t('and')} <button type="button" class="linkish" data-rules="1">${t('rules')}</button>.</span></label>
      <p class="err" id="su-err"></p>
      <button type="submit" id="su-go">${t('createShop')}</button>
    </form></div></main>`;
  let touched = false;
  const showLink = () => { const h = $('su-handle').value; $('su-link').textContent = h ? shopLink(h) : ''; };
  $('su-name').oninput = () => { if (!touched) { $('su-handle').value = slug($('su-name').value); showLink(); } };
  $('su-handle').oninput = () => { touched = true; $('su-handle').value = slug($('su-handle').value); showLink(); };
  $('su-handle').onpaste = e => { const v = (e.clipboardData || window.clipboardData).getData('text'); if (!v) return; e.preventDefault(); touched = true; $('su-handle').value = slug(stripSite(v)); showLink(); };
  $('su-handle').onblur = () => { $('su-err').textContent = badHandle($('su-handle').value) ? t('e_handle_url') : ''; };
  $('su').onsubmit = async e => {
    e.preventDefault(); $('su-err').textContent = '';
    if (!isCmMobile($('su-phone').value)) { $('su-err').textContent = t('e_phone_cm'); return; }
    if (!depOk($('su-dep').value)) { $('su-err').textContent = t('e_dep'); return; }
    if (badHandle($('su-handle').value)) { $('su-err').textContent = t('e_handle_url'); $('su-handle').focus(); return; }
    $('su-go').disabled = true;
    const row = { owner_id: session.user.id, name: $('su-name').value.trim(), handle: $('su-handle').value, phone: $('su-phone').value.trim(), city: $('su-city').value, hood: $('su-hood').value.trim(), deposit_percent: +$('su-dep').value };
    const { error } = await sb.from('shops').insert(row);
    $('su-go').disabled = false;
    if (error) { $('su-err').textContent = error.code === '23505' ? t('e_taken') : errText(error); return; }
    route();
  };
}

/* ---------- seller dashboard ---------- */
const TABS = ['today','products','ads','reviews','grow','orders','cards','money','drops','leader','settings'];
const MORE_TABS = ['ads','reviews','grow','cards','drops','leader','settings'];
async function load(what) {
  const id = me.shop.id;
  if (what.includes('products')) {
    const { data } = await sb.from('products').select('*').eq('shop_id', id).eq('active', true).order('created_at', { ascending: false }); me.products = data || [];
    const ids = me.products.map(p => p.id); me.variants = {}; me.waiting = {};
    if (ids.length) {
      const [{ data: vs }, { data: rq }] = await Promise.all([
        sb.from('product_variants').select('*').in('product_id', ids).eq('active', true).order('created_at'),
        sb.from('restock_requests').select('*').in('product_id', ids).is('notified_at', null).order('created_at')]);
      for (const v of vs || []) (me.variants[v.product_id] ||= []).push(v);
      for (const r of rq || []) (me.waiting[r.product_id] ||= []).push(r);
    }
  }
  if (what.includes('orders')) { const { data } = await sb.from('orders').select('*').eq('shop_id', id).order('created_at', { ascending: false }).limit(100); me.orders = data || []; }
  if (what.includes('drops')) { const { data } = await sb.from('drops').select('*').eq('shop_id', id).gte('starts_at', new Date(Date.now() - 36e5).toISOString()).order('starts_at'); me.drops = data || []; }
  if (what.includes('stats')) { const { data } = await sb.rpc('my_stats'); me.stats = (data && data[0]) || { week_sales: 0, open_orders: 0, streak: 0, delivered_days: [] }; }
}
let sellerDayTouched = '';
async function renderDashboard() {
  { const d = new Date().toDateString(); if (sellerDayTouched !== d) { sellerDayTouched = d; sb.rpc('touch_seller_day').then(() => {}, () => {}); } }
  await load(['products','orders','drops','stats']);
  const s = me.shop, st = me.stats;
  root.innerHTML = `<section class="sel-hero"><div class="wrap">
      <div class="who"><div><span class="small" style="opacity:.75">${t(greetKey())}</span><h1>${esc(s.name)}</h1>
        <div class="row small" style="margin-top:6px;gap:10px">${s.verified ? `<span class="pill ok">${t('verified')}</span>` : `<span class="pill sun">${t('notVerified')}</span>`}<span style="opacity:.8">${esc(s.hood)}, ${esc(s.city)}</span><button type="button" id="plan-pill" class="plan">${planName(effPlan(s))}${effPlan(s) === 'free' ? ' · ' + t('upgrade') + ' →' : ''}</button></div></div></div>
      <div class="tiles"><div><b>${num(st.week_sales)}</b><span>${t('soldWeek')}</span></div><div><b>${st.open_orders}</b><span>${t('openOrders')}</span></div><div><b>${st.streak}</b><span>${t('streakDays')}</span></div></div>
      <div class="link-box"><code>${esc(shopLink(s.handle))}</code><button class="sun" id="copy-shop">${t('copy')}</button></div>
    </div></section>
    <nav class="tabs"><div class="wrap" role="tablist">${TABS.map(k => `<button role="tab" data-tab="${k}" aria-selected="${k === me.tab}">${t('tab_' + k)}${k === 'orders' && st.open_orders ? ` <span class="pill sun">${st.open_orders}</span>` : ''}</button>`).join('')}</div></nav>
    ${planBanner(s)}
    <main class="wrap" id="view"></main>`;
  { const pb = $('plan-renew'); if (pb) pb.onclick = () => goPlans(); }
  $('plan-pill').onclick = () => goPlans();
  sb.rpc('is_admin').then(({ data }) => { if (data && !$('admin-link')) $('copy-shop').closest('.link-box').insertAdjacentHTML('afterend', `<p style="margin:10px 0 0"><a id="admin-link" href="?admin" style="color:var(--sun);font-weight:700">Admin →</a></p>`); });
  { const qp = new URLSearchParams(location.search), pid = qp.get('paid');
    if (pid && !me.paidChecked) { const boost = qp.has('boost'); me.paidChecked = true; history.replaceState(null, '', '?sell'); me.tab = boost ? 'ads' : 'grow'; setTimeout(() => waitForPayment(pid, null, null, boost), 50); }
    if (qp.has('paycancel')) { history.replaceState(null, '', '?sell'); } }
  $('copy-shop').onclick = e => copy(shopLink(s.handle), e.target);
  root.querySelector('nav.tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { me.tab = b.dataset.tab; renderDashboard(); } };
  setBnav('seller', MORE_TABS.includes(me.tab) ? 'more' : me.tab, st.open_orders);
  document.querySelector('.bnav').onclick = e => { const b = e.target.closest('[data-stab]'); if (!b) return;
    if (b.dataset.stab === 'more') return moreMenu();
    me.tab = b.dataset.stab; renderDashboard(); };
  root.insertAdjacentHTML('beforeend', me.tab === 'products' || me.tab === 'today' ? `<button type="button" class="fab" id="fab-add">${IC('plus')} ${t('fabProduct')}</button>` : '');
  { const fb = $('fab-add'); if (fb) fb.onclick = () => { me.tab = 'products'; me.openAdd = true; renderDashboard(); }; }
  await ({ today: viewToday, ads: viewAds, reviews: viewReviews, products: viewProducts, cards: viewCards, orders: viewOrders, money: viewMoney, drops: viewDrops, leader: viewLeader, grow: viewGrow, settings: viewSettings })[me.tab]();
  if (me.openAdd && $('p-name')) { me.openAdd = false; $('add').scrollIntoView({ block: 'start' }); $('p-name').focus(); }
}

/* seller home: what needs you today */
const greetKey = () => { const h = +new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Douala' }); return h < 12 ? 'hiMorning' : h < 18 ? 'hiAfternoon' : 'hiEvening'; };
function viewToday() {
  const v = $('view'), O = me.orders;
  const cnt = st => O.filter(o => st.includes(o.status)).length;
  const waiting = Object.values(me.waiting || {}).reduce((a, x) => a + x.length, 0);
  const low = me.products.filter(p => p.stock > 0 && p.stock <= 2 && !(me.variants[p.id] || []).length);
  const open = O.filter(o => !['delivered', 'cancelled'].includes(o.status)).slice(0, 4);
  const act = o => (o.pay_mode === 'protected' && o.status === 'deposit_pending') ? null : ({ deposit_pending: ['ok', 'data-st="deposit_paid"', t('depReceived')], deposit_paid: ['', 'data-st="packed"', t('markPacked')],
    packed: ['sun', 'data-rider="1"', t('bookRider')], rider_booked: ['', 'data-st="delivered"', t('markDelivered')] })[o.status];
  const tile = (n, label, cls, go) => `<button type="button" class="${n ? cls : ''}" data-go="${go}"><b>${n}</b><span>${label}</span></button>`;
  v.innerHTML = `<div class="sec-head"><h2>${t('needsYou')}</h2></div>
    <div class="todo">${tile(cnt(['deposit_pending']), t('todoConfirm'), 'hot', 'orders')}${tile(cnt(['deposit_paid']), t('todoPack'), 'warm', 'orders')}${tile(cnt(['packed', 'rider_booked']), t('todoDeliver'), 'warm', 'orders')}${tile(waiting, t('todoWaiting'), 'warm', 'products')}</div>
    <div class="sec-head"><h3>${t('newOrders')}</h3>${O.length ? `<button type="button" class="linkish" data-go="orders">${t('seeAll')}</button>` : ''}</div>
    <div class="grid2">${open.map(o => { const a = act(o), pr = me.products.find(x => x.id === o.product_id) || { id: o.id, name: o.product_name };
      return `<div class="card ocard"><div class="oh">${thumb(pr)}<div><strong>${esc(o.product_name)}</strong>${o.variant_label ? ` <span class="pill">${esc(o.variant_label)}</span>` : ''}
        <div class="small muted">${esc(o.buyer_name)} · ${esc(o.hood)} · ${new Date(o.created_at).toLocaleString(loc(), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</div></div></div>
        <div class="row small" style="justify-content:space-between"><span class="pill ${o.status === 'deposit_pending' ? 'sun' : ''}">${t('s_' + o.status)}</span><span>${o.pay_mode === 'protected' ? `${IC('verified', 'style="width:13px;height:13px"')} ${o.escrow_status === 'awaiting_payment' ? A('Buyer paying', 'Client en train de payer') : A('Paid via Boutikwat', 'Payé via Boutikwat')} <b>${fmt(o.price - o.discount)}</b>` : `${t('depShort')} <b>${fmt(o.deposit)}</b> · ${PAY[o.pay_method]}`}</span></div>
        <div class="acts2">${a ? `<button class="${a[0]}" ${a[1].replace('"1"', `"${o.id}"`)} data-id="${o.id}">${a[2]}</button>` : ''}<a class="btn wa" style="flex:0 0 46px;padding:0" target="_blank" rel="noopener" aria-label="${t('msgBuyer')}" title="${t('msgBuyer')}" href="${esc(waLink(o.buyer_phone, t('waBuyer', { name: o.buyer_name, product: o.product_name, link: trackLink(o.tracking_code) })))}">${WA_IC}</a></div></div>`; }).join('')
      || `<div class="empty" style="grid-column:1/-1">${t('noOpenOrders')}<br><button type="button" class="sun" data-share="1" style="margin-top:12px">${WA_IC} ${t('shareShopWa')}</button></div>`}</div>
    ${low.length ? `<div class="sec-head"><h3>${t('lowStock')}</h3></div><div class="card"><div class="lb">${low.map(p => `<div class="row" style="justify-content:space-between"><span>${esc(p.name)}</span><span class="pill sun">${t('leftN', { n: p.stock })}</span></div>`).join('')}</div></div>` : ''}
    <div class="sec-head"><h3>${t('quickActions')}</h3></div>
    <div class="qa"><button type="button" data-share="1">${WA_IC}<span>${t('shareShopWa')}</span></button><button type="button" data-go="cards">${IC('star')}<span>${t('tab_cards')}</span></button>
      <button type="button" data-go="drops">${IC('clock')}<span>${t('newDrop')}</span></button><button type="button" data-go="ads">${IC('megaphone')}<span>${t('qaPromote')}</span></button></div>
    ${canInstall() ? `<div class="promo" style="margin-top:16px"><span style="font-size:24px" aria-hidden="true">📲</span><span><b>${t('installApp')}</b><span>${t('installWhy')}</span></span><button type="button" class="sun" data-install="1" style="margin-left:auto;min-height:40px">${t('install')}</button></div>` : ''}`;
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.go) { me.tab = b.dataset.go; return renderDashboard(); }
    if (b.dataset.share) return window.open('https://wa.me/?text=' + encodeURIComponent(t('shareShopText', { shop: me.shop.name, link: shopLink(me.shop.handle) })), '_blank', 'noopener');
    if (b.dataset.rider) return riderDialog(b.dataset.rider);
    if (b.dataset.st) { b.disabled = true; const { error } = await sb.rpc('set_order_status', { p_order: b.dataset.id, p_status: b.dataset.st }); if (error) alertBox(errText(error)); renderDashboard(); }
  };
  pollT = setInterval(async () => { const n = me.orders.length; await load(['orders']); if (me.orders.length !== n && me.tab === 'today') renderDashboard(); }, 30000);
}
function moreMenu() {
  const f = $('dlg-form');
  f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${t('navMore')}</h3><div class="more-list">${MORE_TABS.map(k => `<button type="button" data-mt="${k}">${IC({ ads: 'megaphone', reviews: 'star', grow: 'verified', cards: 'share', drops: 'clock', leader: 'verified', settings: 'menu' }[k])}${t('tab_' + k)}</button>`).join('')}
    <button type="button" data-mt="shop">${IC('home')}${t('seeMyShop')}</button><button type="button" data-mt="out">${IC('back')}${t('signOut')}</button></div><div class="dlg-actions"><button type="button" class="ghost" id="mm-x">${t('close')}</button></div>`;
  f.onsubmit = e => e.preventDefault();
  $('mm-x').onclick = () => $('dlg').close();
  f.querySelector('.more-list').onclick = e => { const b = e.target.closest('[data-mt]'); if (!b) return; $('dlg').close();
    if (b.dataset.mt === 'shop') { location.href = '?s=' + encodeURIComponent(me.shop.handle); return; }
    if (b.dataset.mt === 'out') { $('sign-out').click(); return; }
    me.tab = b.dataset.mt; renderDashboard(); };
  $('dlg').showModal();
}

/* products */
async function resizeImage(file, max = 1200) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
}
function viewProducts() {
  const v = $('view');
  const lim = { free: t('limitFree', { n: me.products.length }), pro: t('limitPro50', { n: me.products.length }), premium: t('limitPremium') }[effPlan(me.shop)];
  v.innerHTML = `${effPlan(me.shop) === 'free' ? `<div class="card" style="margin-bottom:16px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;border:2px solid var(--sun)">
      <span><strong>${t('upsellTitle')}</strong><br><span class="small muted">${t('upsellText')}</span></span><button type="button" class="sun" data-goplans="1">${t('seePlans')}</button></div>` : ''}
  <div class="grid2">
    <div><h2>${t('yourProducts')}</h2><p class="muted small">${lim}</p>
      <div class="grid3">${me.products.map(p => `<div class="card prod">${thumb(p)}
        <div><strong>${esc(p.name)}</strong><div class="price">${fmt(p.price)}</div>
        ${p.review_status === 'review' ? `<div class="small" style="background:light-dark(#fff2c8,#3a2f0c);padding:8px 10px;border-radius:10px;margin-top:6px"><strong>${t('reviewPending')}</strong><br>${t('reviewPendingText')}</div>`
          : p.review_status === 'rejected' ? `<div class="small" style="background:light-dark(#ffe2dc,#3a1510);padding:8px 10px;border-radius:10px;margin-top:6px"><strong>${t('reviewRejected')}</strong><br>${t('reviewRejectedText')}</div>` : ''}</div>
        <label for="stk-${p.id}" style="margin:0">${t('inStock')}</label><input id="stk-${p.id}" type="number" min="0" value="${p.stock}" data-stock="${p.id}" ${(me.variants[p.id] || []).length ? `disabled title="${t('stockFromVariants')}"` : ''}>
        <button type="button" class="ghost" data-var="${p.id}" style="font-size:14px">${(me.variants[p.id] || []).length ? t('variantsN', { n: me.variants[p.id].length }) : t('addVariants')}</button>
        ${(me.waiting[p.id] || []).length ? `<button type="button" class="sun" data-wait="${p.id}" style="font-size:14px">${t('waitingN', { n: me.waiting[p.id].length })}</button>` : ''}
        <label for="pcat-${p.id}" style="margin:0">${t('productCategory')}</label><select id="pcat-${p.id}" data-cat="${p.id}">${PROD_CATS.map(c => `<option value="${c}" ${p.category === c ? 'selected' : ''}>${t('pc_' + c)}</option>`).join('')}</select>
        <label for="cst-${p.id}" style="margin:0">${t('costPrice')}</label><input id="cst-${p.id}" type="number" min="0" step="50" value="${p.cost_price ?? ''}" placeholder="${t('optional')}" data-cost="${p.id}">
        <div class="acts"><button class="sun" data-card="${p.id}">${t('makeCard')}</button>${p.review_status === 'ok' && p.active !== false ? `<button class="ghost" data-boost="${p.id}">${t('promoteBtn')}</button>` : ''}<button class="ghost" data-remove="${p.id}">${t('remove')}</button></div></div>`).join('') || `<div class="empty">${t('noProducts')}</div>`}</div></div>
    <form class="card" id="add">
      <h3>${t('addProduct')}</h3>
      <label for="p-name">${t('name')}</label><input id="p-name" required minlength="2" maxlength="80" placeholder="${t('phName')}">
      <div class="grid2" style="gap:10px">
        <div><label for="p-price">${t('priceF')}</label><input id="p-price" type="number" min="100" step="50" required placeholder="6500"></div>
        <div><label for="p-stock">${t('inStock')}</label><input id="p-stock" type="number" min="0" value="1"></div>
      </div>
      <label for="p-cat">${t('productCategory')}</label><select id="p-cat">${PROD_CATS.map(c => `<option value="${c}">${t('pc_' + c)}</option>`).join('')}</select>
      <label for="p-cost">${t('costPrice')}</label><input id="p-cost" type="number" min="0" step="50" placeholder="${t('optional')}"><p class="small muted">${t('costHelp')}</p>
      <label for="p-photo">${t('photo')}</label><input id="p-photo" type="file" accept="image/*">
      <p class="small muted">${t('notAllowedShort')} <button type="button" class="linkish" data-rules="1">${t('rules')}</button></p>
      <p class="err" id="p-err"></p>
      <button type="submit" id="p-go">${t('addProduct')}</button>
    </form></div>`;
  let catTouched = false;
  $('p-cat').onchange = () => { catTouched = true; };
  $('p-name').oninput = () => { if (catTouched) return; const g = guessCat($('p-name').value); if (g) $('p-cat').value = g; };
  $('add').onsubmit = async e => {
    e.preventDefault(); $('p-err').textContent = ''; $('p-go').disabled = true; $('p-go').textContent = t('saving');
    try {
      let photo_path = null; const f = $('p-photo').files[0];
      if (f) {
        const blob = await resizeImage(f);
        photo_path = `${me.shop.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from('product-photos').upload(photo_path, blob, { contentType: 'image/jpeg' });
        if (error) throw error;
      }
      const row = { shop_id: me.shop.id, name: $('p-name').value.trim(), price: +$('p-price').value, stock: +$('p-stock').value || 0, photo_path, category: $('p-cat').value, cost_price: $('p-cost').value === '' ? null : Math.max(0, +$('p-cost').value) };
      const { error } = await sb.from('products').insert(row);
      if (error) throw error;
      await renderDashboard();
      const added = me.products.find(p => p.name === row.name);
      if (added && added.review_status === 'review') alertBox(t('reviewAdded'));
    } catch (err) { $('p-err').textContent = errText(err); $('p-go').disabled = false; $('p-go').textContent = t('addProduct'); }
  };
  v.onchange = async e => {
    const id = e.target.dataset.stock; if (id) await sb.from('products').update({ stock: Math.max(0, +e.target.value || 0) }).eq('id', id);
    const kid = e.target.dataset.cat; if (kid) await sb.from('products').update({ category: e.target.value }).eq('id', kid);
    const cid = e.target.dataset.cost; if (cid) await sb.from('products').update({ cost_price: e.target.value === '' ? null : Math.max(0, +e.target.value) }).eq('id', cid);
  };
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.goplans) return goPlans();
    if (b.dataset.card) { me.card.pid = b.dataset.card; me.tab = 'cards'; renderDashboard(); }
    if (b.dataset.boost) { me.boostPick = b.dataset.boost; me.tab = 'ads'; renderDashboard(); }
    if (b.dataset.var) variantDialog(me.products.find(p => p.id === b.dataset.var));
    if (b.dataset.wait) waitingDialog(me.products.find(p => p.id === b.dataset.wait));
    if (b.dataset.remove) { b.disabled = true; await sb.from('products').update({ active: false }).eq('id', b.dataset.remove); renderDashboard(); }
  };
}

/* card maker: draws a 1080x1920 PNG for Status/TikTok */
function captionFor(p, style) {
  const s = me.shop;
  const k = { new: 'capNew', drop: 'capDrop', last: 'capLast', promo: 'capPromo' }[style];
  return t(k, { shop: s.name, name: p.name, price: fmt(p.price), promo: fmt(Math.round(p.price * 0.85 / 50) * 50), stock: p.stock }) + '\n' + t('capFoot', { city: s.city }) + '\n' + productLink(p.id);
}
function wrapLines(ctx, text, maxW) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test; }
  if (line) lines.push(line); return lines.slice(0, 3);
}
async function drawCard(canvas, p, style) {
  const W = 1080, H = 1920, ctx = canvas.getContext('2d'); canvas.width = W; canvas.height = H;
  await document.fonts?.ready;
  const c = COLORS[[...p.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  ctx.fillStyle = c; ctx.fillRect(0, 0, W, H);
  const u = photoUrl(p.photo_path);
  if (u) {
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = u; });
      const k = Math.max(W / img.width, H / img.height), w = img.width * k, h = img.height * k;
      ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    } catch (e) {}
  }
  const g = ctx.createLinearGradient(0, H * 0.4, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.8)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const pad = 80; let y = H - 600;
  const tag = t({ new: 'stNew', drop: 'stDrop', last: 'stLast', promo: 'stPromo' }[style]);
  ctx.font = '700 44px Inter, sans-serif'; const tw = ctx.measureText(tag).width + 48;
  ctx.fillStyle = '#ffc21a'; ctx.beginPath(); ctx.roundRect(pad, y, tw, 76, 16); ctx.fill();
  ctx.fillStyle = '#1d140e'; ctx.fillText(tag, pad + 24, y + 53);
  y += 160; ctx.fillStyle = '#fff'; ctx.font = '800 96px Sora, sans-serif';
  for (const l of wrapLines(ctx, p.name, W - pad * 2)) { ctx.fillText(l, pad, y); y += 104; }
  const price = style === 'promo' ? Math.round(p.price * 0.85 / 50) * 50 : p.price;
  ctx.font = '800 84px Sora, sans-serif'; ctx.fillText(fmt(price), pad, y + 10);
  if (style === 'promo') { const x = pad + ctx.measureText(fmt(price) + '  ').width; ctx.font = '600 48px Inter, sans-serif'; ctx.globalAlpha = .75; ctx.fillText(fmt(p.price), x, y + 10); const w = ctx.measureText(fmt(p.price)).width; ctx.fillRect(x, y - 6, w, 5); ctx.globalAlpha = 1; }
  ctx.font = '600 40px Inter, sans-serif'; ctx.globalAlpha = .9;
  ctx.fillText(me.shop.name + (me.shop.verified ? ' · ' + t('verified') : ''), pad, H - 150);
  const linkText = shopLink(me.shop.handle).replace(/^https?:\/\//, '');
  let fs = 40; while (fs > 22 && ctx.measureText(linkText).width > W - pad * 2) { fs -= 2; ctx.font = `600 ${fs}px Inter, sans-serif`; }
  ctx.fillText(linkText, pad, H - 92); ctx.globalAlpha = 1;
}
function viewCards() {
  const v = $('view');
  if (!me.products.length) { v.innerHTML = `<div class="empty">${t('noProducts')}</div>`; return; }
  if (!me.products.some(p => p.id === me.card.pid)) me.card.pid = me.products[0].id;
  v.innerHTML = `<h2>${t('cardTitle')}</h2><p class="muted">${t('cardText')}</p>
    <div class="maker"><canvas class="preview" id="cv" width="1080" height="1920" role="img" aria-label="${t('cardTitle')}"></canvas>
    <div class="card">
      <label for="c-prod">${t('product')}</label><select id="c-prod">${me.products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      <label for="c-style">${t('style')}</label><select id="c-style">${['new','drop','last','promo'].map(k => `<option value="${k}">${t({ new: 'stNew', drop: 'stDrop', last: 'stLast', promo: 'stPromo' }[k])}</option>`).join('')}</select>
      <div class="row" style="margin-top:12px"><button id="c-dl" class="sun">${t('download')}</button><button id="c-share" hidden>${t('shareCard')}</button></div>
      <label for="c-cap">${t('caption')}</label><textarea id="c-cap"></textarea>
      <div class="row" style="margin-top:10px"><button id="c-copy" class="ghost">${t('copyCaption')}</button><a id="c-wa" class="pill ok" style="min-height:44px;padding:0 16px;text-decoration:none" target="_blank" rel="noopener">${t('openWa')}</a></div>
      <p class="small muted" id="c-msg"></p>
    </div></div>`;
  $('c-prod').value = me.card.pid; $('c-style').value = me.card.style;
  const redraw = async () => {
    const p = me.products.find(x => x.id === me.card.pid);
    await drawCard($('cv'), p, me.card.style);
    $('c-cap').value = captionFor(p, me.card.style);
    $('c-wa').href = 'https://wa.me/?text=' + encodeURIComponent($('c-cap').value);
  };
  redraw();
  $('c-prod').onchange = e => { me.card.pid = e.target.value; redraw(); };
  $('c-style').onchange = e => { me.card.style = e.target.value; redraw(); };
  $('c-cap').oninput = e => { $('c-wa').href = 'https://wa.me/?text=' + encodeURIComponent(e.target.value); };
  $('c-copy').onclick = e => copy($('c-cap').value, e.target);
  const toBlob = () => new Promise(r => $('cv').toBlob(r, 'image/png'));
  $('c-dl').onclick = async () => {
    try {
      const b = await toBlob(); const a = document.createElement('a');
      a.href = URL.createObjectURL(b); a.download = 'boutikwat-' + slug(me.products.find(x => x.id === me.card.pid).name) + '.png';
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('c-msg').textContent = t('downloaded');
    } catch (e) { $('c-msg').textContent = t('e_card'); }
  };
  const probe = new File([new Blob()], 'x.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [probe] })) {
    $('c-share').hidden = false;
    $('c-share').onclick = async () => {
      try { const b = await toBlob(); await navigator.share({ files: [new File([b], 'boutikwat.png', { type: 'image/png' })], text: $('c-cap').value }); }
      catch (e) { if (e.name !== 'AbortError') $('c-msg').textContent = t('e_card'); }
    };
  }
  // QR poster for the stall
  v.insertAdjacentHTML('beforeend', `<h2 style="margin-top:28px">${t('posterTitle')}</h2><p class="muted">${t('posterText')}</p>
    <div class="maker"><canvas class="preview" id="pv" width="1240" height="1754" role="img" aria-label="${t('posterTitle')}" style="aspect-ratio:1240/1754"></canvas>
    <div class="card"><label for="p-lang">${t('posterLang')}</label><select id="p-lang"><option value="both">Français + English</option><option value="fr">Français</option><option value="en">English</option></select>
      <div class="row" style="margin-top:12px"><button id="p-dl" class="sun">${t('download')}</button><button id="p-print" class="ghost">${t('printPoster')}</button></div>
      <p class="small muted" id="p-msg">${t('posterTip')}</p></div></div>`);
  const drawP = () => drawPoster($('pv'), me.shop, $('p-lang').value);
  drawP(); $('p-lang').onchange = drawP;
  $('p-dl').onclick = () => $('pv').toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'boutikwat-affiche-' + me.shop.handle + '.png'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); $('p-msg').textContent = t('downloaded'); }, 'image/png');
  $('p-print').onclick = () => {
    const w = window.open('', '_blank'); if (!w) { $('p-msg').textContent = t('e_popup'); return; }
    w.document.write(`<!doctype html><title>Boutikwat</title><style>@page{size:A4;margin:0}html,body{margin:0}img{width:100%;height:auto;display:block}</style><img src="${$('pv').toDataURL('image/png')}" onload="setTimeout(()=>print(),200)">`);
    w.document.close();
  };
}
/* Boutikwat logo drawn as shapes (white version, for coral backgrounds). Same paths as logo-white.svg. */
const LOGO_W = 551;
const LOGO_BOUTI = 'M150.92 77.40Q145.61 77.40 141.67 75.22Q137.73 73.04 135.51 68.82Q133.29 64.61 133.13 58.53H134.38V76.0H123.15V19.06H137.34V48.39L134.22 51.51Q134.46 45.19 136.64 40.74Q138.83 36.30 142.69 34.00Q146.55 31.70 151.62 31.70Q155.99 31.70 159.50 33.30Q163.01 34.89 165.46 37.82Q167.92 40.74 169.25 44.72Q170.57 48.7 170.57 53.46V55.33Q170.57 60.09 169.25 64.11Q167.92 68.12 165.35 71.12Q162.77 74.13 159.14 75.77Q155.52 77.40 150.92 77.40ZM146.86 65.70Q149.67 65.70 151.81 64.26Q153.96 62.82 155.17 60.24Q156.38 57.67 156.38 54.39Q156.38 51.04 155.17 48.58Q153.96 46.13 151.85 44.76Q149.75 43.40 146.86 43.40Q144.29 43.40 142.06 44.57Q139.84 45.74 138.44 48.00Q137.03 50.26 137.03 53.46V56.11Q137.03 59.15 138.51 61.30Q140.00 63.44 142.26 64.57Q144.52 65.70 146.86 65.70Z M199.82 77.56Q194.13 77.56 189.68 75.84Q185.24 74.13 182.15 71.09Q179.07 68.04 177.47 64.07Q175.88 60.09 175.88 55.56V53.69Q175.88 49.01 177.55 44.96Q179.23 40.9 182.35 37.86Q185.47 34.82 189.92 33.1Q194.36 31.38 199.82 31.38Q205.36 31.38 209.77 33.1Q214.17 34.82 217.29 37.86Q220.41 40.9 222.09 44.96Q223.77 49.01 223.77 53.69V55.56Q223.77 60.09 222.17 64.07Q220.57 68.04 217.49 71.09Q214.41 74.13 209.96 75.84Q205.52 77.56 199.82 77.56ZM199.82 65.70Q203.10 65.70 205.24 64.30Q207.39 62.90 208.48 60.36Q209.57 57.83 209.57 54.63Q209.57 51.27 208.44 48.74Q207.31 46.20 205.13 44.72Q202.94 43.24 199.82 43.24Q196.70 43.24 194.52 44.72Q192.33 46.20 191.20 48.74Q190.07 51.27 190.07 54.63Q190.07 57.83 191.16 60.36Q192.26 62.90 194.44 64.30Q196.62 65.70 199.82 65.70Z M246.00 77.40Q238.67 77.40 234.65 72.61Q230.63 67.81 230.63 57.90V32.94H244.83V58.29Q244.83 61.18 246.54 62.97Q248.26 64.77 251.15 64.77Q254.03 64.77 255.83 62.97Q257.62 61.18 257.62 58.14V32.94H271.82V76.0H260.58V57.90H261.36Q261.36 64.53 259.69 68.86Q258.01 73.19 254.73 75.30Q251.46 77.40 246.62 77.40Z M302.78 76.62Q295.76 76.62 291.59 74.91Q287.42 73.19 285.54 69.21Q283.67 65.24 283.67 58.45L283.75 21.71H296.85L296.78 58.84Q296.78 61.73 298.30 63.25Q299.82 64.77 302.70 64.77H308.63V76.62ZM277.43 43.24V32.94H308.63V43.24Z M318.30 76.0V32.94H332.5V76.0ZM312.84 43.24V32.94H332.5V43.24ZM324.15 29.51Q320.25 29.51 318.42 27.52Q316.59 25.53 316.59 22.41Q316.59 19.29 318.42 17.30Q320.25 15.32 324.08 15.32Q327.98 15.32 329.77 17.30Q331.56 19.29 331.56 22.41Q331.56 25.53 329.77 27.52Q327.98 29.51 324.15 29.51Z';
const LOGO_KWAT = 'M373.53 76.0 360.81 55.88H355.04L371.89 32.94H386.71L370.72 54.55V47.69L389.36 76.0ZM342.95 76.0V19.06H357.15V76.0Z M411.36 76.0 419.00 34.35H433.82L442.56 76.0H431.79L422.75 34.66H429.30L421.03 76.0ZM408.71 76.0 408.63 64.14H417.21L417.29 76.0ZM401.76 76.0 390.45 32.94H404.34L414.79 76.0ZM435.62 76.0 435.69 64.14H444.27L444.20 76.0ZM439.05 76.0 448.49 32.94H461.43L451.14 76.0Z M494.35 76.0V63.36H492.01V49.87Q492.01 46.91 490.64 45.46Q489.28 44.02 486.16 44.02Q484.68 44.02 481.79 44.10Q478.91 44.18 475.71 44.33Q472.51 44.49 469.86 44.64V32.79Q471.73 32.63 474.30 32.48Q476.88 32.32 479.65 32.24Q482.42 32.16 484.76 32.16Q491.39 32.16 496.03 34.11Q500.67 36.06 503.12 39.96Q505.58 43.86 505.58 49.87V76.0ZM480.7 77.09Q476.18 77.09 472.67 75.45Q469.16 73.82 467.17 70.73Q465.18 67.65 465.18 63.36Q465.18 58.53 467.75 55.52Q470.33 52.52 474.85 51.12Q479.37 49.71 485.22 49.71H493.57V57.05H485.22Q482.34 57.05 480.78 58.49Q479.22 59.93 479.22 62.35Q479.22 64.69 480.78 66.13Q482.34 67.58 485.22 67.58Q487.10 67.58 488.54 66.91Q489.98 66.25 490.92 64.61Q491.85 62.97 492.01 60.09L495.29 63.21Q494.90 67.65 493.14 70.73Q491.39 73.82 488.30 75.45Q485.22 77.09 480.7 77.09Z M535.61 76.62Q528.59 76.62 524.42 74.91Q520.25 73.19 518.37 69.21Q516.50 65.24 516.50 58.45L516.58 21.71H529.68L529.61 58.84Q529.61 61.73 531.13 63.25Q532.65 64.77 535.53 64.77H541.46V76.62ZM510.26 43.24V32.94H541.46V43.24Z';
function drawLogo(ctx, cx, top, h) {
  const k = h / 100, x0 = cx - LOGO_W * k / 2;
  ctx.save(); ctx.translate(x0, top); ctx.scale(k, k);
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(0, 0, 100, 100, 24); ctx.fill();
  ctx.strokeStyle = '#e9482c'; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.stroke(new Path2D('M38 41v-5a12 12 0 0 1 24 0v5'));
  ctx.fillStyle = '#e9482c'; ctx.fill(new Path2D('M30 37h40a7 7 0 0 1 7 7.4l-1.6 26A8 8 0 0 1 67.4 78H41l-12 10 2.3-10.4A8 8 0 0 1 24.6 70.4L23 44.4A7 7 0 0 1 30 37z'));
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 5.5; ctx.stroke(new Path2D('M39.5 56.5q10.5 9.5 21 0'));
  ctx.strokeStyle = ctx.fillStyle = '#ffc21a'; ctx.lineWidth = 2.6; ctx.globalAlpha = .75; ctx.beginPath(); ctx.arc(79, 23, 9.5, 0, 7); ctx.stroke();
  ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(79, 23, 5.2, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.fill(new Path2D(LOGO_BOUTI)); ctx.fillStyle = '#ffc21a'; ctx.fill(new Path2D(LOGO_KWAT));
  ctx.restore();
}
async function drawPoster(cv, s, mode) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, link = shopLink(s.handle);
  await document.fonts?.ready;
  const L = (en, fr) => mode === 'fr' ? fr : mode === 'en' ? en : fr + ' · ' + en;
  ctx.fillStyle = '#fff8f2'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#e9482c'; ctx.fillRect(0, 0, W, 360);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  drawLogo(ctx, W / 2, 48, 70); ctx.fillStyle = '#fff';
  let size = 120; ctx.font = `800 ${size}px Sora, sans-serif`;
  while (ctx.measureText(s.name).width > W - 140 && size > 56) { size -= 6; ctx.font = `800 ${size}px Sora, sans-serif`; }
  ctx.fillText(s.name, W / 2, 250);
  ctx.font = '600 40px Inter, sans-serif'; ctx.globalAlpha = .92; ctx.fillText(`${s.hood}, ${s.city}`, W / 2, 315); ctx.globalAlpha = 1;
  ctx.fillStyle = '#1d140e'; ctx.font = '800 72px Sora, sans-serif';
  if (mode === 'both') { ctx.fillText('Scanne pour commander', W / 2, 470); ctx.font = '700 48px Sora, sans-serif'; ctx.fillStyle = '#6b5a4e'; ctx.fillText('Scan to order', W / 2, 540); }
  else ctx.fillText(L('Scan to order', 'Scanne pour commander'), W / 2, 500);
  // QR code
  const qr = qrcode(0, 'M'); qr.addData(link); qr.make();
  const n = qr.getModuleCount(), box = 760, cell = Math.floor(box / (n + 8)), real = cell * (n + 8), x0 = (W - real) / 2, y0 = 600;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(x0 - 10, y0 - 10, real + 20, real + 20, 28); ctx.fill();
  ctx.strokeStyle = '#1d140e'; ctx.lineWidth = 6; ctx.stroke();
  ctx.fillStyle = '#1d140e';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(x0 + (c + 4) * cell, y0 + (r + 4) * cell, cell, cell);
  let y = y0 + real + 90;
  ctx.font = '700 40px Inter, sans-serif'; ctx.fillStyle = '#e9482c';
  let lt = link.replace(/^https?:\/\//, ''), ls = 40;
  while (ctx.measureText(lt).width > W - 120 && ls > 24) { ls -= 2; ctx.font = `700 ${ls}px Inter, sans-serif`; }
  ctx.fillText(lt, W / 2, y);
  y += 80; ctx.fillStyle = '#1d140e'; ctx.font = '600 38px Inter, sans-serif';
  const pct = s.deposit_percent || 20;
  const lines = mode === 'both'
    ? [`Acompte ${pct} % par MoMo / Orange Money · livraison à moto`, `${pct}% deposit by MoMo / Orange Money · moto delivery`]
    : [L(`${pct}% deposit by MoMo / Orange Money`, `Acompte ${pct} % par MoMo / Orange Money`), L('Moto delivery · track your order', 'Livraison à moto · suivi de commande')];
  for (const ln of lines) { let fs = 38; ctx.font = `600 ${fs}px Inter, sans-serif`; while (ctx.measureText(ln).width > W - 120 && fs > 24) { fs -= 2; ctx.font = `600 ${fs}px Inter, sans-serif`; } ctx.fillText(ln, W / 2, y); y += 58; }
  if (s.phone) { ctx.font = '700 40px Inter, sans-serif'; ctx.fillText('WhatsApp +' + waNumber(s.phone).replace(/^(237)(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1 $2 $3 $4 $5 $6'), W / 2, y + 10); }
  ctx.fillStyle = '#ffc21a'; ctx.fillRect(0, H - 40, W, 40);
  ctx.textAlign = 'left';
}

/* orders */
function viewOrders() {
  const v = $('view');
  const stepOf = o => STATUS.indexOf(o.status);
  const next = o => ({
    deposit_pending: o.pay_mode === 'protected' ? `<span class="small muted">${sellerEscrow(o)}</span><button class="ghost" data-st="cancelled" data-id="${o.id}">${t('cancel')}</button>` : `<button class="ok" data-st="deposit_paid" data-id="${o.id}">${t('depReceived')}</button><button class="ghost" data-st="cancelled" data-id="${o.id}">${t('cancel')}</button>`,
    deposit_paid: `<button data-st="packed" data-id="${o.id}">${t('markPacked')}</button><button class="ghost" data-st="cancelled" data-id="${o.id}">${t('cancel')}</button>`,
    packed: `<button class="sun" data-rider="${o.id}">${t('bookRider')}</button>`,
    rider_booked: `<button data-st="delivered" data-id="${o.id}">${t('markDelivered')}</button>`,
    delivered: `<span class="pill ok">${t('s_delivered')}</span>`,
    cancelled: `<span class="pill">${t('cr_' + (o.cancel_reason || 'seller'))}</span>${o.cancel_reason === 'expired' && o.pay_mode !== 'protected' ? `<button class="ghost" data-st="deposit_paid" data-id="${o.id}">${t('revive')}</button>` : ''}`
  })[o.status];
  const canBlock = o => ['deposit_pending','deposit_paid','packed'].includes(o.status);
  v.innerHTML = `<div class="row" style="justify-content:space-between"><div><h2>${t('tab_orders')}</h2><p class="muted small">${t('ordersText')}</p></div><button class="ghost" id="o-refresh">${t('refresh')}</button></div>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))">${me.orders.map(o => `<div class="card order">
      <div class="top"><div><strong>${esc(o.product_name)}</strong>${o.variant_label ? ` <span class="pill">${esc(o.variant_label)}</span>` : ''}<div class="small muted">${esc(o.buyer_name)}${isCmMobile(o.buyer_phone) ? '' : ' (' + t('abroad') + ')'} · ${esc(o.hood)} · <code>${esc(o.tracking_code)}</code></div>${o.recipient_name ? `<div class="small">${t('deliverTo')} <strong>${esc(o.recipient_name)}</strong>, <a href="${esc(waLink(o.recipient_phone, t('waRecipient', { name: o.recipient_name, buyer: o.buyer_name, product: o.product_name })))}" target="_blank" rel="noopener">+237 ${esc(o.recipient_phone)}</a></div>` : ''}</div><span class="pill ${o.status === 'delivered' ? 'ok' : ''}">${t('s_' + o.status)}</span></div>
      ${o.status !== 'cancelled' ? `<div class="steps">${STATUS.map((_, i) => `<div class="${i <= stepOf(o) ? 'done' : ''}"></div>`).join('')}</div>` : ''}
      ${o.pay_mode === 'protected' && o.escrow_status && o.escrow_status !== 'awaiting_payment' ? `<div class="prot-line"><span class="pill ${['released', 'paid_out'].includes(o.escrow_status) ? 'ok' : o.escrow_status === 'held' ? '' : 'sun'}">${IC('verified', 'style="width:13px;height:13px"')} Boutikwat</span> ${sellerEscrow(o)}</div>` : ''}
      <div class="small">${o.pay_mode === 'protected' ? A('Price', 'Prix') + ' ' + fmt(o.price - o.discount) + ' · ' + PAY[o.pay_method] : t('orderMoney', { dep: fmt(o.deposit), pay: PAY[o.pay_method], bal: fmt(o.price - o.discount - o.deposit) })}${o.discount ? ' · ' + t('discount') + ' ' + fmt(o.discount) : ''}${o.rider_name ? ' · ' + t('rider') + ' ' + esc(o.rider_name) : ''}</div>
      ${o.status === 'deposit_pending' ? `<div class="small muted">${o.pay_mode === 'protected' ? A(`Cancels automatically at ${new Date(new Date(o.created_at).getTime() + 4 * 36e5).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })} if the buyer hasn’t paid`, `Annulée automatiquement à ${new Date(new Date(o.created_at).getTime() + 4 * 36e5).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })} si le client n’a pas payé`) : t('expiresAt', { time: new Date(new Date(o.created_at).getTime() + 4 * 36e5).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) })}</div>` : ''}
      <div class="small muted">${new Date(o.created_at).toLocaleString(loc(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="row">${next(o)}${canBlock(o) ? `<button class="ghost" data-block="${o.id}" style="min-height:36px;font-size:13px">${t('block')}</button>` : ''}<a class="small" target="_blank" rel="noopener" href="${esc(waLink(o.buyer_phone, t('waBuyer', { name: o.buyer_name, product: o.product_name, link: trackLink(o.tracking_code) })))}">${t('msgBuyer')}</a></div>
    </div>`).join('') || `<div class="empty">${t('noOrders')}</div>`}</div>`;
  $('o-refresh').onclick = () => renderDashboard();
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.st) {
      if (b.dataset.st === 'cancelled' && !(await confirmBox(t('cancelConfirm')))) return;
      b.disabled = true;
      const { error } = await sb.rpc('set_order_status', { p_order: b.dataset.id, p_status: b.dataset.st });
      if (error) alertBox(errText(error)); renderDashboard();
    }
    if (b.dataset.rider) riderDialog(b.dataset.rider);
    if (b.dataset.block) {
      if (!(await confirmBox(t('blockConfirm')))) return;
      const { error } = await sb.rpc('block_buyer', { p_order: b.dataset.block });
      if (error) alertBox(errText(error)); renderDashboard();
    }
  };
  pollT = setInterval(async () => { const n = me.orders.length; await load(['orders']); if (me.orders.length !== n && me.tab === 'orders') renderDashboard(); }, 30000);
}
function riderDialog(id) {
  const f = $('dlg-form');
  f.innerHTML = `<h3>${t('bookRider')}</h3><p class="small muted">${t('riderText')}</p>
    <label for="r-name">${t('riderName')}</label><input id="r-name" required maxlength="60">
    <label for="r-fare">${t('riderFare')}</label><input id="r-fare" type="number" min="0" step="100" value="1000">
    <label>${t('whoPays')}</label>
    <div class="pay-opts"><label><input type="radio" name="rpb" value="seller" checked>${t('paidMe')}</label><label><input type="radio" name="rpb" value="buyer">${t('paidBuyer')}</label></div>
    <p class="err" id="r-err"></p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="r-x">${t('close')}</button><button type="submit">${t('confirm')}</button></div>`;
  $('r-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.rpc('set_order_status', { p_order: id, p_status: 'rider_booked', p_rider: $('r-name').value.trim(), p_fare: +$('r-fare').value || 0, p_rider_paid_by: f.querySelector('input[name=rpb]:checked').value });
    if (error) { $('r-err').textContent = errText(error); return; }
    $('dlg').close(); renderDashboard();
  };
  $('dlg').showModal();
}
function confirmBox(msg) {
  return new Promise(res => {
    const f = $('dlg-form');
    f.innerHTML = `<p>${esc(msg)}</p><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="cf-no">${t('back')}</button><button type="button" id="cf-yes">${t('confirm')}</button></div>`;
    $('cf-no').onclick = () => { $('dlg').close(); res(false); };
    $('cf-yes').onclick = () => { $('dlg').close(); res(true); };
    f.onsubmit = e => e.preventDefault();
    $('dlg').showModal();
  });
}
function alertBox(msg) { confirmBox(msg); }

/* ---------- finances ---------- */
const dlaToday = () => new Date().toLocaleString('en-CA', { timeZone: 'Africa/Douala' }).slice(0, 10);
const D = s => new Date(s + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
function pStart(p, s) {
  const d = D(s), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (p === 'week') return addDays(s, -((d.getUTCDay() + 6) % 7));
  if (p === 'month') return iso(new Date(Date.UTC(y, m, 1)));
  if (p === 'quarter') return iso(new Date(Date.UTC(y, m - (m % 3), 1)));
  return iso(new Date(Date.UTC(y, 0, 1)));
}
function pShift(p, start, n) {
  if (p === 'week') return addDays(start, 7 * n);
  const d = D(start), k = { month: 1, quarter: 3, year: 12 }[p];
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k * n, 1)));
}
function pLabel(p, s) {
  const d = D(s);
  if (p === 'week') return d.toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  if (p === 'month') return d.toLocaleDateString(loc(), { month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (p === 'quarter') return (lang === 'fr' ? 'T' : 'Q') + (Math.floor(d.getUTCMonth() / 3) + 1) + ' ' + d.getUTCFullYear();
  return String(d.getUTCFullYear());
}
const ZERO = { orders: 0, sales: 0, deposits: 0, cash: 0, cogs: 0, missing_cost: 0, rider_costs: 0, expenses: 0, profit: 0 };
const sumRows = rows => (rows || []).reduce((a, r) => { const o = { ...a }; for (const k in ZERO) o[k] += r[k] || 0; return o; }, { ...ZERO });
async function fin(from, to, bucket) { const { data, error } = await sb.rpc('my_finances', { p_from: from, p_to: to, p_bucket: bucket }); if (error) throw error; return data || []; }
const numOrNull = v => v === '' || v == null ? null : Math.max(0, Math.round(+v));
const PROD_CATS = ['fashion', 'beauty', 'phones', 'food', 'home', 'kids', 'sports', 'other'];
// Suggest a category from words in the product name (seller can still change it).
const CAT_WORDS = {
  fashion: 'robe dress jupe skirt pagne ankara wax kaba chemise shirt pantalon trousers jean jeans veste jacket chaussure chaussures shoe shoes basket baskets sneaker sneakers sandale sandales talon talons sac bag bags montre montres watch watches bijou bijoux jewelry jewellery collier necklace bracelet bague ring boucle earrings lunettes sunglasses ceinture belt casquette cap chapeau hat bob friperie thrift tshirt t-shirt',
  beauty: 'perruque perruques wig wigs meche meches greffage tissage weave hair cheveux creme cream lotion parfum perfume maquillage makeup rouge lipstick vernis nail ongles savon soap beurre karite shea huile oil gloss mascara cils lashes',
  phones: 'telephone phone iphone samsung tecno infinix itel android chargeur charger ecouteur ecouteurs earphones airpods casque headphones powerbank batterie battery ordinateur laptop pc tablette tablet tv television enceinte speaker cable coque case',
  food: 'gateau cake beignet beignets puff jus juice repas meal plat ndole eru poulet chicken poisson fish pain bread biscuit cookie chocolat chocolate pizza burger sandwich miel honey epice spice farine flour riz rice plantain',
  home: 'matelas mattress drap draps bedsheet rideau rideaux curtain chaise chair table canape sofa decor decoration casserole pot marmite plat plate tasse cup verre glass couverts cuisine kitchen lampe lamp',
  kids: 'bebe baby enfant enfants kid kids jouet jouets toy toys couche couches diaper biberon poussette stroller',
  sports: 'sport ballon ball football foot basketball maillot jersey crampons boots survetement tracksuit haltere halteres dumbbell gym fitness yoga velo bike raquette',
};
function guessCat(name) {
  const w = ' ' + String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]+/g, ' ') + ' ';
  for (const [c, words] of Object.entries(CAT_WORDS)) if (words.split(' ').some(x => w.includes(' ' + x + ' '))) return c;
  return null;
}
const EXP_CATS = ['stock', 'transport', 'packaging', 'data', 'rent', 'other'];

async function viewMoney() {
  const v = $('view');
  if (!me.products) await load(['products']);
  me.money = me.money || { period: 'month', back: 0, hist: 'week' };
  const M = me.money, today = dlaToday();
  const cur0 = pShift(M.period, pStart(M.period, today), M.back);
  const from = cur0, to = M.back === 0 ? today : addDays(pShift(M.period, cur0, 1), -1);
  const pFrom = pShift(M.period, cur0, -1), pTo = addDays(cur0, -1);
  if (!isPaid()) { if (!['week', 'month'].includes(M.period)) M.period = 'month'; if (!['week', 'month'].includes(M.hist)) M.hist = 'week'; }
  const N = isPaid() ? { week: 12, month: 12, quarter: 8, year: 5 }[M.hist] : 3;
  const hFrom = pShift(M.hist, pStart(M.hist, today), -(N - 1));
  v.innerHTML = `<p class="muted">…</p>`;
  let cur, prev, hist, exps;
  try {
    [cur, prev, hist] = await Promise.all([fin(from, to, M.period).then(sumRows), fin(pFrom, pTo, M.period).then(sumRows), fin(hFrom, today, M.hist)]);
    ({ data: exps } = await sb.from('expenses').select('*').eq('shop_id', me.shop.id).gte('spent_on', from).lte('spent_on', to).order('spent_on', { ascending: false }));
  } catch (e) { v.innerHTML = `<p class="err">${esc(errText(e))}</p>`; return; }
  const chg = (a, b) => b === 0 ? '' : `<span class="small" style="color:${a >= b ? 'var(--ok)' : 'var(--coral)'}">${a >= b ? '▲' : '▼'} ${Math.abs(Math.round((a - b) / Math.abs(b) * 100))}% ${t('vsPrev')}</span>`;
  const margin = cur.sales ? Math.round(cur.profit / cur.sales * 100) : 0;
  const maxB = Math.max(1, cur.sales);
  const brk = [[t('fSales'), cur.sales, 'var(--ok)'], [t('fCogs'), -cur.cogs, 'var(--mute)'], [t('fRiders'), -cur.rider_costs, 'var(--mute)'], [t('fExpenses'), -cur.expenses, 'var(--mute)'], [t('fProfit'), cur.profit, cur.profit >= 0 ? 'var(--coral)' : '#b00020']];
  // fill history buckets
  const byB = Object.fromEntries((hist || []).map(r => [r.bucket, r]));
  const buckets = []; for (let i = 0; i < N; i++) { const b = pShift(M.hist, hFrom, i); buckets.push({ b, ...ZERO, ...(byB[b] || {}) }); }
  const hMax = Math.max(1, ...buckets.map(r => Math.max(r.sales, Math.abs(r.profit))));
  const periodName = t('per_' + M.period + (M.back ? '_last' : ''));
  v.innerHTML = `
    <div class="row" style="justify-content:space-between;align-items:flex-end">
      <div><h2>${t('tab_money')}</h2><p class="muted small">${t('moneyText')}</p></div>
      <button class="ghost" id="m-csv" ${isPaid() ? '' : `title="${t('proOnly')}"`}>${t('downloadCsv')}${isPaid() ? '' : ' · Pro'}</button></div>
    <div class="row" style="margin:6px 0 16px" role="group" aria-label="${t('period')}">
      ${['week','month','quarter','year'].map(p => { const lock = !isPaid() && !['week','month'].includes(p); return `<button class="${M.period === p ? 'sun' : 'ghost'}" data-per="${p}" ${lock ? `data-lock="1" title="${t('proOnly')}"` : ''}>${t('per_' + p)}${lock ? ' · Pro' : ''}</button>`; }).join('')}
      <button class="ghost" data-back="${M.back ? 0 : -1}">${M.back ? t('backToCurrent') : t('previousOne')}</button>
    </div>
    <p class="small muted">${esc(periodName)}: ${D(from).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} – ${D(to).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr))">
      <div class="card"><span class="small muted">${t('fSales')}</span><div class="price" style="font-size:26px">${fmt(cur.sales)}</div>${chg(cur.sales, prev.sales)}<div class="small muted">${t('nOrders', { n: cur.orders })}</div></div>
      <div class="card"><span class="small muted">${t('fProfit')}</span><div class="price" style="font-size:26px;color:${cur.profit >= 0 ? 'var(--ink)' : '#b00020'}">${fmt(cur.profit)}</div>${chg(cur.profit, prev.profit)}<div class="small muted">${t('margin', { n: margin })}</div></div>
      <div class="card"><span class="small muted">${t('moneyIn')}</span><div class="small" style="margin-top:6px">${t('viaMomo')}: <strong>${fmt(cur.deposits)}</strong></div><div class="small">${t('viaCash')}: <strong>${fmt(cur.cash)}</strong></div></div>
    </div>
    ${cur.missing_cost ? `<p class="small" style="background:light-dark(#fff2c8,#3a2f0c);padding:10px 12px;border-radius:12px;margin-top:12px">${t('missingCost', { n: cur.missing_cost })} <button type="button" class="linkish" id="m-fixcost" style="font-weight:700">${t('fixNow')}</button></p>` : ''}
    <div class="grid2" style="margin-top:18px">
      <div class="card"><h3>${t('whereMoneyWent')}</h3>
        <div class="lb">${brk.map(([l, val, c]) => `<div><div class="row small" style="justify-content:space-between"><span>${l}</span><strong>${val < 0 ? '−' : ''}${fmt(Math.abs(val))}</strong></div><div class="bar" style="height:10px"><i style="width:${Math.min(100, Math.abs(val) / maxB * 100)}%;background:${c}"></i></div></div>`).join('')}</div></div>
      <div class="card"><div class="row" style="justify-content:space-between"><h3>${t('history')}</h3>
          <select id="m-hist" style="width:auto">${(isPaid() ? ['week','month','quarter','year'] : ['week','month']).map(h => `<option value="${h}" ${M.hist === h ? 'selected' : ''}>${t('hist_' + h)}</option>`).join('')}</select></div>
        <div class="row small muted" style="gap:14px;margin-bottom:6px"><span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--mute);margin-right:4px"></i>${t('fSales')}</span><span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:var(--coral);margin-right:4px"></i>${t('fProfit')}</span></div>
        <div class="lb">${buckets.slice().reverse().map(r => `<div class="small"><div class="row" style="justify-content:space-between"><span>${esc(pLabel(M.hist, r.b))}</span><span>${fmt(r.sales)} · <strong style="color:${r.profit < 0 ? '#b00020' : 'var(--ink)'}">${fmt(r.profit)}</strong></span></div>
          <div class="bar" style="height:6px"><i style="width:${r.sales / hMax * 100}%;background:var(--mute)"></i></div><div class="bar" style="height:6px;margin-top:2px;background:transparent"><i style="width:${Math.abs(r.profit) / hMax * 100}%;background:${r.profit < 0 ? '#b00020' : 'var(--coral)'}"></i></div></div>`).join('')}</div></div>
    </div>
    <div class="card" style="margin-top:18px"><h3>${t('cogsTitle')}</h3><p class="small muted">${t('cogsHelp')}</p>
      <div class="lb" id="m-cogs">${me.products.length ? me.products.map(p => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) 130px"><div><strong>${esc(p.name)}</strong><div class="small muted">${t('sellsFor', { p: fmt(p.price) })}${p.cost_price != null && p.price ? ' · ' + t('marginEach', { m: fmt(p.price - p.cost_price) }) : ''}</div></div>
        <input type="number" min="0" step="50" value="${p.cost_price ?? ''}" placeholder="${t('costPh')}" data-cogs="${p.id}" aria-label="${t('costPrice')} ${esc(p.name)}"></div>`).join('') : `<p class="small muted">${t('noProducts')}</p>`}</div>
      <p class="small muted" id="m-cogs-msg" aria-live="polite"></p></div>
    <div class="grid2" style="margin-top:18px">
      <form class="card" id="ex"><h3>${t('addExpense')}</h3>
        <div class="grid2" style="gap:10px"><div><label for="ex-amt">${t('amountF')}</label><input id="ex-amt" type="number" min="1" step="50" required></div>
          <div><label for="ex-date">${t('date')}</label><input id="ex-date" type="date" required value="${today}" max="${today}"></div></div>
        <label for="ex-cat">${t('category')}</label><select id="ex-cat">${EXP_CATS.filter(c => c !== 'stock').map(c => `<option value="${c}">${t('cat_' + c)}</option>`).join('')}</select>
        <p class="small muted">${t('noStockExpense')}</p>
        <label for="ex-note">${t('note')}</label><input id="ex-note" maxlength="120" placeholder="${t('optional')}">
        <p class="small muted">${t('stockNote')}</p>
        <p class="err" id="ex-err"></p><button type="submit">${t('addExpense')}</button></form>
      <div class="card"><h3>${t('expensesIn', { p: esc(periodName) })}</h3>
        <div class="lb">${(exps || []).map(x => `<div class="lb-row"><span class="n" style="font-size:13px">${esc(D(x.spent_on).toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: 'UTC' }))}</span><div><strong>${esc(t('cat_' + x.category))}</strong>${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}</div><div class="row" style="gap:6px"><strong>${fmt(x.amount)}</strong><button class="ghost" data-delx="${x.id}" aria-label="${t('remove')}" style="min-height:36px;padding:0 10px">×</button></div></div>`).join('') || `<div class="empty small">${t('noExpenses')}</div>`}</div></div>
    </div>`;
  v.onchange = e => { if (e.target.dataset.cogs) saveCogs(e.target); };
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.lock || (b.id === 'm-csv' && !isPaid())) { alertBox(t('proOnlyLong')); return; }
    if (b.dataset.per) { M.period = b.dataset.per; M.back = 0; viewMoney(); }
    if (b.dataset.back) { M.back = +b.dataset.back; viewMoney(); }
    if (b.dataset.delx) { if (!(await confirmBox(t('deleteExpense')))) return; await sb.from('expenses').delete().eq('id', b.dataset.delx); viewMoney(); }
    if (b.id === 'm-csv') downloadCsv(from, to);
    if (b.id === 'm-fixcost') return fixCostDialog(from, to);
  };
  $('m-hist').onchange = e => { M.hist = e.target.value; viewMoney(); };
  $('ex').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('expenses').insert({ shop_id: me.shop.id, amount: +$('ex-amt').value, spent_on: $('ex-date').value, category: $('ex-cat').value, note: $('ex-note').value.trim() || null });
    if (error) { $('ex-err').textContent = errText(error); return; }
    viewMoney();
  };
}
async function downloadCsv(from, to) {
  const q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
  const { data: os } = await sb.from('orders').select('delivered_at,tracking_code,product_name,variant_label,price,discount,deposit,pay_method,unit_cost,rider_fare,rider_paid_by').eq('shop_id', me.shop.id).eq('status', 'delivered')
    .gte('delivered_at', from + 'T00:00:00+01:00').lt('delivered_at', addDays(to, 1) + 'T00:00:00+01:00').order('delivered_at');
  const { data: xs } = await sb.from('expenses').select('spent_on,category,amount,note').eq('shop_id', me.shop.id).gte('spent_on', from).lte('spent_on', to).order('spent_on');
  const rows = [[t('date'), t('csvType'), t('csvItem'), t('fSales'), t('fCogs'), t('fRiders'), t('fExpenses'), t('fProfit'), t('csvDetail')]];
  for (const o of os || []) {
    const sale = o.price - o.discount, cost = o.unit_cost || 0, rider = o.rider_paid_by === 'seller' ? (o.rider_fare || 0) : 0;
    rows.push([new Date(o.delivered_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Douala' }), t('csvSale'), o.product_name + (o.variant_label ? ' (' + o.variant_label + ')' : ''), sale, cost, rider, 0, sale - cost - rider, o.tracking_code + (o.unit_cost == null ? ' · ' + t('csvNoCost') : '')]);
  }
  for (const x of xs || []) rows.push([x.spent_on, t('csvExpense'), t('cat_' + x.category), 0, 0, 0, x.amount, -x.amount, x.note || '']);
  const csv = '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `boutikwat-${slug(me.shop.name)}-${from}-${to}.csv`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* drops */
function viewDrops() {
  const v = $('view');
  v.innerHTML = `<div class="grid2"><div><h2>${t('tab_drops')}</h2><p class="muted small">${t('dropsText')}</p>
    <div class="lb">${me.drops.map(d => `<div class="lb-row"><span class="n">•</span><div><strong>${esc(d.name)}</strong><div class="small muted">${new Date(d.starts_at).toLocaleString(loc(), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${t('watchers', { n: d.watchers })}</div></div><button class="ghost" data-del="${d.id}">${t('cancel')}</button></div>`).join('') || `<div class="empty">${t('noDrops')}</div>`}</div></div>
    <form class="card" id="dr"><h3>${t('newDrop')}</h3>
      <label for="d-name">${t('dropName')}</label><input id="d-name" required minlength="2" maxlength="60" placeholder="${t('phDrop')}">
      <label for="d-at">${t('dropAt')}</label><input id="d-at" type="datetime-local" required>
      <p class="err" id="d-err"></p><button type="submit" class="sun">${t('schedule')}</button></form></div>`;
  $('dr').onsubmit = async e => {
    e.preventDefault();
    const at = new Date($('d-at').value);
    if (!(at > new Date())) { $('d-err').textContent = t('e_future'); return; }
    const { error } = await sb.from('drops').insert({ shop_id: me.shop.id, name: $('d-name').value.trim(), starts_at: at.toISOString() });
    if (error) { $('d-err').textContent = errText(error); return; }
    renderDashboard();
  };
  v.onclick = async e => { const b = e.target.closest('[data-del]'); if (b) { await sb.from('drops').delete().eq('id', b.dataset.del); renderDashboard(); } };
}

/* leaderboard + streak */
async function viewLeader() {
  const v = $('view'), s = me.shop, st = me.stats;
  v.innerHTML = `<p class="muted">…</p>`;
  const { data } = await sb.rpc('leaderboard', { p_city: s.city, p_hood: s.hood });
  const rows = data || [], max = Math.max(1, ...rows.map(r => r.total));
  const days = new Set(st.delivered_days || []);
  const dayKey = d => { const x = new Date(d.toLocaleString('en-US', { timeZone: 'Africa/Douala' })); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  v.innerHTML = `<div class="grid2"><div><h2>${t('lbTitle', { hood: esc(s.hood) })}</h2><p class="muted small">${t('lbText')}</p>
    <div class="lb">${rows.map((r, i) => `<div class="lb-row ${r.handle === s.handle ? 'me' : ''}"><span class="n">${i + 1}</span><div><strong>${esc(r.shop_name)}</strong>${r.handle === s.handle ? ` <span class="pill">${t('you')}</span>` : ''}<div class="bar"><i style="width:${r.total / max * 100}%"></i></div></div><strong>${fmt(r.total)}</strong></div>`).join('')}</div>
    <p class="small muted">${rows.length < 2 ? t('lbAlone') : ''}</p></div>
    <div class="card"><h3>${t('streakTitle')}</h3><p class="small muted">${t('streakText')}</p>
      <div class="dots">${[6,5,4,3,2,1,0].map(i => { const d = new Date(Date.now() - i * 864e5); return `<span class="${days.has(dayKey(d)) ? 'on' : ''}">${d.toLocaleDateString(loc(), { weekday: 'narrow' })}</span>`; }).join('')}</div>
      <span class="pill ${st.streak >= 7 ? 'ok' : ''}">${st.streak >= 7 ? t('hotEarned') : t('hotLeft', { n: 7 - st.streak })}</span></div></div>`;
}

async function saveCogs(inp) {
  const id = inp.dataset.cogs, val = inp.value === '' ? null : Math.max(0, Math.round(+inp.value));
  const { data, error } = await sb.rpc('set_product_cost', { p_product: id, p_cost: val, p_fill_past: true });
  if (error) { $('m-cogs-msg').textContent = errText(error); return; }
  const p = me.products.find(x => x.id === id); if (p) p.cost_price = val;
  $('m-cogs-msg').textContent = data ? t('costSavedPast', { n: data }) : t('saved');
  if (data) setTimeout(() => renderDashboard(), 900);
}
async function fixCostDialog(from, to) {
  const f = $('dlg-form');
  const { data: os } = await sb.from('orders').select('id,tracking_code,product_name,variant_label,price,discount,delivered_at').eq('shop_id', me.shop.id).eq('status', 'delivered').is('unit_cost', null)
    .gte('delivered_at', from + 'T00:00:00+01:00').lte('delivered_at', to + 'T23:59:59+01:00').order('delivered_at', { ascending: false }).limit(100);
  f.innerHTML = `<h3>${t('fixCostTitle')}</h3><p class="small muted">${t('fixCostHelp')}</p>
    <div class="lb">${(os || []).map(o => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) 120px"><div><strong>${esc(o.product_name)}</strong>${o.variant_label ? ` <span class="pill">${esc(o.variant_label)}</span>` : ''}<div class="small muted">${esc(o.tracking_code)} · ${fmt(o.price - o.discount)}</div></div>
      <input type="number" min="0" step="50" placeholder="${t('costPh')}" data-ocost="${o.id}" aria-label="${t('costPrice')} ${esc(o.tracking_code)}"></div>`).join('') || `<p class="small muted">${t('allCostsIn')}</p>`}</div>
    <p class="err" id="fc-err"></p>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="ghost" id="fc-x">${t('close')}</button><button type="submit">${t('save')}</button></div>`;
  $('fc-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    for (const i of f.querySelectorAll('[data-ocost]')) {
      if (i.value === '') continue;
      const { error } = await sb.rpc('set_order_cost', { p_order: i.dataset.ocost, p_cost: Math.max(0, Math.round(+i.value)) });
      if (error) { $('fc-err').textContent = errText(error); return; }
    }
    $('dlg').close(); renderDashboard();
  };
  $('dlg').showModal();
}
const PLANS = [
  { k: 'free', price: 0, feats: ['pf_products10', 'pf_cards', 'pf_orders', 'pf_fin_basic', 'pf_listed', 'pf_drop1'] },
  { k: 'pro', price: 2500, feats: ['pf_products50', 'pf_fin_full', 'pf_csv', 'pf_boost', 'pf_drop3', 'pf_badge_pro'] },
  { k: 'premium', price: 5000, feats: ['pf_unlimited', 'pf_all_pro', 'pf_featured', 'pf_top', 'pf_gift', 'pf_drop10', 'pf_support'] }];

/* grow: referrals + plan */
async function viewGrow() {
  const v = $('view');
  const { data } = await sb.from('referral_codes').select('code,uses').eq('shop_id', me.shop.id).order('uses', { ascending: false }).limit(20);
  v.innerHTML = `<h2 id="plans-h">${t('plansTitle')}</h2><p class="muted small">${t('plansTextPay')}</p>
    <div id="pay-status" aria-live="polite"></div>
    <div id="plans" class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr))"></div>
    <p class="small muted" id="pl-msg" aria-live="polite"></p>
    <div class="grid2" style="margin-top:26px"><div class="card"><h3>${t('refTitle')}</h3><p class="small">${t('refText')}</p>
      <div class="lb">${(data || []).map(r => `<div class="lb-row"><span class="n">${r.uses}</span><div><code>${esc(r.code)}</code><div class="small muted">${t('refUses', { n: r.uses })}</div></div><span></span></div>`).join('') || `<div class="empty small">${t('noRefs')}</div>`}</div></div>
    </div>`;
  const { data: reqs } = await sb.from('plan_requests').select('plan,created_at').eq('shop_id', me.shop.id).is('handled_at', null).order('created_at', { ascending: false }).limit(1);
  const cur = effPlan(me.shop), pending = reqs && reqs[0];
  const until = cur !== 'free' && me.shop.plan_until ? new Date(me.shop.plan_until).toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  $('plans').innerHTML = PLANS.map(P => `<div class="card" style="${P.k === 'premium' ? 'border:2px solid var(--coral)' : P.k === cur ? 'border:2px solid var(--ok)' : ''};display:flex;flex-direction:column">
      <div class="row" style="justify-content:space-between"><h3 style="margin:0">${planName(P.k)}</h3>${P.k === 'premium' ? `<span class="pill sun">${t('mostVisible')}</span>` : ''}</div>
      <div class="price" style="font-size:28px;margin:6px 0 0">${P.price ? fmt(P.price) : '0 FCFA'}</div><span class="small muted">${t('perMonth')}</span>
      <ul class="small" style="padding-left:18px;margin:12px 0;flex:1">${P.feats.map(f => `<li style="margin:4px 0">${t(f)}</li>`).join('')}</ul>
      ${P.k === cur ? `<span class="pill ok" style="align-self:flex-start;margin-bottom:8px">${t('current')}${until ? ' · ' + t('until', { d: until }) : ''}</span>` : ''}
      ${P.k === 'free' ? '' : P.k === cur ? (me.shop.auto_renew ? '' : `<button data-plan="${P.k}" class="ghost">${t('extendPlan')}</button>`)
        : (cur === 'premium' && P.k === 'pro') ? '' : pending && pending.plan === P.k && !me.payReady ? `<span class="pill sun" style="align-self:flex-start">${t('requestSent')}</span>`
        : `<button data-plan="${P.k}" class="${P.k === 'premium' ? '' : 'sun'}">${t('choosePlan', { p: planName(P.k) })}</button>`}</div>`).join('');
  $('plans').onclick = e => { const b = e.target.closest('[data-plan]'); if (b) payDialog(b.dataset.plan); };
  // card subscription + history
  const { data: pays } = await sb.from('payments').select('plan,months,amount,method,status,created_at,paid_at').eq('shop_id', me.shop.id).order('created_at', { ascending: false }).limit(6);
  $('pl-msg').insertAdjacentHTML('beforebegin', `${me.shop.auto_renew ? `<div class="card" style="margin-top:14px"><strong>${t('autoRenewOn', { p: planName(me.shop.plan) })}</strong><p class="small muted">${t('autoRenewHelp')}</p><button class="ghost" id="pl-cancel">${t('stopRenew')}</button></div>` : ''}
    ${(pays || []).length ? `<h3 style="margin-top:18px">${t('payHistory')}</h3><div class="lb">${pays.map(p => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) auto"><div><strong>${p.plan ? planName(p.plan) + ' · ' + t('monthsN', { n: p.months }) : t('tab_ads')}</strong><div class="small muted">${new Date(p.created_at).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' })} · ${t('pm_' + p.method)}</div></div>
      <div style="text-align:right"><strong>${fmt(p.amount)}</strong><div><span class="pill ${p.status === 'paid' ? 'ok' : ['failed', 'refunded'].includes(p.status) ? '' : 'sun'}">${t('ps_' + p.status)}</span></div></div></div>`).join('')}</div>` : ''}`);
  const pc = $('pl-cancel');
  if (pc) pc.onclick = async () => {
    if (!(await confirmBox(t('stopRenewConfirm')))) return;
    const r = await payCall({ action: 'cancel' });
    if (r.error) { $('pl-msg').textContent = payErr(r.error); return; }
    await refreshShop(); viewGrow();
  };
}
async function goPlans() { me.tab = 'grow'; await renderDashboard(); const h = $('plans-h'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
async function refreshShop() { const { data } = await sb.from('shops').select('*').eq('id', me.shop.id).single(); if (data) me.shop = data; }
async function payCall(body) {
  const { data, error } = await sb.functions.invoke('payments/checkout', { body });
  if (!error) return data || {};
  try { return await error.context.json(); } catch (e) { return { error: 'network' }; }
}
const payErr = c => t('pe_' + c) !== 'pe_' + c ? t('pe_' + c) : t('pe_other');
async function payDialog(plan) {
  if (!me.payCfg) { const c = await payCall({ action: 'config' }); me.payCfg = c && !c.error ? c : { card: null, mobile: null }; }
  const cfg = me.payCfg;
  const f = $('dlg-form'), price = { pro: 2500, premium: 5000 }[plan];
  const hasCard = me.shop.auto_renew && me.shop.stripe_subscription_id;
  f.innerHTML = `<h3>${t('payFor', { p: planName(plan) })}</h3>
    <fieldset style="border:0;padding:0;margin:0"><legend class="small muted" style="margin-bottom:6px">${t('payPlanWith')}</legend>
      ${(() => {
        // mobile money hidden while card payments are live and mobile money is still in test mode
        const adminOff = k => (cfg.off || []).includes(k);
        const off = k => (k === 'card' && hasCard) || (k !== 'card' && cfg.mobile_soon) || adminOff(k);
        const first = ['mtn', 'orange', 'card'].find(k => !off(k));
        return [['mtn', 'MTN MoMo'], ['orange', 'Orange Money'], ['card', t('pm_card')]].map(([k, n]) => `<label style="display:flex;gap:10px;align-items:center;color:var(--ink);margin:6px 0${off(k) ? ';opacity:.55' : ''}"><input type="radio" name="pm" value="${k}" ${k === first ? 'checked' : ''} style="width:auto;min-height:0" ${off(k) ? 'disabled' : ''}>${n}${adminOff(k) ? ` <span class="small muted">· ${t('payOff')}</span>` : k !== 'card' && cfg.mobile_soon ? ` <span class="small muted">· ${t('paySoon')}</span>` : ''}</label>`).join('');
      })()}</fieldset>
    <div id="pd-mm"><label for="pd-months">${t('payMonths')}</label><select id="pd-months">${[1, 3, 6, 12].map(m => `<option value="${m}">${t('monthsN', { n: m })} · ${fmt(price * m)}</option>`).join('')}</select>
      <label for="pd-phone">${t('payPhone')}</label><input id="pd-phone" type="tel" value="${esc(String(me.shop.phone || '').replace(/^\+?237/, ''))}" required>
      <p class="small muted">${t('payPhoneHelp')}</p></div>
    <div id="pd-card" hidden><p class="small">${cfg.card === 'flutterwave' ? t('payCardFlw') : t('payCardHelp', { p: fmt(price) })}</p></div>
    <p class="small muted" id="pd-flw" hidden>${t('payMobileFlw')}</p>
    <div class="sum" style="margin-top:10px"><div class="total"><span>${t('total')}</span><span id="pd-total">${fmt(price)}</span></div></div>
    <p class="err" id="pd-err"></p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="pd-x">${t('close')}</button><button type="submit" id="pd-go">${t('payNow')}</button></div>`;
  if (!f.querySelector('[name=pm]:checked')) { // nothing to pick (card already renewing, others off or not live yet)
    f.querySelector('#pd-mm').hidden = true; $('pd-go').disabled = true; $('pd-err').textContent = hasCard ? t('payMobileSoonOnly') : t('payNoneNow');
    $('pd-x').onclick = () => $('dlg').close(); $('dlg').showModal(); return;
  }
  const sync = () => {
    const m = f.querySelector('[name=pm]:checked').value, card = m === 'card', monthly = card && cfg.card !== 'flutterwave';
    $('pd-mm').hidden = monthly; $('pd-card').hidden = !card; $('pd-phone').required = !card;
    $('pd-phone').closest('div').querySelectorAll('#pd-phone, label[for=pd-phone], #pd-mm > p').forEach(el => el.hidden = card);
    $('pd-flw').hidden = card || cfg.mobile !== 'flutterwave';
    $('pd-total').textContent = fmt(monthly ? price : price * +$('pd-months').value) + (monthly ? ' ' + t('perMonth') : '');
  };
  f.onchange = sync; sync();
  $('pd-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    const method = f.querySelector('[name=pm]:checked').value;
    if (method !== 'card' && !isCmMobile($('pd-phone').value)) { $('pd-err').textContent = t('e_phone_cm'); return; }
    $('pd-go').disabled = true; $('pd-err').textContent = '';
    const r = await payCall({ action: 'start', plan, method, months: method === 'card' && cfg.card !== 'flutterwave' ? 1 : +$('pd-months').value, phone: $('pd-phone').value });
    if (r.error === 'not_configured') {
      await sb.rpc('request_plan', { p_plan: plan }); $('dlg').close(); await viewGrow();
      $('pl-msg').textContent = t('payNotReady', { p: planName(plan) }); return;
    }
    if (r.error) { $('pd-go').disabled = false; $('pd-err').textContent = payErr(r.error); return; }
    if (r.url) { location.href = r.url; return; }
    $('dlg').close(); waitForPayment(r.payment_id, method, plan);
  };
  $('dlg').showModal();
}
async function waitForPayment(id, method, plan, boost) {
  const box = () => $('pay-status');
  if (!box()) { me.tab = boost ? 'ads' : 'grow'; await renderDashboard(); }
  const show = (html, cls = '') => { const b = box(); if (b) b.innerHTML = `<div class="card ${cls}" style="margin:10px 0;border:2px solid var(--sun)">${html}</div>`; };
  show(`<strong>${method === 'card' || !method ? t('payConfirming') : t('payApprove', { m: method === 'mtn' ? 'MTN MoMo' : 'Orange Money' })}</strong><p class="small muted">${t('payWaitHelp')}</p>`);
  const started = Date.now();
  while (Date.now() - started < 4 * 60e3) {
    await new Promise(r => setTimeout(r, 4000));
    const r = await payCall({ action: 'check', payment_id: id });
    if (r.status === 'paid') { await refreshShop(); await renderDashboard(); show(`<strong>${boost ? t('boostDone') : t('payDone', { p: planName(r.plan || plan || effPlan(me.shop)) })}</strong>`); return; }
    if (r.status === 'failed') { show(`<strong>${t('payFailed')}</strong><p class="small muted">${t('payFailedHelp')}</p>`); return; }
  }
  show(`<strong>${t('payStillPending')}</strong><p class="small muted">${t('payStillHelp')}</p>`);
}
function planBanner(s) {
  const p = effPlan(s); if (p === 'free' || !s.plan_until || s.auto_renew) return '';
  const days = Math.ceil((new Date(s.plan_until) - new Date()) / 864e5); if (days > 5) return '';
  return `<div class="wrap"><div class="card" style="margin-top:12px;border:2px solid var(--sun);display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap">
    <span>${t('planEnding', { p: planName(p), n: days })}</span><button class="sun" id="plan-renew">${t('renew')}</button></div></div>`;
}

/* settings */
function viewSettings() {
  const v = $('view'), s = me.shop;
  v.innerHTML = `<form class="card" id="set" style="max-width:560px"><h3>${t('tab_settings')}</h3>
    <label for="st-name">${t('shopName')}</label><input id="st-name" required minlength="2" maxlength="60" value="${esc(s.name)}">
    <label for="st-phone">${t('waPhone')}</label><input id="st-phone" type="tel" required value="${esc(s.phone)}"><p class="small ${isCmMobile(s.phone) ? 'muted' : 'err'}">${isCmMobile(s.phone) ? t('phoneCmHint') : t('e_phone_cm')}</p>
    <div class="grid2" style="gap:10px"><div><label for="st-city">${t('city')}</label><select id="st-city">${CITIES.map(c => `<option value="${c}" ${c === s.city ? 'selected' : ''}>${c === 'Other' ? t('otherCity') : c}</option>`).join('')}</select></div>
      <div><label for="st-hood">${t('hood')}</label><input id="st-hood" required value="${esc(s.hood)}"></div></div>
    <label for="st-dep">${t('depositPct')}</label>${depSelect('st-dep', s.deposit_percent)}<p class="small muted">${t('depositHelp')}</p>
    <h3 style="margin-top:16px">${t('faresTitle')}</h3><p class="small muted">${t('faresHelp')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:10px">
      <div><label for="st-fh">${t('fareHood')}</label><input id="st-fh" type="number" min="0" step="100" value="${s.fare_hood ?? ''}" placeholder="${t('optional')}"></div>
      <div><label for="st-fc">${t('fareCity', { city: esc(s.city) })}</label><input id="st-fc" type="number" min="0" step="100" value="${s.fare_city ?? ''}" placeholder="${t('optional')}"></div>
      <div><label for="st-fo">${t('fareOther')}</label><input id="st-fo" type="number" min="0" step="100" value="${s.fare_other ?? ''}" placeholder="${t('optional')}"></div></div>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink)"><input id="st-listed" type="checkbox" style="width:auto;min-height:0" ${s.listed !== false ? 'checked' : ''}>${t('listedLabel')}</label>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink)"><input id="st-lb" type="checkbox" style="width:auto;min-height:0" ${s.show_on_leaderboard ? 'checked' : ''}>${t('showLb')}</label>
    <p class="small muted">${t('handleFixed', { link: shopLink(s.handle) })}</p>
    <p class="err" id="st-err"></p><button type="submit">${t('save')}</button></form>`;
  $('set').onsubmit = async e => {
    e.preventDefault();
    if (!isCmMobile($('st-phone').value)) { $('st-err').textContent = t('e_phone_cm'); return; }
    if (!depOk($('st-dep').value)) { $('st-err').textContent = t('e_dep'); return; }
    const { error } = await sb.from('shops').update({ name: $('st-name').value.trim(), phone: $('st-phone').value.trim(), city: $('st-city').value, hood: $('st-hood').value.trim(), show_on_leaderboard: $('st-lb').checked, listed: $('st-listed').checked, fare_hood: numOrNull($('st-fh').value), fare_city: numOrNull($('st-fc').value), fare_other: numOrNull($('st-fo').value), deposit_percent: +$('st-dep').value }).eq('id', s.id);
    if (error) { $('st-err').textContent = errText(error); return; }
    route();
  };
}

/* ---------- buyer home (browse) ---------- */
let H = null;
function renderLegal(kind) {
  const L = window.BAYAM_LEGAL, l = lang === 'fr' ? 'fr' : 'en';
  setMeta(({ terms: t('termsLink'), privacy: t('privacyLink'), contact: t('contactLink') })[kind] + ' · Boutikwat', '', '?' + kind);
  root.innerHTML = `<main class="wrap legal" style="max-width:760px">${L[kind][l]}${kind !== 'contact' ? `<p class="small muted" style="margin-top:24px">${L.updated[l]}</p>` : ''}</main>${footer()}`;
}
/* install as an app (Android/Chrome prompt; iPhone: Share > Add to Home Screen) */
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const canInstall = () => !isStandalone() && (installEvt || isIOS());
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-install]').forEach(b => b.hidden = false); });
window.addEventListener('appinstalled', () => { installEvt = null; document.querySelectorAll('[data-install]').forEach(b => b.hidden = true); });
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-install]')) return;
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => null); installEvt = null; document.querySelectorAll('[data-install]').forEach(b => b.hidden = true); }
  else if (isIOS()) alertBox(t(new URLSearchParams(location.search).has('admin') ? 'installIOSAdmin' : 'installIOS'));
});
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
const installBtn = () => `<button type="button" class="install-chip" data-install="1" ${canInstall() ? '' : 'hidden'}>${IC('plus', 'style="width:16px;height:16px"')} ${t('installApp')}</button>`;
function footer() {
  return `<footer class="site"><div class="wrap">${installBtn()}<a href="./">Boutikwat</a><a href="./#how">${t('howLink')}</a><a href="?sell">${t('startSelling')}</a><a href="?t=">${t('trackLink')}</a><a href="?fav">${t('favourites')}${favs().length ? ' (' + favs().length + ')' : ''}</a><a href="?gift">${t('giftLink')}</a><button type="button" class="linkish" data-rules="1">${t('rules')}</button><a href="?terms">${t('termsLink')}</a><a href="?privacy">${t('privacyLink')}</a><a href="?contact">${t('contactLink')}</a></div>
    <div class="wrap socials" aria-label="${t('followUs')}"><span class="small muted">${t('followUs')}</span>${SOCIALS.map(([name, url, path]) =>
      `<a href="${url}" target="_blank" rel="me noopener" aria-label="${name}" title="${name}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="${path}"/></svg></a>`).join('')}</div></footer>`;
}
/* Boutikwat's social accounts (shown in the footer) */
const SOCIALS = [
  ['Facebook', 'https://www.facebook.com/boutikwat', 'M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.6 1.6-1.6h1.7V4.4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.3H7.4V14h2.8v8h3.3z'],
  ['Instagram', 'https://www.instagram.com/boutikwat/', 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077'],
  ['X', 'https://x.com/boutikwat', 'M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z'],
  ['YouTube', 'https://www.youtube.com/@boutikwat', 'M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12a31 31 0 0 0 .5 4.8 3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9l5.8 3.1-5.8 3.1z'],
];
// One review: stars out of 5, name, date, text and the seller's answer.
const starsOf = n => '★'.repeat(n) + '<span class="st-off">' + '★'.repeat(5 - n) + '</span>';
function reviewHtml(r) {
  return `<div class="review"><span class="stars" aria-label="${r.rating}/5">${starsOf(r.rating)}</span> <strong>${esc(r.buyer_name)}</strong> <span class="small muted">· ${dd(r.created_at)}</span>
    ${r.body ? `<div class="small">${esc(r.body)}</div>` : ''}${r.reply ? `<div class="rev-reply small"><b>${t('sellerReply')}</b> ${esc(r.reply)}</div>` : ''}</div>`;
}
// Shop ratings on product cards: cards carry data-rs="<shop id>"; filled in once per shop, whatever page drew them.
const RATINGS = new Map();
let ratingsTimer = 0;
function fillRatings() {
  clearTimeout(ratingsTimer);
  ratingsTimer = setTimeout(async () => {
    const spans = [...document.querySelectorAll('[data-rs]:not([data-rsd])')]; if (!spans.length) return;
    const need = [...new Set(spans.map(x => x.dataset.rs))].filter(id => id && !RATINGS.has(id));
    if (need.length) { const { data } = await sb.rpc('shop_ratings', { p_ids: need.slice(0, 60) }); need.forEach(id => RATINGS.set(id, null)); for (const r of data || []) RATINGS.set(r.shop_id, r); }
    for (const x of spans) { const r = RATINGS.get(x.dataset.rs); x.dataset.rsd = '1'; if (r) x.textContent = '★ ' + String(r.rating).replace('.', lang === 'fr' ? ',' : '.') + ' '; }
  }, 120);
}
new MutationObserver(() => { if (document.querySelector('[data-rs]:not([data-rsd])')) fillRatings(); }).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
function prodCard(p) {
  const f = isFav(p.id);
  return `<div class="pcard"><a class="pl" href="?p=${encodeURIComponent(p.id)}">${thumb(p)}
    <div class="pi"><span class="pp">${fmt(p.price)}</span><span class="pn">${esc(p.name)}</span>
    <span class="ps"><span class="prt" data-rs="${esc(p.shop_id || '')}"></span>${esc(p.shop_name)}${p.verified ? ' ✓' : ''}${p.hood ? ' · ' + esc(p.hood) : ''}</span></div></a>
    ${p.stock === 0 ? `<span class="tag">${t('soldOut')}</span>` : ''}
    <button type="button" class="favbtn" data-fav="${esc(p.id)}" aria-pressed="${f}" aria-label="${f ? t('unfav') : t('favourite')}">${IC('heart')}</button></div>`;
}
const shopChip = r => `<a class="shop-chip" href="?s=${encodeURIComponent(r.handle)}"><span class="avatar">${esc((r.shop_name || '?')[0])}</span><span><strong>${esc(r.shop_name)}</strong>${r.verified ? ' <span class="pill ok">✓</span>' : ''}<br><span class="small muted">${esc(r.hood)}, ${esc(r.city)}</span></span></a>`;
async function loadProducts(append) {
  const adsP = append ? Promise.resolve(H.spon || []) : homeAds(H).catch(() => []);
  let { data, error } = await sb.rpc('browse_products', { p_q: H.q || null, p_city: H.city || null, p_hood: H.hood || null, p_category: H.cat || null,
    p_min: H.min === '' ? null : +H.min, p_max: H.max === '' ? null : +H.max, p_sort: H.sort, p_limit: 24, p_offset: append ? H.items.length : 0 });
  if (error) { $('h-grid').innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  data = data || [];
  H.items = append ? H.items.concat(data) : data; H.more = data.length === 24;
  H.spon = await adsP; if (!append) adSeen(H.spon);
  $('h-grid').innerHTML = mixSponsored(H.items, H.spon, !!(H.q || H.cat)) || `<div class="empty" style="grid-column:1/-1">${t('noResults')}<br><a href="?sell">${t('beFirst')}</a></div>`;
  $('h-more').hidden = !H.more;
}
function howItWorks() {
  const col = (title, keys, cta) => `<div class="how-col"><h3>${t(title)}</h3><ol class="how-steps">${keys.map(k => `<li>${t(k)}</li>`).join('')}</ol>${cta}</div>`;
  return `<section class="how" id="how" aria-labelledby="how-title"><h2 id="how-title">${t('howTitle')}</h2>
    <div class="grid2">${col('howBuy', ['hb1', 'hb2', 'hb3', 'hb4'], '')}${col('howSell', ['hs1', 'hs2', 'hs3', 'hs4'], `<a class="hdr-btn how-cta" href="?sell">${t('startSelling')}</a>`)}</div>
    <p class="small muted how-note">${t('howNote')}</p></section>`;
}
async function renderHome(gift) {
  setMeta(gift ? t('giftTitle') + ' · Boutikwat' : t('metaHomeTitle'), gift ? t('giftText') : t('metaHome'), gift ? '?gift' : '');
  if (!H) { let city = ''; try { city = localStorage.getItem('bayam.city') || ''; } catch (e) {}
    const up = new URLSearchParams(location.search);  // ?q=wig&city=Douala&cat=beauty opens the home page already searched
    if (CITIES.includes(up.get('city'))) city = up.get('city');
    H = { q: (up.get('q') || '').slice(0, 80), city, hood: '', cat: PROD_CATS.includes(up.get('cat')) ? up.get('cat') : '', min: '', max: '', sort: 'recommended', items: [] }; }
  root.innerHTML = `<section class="hero home"><div class="wrap">
      <label class="city-pill">${IC('truck', 'style="width:16px;height:16px"')}<span class="sr-only">${t('city')}</span><select id="h-city" aria-label="${t('city')}"><option value="">${t('allCities')}</option>${CITIES.filter(c => c !== 'Other').map(c => `<option ${H.city === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <h1>${gift ? t('giftTitle') : t('homeTitle')}</h1><p class="sub">${gift ? t('giftText') : t('homeText')}</p>
      ${gift ? `<ol class="small" style="opacity:.95;padding-left:20px;margin:10px 0 0">${['g1','g2','g3','g4'].map(k => `<li>${t(k)}</li>`).join('')}</ol>` : ''}
      <form class="search v2" id="h-search" role="search">${IC('search')}
        <input id="h-q" type="search" placeholder="${t('searchPh')}" value="${esc(H.q)}" aria-label="${t('searchPh')}">
        <button type="submit" aria-label="${t('search')}">${IC('search')}</button>
      </form></div></section>
    <main class="wrap">
      <div class="chips" role="group" aria-label="${t('productCategory')}">${['', ...PROD_CATS].map(c => `<button class="${H.cat === c ? 'sun' : 'ghost'}" data-cat="${c}" aria-pressed="${H.cat === c}">${c ? t('pc_' + c) : t('catAll')}</button>`).join('')}</div>
      ${gift ? '' : `<a class="promo" href="?gift"><span style="font-size:26px" aria-hidden="true">🎁</span><span><b>${t('promoGiftTitle')}</b><span>${t('promoGiftText')}</span></span><span class="go" aria-hidden="true">→</span></a>`}
      <section id="h-ads"></section>
      <section id="h-feat"></section>
      <section id="h-drops"></section>
      <div class="sec-head"><h3>${H.city ? t('nearYouIn', { city: esc(H.city) }) : t('latestFinds')}</h3>
        <details class="filt"${H.hood || H.min || H.max || H.sort !== 'recommended' ? ' open' : ''}><summary>${t('filters')}</summary>
        <div class="filters">
          <input id="h-hood" placeholder="${t('hoodPh')}" value="${esc(H.hood)}" aria-label="${t('hood')}">
          <input id="h-min" type="number" min="0" step="500" placeholder="${t('minPrice')}" value="${esc(H.min)}" aria-label="${t('minPrice')}">
          <input id="h-max" type="number" min="0" step="500" placeholder="${t('maxPrice')}" value="${esc(H.max)}" aria-label="${t('maxPrice')}">
          <select id="h-sort" aria-label="${t('sortBy')}">${['recommended','price_asc','price_desc'].map(k => `<option value="${k}" ${H.sort === k ? 'selected' : ''}>${t('sort_' + k)}</option>`).join('')}</select>
        </div></details></div>
      <div class="pgrid" id="h-grid">${skeletons(6)}</div>
      <p style="text-align:center;margin-top:14px"><button class="ghost" id="h-more" hidden>${t('loadMore')}</button></p>
      ${gift ? '' : howItWorks()}
      <div class="grid2" style="margin-top:26px">
        <section><h3>${t('topSellers')}</h3><div class="lb" id="h-top"></div></section>
        <section><h3>${t('newShops')}</h3><div class="lb" id="h-new"></div></section>
      </div>
      <div class="cta"><div><h3>${t('sellCtaTitle')}</h3><p style="margin:6px 0 0;opacity:.85">${t('sellCtaText')}</p></div><a class="hdr-btn" style="background:var(--sun);color:#1d140e" href="?sell">${t('startSelling')}</a></div>
    </main>${footer()}`;
  if (location.hash === '#how') setTimeout(() => { const h = $('how'); if (h) h.scrollIntoView(); }, 0);
  const keepInAddress = () => { if (gift) return; const u = new URLSearchParams(); if (H.q) u.set('q', H.q); if (H.city) u.set('city', H.city); if (H.cat) u.set('cat', H.cat);
    history.replaceState(null, '', u.toString() ? '?' + u : './'); };
  const rerun = () => { try { localStorage.setItem('bayam.city', H.city); } catch (e) {} keepInAddress(); loadProducts(false); side(); };
  $('h-search').onsubmit = e => { e.preventDefault(); H.q = $('h-q').value.trim(); H.city = $('h-city').value; rerun(); };
  $('h-city').onchange = e => { H.city = e.target.value; rerun(); };
  root.querySelector('.chips').onclick = e => { const b = e.target.closest('[data-cat]'); if (!b) return; H.cat = b.dataset.cat; root.querySelectorAll('.chips button').forEach(x => { x.className = x.dataset.cat === H.cat ? 'sun' : 'ghost'; x.setAttribute('aria-pressed', x.dataset.cat === H.cat); }); keepInAddress(); loadProducts(false); };
  let tm; const deb = () => { clearTimeout(tm); tm = setTimeout(() => loadProducts(false), 400); };
  $('h-hood').oninput = e => { H.hood = e.target.value; deb(); };
  $('h-min').oninput = e => { H.min = e.target.value; deb(); };
  $('h-max').oninput = e => { H.max = e.target.value; deb(); };
  $('h-sort').onchange = e => { H.sort = e.target.value; loadProducts(false); };
  $('h-more').onclick = () => loadProducts(true);
  async function side() {
    sb.rpc('browse_featured', { p_city: H.city || null, p_limit: 8 }).then(({ data: fe }) => {
      const el = $('h-feat'); if (!el) return;
      el.innerHTML = (fe || []).length ? `<div class="sec-head"><h3>${t('featured')}</h3></div><div class="pgrid" style="margin-bottom:8px">${fe.map(prodCard).join('')}</div>` : '';
    });
    const [{ data: drops }, { data: top }, { data: fresh }] = await Promise.all([
      sb.rpc('browse_drops', { p_city: H.city || null }), sb.rpc('browse_shops', { p_kind: 'top', p_city: H.city || null }), sb.rpc('browse_shops', { p_kind: 'new', p_city: H.city || null })]);
    $('h-drops').innerHTML = (drops || []).length ? `<h3>${t('dropsSoon')}</h3><div class="strip">${drops.map(d => `<a class="drop-strip" style="text-decoration:none;margin:0" href="?s=${encodeURIComponent(d.shop_handle)}"><span><b>${esc(d.name)}</b><br><span class="small">${esc(d.shop_name)} · ${esc(new Date(d.starts_at).toLocaleString(loc(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }))}</span></span></a>`).join('')}</div>` : '';
    $('h-top').innerHTML = (top || []).map(shopChip).join('') || `<p class="small muted">${t('noTopYet')}</p>`;
    $('h-new').innerHTML = (fresh || []).map(shopChip).join('') || `<p class="small muted">${t('noNewYet')}</p>`;
  }
  setBnav('buyer', 'home');
  loadProducts(false); side();
}

/* ---------- search engines: page title, description, canonical address, structured data ---------- */
const SITE_URL = 'https://boutikwat.ayongnestudio.com/';
function setMeta(title, desc, path, image, ld) {
  document.title = title;
  const put = (sel, make, attr, val) => { let el = document.head.querySelector(sel); if (!el) { el = make(); document.head.appendChild(el); } el.setAttribute(attr, val); };
  const meta = (key, kind) => () => { const m = document.createElement('meta'); m.setAttribute(kind, key); return m; };
  const d = (desc || t('metaHome')).replace(/\s+/g, ' ').trim().slice(0, 300);
  const url = SITE_URL + (path || '');
  put('meta[name="description"]', meta('description', 'name'), 'content', d);
  put('link[rel="canonical"]', () => { const l = document.createElement('link'); l.rel = 'canonical'; return l; }, 'href', url);
  put('meta[property="og:title"]', meta('og:title', 'property'), 'content', title);
  put('meta[property="og:description"]', meta('og:description', 'property'), 'content', d);
  put('meta[property="og:url"]', meta('og:url', 'property'), 'content', url);
  put('meta[property="og:image"]', meta('og:image', 'property'), 'content', image || SITE_URL + 'share.png');
  let s = document.getElementById('ld-page'); if (s) s.remove();
  if (ld) { s = document.createElement('script'); s.type = 'application/ld+json'; s.id = 'ld-page'; s.textContent = JSON.stringify(ld); document.head.appendChild(s); }
}

/* ---------- product page ---------- */
async function renderProduct(id) {
  const { data: p } = await sb.from('products').select('*').eq('id', id).maybeSingle();
  if (!p) { root.innerHTML = `<main class="wrap"><div class="empty">${t('productNotFound')}<br><a href="./">${t('backHome')}</a></div></main>${footer()}`; return; }
  const [{ data: s }, { data: stats }, { data: more }, { data: vs }] = await Promise.all([
    sb.from('shops').select('*').eq('id', p.shop_id).maybeSingle(),
    sb.rpc('shop_public_stats', { p_shop: p.shop_id }),
    sb.from('products').select('*').eq('shop_id', p.shop_id).eq('active', true).neq('id', p.id).gt('stock', 0).order('created_at', { ascending: false }).limit(6),
    sb.from('product_variants').select('*').eq('product_id', p.id).eq('active', true).order('created_at')]);
  if (!s) { root.innerHTML = `<main class="wrap"><div class="empty">${t('productNotFound')}</div></main>`; return; }
  setMeta(p.name + ' · ' + s.name, t('metaProduct', { name: p.name, price: fmt(p.price), shop: s.name, place: s.hood + ', ' + s.city }),
    '?p=' + encodeURIComponent(p.id), p.photo_path ? photoUrl(p.photo_path) : '',
    { '@context': 'https://schema.org', '@type': 'Product', name: p.name, image: p.photo_path ? [photoUrl(p.photo_path)] : undefined,
      brand: { '@type': 'Brand', name: s.name },
      offers: { '@type': 'Offer', price: p.price, priceCurrency: 'XAF', url: SITE_URL + '?p=' + encodeURIComponent(p.id),
        availability: p.stock > 0 && p.active ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', seller: { '@type': 'Organization', name: s.name } } });
  const st = (stats && stats[0]) || {}, link = productLink(p.id), V = vs || [];
  const sizes = [...new Set(V.map(v => v.size).filter(Boolean))], colors = [...new Set(V.map(v => v.color).filter(Boolean))];
  const sel = { size: sizes.length === 1 ? sizes[0] : null, color: colors.length === 1 ? colors[0] : null };
  const shareText = `${p.name}, ${fmt(p.price)} · ${s.name}\n${link}`;
  const pct = s.deposit_percent || 20, rating = st.reviews ? String(st.rating).replace('.', lang === 'fr' ? ',' : '.') : '';
  root.innerHTML = `<main class="wrap has-bar">
    <div class="pdp2"><div class="gal">${thumb(p)}
        <div class="tools"><a class="rbtn" href="?s=${encodeURIComponent(s.handle)}" aria-label="${t('backTo', { shop: esc(s.name) })}">${IC('back')}</a>
          <span class="row" style="gap:10px"><button type="button" class="rbtn" id="pd-share" aria-label="${t('share')}">${IC('share')}</button>
          <button type="button" class="rbtn" id="pd-fav" aria-pressed="${isFav(p.id)}" aria-label="${isFav(p.id) ? t('unfav') : t('favourite')}">${IC('heart')}</button></span></div></div>
      <div class="det">
        <div><h1>${esc(p.name)}</h1><div class="bigprice" style="margin-top:8px">${fmt(p.price)}</div>
          <p class="meta-line" id="pd-meta" style="margin:6px 0 0"></p></div>
        <a class="shopcard" href="?s=${encodeURIComponent(s.handle)}"><span class="avatar">${esc(s.name[0])}</span><span><b>${esc(s.name)}${s.verified ? `<span style="color:var(--ok)" title="${t('verified')}">${IC('verified', 'style="width:17px;height:17px"')}</span>` : ''}</b>
          <span class="small muted">${rating ? '★ ' + rating + ' (' + st.reviews + ') · ' : ''}${esc(s.hood)}, ${esc(s.city)}</span></span><span class="go">${t('seeShop')}</span></a>
        ${sizes.length ? `<div><label>${t('size')}</label><div class="chips" id="pd-sizes" style="margin:0">${sizes.map(x => `<button type="button" data-size="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>` : ''}
        ${colors.length ? `<div><label>${t('colour')}</label><div class="chips" id="pd-colors" style="margin:0">${colors.map(x => `<button type="button" data-color="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>` : ''}
        <div class="facts">
          ${faresLine(s) ? `<div><span class="fi">${IC('truck')}</span><span><b>${t('factDelivery')}</b><span>${faresLine(s)}</span></span></div>` : ''}
          <div><span class="fi">${IC('money')}</span><span><b>${pct >= 100 ? t('factFullTitle') : t('factDepTitle', { d: fmt(depOf(p.price, pct)), pct })}</b><span>${pct >= 100 ? t('factFullText') : t('factDepText')}</span></span></div>
          <div><span class="fi ok">${IC('check')}</span><span><b>${t('factTrackTitle')}</b><span>${t('factTrackText')}</span></span></div>
        </div>
        <div id="pd-rs"></div>
        <div class="buybar"><span class="bp"><b>${fmt(p.price)}</b><span>${pct >= 100 ? t('payAllNow') : t('depNowShort', { d: fmt(depOf(p.price, pct)) })}</span></span>
          <a class="btn wa" target="_blank" rel="noopener" href="${esc(waLink(s.phone, t('waAsk', { product: p.name, link })))}" aria-label="${t('askSeller')}" title="${t('askSeller')}">${WA_IC}</a>
          <button id="pd-buy">${t('order')}</button></div>
        <div class="subtle-row"><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(shareText)}">${t('shareWa')}</a><button type="button" class="linkish" id="pd-copy">${t('copyLink')}</button><button type="button" class="linkish" id="pd-report">${t('reportShop')}</button></div>
      </div></div>
        ${(more || []).length ? `<div class="sec-head" style="margin-top:30px"><h3>${t('moreFromShop')}</h3></div><div class="pgrid">${more.map(m => prodCard({ ...m, shop_id: s.id, shop_name: s.name, verified: s.verified, hood: s.hood })).join('')}</div>` : ''}
  </main>${footer()}`;
  const match = () => V.find(v => (v.size || null) === (sizes.length ? sel.size : null) && (v.color || null) === (colors.length ? sel.color : null));
  const stockOf = (size, color) => V.filter(v => (size == null || v.size === size) && (color == null || v.color === color)).reduce((a, v) => a + v.stock, 0);
  const update = () => {
    root.querySelectorAll('[data-size]').forEach(b => { const on = b.dataset.size === sel.size; b.className = on ? 'sun' : 'ghost'; b.style.opacity = stockOf(b.dataset.size, sel.color) ? 1 : .45; });
    root.querySelectorAll('[data-color]').forEach(b => { const on = b.dataset.color === sel.color; b.className = on ? 'sun' : 'ghost'; b.style.opacity = stockOf(sel.size, b.dataset.color) ? 1 : .45; });
    const va = V.length ? match() : null, need = V.length && !va;
    const left = !p.active ? 0 : V.length ? (va ? va.stock : stockOf(sel.size, sel.color)) : p.stock;
    $('pd-meta').textContent = (left ? t('inStockN', { n: left }) : t('soldOut')) + ' · ' + t('pc_' + (p.category || 'other'));
    const out = !p.active || (V.length ? (va && va.stock < 1) : p.stock < 1);
    $('pd-buy').hidden = out; root.querySelector('.buybar').hidden = out; $('pd-buy').disabled = !!need; $('pd-buy').textContent = need ? t('pickFirst') : t('order');
    $('pd-rs').innerHTML = out && p.active ? restockForm(p, va) : ''; if (out && p.active) bindRestock(p, va);
  };
  root.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { sel.size = b.dataset.size; update(); });
  root.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { sel.color = b.dataset.color; update(); });
  update();
  $('pd-buy').onclick = () => orderDialog(s, p, V.length ? match() : null);
  $('pd-copy').onclick = e => copy(link, e.target);
  $('pd-report').onclick = () => reportDialog(s);
  $('pd-fav').onclick = e => { const on = toggleFav(p.id); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.setAttribute('aria-label', on ? t('unfav') : t('favourite')); };
  root.querySelector('main').insertAdjacentHTML('beforeend', '<section id="pd-spon"></section>'); productAds(p, s).catch(() => {});
  $('pd-share').onclick = async e => { if (navigator.share) { try { await navigator.share({ title: p.name, text: p.name + ', ' + fmt(p.price), url: link }); } catch (x) {} } else copy(link, $('pd-copy')); };
}

/* ---------- sizes & colours, restock, favourites, fares ---------- */
const vLabel = v => [v.size, v.color].filter(Boolean).join(' · ');
function faresLine(s) {
  const parts = [];
  if (s.fare_hood != null) parts.push(t('fareInHood', { hood: s.hood, fare: fmt(s.fare_hood) }));
  if (s.fare_city != null) parts.push(t('fareInCity', { city: s.city, fare: fmt(s.fare_city) }));
  if (s.fare_other != null) parts.push(t('fareElsewhere', { fare: fmt(s.fare_other) }));
  return parts.length ? esc(t('deliveryBy') + ' ' + parts.join(' · ')) : '';
}
const favs = () => { try { return JSON.parse(localStorage.getItem('bayam.favs') || '[]'); } catch (e) { return []; } };
const setFavs = a => { try { localStorage.setItem('bayam.favs', JSON.stringify(a.slice(0, 200))); } catch (e) {} };
const isFav = id => favs().includes(id);
const toggleFav = id => { const a = favs(); const i = a.indexOf(id); if (i >= 0) a.splice(i, 1); else a.unshift(id); setFavs(a); return i < 0; };

async function variantDialog(p) {
  const f = $('dlg-form');
  const draw = async () => {
    const { data: vs } = await sb.from('product_variants').select('*').eq('product_id', p.id).eq('active', true).order('created_at');
    f.innerHTML = `<h3>${t('variantsTitle', { name: esc(p.name) })}</h3><p class="small muted">${t('variantsHelp')}</p>
      <div class="lb">${(vs || []).map(v => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) 90px auto"><strong>${esc(vLabel(v))}</strong>
        <input type="number" min="0" value="${v.stock}" data-vs="${v.id}" aria-label="${t('inStock')} ${esc(vLabel(v))}"><button type="button" class="ghost" data-vdel="${v.id}" aria-label="${t('remove')}" style="min-height:36px;padding:0 10px">×</button></div>`).join('') || `<p class="small muted">${t('noVariants')}</p>`}</div>
      <h3 style="margin-top:14px">${t('quickAdd')}</h3>
      <div class="grid2" style="gap:10px"><div><label for="v-sizes">${t('sizesLabel')}</label><input id="v-sizes" placeholder="S, M, L, XL"></div>
        <div><label for="v-colors">${t('colorsLabel')}</label><input id="v-colors" placeholder="${t('colorsPh')}"></div></div>
      <label for="v-stock">${t('stockEach')}</label><input id="v-stock" type="number" min="0" value="1">
      <p class="err" id="v-err"></p>
      <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="v-x">${t('close')}</button><button type="button" id="v-add">${t('addCombos')}</button></div>`;
    $('v-x').onclick = () => { $('dlg').close(); renderDashboard(); };
    f.onchange = async e => { const id = e.target.dataset.vs; if (id) await sb.from('product_variants').update({ stock: Math.max(0, +e.target.value || 0) }).eq('id', id); };
    f.onclick = async e => {
      const b = e.target.closest('[data-vdel]'); if (b) { await sb.from('product_variants').update({ active: false }).eq('id', b.dataset.vdel); draw(); }
    };
    $('v-add').onclick = async () => {
      const split = v => v.split(/[,;\/]+/).map(x => x.trim()).filter(Boolean);
      const sizes = split($('v-sizes').value), colors = split($('v-colors').value), stock = Math.max(0, +$('v-stock').value || 0);
      if (!sizes.length && !colors.length) { $('v-err').textContent = t('e_noCombos'); return; }
      const rows = []; for (const sz of (sizes.length ? sizes : [null])) for (const c of (colors.length ? colors : [null])) rows.push({ product_id: p.id, size: sz, color: c, stock });
      if (rows.length > 60) { $('v-err').textContent = t('e_tooManyCombos'); return; }
      for (const r of rows) await sb.from('product_variants').insert(r);  // duplicates are refused by the database and skipped
      draw();
    };
  };
  f.onsubmit = e => e.preventDefault();
  await draw(); $('dlg').showModal();
}
function waitingDialog(p) {
  const f = $('dlg-form'), list = me.waiting[p.id] || [], vmap = Object.fromEntries((me.variants[p.id] || []).map(v => [v.id, v]));
  f.innerHTML = `<h3>${t('waitingTitle', { name: esc(p.name) })}</h3><p class="small muted">${t('waitingHelp')}</p>
    <div class="lb">${list.map(r => { const v = r.variant_id && vmap[r.variant_id]; const msg = t('waBack', { name: p.name + (v ? ' (' + vLabel(v) + ')' : ''), shop: me.shop.name, link: productLink(p.id) });
      return `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) auto"><div><strong>+${esc(waNumber(r.phone))}</strong>${v ? `<div class="small muted">${esc(vLabel(v))}</div>` : ''}</div>
        <div class="row" style="gap:6px"><a class="pill ok" style="min-height:36px;padding:0 12px;text-decoration:none" target="_blank" rel="noopener" href="${esc(waLink(r.phone, msg))}" data-told="${r.id}">${t('tellOnWa')}</a></div></div>`; }).join('')}</div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="ghost" id="w-x">${t('close')}</button></div>`;
  f.onclick = async e => { const a = e.target.closest('[data-told]'); if (a) { await sb.from('restock_requests').update({ notified_at: new Date().toISOString() }).eq('id', a.dataset.told); a.textContent = t('told'); } };
  $('w-x').onclick = () => { $('dlg').close(); renderDashboard(); };
  f.onsubmit = e => e.preventDefault();
  $('dlg').showModal();
}
function restockForm(p, va) {
  return `<form class="card" id="rs" style="margin-top:10px"><strong>${t('notifyTitle')}</strong><p class="small muted">${t('notifyHelp')}</p>
    <div class="row"><input id="rs-phone" type="tel" required placeholder="6 77 00 00 00" style="flex:1;min-width:160px" aria-label="${t('yourPhone')}"><button type="submit">${t('notifyMe')}</button></div><p class="err" id="rs-err"></p></form>`;
}
function bindRestock(p, va) {
  const fm = $('rs'); if (!fm) return;
  fm.onsubmit = async e => {
    e.preventDefault();
    if (!isBuyerPhone($('rs-phone').value)) { $('rs-err').textContent = t('e_bad_phone'); return; }
    const { error } = await sb.rpc('request_restock', { p_product: p.id, p_variant: va ? va.id : null, p_phone: $('rs-phone').value });
    if (error) { $('rs-err').textContent = errText(error); return; }
    fm.innerHTML = `<p class="small" style="margin:0">${t('notifyDone')}</p>`;
  };
}
async function renderFavs() {
  document.title = t('favourites') + ' · Boutikwat';
  const ids = favs();
  setTimeout(() => setBnav('buyer', 'fav'));
  root.innerHTML = `<main class="wrap"><h2>${t('favourites')}</h2><p class="muted small">${t('favsHelp')}</p><div class="pgrid" id="fv"><p class="muted">…</p></div></main>${footer()}`;
  if (!ids.length) { $('fv').innerHTML = `<div class="empty" style="grid-column:1/-1">${t('noFavs')}<br><a href="./">${t('backHome')}</a></div>`; return; }
  const { data: ps } = await sb.from('products').select('*').in('id', ids).eq('active', true);
  const sids = [...new Set((ps || []).map(p => p.shop_id))];
  const { data: ss } = sids.length ? await sb.from('shops').select('id,name,hood,verified').in('id', sids) : { data: [] };
  const sm = Object.fromEntries((ss || []).map(x => [x.id, x]));
  const order = Object.fromEntries(ids.map((id, i) => [id, i]));
  $('fv').innerHTML = (ps || []).sort((a, b) => order[a.id] - order[b.id]).map(p => prodCard({ ...p, shop_name: sm[p.shop_id]?.name || '', verified: sm[p.shop_id]?.verified, hood: sm[p.shop_id]?.hood || '' })).join('') || `<div class="empty" style="grid-column:1/-1">${t('noFavs')}</div>`;
}

/* ---------- admin (?admin) ---------- */
const A = (en, fr) => lang === 'fr' ? fr : en;
const dt = d => d ? new Date(d).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const dd = d => d ? new Date(d).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
let ADM = { tab: 'insights', q: '', period: 'week', alerts: null };
async function renderAdmin() {
  document.title = 'Admin · Boutikwat';
  const { data: ok } = await sb.rpc('is_admin');
  if (!ok) { root.innerHTML = `<main class="wrap"><div class="empty">${A('This page is for Boutikwat admins only.', 'Cette page est réservée aux administrateurs de Boutikwat.')}<br><a href="./">${t('backHome')}</a></div></main>`; return; }
  const { data: o, error } = await sb.rpc('admin_overview');
  if (error) { root.innerHTML = `<main class="wrap"><p class="err">${esc(errText(error))}</p></main>`; return; }
  if (!ADM.alerts) { const { data: al } = await sb.rpc('admin_alerts'); ADM.alerts = al || []; }
  const serious = ADM.alerts.filter(x => x.severity >= 2).length;
  const { data: anPend } = await sb.rpc('admin_classifieds', { p_status: 'pending' });
  const { data: heldOpen } = await sb.rpc('admin_held_orders', { p_filter: 'open' });
  const heldTodo = (heldOpen || []).filter(r => r.escrow_status !== 'held').length;
  const tabs = [['insights', A('Insights', 'Indicateurs')], ['pilot', A('Pilot', 'Pilote')], ['alerts', A('Alerts', 'Alertes'), serious], ['review', A('To check', 'À vérifier'), o.to_review], ['adverts', A('Adverts', 'Publicités'), (anPend || []).length], ['reviews', A('Reviews', 'Avis')], ['requests', A('Plan requests', 'Demandes'), o.open_requests], ['payments', A('Payments', 'Paiements')], ['held', A('Held money', 'Fonds retenus'), heldTodo], ['shops', A('Shops', 'Boutiques')], ['reports', A('Reports', 'Signalements'), o.hidden_shops]];
  root.innerHTML = `<section class="sel-hero"><div class="wrap">
      <div class="who"><div><span class="adm-badge">${IC('verified', 'style="width:14px;height:14px"')} Admin</span><h1 style="margin-top:6px">Boutikwat</h1></div>
        <span class="row" style="gap:10px"><button type="button" class="sun" data-install="1" style="min-height:38px;font-size:14px" ${canInstall() ? '' : 'hidden'}>${IC('plus', 'style="width:16px;height:16px"')} ${A('Install the admin app', 'Installer l’app admin')}</button>
        <a class="small" href="./" style="color:var(--sun);font-weight:600">${t('shopAsBuyer')} →</a></span></div>
      <div class="tiles five">
        <div><b>${o.shops}</b><span>${A('shops', 'boutiques')} (+${o.new_shops_7d} ${A('this week', 'cette semaine')})</span></div>
        <div><b>${o.pro} / ${o.premium}</b><span>Pro / Premium</span></div>
        <div><b>${num(o.paid_month)}</b><span>${A('FCFA paid this month', 'FCFA payés ce mois')}</span></div>
        <div><b>${num(o.paid_total)}</b><span>${A('FCFA paid in total', 'FCFA payés au total')}</span></div>
        <div><b>${o.orders_7d} / ${o.delivered_7d}</b><span>${A('orders / delivered, 7 days', 'commandes / livrées, 7 jours')}</span></div>
      </div></div></section>
    <nav class="tabs"><div class="wrap" role="tablist">${tabs.map(([k, n, c]) => `<button role="tab" data-atab="${k}" aria-selected="${ADM.tab === k}">${n}${c ? ` <span class="pill sun">${c}</span>` : ''}</button>`).join('')}</div></nav>
    <main class="wrap" id="aview"><p class="muted">…</p></main>`;
  root.querySelector('nav.tabs').onclick = e => { const b = e.target.closest('[data-atab]'); if (b) { ADM.tab = b.dataset.atab; ADM.alerts = null; renderAdmin(); } };
  await ({ insights: admInsights, pilot: admPilot, reviews: admReviews, alerts: admAlerts, adverts: admAdverts, review: admReview, requests: admRequests, payments: admPayments, held: admHeld, shops: admShops, reports: admReports })[ADM.tab]();
}
/* ---------- admin: Insights (for tracking, funders and investors) ---------- */
const pct = (a, b) => (b ? Math.round(100 * a / b) + ' %' : '–');
function barChart(series, key, { money = false, lines = null } = {}) {
  // Simple bar chart drawn as SVG: one bar per period, value above the latest bar and the highest bar.
  const keys = lines || [key], W = 640, H = 200, padL = 8, padR = 8, top = 22, bottom = 26;
  const vals = series.map(s => keys.map(k => +s[k] || 0)), max = Math.max(1, ...vals.flat());
  const n = series.length, band = (W - padL - padR) / n, bw = Math.max(4, Math.min(34, band * 0.62 / keys.length));
  const y = v => top + (H - top - bottom) * (1 - v / max), colors = ['#e9482c', '#1d140e'];
  const label = s => { const d = new Date(s.start); return ADM.period === 'month' ? d.toLocaleDateString(loc(), { month: 'short' }) : d.toLocaleDateString(loc(), { day: 'numeric', month: 'short' }); };
  const show = v => money ? num(v) : String(v);
  const peak = vals.reduce((bi, v, i) => (v[0] > vals[bi][0] ? i : bi), 0);
  let bars = '';
  series.forEach((s, i) => keys.forEach((k, j) => {
    const v = +s[k] || 0, x = padL + band * i + (band - bw * keys.length) / 2 + j * bw, yy = y(v);
    bars += `<rect x="${x.toFixed(1)}" y="${yy.toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${Math.max(0, H - bottom - yy).toFixed(1)}" rx="2" fill="${colors[j]}"${j ? ' opacity=".75"' : ''}><title>${esc(label(s))}: ${show(v)}</title></rect>`;
    if (j === 0 && v > 0 && (i === n - 1 || i === peak)) bars += `<text x="${(x + bw / 2).toFixed(1)}" y="${(yy - 6).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#1d140e">${show(v)}</text>`;
  }));
  const every = Math.ceil(n / 6);
  const xl = series.map((s, i) => (i % every === 0 || i === n - 1) ? `<text x="${(padL + band * i + band / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#7a6a5e">${esc(label(s))}</text>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" style="display:block"><line x1="${padL}" x2="${W - padR}" y1="${H - bottom}" y2="${H - bottom}" stroke="#e6d9cc"/>${bars}${xl}</svg>`;
}
async function admInsights() {
  const v = $('aview'), per = ADM.period;
  const { data: d, error } = await sb.rpc('admin_insights', { p_period: per, p_count: 12 });
  if (error || !d) { v.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  ADM.insights = d;
  const k = d.kpis, S = d.series || [];
  const last = S[S.length - 1] || {}, prev = S[S.length - 2] || {};
  const trend = key => { const a = +last[key] || 0, b = +prev[key] || 0; if (!b) return a ? A('new', 'nouveau') : ''; const c = Math.round(100 * (a - b) / b); return (c >= 0 ? '+' : '') + c + ' % ' + (per === 'month' ? A('vs last month', 'vs mois dernier') : A('vs last week', 'vs semaine dernière')); };
  const tile = (value, label, sub = '') => `<div class="ins-tile"><b>${value}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const group = (title, tiles) => `<section class="ins-group"><h3>${title}</h3><div class="ins-tiles">${tiles.join('')}</div></section>`;
  const chart = (title, note, html) => `<div class="card ins-chart"><h4>${title}</h4>${note ? `<p class="small muted">${note}</p>` : ''}${html}</div>`;
  const funnelNames = { signed_up: A('Opened a shop', 'Boutique ouverte'), added_product: A('Added a product', 'Produit ajouté'), first_order: A('Got an order', 'Commande reçue'), first_delivery: A('Delivered an order', 'Commande livrée'), paid_plan: A('Paid for a plan', 'Formule payée') };
  const f0 = (d.funnel?.[0]?.n) || 0;
  v.innerHTML = `<div class="row no-print" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">${A('Insights', 'Indicateurs')}</h2>
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <div class="seg" role="group" aria-label="${A('Period', 'Période')}"><button class="${per === 'week' ? 'sun' : 'ghost'}" data-per="week">${A('Weeks', 'Semaines')}</button><button class="${per === 'month' ? 'sun' : 'ghost'}" data-per="month">${A('Months', 'Mois')}</button></div>
        <button class="ghost" id="ins-csv">${A('Download CSV', 'Télécharger CSV')}</button><button class="ghost" id="ins-print">${A('Print / PDF', 'Imprimer / PDF')}</button></div></div>
    <p class="small muted">${A('Boutikwat in numbers', 'Boutikwat en chiffres')} · ${dt(d.generated_at)}${d.test_shops_left_out ? ' · ' + A(`${d.test_shops_left_out} test shop(s) left out`, `${d.test_shops_left_out} boutique(s) de test exclue(s)`) : ''}. ${A('Value sold counts delivered orders (price minus discount). Plan money counts paid Pro and Premium plans.', 'La valeur vendue compte les commandes livrées (prix moins remise). L’argent des formules compte les formules Pro et Premium payées.')}</p>
    ${group(A('Sellers', 'Vendeurs'), [
      tile(num(k.shops), A('shops', 'boutiques'), `+${num(k.shops_new_30d)} ${A('in 30 days', 'en 30 jours')}`),
      tile(num(k.shops_active_30d), A('active shops (30 days)', 'boutiques actives (30 j)'), A('got at least one order', 'au moins une commande')),
      tile(num(k.products_live), A('products on sale', 'produits en vente'), `${num(k.shops_with_products)} ${A('shops with products', 'boutiques avec produits')}`),
      tile(num(k.cities), A('cities', 'villes'))])}
    ${group(A('Sales through Boutikwat shops', 'Ventes dans les boutiques Boutikwat'), [
      tile(fmt(k.gmv), A('value sold, all time', 'valeur vendue, total'), `${fmt(k.gmv_30d)} ${A('in 30 days', 'en 30 jours')}`),
      tile(num(k.orders), A('orders', 'commandes'), `${num(k.orders_30d)} ${A('in 30 days', 'en 30 jours')}`),
      tile(pct(k.delivered, k.orders), A('orders delivered', 'commandes livrées'), `${num(k.delivered)} ${A('delivered', 'livrées')} · ${num(k.expired)} ${A('never paid', 'jamais payées')}`),
      tile(fmt(k.avg_order_value), A('average order', 'commande moyenne'))])}
    ${group(A('Buyers', 'Acheteurs'), [
      tile(num(k.buyers), A('buyers', 'acheteurs'), A('different phone numbers', 'numéros différents')),
      tile(pct(k.repeat_buyers, k.buyers), A('came back', 'sont revenus'), `${num(k.repeat_buyers)} ${A('with 2+ deliveries', 'avec 2+ livraisons')}`),
      tile(num(k.gift_orders), A('gift orders', 'commandes cadeau'), A('delivered to someone else', 'livrées à quelqu’un d’autre')),
      tile(k.avg_rating ?? '–', A('average rating', 'note moyenne'), `${num(k.reviews)} ${A('reviews', 'avis')}`)])}
    ${group(A('Boutikwat revenue', 'Revenus Boutikwat'), [
      tile(fmt(k.mrr), A('monthly recurring (MRR)', 'récurrent mensuel (MRR)'), `${num(k.pro)} Pro · ${num(k.premium)} Premium`),
      tile(fmt(k.plan_revenue_30d), A('plan money, 30 days', 'formules, 30 jours'), `${fmt(k.plan_revenue_total)} ${A('all time', 'au total')}`),
      tile(pct(k.paying_shops, k.shops), A('shops paying now', 'boutiques qui paient'), `${num(k.ever_paid_shops)} ${A('have paid at least once', 'ont payé au moins une fois')}`),
      tile(num(k.referral_orders), A('orders from referrals', 'commandes par parrainage'))])}
    <div class="ins-charts">
      ${chart(A('Shops on Boutikwat', 'Boutiques sur Boutikwat'), A('total at the end of each period', 'total à la fin de chaque période'), barChart(S, 'total_shops'))}
      ${chart(A('Active shops', 'Boutiques actives'), A('shops that got at least one order', 'boutiques avec au moins une commande'), barChart(S, 'active_shops'))}
      ${chart(A('Orders and deliveries', 'Commandes et livraisons'), `<span class="key" style="--c:#e9482c"></span>${A('orders', 'commandes')} <span class="key" style="--c:#1d140e"></span>${A('delivered', 'livrées')}`, barChart(S, null, { lines: ['orders', 'delivered'] }))}
      ${chart(A('Value sold (FCFA)', 'Valeur vendue (FCFA)'), A('delivered orders', 'commandes livrées'), barChart(S, 'gmv', { money: true }))}
      ${chart(A('Plan money (FCFA)', 'Formules payées (FCFA)'), A('Pro and Premium payments', 'paiements Pro et Premium'), barChart(S, 'plan_revenue', { money: true }))}
      ${chart(A('New buyers', 'Nouveaux acheteurs'), A('first order from a new number', 'première commande d’un nouveau numéro'), barChart(S, 'new_buyers'))}
    </div>
    <div class="grid2" style="margin-top:18px">
      <div class="card"><h4>${A('From sign-up to paying', 'De l’inscription au paiement')}</h4>
        ${(d.funnel || []).map(f => `<div class="ins-funnel"><span>${funnelNames[f.step]}</span><div class="bar"><i style="width:${f0 ? Math.max(2, 100 * f.n / f0) : 0}%"></i></div><b>${num(f.n)}</b><small>${pct(f.n, f0)}</small></div>`).join('')}</div>
      <div class="card"><h4>${A('By city', 'Par ville')}</h4><table class="ins-table"><thead><tr><th>${A('City', 'Ville')}</th><th>${A('Shops', 'Boutiques')}</th><th>${A('Orders', 'Commandes')}</th><th>${A('Value sold', 'Valeur vendue')}</th></tr></thead>
        <tbody>${(d.by_city || []).map(c => `<tr><td>${esc(c.city)}</td><td>${num(c.shops)}</td><td>${num(c.orders)}</td><td>${fmt(c.gmv)}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h4>${A('By category', 'Par catégorie')}</h4><table class="ins-table"><thead><tr><th>${A('Category', 'Catégorie')}</th><th>${A('Orders', 'Commandes')}</th><th>${A('Value sold', 'Valeur vendue')}</th></tr></thead>
        <tbody>${(d.by_category || []).map(c => `<tr><td>${esc(t('pc_' + c.category))}</td><td>${num(c.orders)}</td><td>${fmt(c.gmv)}</td></tr>`).join('') || `<tr><td colspan="3" class="muted">${A('No orders yet.', 'Pas encore de commandes.')}</td></tr>`}</tbody></table></div>
      <div class="card"><h4>${A('Top shops, last 30 days', 'Meilleures boutiques, 30 derniers jours')}</h4><table class="ins-table"><thead><tr><th>${A('Shop', 'Boutique')}</th><th>${A('City', 'Ville')}</th><th>${A('Delivered', 'Livrées')}</th><th>${A('Value sold', 'Valeur vendue')}</th></tr></thead>
        <tbody>${(d.top_shops || []).map(s => `<tr><td><a href="?s=${encodeURIComponent(s.handle)}" target="_blank" rel="noopener">${esc(s.name)}</a></td><td>${esc(s.city)}</td><td>${num(s.delivered)}</td><td>${fmt(s.gmv)}</td></tr>`).join('') || `<tr><td colspan="4" class="muted">${A('No deliveries in the last 30 days.', 'Aucune livraison ces 30 derniers jours.')}</td></tr>`}</tbody></table></div>
    </div>`;
  v.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { ADM.period = b.dataset.per; admInsights(); });
  $('ins-print').onclick = () => window.print();
  $('ins-csv').onclick = () => {
    const q = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const rows = [[A('Boutikwat insights', 'Indicateurs Boutikwat'), new Date(d.generated_at).toISOString()], [], [A('Indicator', 'Indicateur'), A('Value', 'Valeur')]];
    for (const [key, val] of Object.entries(k)) rows.push([key, val ?? '']);
    rows.push([], [A('Period start', 'Début de période'), 'total_shops', 'new_shops', 'active_shops', 'orders', 'delivered', 'gmv_fcfa', 'plan_revenue_fcfa', 'new_buyers']);
    for (const s of S) rows.push([String(s.start).slice(0, 10), s.total_shops, s.new_shops, s.active_shops, s.orders, s.delivered, s.gmv, s.plan_revenue, s.new_buyers]);
    rows.push([], ['city', 'shops', 'orders', 'gmv_fcfa']); for (const c of d.by_city || []) rows.push([c.city, c.shops, c.orders, c.gmv]);
    rows.push([], ['category', 'orders', 'gmv_fcfa']); for (const c of d.by_category || []) rows.push([c.category, c.orders, c.gmv]);
    rows.push([], ['funnel_step', 'shops']); for (const f of d.funnel || []) rows.push([f.step, f.n]);
    const csv = '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `boutikwat-insights-${per}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
}

/* ---------- admin: Alerts (suspicious activity) ---------- */
async function admAlerts() {
  const v = $('aview');
  const { data } = await sb.rpc('admin_alerts'); ADM.alerts = data || [];
  const sev = s => s >= 3 ? `<span class="pill" style="background:#e9482c;color:#fff">${A('High', 'Élevé')}</span>` : s === 2 ? `<span class="pill sun">${A('Medium', 'Moyen')}</span>` : `<span class="pill">${A('Low', 'Faible')}</span>`;
  const I = x => x.info || {};
  const what = {
    shared_phone: x => [A('One phone number runs several shops', 'Un numéro gère plusieurs boutiques'), A(`${esc(I(x).phone)} is the WhatsApp number of ${I(x).count} shops. It can be one seller with two shops, or someone hiding behind a new shop.`, `${esc(I(x).phone)} est le numéro WhatsApp de ${I(x).count} boutiques. Ça peut être un vendeur avec deux boutiques, ou quelqu’un qui se cache derrière une nouvelle boutique.`), I(x).phone],
    unpaid_orders: x => [A('Orders that are never paid', 'Commandes jamais payées'), A(`${esc(I(x).phone)} placed ${I(x).count} orders in 7 days at ${I(x).shops} shop(s) and never paid the deposit.`, `${esc(I(x).phone)} a passé ${I(x).count} commandes en 7 jours chez ${I(x).shops} boutique(s) sans jamais payer l’acompte.`), I(x).phone],
    orders_one_device: x => [A('Many orders from one device', 'Beaucoup de commandes depuis un appareil'), A(`${I(x).count} orders in 24 hours from one connection, with ${I(x).phones} different numbers.`, `${I(x).count} commandes en 24 h depuis une même connexion, avec ${I(x).phones} numéros différents.`)],
    blocked_by_many: x => [A('A number blocked by several sellers', 'Un numéro bloqué par plusieurs vendeurs'), A(`${I(x).count} sellers blocked ${esc(I(x).phone)}.`, `${I(x).count} vendeurs ont bloqué ${esc(I(x).phone)}.`), I(x).phone],
    failed_payments: x => [A('Repeated plan payment attempts', 'Tentatives de paiement répétées'), A(`${I(x).count} unfinished plan payments in 24 hours (${I(x).failed} failed).`, `${I(x).count} paiements de formule non aboutis en 24 h (${I(x).failed} échoués).`)],
    banned_products: x => [A('Keeps listing banned products', 'Met souvent des produits interdits'), A(`${I(x).rejected} product(s) rejected and ${I(x).waiting} waiting for checks in 30 days.`, `${I(x).rejected} produit(s) refusé(s) et ${I(x).waiting} en attente de vérification en 30 jours.`)],
    reported: x => [I(x).hidden ? A('Shop hidden after reports', 'Boutique cachée après signalements') : A('Shop reported by buyers', 'Boutique signalée par des acheteurs'), A(`${I(x).count} different people reported it in 30 days.`, `${I(x).count} personnes différentes l’ont signalée en 30 jours.`)],
    order_spike: x => [A('Sudden jump in orders', 'Hausse soudaine des commandes'), A(`${I(x).last_24h} orders in 24 hours, against about ${I(x).usual_per_day} a day before. Good news, or fake orders.`, `${I(x).last_24h} commandes en 24 h, contre environ ${I(x).usual_per_day} par jour avant. Bonne nouvelle, ou fausses commandes.`)],
    refund: x => [A('Card payment refunded', 'Paiement par carte remboursé'), A(`${num(I(x).amount)} ${esc(String(I(x).currency || '').toUpperCase())} refunded${I(x).reason ? ' (' + esc(I(x).reason) + ')' : ''}.`, `${num(I(x).amount)} ${esc(String(I(x).currency || '').toUpperCase())} remboursés${I(x).reason ? ' (' + esc(I(x).reason) + ')' : ''}.`)],
    dispute: x => [A('Card dispute opened', 'Contestation de paiement par carte'), A(`A cardholder disputed ${num(I(x).amount)} ${esc(String(I(x).currency || '').toUpperCase())} (${esc(I(x).reason || '')}). Answer it in Stripe before the deadline.`, `Un titulaire de carte conteste ${num(I(x).amount)} ${esc(String(I(x).currency || '').toUpperCase())} (${esc(I(x).reason || '')}). Réponds dans Stripe avant la date limite.`)],
  };
  v.innerHTML = `<h2>${A('Alerts', 'Alertes')}</h2>
    <p class="small muted">${A('Things worth a look, worked out from orders, payments, blocks, reports and product checks. An alert is a reason to look, not proof. Each one goes away by itself when the activity stops.', 'Ce qui mérite un coup d’œil, calculé à partir des commandes, paiements, blocages, signalements et vérifications de produits. Une alerte est une raison de regarder, pas une preuve. Elle disparaît d’elle-même quand l’activité s’arrête.')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr))">${ADM.alerts.map(x => { const [title, detail, search] = (what[x.kind] || (() => [x.kind, '']))(x);
      return `<div class="card order"><div class="top"><strong>${title}</strong>${sev(x.severity)}</div>
        <div class="small">${detail}</div>
        ${x.shops ? `<div class="small muted">${A('Shops', 'Boutiques')}: ${esc(x.shops)}</div>` : ''}
        <div class="row" style="justify-content:space-between;align-items:center"><span class="small muted">${dt(x.at)}</span>
          <button class="ghost" data-alq="${esc(search || x.shops || '')}" style="min-height:36px">${A('See shops', 'Voir les boutiques')}</button></div></div>`; }).join('') || `<div class="empty">${A('Nothing suspicious right now.', 'Rien de suspect pour le moment.')}</div>`}</div>
    <p class="small muted" style="margin-top:14px">${A('Card refunds and disputes appear here once the charge.refunded and charge.dispute.created events are added to the Stripe webhook.', 'Les remboursements et contestations par carte apparaissent ici une fois les événements charge.refunded et charge.dispute.created ajoutés au webhook Stripe.')}</p>`;
  v.onclick = e => { const b = e.target.closest('[data-alq]'); if (!b) return; ADM.q = (b.dataset.alq || '').split(',')[0].trim(); ADM.tab = 'shops'; renderAdmin(); };
}
const monthsSel = (id, def = 1) => `<select data-months="${id}" style="width:auto;min-height:36px">${[1, 3, 6, 12].map(m => `<option value="${m}" ${m === def ? 'selected' : ''}>${t('monthsN', { n: m })}</option>`).join('')}</select>`;
async function admAct(fn, args, okMsg) {
  const { error } = await sb.rpc(fn, args);
  if (error) { alertBox(errText(error)); return false; }
  if (okMsg) alertBox(okMsg);
  await renderAdmin(); return true;
}
const RULE_NAME = { r1: ['medicine', 'médicament'], r2: ['weapon', 'arme'], r3: ['drug', 'drogue'], r4: ['counterfeit', 'contrefaçon'], r5: ['stolen', 'volé'], r6: ['adult', 'adulte'] };
async function admReview() {
  const v = $('aview'); const { data } = await sb.rpc('admin_review_products');
  const why = r => String(r || '').split(', ').filter(Boolean).map(x => { const [w, k] = x.split(':'); return `« ${esc(w)} » (${A(...(RULE_NAME[k] || ['?', '?']))})`; }).join(', ');
  v.innerHTML = `<h2>${A('Products to check', 'Produits à vérifier')}</h2><p class="muted small">${A('These names contain a word linked to banned items. They are hidden until you decide. Approve if it is fine (a glue gun, a pill box); reject if it breaks the rules.', 'Ces noms contiennent un mot lié aux articles interdits. Ils restent cachés jusqu’à ta décision. Approuve si c’est correct (pistolet à colle, pilulier) ; refuse si c’est contraire aux règles.')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(280px,100%),1fr))">${(data || []).map(p => `<div class="card prod">${thumb(p)}
      <div><strong>${esc(p.name)}</strong><div class="price">${fmt(p.price)}</div>
        <div class="small muted"><a href="?s=${encodeURIComponent(p.handle)}" target="_blank" rel="noopener">${esc(p.shop_name)}</a> · ${dt(p.created_at)}</div>
        <div class="small">${A('Flagged words', 'Mots repérés')}: ${why(p.review_reason)}</div></div>
      <div class="acts"><button class="ok" data-approve="${p.id}">${A('Approve', 'Approuver')}</button><button class="ghost" data-reject="${p.id}">${A('Reject', 'Refuser')}</button>
        <a class="small" target="_blank" rel="noopener" href="${esc(waLink(p.phone, A(`Hello ${p.shop_name}, about your product "${p.name}" on Boutikwat:`, `Bonjour ${p.shop_name}, à propos de ton produit « ${p.name} » sur Boutikwat :`)))}">WhatsApp</a></div></div>`).join('') || `<div class="empty">${A('Nothing to check.', 'Rien à vérifier.')}</div>`}</div>`;
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.approve) admAct('admin_review_decide', { p_product: b.dataset.approve, p_approve: true });
    if (b.dataset.reject && await confirmBox(A('Reject this product? The seller will see it was refused and buyers never see it.', 'Refuser ce produit ? Le vendeur verra qu’il est refusé ; les acheteurs ne le verront jamais.'))) admAct('admin_review_decide', { p_product: b.dataset.reject, p_approve: false });
  };
}
async function admRequests() {
  const v = $('aview'); const { data } = await sb.rpc('admin_requests');
  v.innerHTML = `<h2>${A('Plan requests', 'Demandes de formule')}</h2><p class="muted small">${A('Message the seller on WhatsApp, take the payment, then activate.', 'Écris au vendeur sur WhatsApp, encaisse le paiement, puis active.')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))">${(data || []).map(r => `<div class="card order">
      <div class="top"><div><strong>${esc(r.shop_name)}</strong><div class="small muted"><a href="?s=${encodeURIComponent(r.handle)}" target="_blank" rel="noopener">${esc(r.handle)}</a> · ${dt(r.created_at)}</div></div><span class="pill sun">${planName(r.plan)}</span></div>
      <div class="small">${A('Now on', 'Actuellement')} ${planName(r.current_plan)}${r.current_plan !== 'free' && r.plan_until ? ' · ' + t('until', { d: dd(r.plan_until) }) : ''}</div>
      <div class="row"><a class="pill ok" style="min-height:36px;padding:0 12px;text-decoration:none" target="_blank" rel="noopener" href="${esc(waLink(r.phone, A(`Hello ${r.shop_name}! Thanks for choosing Boutikwat ${planName(r.plan)}.`, `Bonjour ${r.shop_name} ! Merci d’avoir choisi Boutikwat ${planName(r.plan)}.`)))}">WhatsApp</a></div>
      <div class="row">${monthsSel(r.id)}<button data-activate="${r.id}" data-shop="${r.shop_id}" data-plan="${r.plan}">${A('Activate', 'Activer')}</button><button class="ghost" data-dismiss="${r.id}">${A('Dismiss', 'Ignorer')}</button></div></div>`).join('') || `<div class="empty">${A('No open requests.', 'Aucune demande en attente.')}</div>`}</div>`;
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.activate) { const m = +v.querySelector(`[data-months="${b.dataset.activate}"]`).value; if (await confirmBox(A(`Activate ${planName(b.dataset.plan)} for ${m} month(s)? Only do this once the seller has paid.`, `Activer ${planName(b.dataset.plan)} pour ${m} mois ? Seulement si le vendeur a payé.`))) admAct('admin_set_plan', { p_shop: b.dataset.shop, p_plan: b.dataset.plan, p_months: m }); }
    if (b.dataset.dismiss && await confirmBox(A('Dismiss this request?', 'Ignorer cette demande ?'))) admAct('admin_dismiss_request', { p_request: b.dataset.dismiss });
  };
}
async function admPayments() {
  const v = $('aview');
  const [{ data }, { data: sw }, cfg] = await Promise.all([sb.rpc('admin_payments', { p_limit: 100 }), sb.rpc('admin_payment_methods'), payCall({ action: 'config' })]);
  const who = k => { const prov = k === 'card' ? cfg?.card : cfg?.mobile, mode = cfg?.modes?.[k === 'card' ? 'card' : 'mobile'];
    if (!prov) return A('no provider set up', 'aucun prestataire configuré');
    const name = { stripe: 'Stripe', flutterwave: 'Flutterwave', notchpay: 'Notch Pay' }[prov] || prov;
    return `${name} · ${mode === 'live' ? A('live', 'réel') : A('test mode', 'mode test')}${k !== 'card' && cfg?.mobile_soon ? ' · ' + A('hidden from sellers until it is live (cards are live)', 'caché aux vendeurs tant qu’il n’est pas en réel (la carte est en réel)') : ''}`; };
  const names = { mtn: 'MTN MoMo', orange: 'Orange Money', card: A('Card (Visa, Mastercard)', 'Carte (Visa, Mastercard)') };
  const protHtml = await admProtectionCard();
  v.innerHTML = protHtml + `<h2>${A('Ways to pay', 'Moyens de paiement')}</h2>
    <p class="small muted">${A('Switch a way to pay off and sellers can no longer choose it for a plan. Card plans that already renew by themselves keep renewing.', 'Désactive un moyen de paiement et les vendeurs ne peuvent plus le choisir pour une formule. Les formules par carte déjà en renouvellement automatique continuent.')}</p>
    <div class="lb" style="margin-bottom:22px">${(sw || []).map(m => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) auto;align-items:center"><div><strong>${names[m.method]}</strong>
        <div class="small muted">${who(m.method)}${m.updated_by ? ' · ' + A('changed', 'modifié') + ' ' + dt(m.updated_at) : ''}</div></div>
      <label class="switch" style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" data-paysw="${m.method}" ${m.enabled ? 'checked' : ''} style="width:auto;min-height:0"> ${m.enabled ? A('On', 'Activé') : A('Off', 'Désactivé')}</label></div>`).join('')}</div>
    <h2>${A('Payments', 'Paiements')}</h2>
    <div class="lb">${(data || []).map(p => `<div class="lb-row" style="grid-template-columns:minmax(0,1fr) auto"><div><strong>${esc(p.shop_name)}</strong> · ${p.plan ? planName(p.plan) + ' · ' + t('monthsN', { n: p.months }) : A('Boost', 'Mise en avant')}
        <div class="small muted">${dt(p.created_at)} · ${t('pm_' + p.method)} · ${esc(p.provider)}${p.error ? ' · ' + esc(p.error) : ''}</div></div>
      <div style="text-align:right"><strong>${fmt(p.amount)}</strong><div><span class="pill ${p.status === 'paid' ? 'ok' : ['failed', 'refunded'].includes(p.status) ? '' : 'sun'}">${t('ps_' + p.status)}</span></div></div></div>`).join('') || `<div class="empty">${A('No payments yet.', 'Aucun paiement.')}</div>`}</div>`;
  v.querySelectorAll('[data-paysw]').forEach(c => c.onchange = async () => {
    c.disabled = true;
    const ok = await admAct('admin_set_payment_method', { p_method: c.dataset.paysw, p_enabled: c.checked });
    if (!ok) c.disabled = false;
  });
  if (me) me.payCfg = null; // sellers' pay window re-reads the switches
  admProtectionWire();
}
async function admShops() {
  const v = $('aview'); const { data } = await sb.rpc('admin_shops', { p_q: ADM.q || null });
  v.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end"><h2>${A('Shops', 'Boutiques')}</h2>
      <form id="as-f" class="row" style="gap:6px"><input id="as-q" value="${esc(ADM.q)}" placeholder="${A('Name, link, phone, city…', 'Nom, lien, téléphone, ville…')}" style="min-width:200px"><button class="ghost">${A('Search', 'Chercher')}</button></form></div>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr))">${(data || []).map(s => `<div class="card order">
      <div class="top"><div><strong>${esc(s.name)}</strong> ${s.verified ? `<span class="pill ok">${t('verified')}</span>` : ''}
        <div class="small muted"><a href="?s=${encodeURIComponent(s.handle)}" target="_blank" rel="noopener">${esc(s.handle)}</a> · ${esc(s.hood)}, ${esc(s.city)}</div>
        <div class="small muted">${esc(s.owner_email || '')} · <a href="${esc(waLink(s.phone, ''))}" target="_blank" rel="noopener">${esc(s.phone || '')}</a></div></div>
        <span>${s.is_test ? `<span class="pill">${A('Test', 'Test')}</span> ` : ''}<span class="pill ${s.plan === 'premium' ? 'sun' : ''}">${planName(s.plan)}</span></span></div>
      <div class="small">${A('Products', 'Produits')} ${s.products} · ${A('orders', 'commandes')} ${s.orders} · ${A('delivered', 'livrées')} ${s.delivered} · ${A('since', 'depuis')} ${dd(s.created_at)}${s.plan !== 'free' && s.plan_until ? ' · ' + t('until', { d: dd(s.plan_until) }) : ''}</div>
      ${!s.listed ? `<div class="small muted">${A('Not listed (seller choice)', 'Non visible (choix du vendeur)')}</div>` : !s.is_public ? `<div class="small err">${A('Hidden after reports', 'Cachée après signalements')}</div>` : ''}
      ${s.open_reports ? `<div class="small">${A('Open reports', 'Signalements ouverts')}: <strong>${s.open_reports}</strong></div>` : ''}
      <div class="row"><select data-plansel="${s.id}" style="width:auto;min-height:36px"><option value="pro">Pro</option><option value="premium">Premium</option><option value="free">${t('free')}</option></select>${monthsSel(s.id)}<button class="ghost" data-setplan="${s.id}">${A('Set plan', 'Changer')}</button></div>
      <div class="row"><button class="ghost" data-verify="${s.id}" data-v="${s.verified ? 0 : 1}">${s.verified ? A('Remove badge', 'Retirer le badge') : A('Give verified badge', 'Donner le badge vérifié')}</button>
        <button class="ghost" data-testshop="${s.id}" data-t="${s.is_test ? 0 : 1}" title="${A('Test shops are left out of Insights', 'Les boutiques de test sont exclues des indicateurs')}">${s.is_test ? A('Count in Insights', 'Compter dans les indicateurs') : A('Mark as test shop', 'Marquer comme test')}</button></div></div>`).join('') || `<div class="empty">${A('No shops found.', 'Aucune boutique trouvée.')}</div>`}</div>`;
  $('as-f').onsubmit = e => { e.preventDefault(); ADM.q = $('as-q').value.trim(); admShops(); };
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b || b.form) return;
    if (b.dataset.setplan) { const id = b.dataset.setplan, p = v.querySelector(`[data-plansel="${id}"]`).value, m = +v.querySelector(`[data-months="${id}"]`).value;
      if (await confirmBox(p === 'free' ? A('Put this shop back on Free now?', 'Remettre cette boutique en Gratuit maintenant ?') : A(`Give ${planName(p)} for ${m} month(s)? Months are added after any time left on the same plan.`, `Donner ${planName(p)} pour ${m} mois ? Les mois s’ajoutent au temps restant sur la même formule.`))) admAct('admin_set_plan', { p_shop: id, p_plan: p, p_months: m }); }
    if (b.dataset.verify) admAct('admin_set_verified', { p_shop: b.dataset.verify, p_verified: b.dataset.v === '1' });
    if (b.dataset.testshop) admAct('admin_set_test_shop', { p_shop: b.dataset.testshop, p_test: b.dataset.t === '1' });
  };
}
async function admReports() {
  const v = $('aview'); const { data } = await sb.rpc('admin_reports');
  const byShop = {}; for (const r of data || []) (byShop[r.shop_id] ||= { name: r.shop_name, handle: r.handle, list: [] }).list.push(r);
  v.innerHTML = `<h2>${A('Reports', 'Signalements')}</h2><p class="muted small">${A('A shop reported by 3 different people in 30 days is hidden. Look at the shop; if the reports are unfair, clear them to show it again.', 'Une boutique signalée par 3 personnes différentes en 30 jours est cachée. Regarde la boutique ; si les signalements sont injustes, efface-les pour la remontrer.')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr))">${Object.entries(byShop).map(([id, s]) => `<div class="card order">
      <div class="top"><div><strong>${esc(s.name)}</strong><div class="small muted"><a href="?s=${encodeURIComponent(s.handle)}" target="_blank" rel="noopener">${esc(s.handle)}</a></div></div><span class="pill sun">${s.list.length}</span></div>
      <div class="lb">${s.list.map(r => `<div class="small"><strong>${esc(t('rr_' + r.reason))}</strong> · ${dt(r.created_at)}${r.details ? `<div class="muted">${esc(r.details)}</div>` : ''}</div>`).join('')}</div>
      <div class="row"><button class="ghost" data-clear="${id}">${A('Clear reports', 'Effacer les signalements')}</button></div></div>`).join('') || `<div class="empty">${A('No open reports.', 'Aucun signalement ouvert.')}</div>`}</div>`;
  v.onclick = async e => { const b = e.target.closest('[data-clear]'); if (b && await confirmBox(A('Clear all reports for this shop? It will show again if it was hidden.', 'Effacer tous les signalements de cette boutique ? Elle réapparaîtra si elle était cachée.'))) admAct('admin_clear_reports', { p_shop: b.dataset.clear }); };
}

/* ---------- report + rules ---------- */
function reportDialog(s) {
  const f = $('dlg-form');
  f.innerHTML = `<h3>${t('reportTitle', { shop: esc(s.name) })}</h3><p class="small muted">${t('reportText')}</p>
    <div class="lb">${['scam','prohibited','fake','abusive','other'].map((r, i) => `<label style="display:flex;gap:10px;align-items:center;color:var(--ink);margin:0"><input type="radio" name="rr" value="${r}" ${i ? '' : 'checked'} style="width:auto;min-height:0">${t('rr_' + r)}</label>`).join('')}</div>
    <label for="rp-d">${t('reportDetails')}</label><textarea id="rp-d" maxlength="300"></textarea>
    <p class="err" id="rp-err"></p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="rp-x">${t('close')}</button><button type="submit">${t('send')}</button></div>`;
  $('rp-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.rpc('report_shop', { p_shop: s.id, p_reason: f.querySelector('input[name=rr]:checked').value, p_details: $('rp-d').value });
    if (error) { $('rp-err').textContent = errText(error); return; }
    f.innerHTML = `<h3>${t('reportSent')}</h3><p class="small">${t('reportSentText')}</p><div class="row" style="justify-content:flex-end"><button type="button" id="rp-ok">${t('close')}</button></div>`;
    $('rp-ok').onclick = () => $('dlg').close();
  };
  $('dlg').showModal();
}
function rulesDialog() {
  const f = $('dlg-form');
  f.innerHTML = `<h3>${t('rulesTitle')}</h3><p class="small">${t('rulesIntro')}</p>
    <ul class="small">${['r1','r2','r3','r4','r5','r6'].map(k => `<li>${t(k)}</li>`).join('')}</ul>
    <p class="small muted">${t('rulesCheck')}</p>
    <p class="small muted">${t('rulesEnd')}</p>
    <div class="row" style="justify-content:flex-end"><button type="button" id="ru-ok">${t('close')}</button></div>`;
  f.onsubmit = e => e.preventDefault();
  $('ru-ok').onclick = () => $('dlg').close();
  $('dlg').showModal();
}

/* ---------- public shop page ---------- */
async function renderShop(handle) {
  const { data: s } = await sb.from('shops').select('*').eq('handle', handle.toLowerCase()).maybeSingle();
  if (!s) { root.innerHTML = `<main class="wrap"><div class="empty">${t('noShop')}</div></main>`; return; }
  setMeta(s.name + ' · Boutikwat', t('metaShop', { shop: s.name, place: s.hood + ', ' + s.city }), '?s=' + encodeURIComponent(s.handle), '',
    { '@context': 'https://schema.org', '@type': 'Store', name: s.name, url: SITE_URL + '?s=' + encodeURIComponent(s.handle),
      address: { '@type': 'PostalAddress', addressLocality: s.city, streetAddress: s.hood, addressCountry: 'CM' } });
  const [{ data: prods }, { data: stats }, { data: revs }, { data: drops }] = await Promise.all([
    sb.from('products').select('*').eq('shop_id', s.id).eq('active', true).order('created_at', { ascending: false }),
    sb.rpc('shop_public_stats', { p_shop: s.id }),
    sb.from('reviews').select('buyer_name,rating,body,reply,created_at').eq('shop_id', s.id).eq('hidden', false).order('created_at', { ascending: false }).limit(10),
    sb.from('drops').select('*').eq('shop_id', s.id).gte('starts_at', new Date(Date.now() - 36e5).toISOString()).order('starts_at').limit(1)
  ]);
  const st = (stats && stats[0]) || {}, drop = drops && drops[0];
  const pids = (prods || []).map(p => p.id); const hasVar = new Set();
  if (pids.length) { const { data: vs } = await sb.from('product_variants').select('product_id').in('product_id', pids).eq('active', true); for (const v of vs || []) hasVar.add(v.product_id); }
  root.innerHTML = `<main class="wrap">
    <div class="shop-head"><div class="avatar">${esc(s.name[0])}</div><div><h2>${esc(s.name)}</h2>
      <div class="row small">${s.verified ? `<span class="pill ok">${t('verified')}</span>` : ''}${effPlan(s) === 'premium' ? `<span class="pill sun">Premium</span>` : effPlan(s) === 'pro' ? `<span class="pill">Pro</span>` : ''}${st.reviews ? `<a class="stars" href="#reviews" style="text-decoration:none">★ ${String(st.rating).replace('.', lang === 'fr' ? ',' : '.')} (${st.reviews})</a>` : ''}<span class="muted">${esc(s.hood)}, ${esc(s.city)}</span>${st.streak >= 7 ? `<span class="pill sun">${t('hot')}</span>` : ''}</div></div></div>
    ${drop ? `<div class="drop-strip"><span><b>${esc(drop.name)}</b> · ${new Date(drop.starts_at).toLocaleString(loc(), { weekday: 'long', hour: '2-digit', minute: '2-digit' })}</span><button class="sun" id="remind" style="min-height:38px">${t('remindMe')}</button></div>` : ''}
    <div class="grid2 shop-grid">
      <div class="pgrid" style="align-content:start">${(prods || []).map(p => `<div class="pcard"><a class="pl" href="?p=${encodeURIComponent(p.id)}">${thumb(p)}<div class="pi"><span class="pp">${fmt(p.price)}</span><span class="pn">${esc(p.name)}</span><span class="ps">${p.stock ? t('depositFrom', { d: fmt(depOf(p.price, s.deposit_percent)) }) : t('soldOut')}</span></div></a>
        <button type="button" class="favbtn" data-fav="${esc(p.id)}" aria-pressed="${isFav(p.id)}" aria-label="${isFav(p.id) ? t('unfav') : t('favourite')}">${IC('heart')}</button>
        <div style="padding:0 12px 12px">${hasVar.has(p.id) || !p.stock ? `<a class="btn${p.stock ? '' : ' ghost'}" style="width:100%;min-height:40px;font-size:14px" href="?p=${encodeURIComponent(p.id)}">${p.stock ? t('chooseSize') : t('notifyMe')}</a>` : `<button data-buy="${p.id}" style="width:100%;min-height:40px;font-size:14px">${t('order')}</button>`}</div></div>`).join('') || `<div class="empty">${t('noProductsPublic')}</div>`}</div>
      <div class="card"><h3>${t('howPay')}</h3><p class="small">${t((s.deposit_percent || 20) >= 100 ? 'howPayFull' : 'howPayText', { pct: s.deposit_percent || 20 })}</p>
        <p class="small"><a href="?t=">${t('trackLink')}</a></p>
        <h3 style="margin-top:14px" id="reviews">${t('reviews')}${st.reviews ? ` <span class="small muted">★ ${String(st.rating).replace('.', lang === 'fr' ? ',' : '.')} · ${t('reviewsN', { n: st.reviews })}</span>` : ''}</h3>${(revs || []).map(reviewHtml).join('') || `<p class="small muted">${t('noReviews')}</p>`}
        ${st.reviews > (revs || []).length ? `<p><button type="button" class="ghost" id="all-revs" style="min-height:40px">${t('seeAllReviews', { n: st.reviews })}</button></p>` : ''}
        <p class="small muted">${t('reviewRule')}</p>
        <p class="small"><button type="button" class="linkish" id="report">${t('reportShop')}</button></p></div></div></main>${footer()}`;
  $('report').onclick = () => reportDialog(s);
  if ($('all-revs')) $('all-revs').onclick = async () => {
    const { data } = await sb.from('reviews').select('buyer_name,rating,body,reply,created_at').eq('shop_id', s.id).eq('hidden', false).order('created_at', { ascending: false }).limit(200);
    const f = $('dlg-form');
    f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${t('reviews')} · ${esc(s.name)}</h3><p class="small muted">★ ${String(st.rating).replace('.', lang === 'fr' ? ',' : '.')} · ${t('reviewsN', { n: st.reviews })}</p>
      <div class="rev-list">${(data || []).map(reviewHtml).join('')}</div><div class="dlg-actions"><button type="button" class="ghost" id="ar-x">${t('close')}</button></div>`;
    f.onsubmit = e => e.preventDefault(); $('ar-x').onclick = () => $('dlg').close(); $('dlg').showModal();
  };
  setBnav('buyer', '');
  if (drop) $('remind').onclick = async e => { e.target.disabled = true; let k = 'bayam.r.' + drop.id, done = false; try { done = !!localStorage.getItem(k); localStorage.setItem(k, '1'); } catch (x) {} if (!done) await sb.rpc('remind_drop', { p_drop: drop.id }); e.target.textContent = t('reminderSet'); };
  root.onclick = e => { const b = e.target.closest('[data-buy]'); if (b) orderDialog(s, prods.find(p => p.id === b.dataset.buy)); };
}
async function orderDialog(s, p, va) {
  const P = await protCfg(), prot = P.enabled && protWays().length > 0;
  const f = $('dlg-form');
  f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${t('orderSheetTitle')}</h3>
    <div class="mini">${thumb(p)}<span><b>${esc(p.name)}</b><span class="small muted">${va ? esc(vLabel(va)) + ' · ' : ''}${esc(s.name)}</span></span><span class="mp">${fmt(p.price)}</span></div>
    <label for="o-name">${t('yourName')}</label><input id="o-name" required maxlength="60" autocomplete="name">
    <label for="o-phone">${t('yourPhone')}</label><input id="o-phone" type="tel" required autocomplete="tel" placeholder="6 77 00 00 00">
    <p class="small muted">${t('buyerPhoneHint')}</p>
    <label style="display:flex;gap:10px;align-items:center;color:var(--ink)"><input id="o-other" type="checkbox" style="width:auto;min-height:0">${t('forSomeone')}</label>
    <div id="o-rec" hidden><label for="o-rname">${t('recName')}</label><input id="o-rname" maxlength="60">
      <label for="o-rphone">${t('recPhone')}</label><input id="o-rphone" type="tel" placeholder="6 77 00 00 00"><p class="small muted">${t('recHint')}</p></div>
    <label for="o-hood">${t('deliveryHood')}</label><input id="o-hood" required maxlength="80" placeholder="Akwa, ${esc(s.city)}">
    <label for="o-ref">${t('refCode')}</label><input id="o-ref" maxlength="20">
    ${prot ? `<label>${A('How do you want to pay?', 'Comment veux-tu payer ?')}</label>
    <div class="pm-choice"><label><input type="radio" name="pm" value="protected" checked><span><b>${IC('verified', 'style="width:15px;height:15px;vertical-align:-2px"')} ${A('Pay through Boutikwat (protected)', 'Payer via Boutikwat (protégé)')}</b><span class="small muted">${A(`Pay the full price now. Boutikwat keeps the money and only pays the seller once you have your order. Problem? Tell us within ${P.release_days} days of delivery.`, `Paie tout maintenant. Boutikwat garde l’argent et ne paie le vendeur qu’une fois ta commande reçue. Un problème ? Dis-le-nous dans les ${P.release_days} jours après la livraison.`)}</span></span></label>
      <label><input type="radio" name="pm" value="direct"><span><b>${A('Pay the seller directly', 'Payer le vendeur directement')}</b><span class="small muted">${A(`Send a ${s.deposit_percent || 20}% deposit to the seller by MoMo, the rest to the rider.`, `Envoie un acompte de ${s.deposit_percent || 20} % au vendeur par MoMo, le reste au livreur.`)}</span></span></label></div>
    <div id="o-prot">${protWaysHtml('pw')}</div>` : ''}
    <div id="o-direct" ${prot ? 'hidden' : ''}><label>${t('youWillSend')}</label>
    <div class="pay-opts"><label><input type="radio" name="pay" value="mtn_momo" checked><span class="dot" style="background:#ffcc00"></span>MTN MoMo</label><label><input type="radio" name="pay" value="orange_money"><span class="dot" style="background:#ff7900"></span>Orange Money</label></div></div>
    <div class="sum" id="o-sum"></div>
    ${faresLine(s) ? `<p class="small muted">${faresLine(s)}</p>` : ''}
    <p class="err" id="o-err"></p>
    <label style="display:flex;gap:10px;align-items:flex-start;color:var(--ink);font-weight:400;margin-top:8px" class="small"><input id="o-ok" type="checkbox" required style="width:auto;min-height:0;margin-top:3px">
      <span>${t('consentBuyer')} <a href="?terms" target="_blank" rel="noopener">${t('termsLink')}</a> · <a href="?privacy" target="_blank" rel="noopener">${t('privacyLink')}</a></span></label>
    <div class="dlg-actions"><button type="submit" id="o-go">${t('confirmOrder')}</button><button type="button" class="ghost" id="o-x">${t('close')}</button></div>`;
  let giftMode = false; try { giftMode = sessionStorage.getItem('bayam.gift') === '1'; } catch (x) {}
  $('o-x').onclick = () => $('dlg').close();
  const isProt = () => prot && f.querySelector('input[name=pm]:checked').value === 'protected';
  const syncSum = () => {
    const pr = isProt();
    if (prot) { $('o-prot').hidden = !pr; $('o-direct').hidden = pr; }
    const fee = protFee(p.price);
    $('o-sum').innerHTML = pr
      ? `<div><span>${t('total')}</span><span>${fmt(p.price)}</span></div>${fee ? `<div class="muted"><span>${A('Protection fee', 'Frais de protection')} (${P.fee_percent} %)</span><span>${fmt(fee)}</span></div>` : ''}<div class="strong hl"><span>${A('To pay now, held by Boutikwat', 'À payer maintenant, gardé par Boutikwat')}</span><span>${fmt(p.price + fee)}</span></div><div class="muted"><span>${A('The seller gets it after delivery', 'Le vendeur le reçoit après la livraison')}</span><span></span></div>`
      : `<div><span>${t('total')}</span><span>${fmt(p.price)}</span></div><div class="strong hl"><span>${t('depositNow', { pct: s.deposit_percent || 20 })}</span><span>≈ ${fmt(depOf(p.price, s.deposit_percent))}</span></div><div class="muted"><span>${t('payRider')}</span><span>≈ ${fmt(p.price - depOf(p.price, s.deposit_percent))}</span></div>`;
  };
  f.querySelectorAll('input[name=pm]').forEach(r => r.onchange = syncSum); syncSum();
  const syncRec = () => {
    const abroad = isBuyerPhone($('o-phone').value) && !isCmMobile($('o-phone').value);
    if (abroad) $('o-other').checked = true;
    $('o-other').disabled = abroad;
    $('o-rec').hidden = !$('o-other').checked;
    $('o-rname').required = $('o-rphone').required = $('o-other').checked;
  };
  $('o-phone').oninput = syncRec; $('o-other').onchange = syncRec;
  if (giftMode) { $('o-other').checked = true; syncRec(); }
  f.onsubmit = async e => {
    e.preventDefault(); $('o-err').textContent = '';
    if (!isBuyerPhone($('o-phone').value)) { $('o-err').textContent = t('e_bad_phone'); return; }
    const other = $('o-other').checked;
    if (other && !isCmMobile($('o-rphone').value)) { $('o-err').textContent = t('e_bad_recipient'); return; }
    $('o-go').disabled = true;
    const protNow = isProt(), way = protNow ? f.querySelector('input[name=pw]:checked').value : null;
    const pay = protNow ? (way === 'orange' ? 'orange_money' : 'mtn_momo') : f.querySelector('input[name=pay]:checked').value;
    const { data, error } = await sb.rpc('place_order', { p_product: p.id, p_buyer_name: $('o-name').value.trim(), p_buyer_phone: $('o-phone').value, p_hood: $('o-hood').value.trim(), p_pay: pay, p_ref: $('o-ref').value.trim() || null, p_recipient_name: other ? $('o-rname').value.trim() : null, p_recipient_phone: other ? $('o-rphone').value : null, p_variant: va ? va.id : null });
    if (error) { $('o-go').disabled = false; $('o-err').textContent = errText(error); return; }
    const o = data[0], phone = $('o-phone').value, bname = $('o-name').value.trim();
    try { localStorage.setItem('bayam.phone', phone); } catch (x) {}
    if (protNow) {
      f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${t('orderedTitle')}</h3><p class="small muted">${t('yourCode')}</p><div class="big-code">${esc(o.tracking_code)}</div>
        <p class="small">${A('Opening the payment…', 'Ouverture du paiement…')}</p><div id="o-pst"></div>
        <div class="dlg-actions"><button type="button" id="o-retry" hidden>${A('Try again', 'Réessayer')}</button><a class="btn ghost" href="?t=${encodeURIComponent(o.tracking_code)}">${t('trackLink')}</a><button type="button" class="ghost" id="o-done">${t('close')}</button></div>`;
      $('o-done').onclick = () => { $('dlg').close(); renderShop(s.handle); };
      const go = async () => { $('o-retry').hidden = true; const done = await protPay(o.tracking_code, phone, way, bname, $('o-pst')); if (!done) $('o-retry').hidden = false; };
      $('o-retry').onclick = go; go();
      return;
    }
    f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${t('orderedTitle')}</h3><p class="small muted">${t('yourCode')}</p><div class="big-code">${esc(o.tracking_code)}</div>
      <div class="sum">${o.discount ? `<div><span>${t('discount')}</span><span>−${fmt(o.discount)}</span></div>` : ''}<div><strong>${t('depositNow', { pct: s.deposit_percent || 20 })}</strong><strong>${fmt(o.deposit)}</strong></div><div class="muted"><span>${t('payRider')}</span><span>${fmt(o.balance)}</span></div></div>
      <p class="small">${t('sendDeposit', { dep: fmt(o.deposit), pay: PAY[o.pay_method], phone: esc(s.phone), code: esc(o.tracking_code) })}</p>
      ${isCmMobile(phone) ? '' : `<p class="small muted">${t('abroadPay')}</p>`}
      <div class="dlg-actions"><a class="btn wa" target="_blank" rel="noopener" href="${esc(waLink(s.phone, t('waSeller', { product: p.name, code: o.tracking_code, dep: fmt(o.deposit) })))}">${WA_IC} ${t('tellSeller')}</a>
      <a class="btn ghost" href="?t=${encodeURIComponent(o.tracking_code)}">${t('trackLink')}</a>
      <button type="button" class="ghost" id="o-done">${t('close')}</button></div>`;
    $('o-done').onclick = () => { $('dlg').close(); renderShop(s.handle); };
  };
  $('dlg').showModal();
}

/* ---------- order tracking (buyers) ---------- */
function renderTrack(code) {
  let phone = ''; try { phone = localStorage.getItem('bayam.phone') || ''; } catch (e) {}
  root.innerHTML = `<main class="wrap" style="max-width:640px"><h2>${t('trackTitle')}</h2>
    <form class="card" id="tr"><div class="grid2" style="gap:10px"><div><label for="tr-code">${t('code')}</label><input id="tr-code" required value="${esc(code || '')}" style="text-transform:uppercase"></div>
      <div><label for="tr-phone">${t('yourPhone')}</label><input id="tr-phone" type="tel" required value="${esc(phone)}"></div></div>
      <p class="err" id="tr-err"></p><button type="submit">${t('track')}</button></form><div id="tr-out" style="margin-top:16px"></div></main>${footer()}`;
  setBnav('buyer', 'orders');
  $('tr').onsubmit = async e => {
    e.preventDefault(); $('tr-err').textContent = '';
    const { data, error } = await sb.rpc('track_order', { p_code: $('tr-code').value, p_phone: $('tr-phone').value });
    if (error || !data || !data.length) { $('tr-err').textContent = error ? errText(error) : t('e_order_not_found'); $('tr-out').innerHTML = ''; return; }
    const o = data[0], i = STATUS.indexOf(o.status);
    const done = o.status === 'delivered', bal = o.price - o.discount - o.deposit, prot = o.pay_mode === 'protected';
    if (prot) await protCfg();
    $('tr-out').innerHTML = `<div class="trk-head"><div class="small">${t('code')} ${esc(o.tracking_code || $('tr-code').value.toUpperCase())}</div><h2>${t('s_' + o.status)}</h2>
        <div class="small">${esc(o.product_name)}${o.variant_label ? ' · ' + esc(o.variant_label) : ''} · <a style="color:#fff" href="?s=${encodeURIComponent(o.shop_handle)}">${esc(o.shop_name)}</a></div></div>
      ${o.status !== 'cancelled' ? `<div class="card"><ol class="timeline">${STATUS.map((k, n) => `<li class="${n < i || done ? 'done' : n === i ? 'now' : 'todo'}"><span class="dot">${n < i || done ? IC('check') : ''}</span><span><b>${t('s_' + k)}</b>${n === i && !done ? `<span>${t('tl_' + k)}</span>` : ''}</span></li>`).join('')}</ol></div>` : ''}
      ${prot ? protTrackHtml(o) : `<div class="sum" style="margin-top:12px"><div><span>${t('depPaidLabel')}</span><span>${fmt(o.deposit)}</span></div><div class="strong"><span>${done ? t('balPaid') : t('payRider')}</span><span>${fmt(bal)}</span></div>${o.rider_name ? `<div class="muted"><span>${t('rider')}</span><span>${esc(o.rider_name)}</span></div>` : ''}</div>`}
      ${o.my_referral_code ? `<div class="card" style="margin-top:12px"><h3>${t('yourRef')}</h3><p class="small">${t('yourRefText')}</p><div class="link-box"><code>${esc(o.my_referral_code)}</code><button class="sun" id="tr-copy">${t('copy')}</button></div></div>` : ''}
      ${o.can_review ? `<form class="card" id="rv" style="margin-top:12px"><h3>${t('leaveReview')}</h3>
        <label for="rv-stars">${t('stars')}</label><select id="rv-stars">${[5,4,3,2,1].map(n => `<option value="${n}">${'★'.repeat(n)}</option>`).join('')}</select>
        <label for="rv-body">${t('comment')}</label><textarea id="rv-body" maxlength="400"></textarea><p class="err" id="rv-err"></p><button type="submit">${t('send')}</button></form>` : ''}`;
    if (prot) protTrackWire(o, $('tr-code').value, $('tr-phone').value, () => $('tr').requestSubmit());
    if (o.my_referral_code) $('tr-copy').onclick = ev => copy(o.my_referral_code, ev.target);
    if (o.can_review) $('rv').onsubmit = async ev => {
      ev.preventDefault();
      const { error: er } = await sb.rpc('leave_review', { p_code: $('tr-code').value, p_phone: $('tr-phone').value, p_rating: +$('rv-stars').value, p_body: $('rv-body').value });
      if (er) { $('rv-err').textContent = errText(er); return; }
      $('rv').innerHTML = `<p>${t('thanksReview')}</p>`;
    };
  };
  // back from a protected payment page: wait for the payment to be confirmed, then show the order
  const opaid = new URLSearchParams(location.search).get('opaid');
  if (opaid && code && phone) {
    $('tr-out').innerHTML = `<div class="card"><p>${A('Checking your payment…', 'Vérification de ton paiement…')}</p><div id="tr-pst"></div></div>`;
    protWait(code, phone, opaid, $('tr-pst')).then(() => { history.replaceState(null, '', '?t=' + encodeURIComponent(code)); $('tr').requestSubmit(); });
    return;
  }
  if (code && phone) $('tr').requestSubmit();
}

/* Boutikwat adverts and annonces.
   - Sponsored products and shops (sellers pay for 7 or 30 days), brand banners and Boutikwat promos (set by the admin)
   - Annonces: classified ads anyone signed in can post; checked by the admin before they go live
   Part of the app.js block, so it shares its helpers. */

const AD_CATS = ['item', 'job', 'service', 'housing', 'event', 'other'];
const AD_CAT_EMOJI = { item: '📦', job: '💼', service: '🛠️', housing: '🏠', event: '🎉', other: '✨' };
const adImg = p => (p ? sb.storage.from('ad-images').getPublicUrl(p).data.publicUrl : '');
const clsImg = p => (p ? sb.storage.from('classified-photos').getPublicUrl(p).data.publicUrl : '');

/* ---------- fetching and counting ---------- */
async function getAds(placement, o = {}) {
  const { data } = await sb.rpc('public_ads', { p_placement: placement, p_city: o.city || null, p_category: o.cat || null,
    p_q: o.q || null, p_exclude: o.exclude || null, p_limit: o.limit || 6 });
  return data || [];
}
// One view per advert per visitor per day is counted on the server; taps the same way.
function adSeen(list) { const ids = (list || []).map(a => a.id); if (ids.length) sb.rpc('ad_seen', { p_ids: ids }).then(() => {}, () => {}); }
document.addEventListener('click', e => {
  const a = e.target.closest('[data-ad]'); if (!a || e.target.closest('[data-fav]')) return;
  const c = window.BAYAM_CONFIG;   // keepalive: the count still goes through when the tap opens another page
  try { fetch(c.supabaseUrl + '/rest/v1/rpc/ad_seen', { method: 'POST', keepalive: true,
    headers: { apikey: c.supabaseKey, Authorization: 'Bearer ' + c.supabaseKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_ids: [a.dataset.ad], p_kind: 'click' }) }); } catch (x) {}
}, true);

/* ---------- what buyers see ---------- */
// A boosted product looks like any product card, marked Sponsorisé.
function sponsoredCard(a) {
  const p = { id: a.product_id, name: a.name, price: a.price, photo_path: a.photo_path, shop_id: a.shop_id, shop_name: a.shop_name, verified: a.verified, hood: a.hood };
  return prodCard(p).replace('<div class="pcard">', `<div class="pcard sponsored" data-ad="${esc(a.id)}">`)
    .replace('<div class="pi">', `<div class="pi"><span class="spon">${t('sponsored')}</span>`);
}
function sponsoredShop(a) {
  return `<a class="shopcard spon-shop" data-ad="${esc(a.id)}" href="?s=${encodeURIComponent(a.shop_handle)}"><span class="avatar">${esc(a.shop_name[0])}</span>
    <span><b>${esc(a.shop_name)}${a.verified ? ' ✓' : ''}</b><span class="small muted">${esc(a.hood)}, ${esc(a.city)} · <span class="spon">${t('featuredShop')}</span></span></span><span class="go">${t('seeShop')}</span></a>`;
}
// Banners (outside brands, marked Pub) and Boutikwat promos.
function bannerStrip(list) {
  if (!list.length) return '';
  return `<div class="banners" role="region" aria-label="${t('adsRegion')}">${list.map(a => {
    const href = a.link_url || '#', ext = /^https:/.test(href), img = adImg(a.image_path);
    return `<a class="banner${img ? ' has-img' : ''}" data-ad="${esc(a.id)}" href="${esc(href)}" ${ext ? 'target="_blank" rel="noopener sponsored"' : ''}
      ${img ? `style="background-image:linear-gradient(90deg,rgba(29,20,14,.78),rgba(29,20,14,.15)),url('${esc(img)}')"` : ''}>
      ${a.kind === 'banner' ? `<span class="pubtag">${t('pubTag')}${a.advertiser ? ' · ' + esc(a.advertiser) : ''}</span>` : ''}
      <b>${esc(a.title)}</b>${a.body ? `<span>${esc(a.body)}</span>` : ''}${a.cta ? `<em>${esc(a.cta)} →</em>` : ''}</a>`;
  }).join('')}</div>`;
}
// Home: banners + featured shops at the top; boosted products mixed into the grid (search: at the top of matching results).
async function homeAds(H) {
  const searching = !!(H.q || H.cat);
  const top = await getAds('home', { city: H.city, limit: 12 });
  const banners = top.filter(a => a.kind === 'banner' || a.kind === 'promo'), shops = top.filter(a => a.kind === 'shop').slice(0, 3);
  const el = $('h-ads');
  if (el) {
    el.innerHTML = bannerStrip(banners) + (shops.length && !searching ? `<div class="sec-head"><h3>${t('featuredShops')}</h3></div><div class="grid3 spon-shops">${shops.map(sponsoredShop).join('')}</div>` : '');
    adSeen(banners.concat(searching ? [] : shops));
  }
  const prods = searching ? (await getAds('search', { city: H.city, cat: H.cat, q: H.q, limit: 2 })).filter(a => a.kind === 'product')
    : top.filter(a => a.kind === 'product').slice(0, 2);
  return prods;
}
function mixSponsored(items, prods, searching) {
  if (!prods.length) return items.map(prodCard).join('');
  const ids = new Set(prods.map(a => a.product_id)), cards = items.filter(p => !ids.has(p.id)).map(prodCard);
  const sp = prods.map(sponsoredCard);
  if (searching) return sp.join('') + cards.join('');
  [2, 7].forEach((at, i) => { if (sp[i]) cards.splice(Math.min(at, cards.length), 0, sp[i]); });
  return cards.join('');
}
// Product page: other sellers' boosted products in the same category.
async function productAds(p, s) {
  const list = (await getAds('product', { cat: p.category, exclude: p.id, limit: 4 })).filter(a => a.kind === 'product' && a.shop_id !== s.id);
  const el = $('pd-spon'); if (!el || !list.length) return;
  el.innerHTML = `<div class="sec-head" style="margin-top:30px"><h3>${t('youMayLike')}</h3><span class="spon">${t('sponsored')}</span></div><div class="pgrid">${list.map(sponsoredCard).join('')}</div>`;
  adSeen(list);
}

/* ---------- Annonces page (?ads) ---------- */
const AN = { q: '', city: '', cat: '', items: [], more: false };
async function renderAnnonces() {
  const q = new URLSearchParams(location.search);
  document.title = t('annoncesTitle') + ' · Boutikwat';
  if (q.has('post')) return renderPostAnnonce();
  if (q.has('mine')) return renderMyAnnonces();
  AN.q = q.get('q') || ''; AN.cat = AD_CATS.includes(q.get('cat')) ? q.get('cat') : '';
  try { AN.city = q.get('city') || localStorage.getItem('bayam.city') || ''; } catch (e) { AN.city = q.get('city') || ''; }
  root.innerHTML = `<section class="hero home"><div class="wrap">
      <label class="city-pill"><span class="sr-only">${t('city')}</span><select id="an-city" aria-label="${t('city')}"><option value="">${t('allCities')}</option>${CITIES.filter(c => c !== 'Other').map(c => `<option ${AN.city === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <h1>${t('annoncesTitle')}</h1><p class="sub">${t('annoncesText')}</p>
      <form class="search v2" id="an-search" role="search">${IC('search')}<input id="an-q" type="search" placeholder="${t('annoncesSearchPh')}" value="${esc(AN.q)}" aria-label="${t('annoncesSearchPh')}"><button type="submit" aria-label="${t('search')}">${IC('search')}</button></form>
    </div></section>
    <main class="wrap">
      <div class="row" style="justify-content:space-between;margin:4px 0 10px;gap:10px"><a class="btn" href="?ads&post">${IC('plus', 'style="width:18px;height:18px"')} ${t('postAnnonce')}</a>${session ? `<a href="?ads&mine">${t('myAnnonces')}</a>` : ''}</div>
      <div class="chips" role="group" aria-label="${t('productCategory')}">${['', ...AD_CATS].map(c => `<button class="${AN.cat === c ? 'sun' : 'ghost'}" data-acat="${c}" aria-pressed="${AN.cat === c}">${c ? AD_CAT_EMOJI[c] + ' ' + t('ac_' + c) : t('catAll')}</button>`).join('')}</div>
      <section id="an-ads"></section>
      <div class="pgrid" id="an-grid">${skeletons(6)}</div>
      <p style="text-align:center;margin-top:14px"><button class="ghost" id="an-more" hidden>${t('loadMore')}</button></p>
      <p class="small muted" style="margin-top:18px">${IC('verified', 'style="width:16px;height:16px"')} ${t('annonceSafety')}</p>
    </main>${footer()}`;
  setBnav('buyer', 'annonces');
  const keep = () => { const u = new URLSearchParams({ ads: '' }); if (AN.q) u.set('q', AN.q); if (AN.city) u.set('city', AN.city); if (AN.cat) u.set('cat', AN.cat); history.replaceState(null, '', '?' + u.toString().replace('ads=', 'ads')); };
  const rerun = () => { keep(); loadAnnonces(false); };
  $('an-search').onsubmit = e => { e.preventDefault(); AN.q = $('an-q').value.trim(); rerun(); };
  $('an-city').onchange = () => { AN.city = $('an-city').value; try { localStorage.setItem('bayam.city', AN.city); } catch (e) {} rerun(); };
  root.querySelector('.chips').onclick = e => { const b = e.target.closest('[data-acat]'); if (!b) return; AN.cat = b.dataset.acat;
    root.querySelectorAll('[data-acat]').forEach(x => { x.className = x.dataset.acat === AN.cat ? 'sun' : 'ghost'; x.setAttribute('aria-pressed', x.dataset.acat === AN.cat); }); rerun(); };
  $('an-more').onclick = () => loadAnnonces(true);
  $('an-grid').onclick = e => { const c = e.target.closest('[data-an]'); if (c) { e.preventDefault(); annonceDialog(AN.items.find(x => x.id === c.dataset.an)); } };
  getAds('annonces', { city: AN.city, limit: 6 }).then(list => { const b = list.filter(a => a.kind === 'banner' || a.kind === 'promo'); const el = $('an-ads'); if (el && b.length) { el.innerHTML = bannerStrip(b); adSeen(b); } });
  loadAnnonces(false);
  const open = q.get('a'); if (open) { const { data } = await sb.rpc('browse_classifieds', { p_limit: 60 }); const it = (data || []).find(x => x.id === open); if (it) annonceDialog(it); }
}
async function loadAnnonces(append) {
  const { data, error } = await sb.rpc('browse_classifieds', { p_q: AN.q || null, p_city: AN.city || null, p_category: AN.cat || null, p_limit: 24, p_offset: append ? AN.items.length : 0 });
  if (error) { $('an-grid').innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  AN.items = append ? AN.items.concat(data || []) : (data || []); AN.more = (data || []).length === 24;
  $('an-grid').innerHTML = AN.items.map(annonceCard).join('') || `<div class="empty" style="grid-column:1/-1">${t('noAnnonces')}<br><a href="?ads&post">${t('postFirst')}</a></div>`;
  $('an-more').hidden = !AN.more;
}
const anPrice = c => (c.price == null ? t('priceOnAsk') : c.price === 0 ? t('free') : fmt(c.price));
function anThumb(c, cls = 'thumb') {
  const u = clsImg(c.photo_paths && c.photo_paths[0]);
  return u ? `<div class="${cls}" style="background-image:url('${esc(u)}')" role="img" aria-label="${esc(c.title)}"></div>`
    : `<div class="${cls} an-ph" aria-hidden="true">${AD_CAT_EMOJI[c.category] || '✨'}</div>`;
}
function annonceCard(c) {
  return `<div class="pcard"><a class="pl" data-an="${esc(c.id)}" href="?ads&a=${encodeURIComponent(c.id)}">${anThumb(c)}
    <div class="pi"><span class="pp">${anPrice(c)}</span><span class="pn">${esc(c.title)}</span>
    <span class="ps">${AD_CAT_EMOJI[c.category] || ''} ${t('ac_' + c.category)} · ${esc(c.hood ? c.hood + ', ' : '')}${esc(c.city)}</span></div></a></div>`;
}
function annonceDialog(c) {
  if (!c) return;
  const f = $('dlg-form'), link = location.origin + '/?ads&a=' + c.id;
  const photos = (c.photo_paths || []).map(clsImg).filter(Boolean);
  f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>
    ${photos.length ? `<div class="an-photos">${photos.map(u => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>` : ''}
    <span class="small muted">${AD_CAT_EMOJI[c.category]} ${t('ac_' + c.category)} · ${esc(c.hood ? c.hood + ', ' : '')}${esc(c.city)} · ${dd(c.created_at)}</span>
    <h3 style="margin:4px 0">${esc(c.title)}</h3><div class="bigprice" style="font-size:24px">${anPrice(c)}</div>
    <p style="white-space:pre-line">${esc(c.body)}</p>
    <div class="note small" style="background:var(--sun-soft);border-radius:var(--r-sm);padding:10px 12px">${t('annonceSafety')}</div>
    <div class="dlg-actions"><a class="btn wa" target="_blank" rel="noopener" href="${esc(waLink(c.phone, t('waAnnonce', { title: c.title, link })))}">${WA_IC} ${t('contactWa')}</a>
      <div class="row" style="justify-content:center;gap:16px"><a target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(c.title + ' · ' + link)}">${t('shareWa')}</a><button type="button" class="linkish" id="an-report">${t('reportAnnonce')}</button></div>
      <button type="button" class="ghost" id="an-x">${t('close')}</button></div>`;
  f.onsubmit = e => e.preventDefault();
  $('an-x').onclick = () => $('dlg').close();
  $('an-report').onclick = () => reportAnnonce(c);
  $('dlg').showModal();
}
function reportAnnonce(c) {
  const f = $('dlg-form');
  f.innerHTML = `<h3>${t('reportAnnonce')}</h3><label for="ra-why">${t('reportWhy')}</label>
    <select id="ra-why">${['scam', 'prohibited', 'fake', 'abusive', 'other'].map(k => `<option value="${k}">${t('rr_' + k)}</option>`).join('')}</select>
    <label for="ra-more">${t('reportMore')}</label><textarea id="ra-more" maxlength="500" rows="3"></textarea><p class="err" id="ra-err"></p>
    <div class="dlg-actions"><button type="submit">${t('send')}</button><button type="button" class="ghost" id="ra-x">${t('close')}</button></div>`;
  $('ra-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.rpc('report_classified', { p_id: c.id, p_reason: $('ra-why').value, p_details: $('ra-more').value });
    if (error) { $('ra-err').textContent = errText(error); return; }
    f.innerHTML = `<h3>${t('reportThanks')}</h3><p class="muted">${t('reportThanksAnnonce')}</p><div class="dlg-actions"><button type="button" id="ra-ok">${t('close')}</button></div>`;
    $('ra-ok').onclick = () => $('dlg').close();
  };
}

/* sign in on the Annonces pages (no shop needed) */
function annonceSignIn(back) {
  root.innerHTML = `<main class="wrap" style="max-width:520px;padding-top:28px"><form class="card" id="as-form" style="display:grid;gap:4px">
    <h2 style="margin:0">${t('postAnnonce')}</h2><p class="muted small">${t('annonceSignIn')}</p>
    <label for="as-email">${t('email')}</label><input id="as-email" type="email" required autocomplete="email" placeholder="toi@exemple.com">
    <div id="as-code-box" hidden><label for="as-code">${t('code')}</label><input id="as-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10"></div>
    <p class="err" id="as-err"></p><button type="submit" id="as-go">${t('sendCode')}</button><p class="small muted" id="as-note"></p>
    <a href="?ads">← ${t('annoncesTitle')}</a></form></main>${footer()}`;
  let sent = false;
  $('as-form').onsubmit = async e => {
    e.preventDefault(); $('as-err').textContent = ''; $('as-go').disabled = true;
    const email = $('as-email').value.trim();
    if (!sent) {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + back } });
      $('as-go').disabled = false;
      if (error) { $('as-err').textContent = errText(error); return; }
      sent = true; $('as-code-box').hidden = false; $('as-go').textContent = t('verify'); $('as-note').textContent = t('codeSent'); $('as-code').focus();
    } else {
      const { error } = await sb.auth.verifyOtp({ email, token: $('as-code').value.trim(), type: 'email' });
      $('as-go').disabled = false;
      if (error) { $('as-err').textContent = t('e_code'); return; }
      route();
    }
  };
}

/* post an annonce */
function renderPostAnnonce() {
  if (!session) return annonceSignIn('?ads&post');
  $('sign-out').hidden = false; $('sign-out').textContent = t('signOut'); $('sign-out').title = t('signOut');
  root.innerHTML = `<main class="wrap" style="max-width:620px;padding-top:22px"><p class="small"><a href="?ads">← ${t('annoncesTitle')}</a></p>
    <form class="card" id="pa" style="display:grid;gap:2px"><h2 style="margin:0 0 6px">${t('postAnnonce')}</h2>
      <label for="pa-title">${t('anTitle')}</label><input id="pa-title" required minlength="3" maxlength="80" placeholder="${t('anTitlePh')}">
      <div class="grid2" style="gap:10px"><div><label for="pa-cat">${t('productCategory')}</label><select id="pa-cat">${AD_CATS.map(c => `<option value="${c}">${AD_CAT_EMOJI[c]} ${t('ac_' + c)}</option>`).join('')}</select></div>
        <div><label for="pa-price">${t('anPrice')}</label><input id="pa-price" type="number" min="0" step="50" placeholder="${t('anPricePh')}"></div></div>
      <div class="grid2" style="gap:10px"><div><label for="pa-city">${t('city')}</label><select id="pa-city">${CITIES.map(c => `<option value="${c}">${c === 'Other' ? t('otherCity') : c}</option>`).join('')}</select></div>
        <div><label for="pa-hood">${t('hood')}</label><input id="pa-hood" maxlength="60" placeholder="${t('optional')}"></div></div>
      <label for="pa-phone">${t('anPhone')}</label><input id="pa-phone" type="tel" required placeholder="6XX XX XX XX"><p class="small muted">${t('anPhoneHelp')}</p>
      <label for="pa-body">${t('anBody')}</label><textarea id="pa-body" required minlength="10" maxlength="1000" rows="5" placeholder="${t('anBodyPh')}"></textarea>
      <label for="pa-photos">${t('anPhotos')}</label><input id="pa-photos" type="file" accept="image/*" multiple>
      <label style="display:flex;gap:10px;align-items:flex-start;color:var(--ink);margin-top:8px"><input id="pa-ok" type="checkbox" required style="width:auto;min-height:0;margin-top:4px"><span class="small">${t('anConsent')} <a href="?terms" target="_blank">${t('termsLink')}</a></span></label>
      <p class="err" id="pa-err"></p><button type="submit" id="pa-go">${t('anSubmit')}</button>
      <p class="small muted">${t('anReviewNote')}</p></form></main>${footer()}`;
  try { const c = localStorage.getItem('bayam.city'); if (c) $('pa-city').value = c; } catch (e) {}
  $('pa').onsubmit = async e => {
    e.preventDefault(); $('pa-err').textContent = '';
    if (!isCmMobile($('pa-phone').value)) { $('pa-err').textContent = t('e_phone_cm'); return; }
    const files = [...$('pa-photos').files].slice(0, 4);
    $('pa-go').disabled = true; $('pa-go').textContent = t('saving');
    try {
      const paths = [];
      for (const f of files) {
        const blob = await resizeImage(f), path = `${session.user.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from('classified-photos').upload(path, blob, { contentType: 'image/jpeg' });
        if (error) throw error; paths.push(path);
      }
      const price = $('pa-price').value === '' ? null : +$('pa-price').value;
      const { error } = await sb.rpc('post_classified', { p_title: $('pa-title').value.trim(), p_body: $('pa-body').value.trim(), p_price: price,
        p_category: $('pa-cat').value, p_city: $('pa-city').value, p_hood: $('pa-hood').value.trim(), p_phone: $('pa-phone').value, p_photos: paths });
      if (error) throw error;
      history.replaceState(null, '', '?ads&mine&posted=1'); renderMyAnnonces();
    } catch (err) {
      const m = String(err.message || '');
      $('pa-err').textContent = /annonce_limit/.test(m) ? t('e_annonce_limit') : /bad_phone/.test(m) ? t('e_phone_cm') : errText(err);
      $('pa-go').disabled = false; $('pa-go').textContent = t('anSubmit');
    }
  };
}

/* the poster's own annonces */
async function renderMyAnnonces() {
  if (!session) return annonceSignIn('?ads&mine');
  $('sign-out').hidden = false; $('sign-out').textContent = t('signOut'); $('sign-out').title = t('signOut');
  const { data, error } = await sb.from('classifieds').select('*').eq('owner_id', session.user.id).order('created_at', { ascending: false });
  const posted = new URLSearchParams(location.search).has('posted');
  root.innerHTML = `<main class="wrap" style="max-width:760px;padding-top:22px"><p class="small"><a href="?ads">← ${t('annoncesTitle')}</a></p>
    <div class="row" style="justify-content:space-between"><h2 style="margin:0">${t('myAnnonces')}</h2><a class="btn" href="?ads&post">${IC('plus', 'style="width:18px;height:18px"')} ${t('postAnnonce')}</a></div>
    ${posted ? `<div class="card" style="border:2px solid var(--ok);margin:12px 0">${IC('check')} <b>${t('anPosted')}</b><p class="small muted" style="margin:4px 0 0">${t('anReviewNote')}</p></div>` : ''}
    ${error ? `<p class="err">${esc(errText(error))}</p>` : ''}
    <div class="grid2" style="margin-top:12px" id="ma">${(data || []).map(c => {
      const st = c.status === 'live' && new Date(c.expires_at) < new Date() ? 'expired' : c.status;
      return `<div class="card ocard"><div class="oh">${anThumb(c)}<div><strong>${esc(c.title)}</strong><div class="small muted">${anPrice(c)} · ${esc(c.city)}</div></div></div>
        <div class="row small" style="justify-content:space-between"><span class="pill ${st === 'live' ? 'ok' : st === 'pending' ? 'sun' : ''}">${t('as_' + st)}</span>
          <span>${st === 'live' ? t('untilDate', { d: dd(c.expires_at) }) : st === 'rejected' && c.review_note ? esc(c.review_note) : ''}</span></div>
        <div class="acts2">${st === 'live' ? `<a class="btn ghost" href="?ads&a=${c.id}">${t('see')}</a><button class="ok" data-ma="sold" data-id="${c.id}">${t('markSold')}</button>` : ''}
          ${(st === 'live' || st === 'expired') && c.approved_at ? `<button class="ghost" data-ma="renew" data-id="${c.id}">${t('renew30')}</button>` : ''}
          ${['live', 'pending', 'expired'].includes(st) ? `<button class="ghost" data-ma="remove" data-id="${c.id}">${t('takeDown')}</button>` : ''}</div></div>`;
    }).join('') || `<div class="empty" style="grid-column:1/-1">${t('noMyAnnonces')}</div>`}</div></main>${footer()}`;
  setBnav('buyer', 'annonces');
  $('ma').onclick = async e => {
    const b = e.target.closest('[data-ma]'); if (!b) return;
    if (b.dataset.ma === 'remove' && !(await confirmBox(t('confirmTakeDown')))) return;
    b.disabled = true;
    const { error } = await sb.rpc('my_classified_action', { p_id: b.dataset.id, p_action: b.dataset.ma });
    if (error) alertBox(errText(error)); renderMyAnnonces();
  };
}

/* ---------- sellers: promote (Pub tab) ---------- */
async function viewAds() {
  const v = $('view');
  if (!me.payCfg) { const c = await payCall({ action: 'config' }); me.payCfg = c && !c.error ? c : { card: null, mobile: null }; }
  const P = me.payCfg.boost_prices || { product: { 7: 1000, 30: 3500 }, shop: { 7: 2500, 30: 8000 } };
  const { data: mine } = await sb.rpc('my_ads');
  const ok = me.products.filter(p => p.active !== false && p.review_status === 'ok');
  const now = new Date();
  v.innerHTML = `<div id="pay-status"></div>
    <div class="sec-head"><h2 style="margin:0">${t('promoteTitle')}</h2></div><p class="muted" style="margin-top:0">${t('promoteText')}</p>
    <div class="grid2">
      <form class="card boost-card" id="bp"><span class="fi">${IC('star')}</span><h3>${t('boostProduct')}</h3><p class="small muted">${t('boostProductText')}</p>
        <label for="bp-prod">${t('product')}</label><select id="bp-prod" ${ok.length ? '' : 'disabled'}>${ok.map(p => `<option value="${p.id}">${esc(p.name)} · ${fmt(p.price)}</option>`).join('') || `<option>${t('noProductsYet')}</option>`}</select>
        <div class="chips" style="margin:10px 0 6px">${[7, 30].map((d, i) => `<label class="dchip"><input type="radio" name="bp-days" value="${d}" ${i ? '' : 'checked'}><span>${t('daysN', { n: d })} · ${fmt(P.product[d])}</span></label>`).join('')}</div>
        <button type="submit" ${ok.length ? '' : 'disabled'}>${t('boostNow')}</button></form>
      <form class="card boost-card" id="bs"><span class="fi">${IC('home')}</span><h3>${t('boostShop')}</h3><p class="small muted">${t('boostShopText')}</p>
        <div class="chips" style="margin:10px 0 6px">${[7, 30].map((d, i) => `<label class="dchip"><input type="radio" name="bs-days" value="${d}" ${i ? '' : 'checked'}><span>${t('daysN', { n: d })} · ${fmt(P.shop[d])}</span></label>`).join('')}</div>
        <button type="submit">${t('boostNow')}</button></form>
    </div>
    <div class="sec-head"><h3>${t('myBoosts')}</h3></div>
    ${(mine || []).length ? `<div class="card" style="overflow-x:auto"><table class="ins-table"><thead><tr><th>${t('boostWhat')}</th><th>${t('boostWhen')}</th><th>${t('views')}</th><th>${t('taps')}</th><th>${t('statusCol')}</th></tr></thead><tbody>
      ${mine.map(a => { const live = a.status === 'active' && new Date(a.ends_at) > now && new Date(a.starts_at) <= now;
        const st = a.status === 'active' ? (new Date(a.ends_at) <= now ? 'ended' : new Date(a.starts_at) > now ? 'queued' : 'active') : a.status;
        const pr = me.products.find(p => p.id === a.product_id);
        return `<tr><td>${a.kind === 'shop' ? t('boostShop') : esc(pr ? pr.name : t('product'))}</td><td>${a.starts_at ? dd(a.starts_at) + ' → ' + dd(a.ends_at) : '–'}</td>
          <td>${num(a.views)}</td><td>${num(a.clicks)}${a.views ? ` <span class="muted small">(${Math.round(100 * a.clicks / a.views)} %)</span>` : ''}</td><td><span class="pill ${live ? 'ok' : ''}">${t('bst_' + st)}</span></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="empty">${t('noBoosts')}</div>`}
    <p class="small muted" style="margin-top:12px">${t('boostRules')}</p>`;
  $('bp').onsubmit = e => { e.preventDefault(); boostDialog('product', $('bp-prod').value, +$('bp').querySelector('[name=bp-days]:checked').value, P); };
  $('bs').onsubmit = e => { e.preventDefault(); boostDialog('shop', null, +$('bs').querySelector('[name=bs-days]:checked').value, P); };
  if (me.boostPick) { const x = me.boostPick; me.boostPick = null; if (ok.some(p => p.id === x)) { $('bp-prod').value = x; $('bp').scrollIntoView({ block: 'center' }); } }
}
function boostDialog(kind, productId, days, P) {
  const cfg = me.payCfg, f = $('dlg-form'), price = P[kind][days];
  const pr = me.products.find(p => p.id === productId);
  const off = k => (k !== 'card' && (cfg.mobile_soon || !cfg.mobile)) || (k === 'card' && !cfg.card) || (cfg.off || []).includes(k);
  const first = ['mtn', 'orange', 'card'].find(k => !off(k));
  f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${kind === 'shop' ? t('boostShop') : t('boostProduct')}</h3>
    ${pr ? `<div class="mini">${thumb(pr)}<span><b>${esc(pr.name)}</b><span class="small muted">${t('daysN', { n: days })}</span></span><span class="mp">${fmt(price)}</span></div>` : `<p>${t('daysN', { n: days })} · <b>${fmt(price)}</b></p>`}
    <label>${t('payPlanWith')}</label>
    <div class="pay-opts one">${[['mtn', 'MTN MoMo', '#ffcc00'], ['orange', 'Orange Money', '#ff7900'], ['card', t('pm_card'), '#1d140e']].map(([k, n, c]) => `<label style="${off(k) ? 'opacity:.55' : ''}"><input type="radio" name="bm" value="${k}" ${off(k) ? 'disabled' : ''} ${k === first ? 'checked' : ''}><span class="dot" style="background:${c}"></span>${n}${off(k) && k !== 'card' && cfg.mobile_soon ? ` <span class="small muted">· ${t('soon')}</span>` : ''}</label>`).join('')}</div>
    <div id="bm-phone-box"><label for="bm-phone">${t('payPhone')}</label><input id="bm-phone" type="tel" value="${esc(String(me.shop.phone || '').replace(/^\+?237/, ''))}"></div>
    <div class="sum"><div class="strong"><span>${t('total')}</span><span>${fmt(price)}</span></div><div class="muted"><span>${t('boostOnce')}</span><span></span></div></div>
    <p class="err" id="bm-err">${first ? '' : t('payNoneNow')}</p>
    <div class="dlg-actions"><button type="submit" id="bm-go" ${first ? '' : 'disabled'}>${t('payNow')}</button><button type="button" class="ghost" id="bm-x">${t('close')}</button></div>`;
  const sync = () => { const m = f.querySelector('[name=bm]:checked'); $('bm-phone-box').hidden = !m || m.value === 'card'; };
  f.onchange = sync; sync();
  $('bm-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault();
    const method = f.querySelector('[name=bm]:checked').value;
    if (method !== 'card' && !isCmMobile($('bm-phone').value)) { $('bm-err').textContent = t('e_phone_cm'); return; }
    $('bm-go').disabled = true; $('bm-err').textContent = '';
    const r = await payCall({ action: 'boost', kind, product_id: productId, days, method, phone: $('bm-phone').value });
    if (r.error) { $('bm-go').disabled = false; $('bm-err').textContent = payErr(r.error); return; }
    if (r.url) { location.href = r.url; return; }
    $('dlg').close(); me.tab = 'ads'; waitForPayment(r.payment_id, method, null, true);
  };
  $('dlg').showModal();
}

/* ---------- reviews: the seller answers, the admin hides abusive ones ---------- */
async function viewReviews() {
  const v = $('view');
  const { data, error } = await sb.from('reviews').select('id,buyer_name,rating,body,reply,hidden,hidden_reason,created_at').eq('shop_id', me.shop.id).order('created_at', { ascending: false }).limit(100);
  const shown = (data || []).filter(r => !r.hidden), avg = shown.length ? Math.round(10 * shown.reduce((a, r) => a + r.rating, 0) / shown.length) / 10 : null;
  v.innerHTML = `<div class="sec-head"><h2 style="margin:0">${t('reviews')}</h2>${avg != null ? `<span class="stars">★ ${String(avg).replace('.', lang === 'fr' ? ',' : '.')} · ${t('reviewsN', { n: shown.length })}</span>` : ''}</div>
    <p class="muted" style="margin-top:0">${t('reviewsSellerText')}</p>${error ? `<p class="err">${esc(errText(error))}</p>` : ''}
    <div class="grid2" id="rv-list">${(data || []).map(r => `<div class="card review-card${r.hidden ? ' is-hidden' : ''}">
      ${reviewHtml({ ...r, reply: null })}
      ${r.hidden ? `<p class="small err" style="margin:6px 0 0">${t('reviewHiddenBy')}${r.hidden_reason ? ': ' + esc(r.hidden_reason) : ''}</p>` : `
      <form data-rid="${r.id}" style="display:grid;gap:6px;margin-top:8px"><label class="small" for="rp-${r.id}">${t('yourReply')}</label>
        <textarea id="rp-${r.id}" maxlength="500" rows="2" placeholder="${t('replyPh')}">${esc(r.reply || '')}</textarea>
        <div class="row" style="gap:8px"><button type="submit" style="min-height:40px">${r.reply ? t('saveReply') : t('postReply')}</button><span class="small muted" data-st></span></div></form>`}</div>`).join('')
      || `<div class="empty" style="grid-column:1/-1">${t('noReviewsSeller')}</div>`}</div>`;
  $('rv-list').onsubmit = async e => {
    e.preventDefault(); const f = e.target.closest('[data-rid]'); if (!f) return;
    const b = f.querySelector('button'), st = f.querySelector('[data-st]'); b.disabled = true;
    const { error } = await sb.rpc('reply_review', { p_review: f.dataset.rid, p_text: f.querySelector('textarea').value });
    b.disabled = false; st.textContent = error ? errText(error) : t('saved');
    if (!error) b.textContent = f.querySelector('textarea').value.trim() ? t('saveReply') : t('postReply');
  };
}
async function admReviews() {
  const v = $('aview');
  const onlyHidden = !!ADM.revHidden;
  const { data, error } = await sb.rpc('admin_reviews', { p_only_hidden: onlyHidden });
  v.innerHTML = `<div class="sec-head"><h2 style="margin:0">${A('Reviews', 'Avis')}</h2>
      <label class="dchip"><input type="checkbox" id="rv-hidden" ${onlyHidden ? 'checked' : ''}><span>${A('Hidden only', 'Masqués seulement')}</span></label></div>
    <p class="muted small">${A('Hide a review that insults, threatens, shares a phone number or is clearly fake. Hidden reviews leave the shop’s rating; the seller sees that you hid it and why.', 'Masque un avis qui insulte, menace, donne un numéro de téléphone ou est clairement faux. Un avis masqué ne compte plus dans la note ; le vendeur voit que tu l’as masqué et pourquoi.')}</p>
    ${error ? `<p class="err">${esc(errText(error))}</p>` : ''}
    <div class="grid2" id="adm-rv">${(data || []).map(r => `<div class="card review-card${r.hidden ? ' is-hidden' : ''}">
      <div class="small muted"><a href="?s=${encodeURIComponent(r.shop_handle)}">${esc(r.shop_name)}</a> · ${dt(r.created_at)}</div>
      ${reviewHtml(r)}
      ${r.hidden ? `<p class="small err" style="margin:6px 0">${A('Hidden', 'Masqué')}${r.hidden_reason ? ': ' + esc(r.hidden_reason) : ''}</p>` : ''}
      <div class="row" style="gap:8px;margin-top:8px">${r.hidden ? `<button class="ghost" data-show="${r.id}" style="min-height:38px">${A('Show again', 'Afficher à nouveau')}</button>` : `<button class="ghost" data-hide="${r.id}" style="min-height:38px">${A('Hide', 'Masquer')}</button>`}</div></div>`).join('')
      || `<div class="empty" style="grid-column:1/-1">${onlyHidden ? A('No hidden reviews.', 'Aucun avis masqué.') : A('No reviews yet.', 'Pas encore d’avis.')}</div>`}</div>`;
  $('rv-hidden').onchange = () => { ADM.revHidden = $('rv-hidden').checked; admReviews(); };
  $('adm-rv').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.hide) {
      const why = await promptBox(A('Hide this review? Give a short reason the seller will see.', 'Masquer cet avis ? Donne une raison courte que le vendeur verra.'), A('Insult or abuse', 'Insulte ou propos abusifs'));
      if (why === null) return;
      await admAct('admin_hide_review', { p_review: b.dataset.hide, p_hidden: true, p_reason: why });
    }
    if (b.dataset.show) await admAct('admin_hide_review', { p_review: b.dataset.show, p_hidden: false });
  };
}

/* ---------- admin: Pilot scorecard ---------- */
// The four numbers that show whether the pilot works. Targets are suggested starting points, not rules.
const PILOT_TARGETS = { retention: 60, perSeller: 3, repeat: 25, paying: 25 };
async function admPilot() {
  const v = $('aview');
  let start = ''; try { start = localStorage.getItem('bayam.pilotStart') || ''; } catch (e) {}
  v.innerHTML = `<p class="muted">${A('Loading…', 'Chargement…')}</p>`;
  const { data: P, error } = await sb.rpc('admin_pilot', { p_start: start || null });
  if (error || !P) { v.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  const pct = x => (x == null ? '–' : x + ' %');
  // status: 'ok' on or above target, 'near' at 70 % of it or more, 'low' below, 'wait' when there is too little data to judge
  const judge = (val, target, enough) => (!enough || val == null ? 'wait' : val >= target ? 'ok' : val >= target * 0.7 ? 'near' : 'low');
  const stLabel = { ok: A('On track', 'Sur la bonne voie'), near: A('Close', 'Presque'), low: A('Below target', 'Sous l’objectif'), wait: A('Not enough data yet', 'Pas encore assez de données') };
  const cards = [
    { k: 'retention', title: A('Sellers still active after 4 weeks', 'Vendeurs encore actifs après 4 semaines'), val: P.retention.pct, show: pct(P.retention.pct),
      sub: A(`${P.retention.kept} of ${P.retention.eligible} sellers who joined 4+ weeks ago were active in the last 7 days`, `${P.retention.kept} sur ${P.retention.eligible} vendeurs inscrits depuis 4 semaines ou plus ont été actifs ces 7 derniers jours`),
      target: PILOT_TARGETS.retention + ' %', enough: P.retention.eligible >= 3 },
    { k: 'perSeller', title: A('Orders per active seller, last 7 days', 'Commandes par vendeur actif, 7 derniers jours'), val: P.orders_per_active_seller_7d, show: P.orders_per_active_seller_7d == null ? '–' : String(P.orders_per_active_seller_7d).replace('.', lang === 'fr' ? ',' : '.'),
      sub: A(`${P.orders_7d} orders (${P.delivered_7d} delivered) from ${P.active_7d} active sellers`, `${P.orders_7d} commandes (${P.delivered_7d} livrées) pour ${P.active_7d} vendeurs actifs`),
      target: PILOT_TARGETS.perSeller + A(' a week', ' par semaine'), enough: P.active_7d >= 3 },
    { k: 'repeat', title: A('Buyers who ordered again', 'Clients qui ont recommandé'), val: P.repeat_pct, show: pct(P.repeat_pct),
      sub: A(`${P.repeat_buyers} of ${P.buyers} buyers ordered 2 times or more`, `${P.repeat_buyers} sur ${P.buyers} clients ont commandé 2 fois ou plus`),
      target: PILOT_TARGETS.repeat + ' %', enough: P.buyers >= 10 },
    { k: 'paying', title: A('Sellers who paid for a plan or boost', 'Vendeurs qui ont payé une formule ou une mise en avant'), val: P.paying_pct, show: pct(P.paying_pct),
      sub: A(`${P.paying_sellers} of ${P.sellers} sellers · ${fmt(P.revenue)} received (plans ${fmt(P.revenue_plans)}, boosts ${fmt(P.revenue_boosts)})`, `${P.paying_sellers} sur ${P.sellers} vendeurs · ${fmt(P.revenue)} reçus (formules ${fmt(P.revenue_plans)}, mises en avant ${fmt(P.revenue_boosts)})`),
      target: PILOT_TARGETS.paying + ' %', enough: P.sellers >= 4 },
  ];
  const noon = d => d + 'T12:00:00';   // date-only values: show the same day in every time zone
  const weeks = (P.weeks || []).map(w => ({ ...w, start: noon(w.from) }));
  const recent = weeks.slice(-12);
  v.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap">
      <div><h2 style="margin:0">${A('Pilot scorecard', 'Tableau de bord du pilote')}</h2>
        <p class="muted small" style="margin:4px 0 0">${A(`Day ${P.days} of the pilot, since ${dd(noon(P.start))}. Test shops are left out.`, `Jour ${P.days} du pilote, depuis le ${dd(noon(P.start))}. Les boutiques de test ne comptent pas.`)}</p></div>
      <div class="row" style="gap:8px;align-items:flex-end"><label class="small" style="display:grid;gap:2px">${A('Pilot start', 'Début du pilote')}<input type="date" id="pl-start" value="${esc(start || P.start)}" style="min-height:40px"></label>
        <button class="ghost" id="pl-csv">${A('Download CSV', 'Télécharger CSV')}</button><button class="ghost" id="pl-print">${A('Print / PDF', 'Imprimer / PDF')}</button></div></div>
    <div class="pilot-cards">${cards.map(c => { const st = judge(c.val, c.k === 'perSeller' ? PILOT_TARGETS.perSeller : PILOT_TARGETS[c.k], c.enough);
      return `<div class="pilot-card ${st}"><span class="pl-st">${stLabel[st]}</span><span class="pl-title">${c.title}</span><b>${c.show}</b>
        <small>${c.sub}</small><small class="pl-target">${A('Suggested target', 'Objectif suggéré')}: ${c.target}</small></div>`; }).join('')}</div>
    ${recent.length > 1 ? `<div class="ins-charts">
      <div class="card ins-chart"><h4>${A('Orders per week', 'Commandes par semaine')}</h4>${barChart(recent, 'orders')}</div>
      <div class="card ins-chart"><h4>${A('Active sellers and buyers per week', 'Vendeurs actifs et clients par semaine')}</h4><p class="small muted"><span style="color:#e9482c">■</span> ${A('active sellers', 'vendeurs actifs')} · <span>■</span> ${A('buyers', 'clients')}</p>${barChart(recent, null, { lines: ['active', 'buyers'] })}</div></div>` : ''}
    <div class="card" style="overflow-x:auto;margin-top:14px"><table class="ins-table"><thead><tr><th>${A('Week', 'Semaine')}</th><th>${A('Sellers', 'Vendeurs')}</th><th>${A('Active', 'Actifs')}</th><th>${A('Orders', 'Commandes')}</th><th>${A('Buyers', 'Clients')}</th><th>${A('Returning', 'Qui reviennent')}</th><th>${A('Received', 'Reçu')}</th></tr></thead><tbody>
      ${weeks.slice().reverse().map(w => `<tr><td>${w.week} <span class="small muted">· ${dd(noon(w.from))}${w.to !== w.from ? '–' + dd(noon(w.to)) : ''}</span></td><td>${w.sellers}</td><td>${w.active}</td><td>${w.orders}</td><td>${w.buyers}</td><td>${w.returning}</td><td>${w.revenue ? fmt(w.revenue) : '–'}</td></tr>`).join('')}
    </tbody></table></div>
    <details class="small muted" style="margin-top:12px"><summary style="cursor:pointer">${A('How these are counted', 'Comment c’est calculé')}</summary>
      <ul style="margin:8px 0 0;padding-left:18px">
        <li>${A('A seller is active on a day if they open their dashboard, get or deliver an order, or add a product.', 'Un vendeur est actif un jour s’il ouvre son tableau de bord, reçoit ou livre une commande, ou ajoute un produit.')}</li>
        <li>${A('Cancelled orders are left out. A buyer is recognised by phone number, however it was typed.', 'Les commandes annulées ne comptent pas. Un client est reconnu par son numéro, quelle que soit la façon de l’écrire.')}</li>
        <li>${A('“Returning” buyers ordered that week and had already ordered in an earlier week.', 'Les clients « qui reviennent » ont commandé cette semaine et avaient déjà commandé une semaine précédente.')}</li>
        <li>${A('Targets are suggested starting points for an 8-seller pilot; judge the trend over 6 to 8 weeks rather than a single week.', 'Les objectifs sont des points de départ suggérés pour un pilote de 8 vendeurs ; regarde l’évolution sur 6 à 8 semaines plutôt qu’une seule semaine.')}</li>
        <li>${A('Dashboard visits are recorded from 30 December 2026; before that, activity comes from orders and products only.', 'Les visites du tableau de bord sont enregistrées depuis le 30 décembre 2026 ; avant, l’activité vient seulement des commandes et des produits.')}</li></ul></details>`;
  $('pl-start').onchange = () => { try { localStorage.setItem('bayam.pilotStart', $('pl-start').value); } catch (e) {} admPilot(); };
  $('pl-print').onclick = () => window.print();
  $('pl-csv').onclick = () => {
    const q = x => '"' + String(x ?? '').replace(/"/g, '""') + '"';
    const rows = [[A('Measure', 'Mesure'), A('Value', 'Valeur'), A('Suggested target', 'Objectif suggéré'), A('Details', 'Détails')],
      ...cards.map(c => [c.title, c.show, c.target, c.sub]), [],
      [A('Week', 'Semaine'), A('From', 'Du'), A('To', 'Au'), A('Sellers', 'Vendeurs'), A('Active', 'Actifs'), A('Orders', 'Commandes'), A('Buyers', 'Clients'), A('Returning', 'Qui reviennent'), A('Received (FCFA)', 'Reçu (FCFA)')],
      ...weeks.map(w => [w.week, w.from, w.to, w.sellers, w.active, w.orders, w.buyers, w.returning, w.revenue])];
    const blob = new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `boutikwat-pilot-${P.today}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}

/* ---------- admin: Adverts tab ---------- */
async function admAdverts() {
  const v = $('aview');
  const [{ data: pend }, { data: ads }] = await Promise.all([sb.rpc('admin_classifieds', { p_status: 'pending' }), sb.rpc('admin_ads')]);
  const now = new Date();
  const flag = c => (c.flags || []).length ? `<div class="small err">${A('Flagged words', 'Mots repérés')}: ${c.flags.map(x => esc(x.split(':')[0])).join(', ')}</div>` : '';
  v.innerHTML = `<h2>${A('Classifieds to check', 'Annonces à vérifier')} <span class="pill sun">${(pend || []).length}</span></h2>
    <p class="muted small">${A('Nothing goes live until you approve it. Reject scams, banned items and anything misleading.', 'Rien n’est publié avant ton accord. Refuse les arnaques, les produits interdits et ce qui est trompeur.')}</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr))" id="adm-an">${(pend || []).map(r => { const c = r.c; return `<div class="card ocard">
      <div class="oh">${anThumb(c)}<div><strong>${esc(c.title)}</strong><div class="small muted">${AD_CAT_EMOJI[c.category]} ${t('ac_' + c.category)} · ${anPrice(c)} · ${esc(c.city)}</div></div></div>
      <p class="small" style="white-space:pre-line;margin:0">${esc(c.body)}</p>
      ${(c.photo_paths || []).length > 1 ? `<div class="an-photos small-ph">${c.photo_paths.map(p => `<img src="${esc(clsImg(p))}" alt="">`).join('')}</div>` : ''}
      <div class="small muted">${esc(r.owner_email || '')} · ${esc(c.phone)} · ${dt(c.created_at)}${r.reports ? ` · <b class="err">${r.reports} ${A('reports', 'signalements')}</b>` : ''}${c.review_note === 'reported' ? ` · ${A('back after reports', 'revenue après signalements')}` : ''}</div>
      ${flag(c)}
      <div class="acts2"><button class="ok" data-an-ok="${c.id}">${A('Approve', 'Approuver')}</button><button class="ghost" data-an-no="${c.id}">${A('Reject', 'Refuser')}</button>
        <a class="btn wa" style="flex:0 0 46px;padding:0" target="_blank" rel="noopener" aria-label="WhatsApp" href="${esc(waLink(c.phone, A(`Hello, about your listing "${c.title}" on Boutikwat:`, `Bonjour, à propos de ton annonce « ${c.title} » sur Boutikwat :`)))}">${WA_IC}</a></div></div>`; }).join('') || `<div class="empty">${A('Nothing to check.', 'Rien à vérifier.')}</div>`}</div>

    <div class="sec-head" style="margin-top:28px"><h2 style="margin:0">${A('Adverts', 'Publicités')}</h2><button type="button" id="ad-new">${IC('plus', 'style="width:16px;height:16px"')} ${A('New banner or promo', 'Nouvelle bannière ou promo')}</button></div>
    <div class="card" style="overflow-x:auto"><table class="ins-table"><thead><tr><th>${A('Advert', 'Publicité')}</th><th>${A('Dates', 'Dates')}</th><th>${A('Paid', 'Payé')}</th><th>${t('views')}</th><th>${t('taps')}</th><th></th></tr></thead><tbody id="adm-ads">
      ${(ads || []).map(r => { const a = r.ad, live = a.status === 'active' && new Date(a.ends_at) > now;
        const what = a.kind === 'product' ? `${A('Product', 'Produit')}: ${esc(r.product_name || '')} · ${esc(r.shop_name || '')}` : a.kind === 'shop' ? `${A('Shop', 'Boutique')}: ${esc(r.shop_name || '')}`
          : `${a.kind === 'banner' ? A('Banner', 'Bannière') : 'Promo'}: ${esc(a.title || '')}${a.advertiser ? ' · ' + esc(a.advertiser) : ''}`;
        return `<tr><td>${what}<div class="small muted">${(a.placements || []).map(x => t('pl_' + x)).join(', ')}${a.city ? ' · ' + esc(a.city) : ''}</div></td>
          <td class="small">${a.starts_at ? dd(a.starts_at) + ' → ' + dd(a.ends_at) : '–'}</td><td>${a.price ? fmt(a.price) : '–'}</td><td>${num(a.views)}</td><td>${num(a.clicks)}</td>
          <td><span class="pill ${live ? 'ok' : ''}">${live ? A('Live', 'En ligne') : t('bst_' + (a.status === 'active' ? 'ended' : a.status))}</span>
            <div class="row" style="gap:6px;margin-top:6px">${a.status === 'active' && live ? `<button class="ghost" data-ad-st="paused" data-id="${a.id}" style="min-height:34px">${A('Pause', 'Pause')}</button>` : ''}
              ${a.status === 'paused' ? `<button class="ghost" data-ad-st="active" data-id="${a.id}" style="min-height:34px">${A('Resume', 'Reprendre')}</button>` : ''}
              ${live || a.status === 'paused' ? `<button class="ghost" data-ad-st="ended" data-id="${a.id}" style="min-height:34px">${A('End', 'Arrêter')}</button>` : ''}</div></td></tr>`; }).join('') || `<tr><td colspan="6" class="muted">${A('No adverts yet.', 'Aucune publicité pour l’instant.')}</td></tr>`}
    </tbody></table></div>
    <p class="small muted">${A('Sellers’ boosts appear here by themselves once paid. Brand banners are arranged and paid with you directly; record the amount so it shows here.', 'Les mises en avant des vendeurs apparaissent ici dès qu’elles sont payées. Les bannières de marques se négocient et se paient avec toi ; note le montant pour le voir ici.')}</p>`;
  v.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'ad-new') return adFormDialog();
    if (b.dataset.anOk) return admAct('admin_set_classified', { p_id: b.dataset.anOk, p_status: 'live' });
    if (b.dataset.anNo) {
      const note = await promptBox(A('Reject this listing? Give a short reason the poster will see.', 'Refuser cette annonce ? Donne une raison courte que l’auteur verra.'), A('Not allowed on Boutikwat', 'Non autorisé sur Boutikwat'));
      if (note !== null) admAct('admin_set_classified', { p_id: b.dataset.anNo, p_status: 'rejected', p_note: note });
      return;
    }
    if (b.dataset.adSt) {
      if (b.dataset.adSt === 'ended' && !(await confirmBox(A('End this advert now? It stops showing straight away.', 'Arrêter cette publicité maintenant ? Elle disparaît tout de suite.')))) return;
      admAct('admin_set_ad_status', { p_ad: b.dataset.id, p_status: b.dataset.adSt });
    }
  };
}
// A small text question in the shared dialog. Resolves to the text, or null when closed.
function promptBox(msg, value = '') {
  return new Promise(res => {
    const f = $('dlg-form');
    f.innerHTML = `<p>${esc(msg)}</p><input id="pb-v" maxlength="200" value="${esc(value)}"><div class="dlg-actions"><button type="submit">${t('ok')}</button><button type="button" class="ghost" id="pb-x">${t('close')}</button></div>`;
    $('pb-x').onclick = () => { $('dlg').close(); res(null); };
    f.onsubmit = e => { e.preventDefault(); const v = $('pb-v').value.trim(); $('dlg').close(); res(v); };
    $('dlg').showModal(); $('pb-v').focus();
  });
}
function adFormDialog() {
  const f = $('dlg-form'), today = new Date(), iso = d => d.toISOString().slice(0, 10);
  const inWeek = new Date(today.getTime() + 7 * 864e5);
  f.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div><h3>${A('New banner or promo', 'Nouvelle bannière ou promo')}</h3>
    <label for="af-kind">${A('Type', 'Type')}</label><select id="af-kind"><option value="banner">${A('Brand banner (shows “Pub”)', 'Bannière de marque (affiche « Pub »)')}</option><option value="promo">${A('Boutikwat promo', 'Promo Boutikwat')}</option></select>
    <div id="af-adv-box"><label for="af-adv">${A('Advertiser', 'Annonceur')}</label><input id="af-adv" maxlength="80" placeholder="MTN Cameroon"></div>
    <label for="af-title">${A('Title', 'Titre')}</label><input id="af-title" required maxlength="80">
    <label for="af-body">${A('Short text', 'Texte court')}</label><input id="af-body" maxlength="160">
    <div class="grid2" style="gap:10px"><div><label for="af-cta">${A('Button words', 'Texte du bouton')}</label><input id="af-cta" maxlength="24" placeholder="${A('Find out more', 'En savoir plus')}"></div>
      <div><label for="af-link">${A('Link', 'Lien')}</label><input id="af-link" placeholder="https://… ${A('or', 'ou')} ?gift"></div></div>
    <label for="af-img">${A('Picture (optional, wide)', 'Image (facultative, large)')}</label><input id="af-img" type="file" accept="image/*">
    <fieldset style="border:0;padding:0;margin:8px 0 0"><legend class="small muted">${A('Where', 'Où')}</legend>
      <div class="chips" style="margin:4px 0">${['home', 'annonces'].map(k => `<label class="dchip"><input type="checkbox" name="af-pl" value="${k}" checked><span>${t('pl_' + k)}</span></label>`).join('')}</div></fieldset>
    <div class="grid3" style="grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr));gap:10px">
      <div><label for="af-city">${t('city')}</label><select id="af-city"><option value="">${t('allCities')}</option>${CITIES.filter(c => c !== 'Other').map(c => `<option>${c}</option>`).join('')}</select></div>
      <div><label for="af-from">${A('From', 'Du')}</label><input id="af-from" type="date" value="${iso(today)}" required></div>
      <div><label for="af-to">${A('To', 'Au')}</label><input id="af-to" type="date" value="${iso(inWeek)}" required></div></div>
    <label for="af-price">${A('Amount received (FCFA)', 'Montant reçu (FCFA)')}</label><input id="af-price" type="number" min="0" step="500" value="0">
    <p class="err" id="af-err"></p>
    <div class="dlg-actions"><button type="submit" id="af-go">${A('Publish', 'Publier')}</button><button type="button" class="ghost" id="af-x">${t('close')}</button></div>`;
  const sync = () => { $('af-adv-box').hidden = $('af-kind').value !== 'banner'; };
  $('af-kind').onchange = sync; sync();
  $('af-x').onclick = () => $('dlg').close();
  f.onsubmit = async e => {
    e.preventDefault(); $('af-err').textContent = '';
    const link = $('af-link').value.trim();
    if (link && !/^(https:\/\/|\?)/.test(link)) { $('af-err').textContent = A('The link must start with https:// or ?', 'Le lien doit commencer par https:// ou ?'); return; }
    const pl = [...f.querySelectorAll('[name=af-pl]:checked')].map(x => x.value);
    if (!pl.length) { $('af-err').textContent = A('Choose at least one place.', 'Choisis au moins un endroit.'); return; }
    const from = new Date($('af-from').value + 'T00:00:00'), to = new Date($('af-to').value + 'T23:59:59');
    if (!(to > from)) { $('af-err').textContent = A('The end date must be after the start date.', 'La date de fin doit être après la date de début.'); return; }
    $('af-go').disabled = true;
    try {
      let image_path = null; const file = $('af-img').files[0];
      if (file) {
        const blob = await resizeImage(file, 1400); image_path = `banners/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from('ad-images').upload(image_path, blob, { contentType: 'image/jpeg' }); if (error) throw error;
      }
      if (!image_path && !$('af-body').value.trim()) throw new Error(A('Add a short text or a picture.', 'Ajoute un texte court ou une image.'));
      const { error } = await sb.rpc('admin_save_ad', { p: { kind: $('af-kind').value, title: $('af-title').value.trim(), body: $('af-body').value.trim(), cta: $('af-cta').value.trim(),
        link_url: link, advertiser: $('af-kind').value === 'banner' ? $('af-adv').value.trim() : '', image_path, placements: pl, city: $('af-city').value,
        starts_at: from.toISOString(), ends_at: to.toISOString(), price: +$('af-price').value || 0 } });
      if (error) throw error;
      $('dlg').close(); admAdverts();
    } catch (err) { $('af-err').textContent = errText(err); $('af-go').disabled = false; }
  };
  $('dlg').showModal();
}

/* ---------- Pay with Boutikwat: the buyer pays the order to Boutikwat, the money is held until delivery ----------
   Off until the admin turns it on (Admin → Payments). The buyer is known by the tracking code and phone number. */
let PROT = null;
async function protCall(body) {
  const c = window.BAYAM_CONFIG;
  try {
    const r = await fetch(c.supabaseUrl + '/functions/v1/payments/order', { method: 'POST',
      headers: { apikey: c.supabaseKey, Authorization: 'Bearer ' + c.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { error: 'network' }; }
}
async function protCfg() { if (!PROT) { const c = await protCall({ action: 'config' }); PROT = c && !c.error ? c : { enabled: false }; } return PROT; }
const protFee = tot => (PROT && PROT.fee_percent > 0 ? Math.ceil(tot * PROT.fee_percent / 100 / 50) * 50 : 0);
const protWays = () => ['mtn', 'orange', 'card'].filter(w => PROT && PROT.ways && PROT.ways[w]);
const wayName = w => (w === 'card' ? A('Card (Visa, Mastercard)', 'Carte (Visa, Mastercard)') : { mtn: 'MTN MoMo', orange: 'Orange Money' }[w]);
const protWaysHtml = name => `<div class="pay-opts${protWays().length > 2 ? ' one' : ''}">${protWays().map((w, i) => `<label><input type="radio" name="${name}" value="${w}" ${i ? '' : 'checked'}><span class="dot" style="background:${{ mtn: '#ffcc00', orange: '#ff7900', card: '#1a1f71' }[w]}"></span>${wayName(w)}</label>`).join('')}</div>`;
const protErr = c => ({ protection_off: A('Paying through Boutikwat is not available right now.', 'Le paiement via Boutikwat n’est pas disponible pour le moment.'), method_off: t('pe_method_off'),
  order_not_payable: A('This order can no longer be paid (it may have expired after 4 hours).', 'Cette commande ne peut plus être payée (elle a peut-être expiré après 4 heures).'),
  too_many_attempts: A('Too many tries. Wait a little and try again.', 'Trop d’essais. Attends un peu et réessaie.'), bad_phone: t('e_bad_phone'), order_not_found: t('e_order_not_found') })[c] || t('pe_other');
// Card or hosted checkout: go to the payment page. A prompt on the phone (Notch Pay): wait for it here.
async function protPay(code, phone, method, name, out) {
  const r = await protCall({ action: 'pay', code, phone, method, name });
  if (r.url) { location.href = r.url; return true; }
  if (r.payment_id) { out.innerHTML = `<p class="small">${A('Approve the payment on your phone…', 'Valide le paiement sur ton téléphone…')}</p>`; return await protWait(code, phone, r.payment_id, out); }
  out.innerHTML = `<p class="err">${esc(protErr(r.error))}</p>`; return false;
}
async function protWait(code, phone, pid, out) {
  for (let i = 0; i < 40; i++) {
    const r = await protCall({ action: 'check', code, phone, payment_id: pid });
    if (r.status === 'paid') { if (out) out.innerHTML = `<p class="ok-text">${A('Payment received. Boutikwat keeps it until you have your order.', 'Paiement reçu. Boutikwat le garde jusqu’à ce que tu aies ta commande.')}</p>`; return true; }
    if (r.status === 'failed' || r.error) { if (out) out.innerHTML = `<p class="err">${A('The payment did not go through. You can try again.', 'Le paiement n’a pas abouti. Tu peux réessayer.')}</p>`; return false; }
    await new Promise(res => setTimeout(res, 4000));
  }
  return false;
}
const buyerEscrow = o => ({ awaiting_payment: A('Not paid yet', 'Pas encore payé'), held: A('Paid · Boutikwat holds the money', 'Payé · Boutikwat garde l’argent'),
  disputed: A('Problem reported · Boutikwat is looking into it', 'Problème signalé · Boutikwat s’en occupe'), released: A('Paid to the seller', 'Versé au vendeur'), paid_out: A('Paid to the seller', 'Versé au vendeur'),
  refund_due: A('You will be refunded', 'Tu vas être remboursé'), refunded: A('Refunded', 'Remboursé') })[o.escrow_status] || '';
function sellerEscrow(o) {
  const pay = fmt(o.price - o.discount);
  return ({ awaiting_payment: A('The buyer is paying through Boutikwat. Wait for the payment before packing.', 'Le client paie via Boutikwat. Attends le paiement avant d’emballer.'),
    held: o.status === 'delivered' ? A(`Paid to Boutikwat. You get ${pay} once the buyer confirms, or by ${dd(o.release_at)}.`, `Payé à Boutikwat. Tu reçois ${pay} dès que le client confirme, ou au plus tard le ${dd(o.release_at)}.`)
      : A(`Paid to Boutikwat: you can send it. You get ${pay} after delivery.`, `Payé à Boutikwat : tu peux l’envoyer. Tu reçois ${pay} après la livraison.`),
    disputed: A('The buyer reported a problem. Boutikwat will contact you before paying.', 'Le client a signalé un problème. Boutikwat te contactera avant de payer.'),
    released: A(`Released: Boutikwat is sending you ${pay} by MoMo.`, `Débloqué : Boutikwat t’envoie ${pay} par MoMo.`),
    paid_out: A(`${pay} sent to you`, `${pay} t’a été envoyé`) + (o.payout_ref ? ` (${esc(o.payout_ref)})` : ''),
    refund_due: A('The buyer is being refunded.', 'Le client est en cours de remboursement.'), refunded: A('Refunded to the buyer.', 'Remboursé au client.') })[o.escrow_status] || '';
}
function protTrackHtml(o) {
  const tot = o.price - o.discount, paid = !['awaiting_payment'].includes(o.escrow_status);
  const wait = o.escrow_status === 'awaiting_payment' && o.status === 'deposit_pending';
  const held = o.escrow_status === 'held', delivered = o.status === 'delivered';
  return `<div class="sum" style="margin-top:12px"><div><span>${t('total')}</span><span>${fmt(tot)}</span></div>${o.fee ? `<div class="muted"><span>${A('Protection fee', 'Frais de protection')}</span><span>${fmt(o.fee)}</span></div>` : ''}
      <div class="strong"><span>${paid ? A('Paid through Boutikwat', 'Payé via Boutikwat') : A('To pay through Boutikwat', 'À payer via Boutikwat')}</span><span>${fmt(tot + o.fee)}</span></div>${o.rider_name ? `<div class="muted"><span>${t('rider')}</span><span>${esc(o.rider_name)}</span></div>` : ''}</div>
    <div class="card prot-card" style="margin-top:12px"><div class="row" style="gap:8px;align-items:center">${IC('verified', 'style="width:18px;height:18px;color:var(--ok)"')}<strong>${buyerEscrow(o)}</strong></div>
      ${wait ? `<p class="small">${A('Choose how to pay. The seller only gets the money after you receive your order.', 'Choisis comment payer. Le vendeur ne reçoit l’argent qu’après ta réception.')}</p>${protWaysHtml('tpw')}<div id="tp-st"></div><button type="button" id="tp-pay">${A('Pay', 'Payer')} ${fmt(tot + o.fee)}</button>` : ''}
      ${held && delivered ? `<p class="small">${A(`Got your order and all is well? Release the payment to the seller. If you do nothing, it is released on ${dd(o.release_at)}.`, `Commande reçue et tout va bien ? Débloque le paiement au vendeur. Sans action de ta part, il sera débloqué le ${dd(o.release_at)}.`)}</p>
        <div class="row"><button type="button" class="ok" id="tp-ok">${A('I received it, pay the seller', 'Je l’ai reçue, payer le vendeur')}</button></div>` : ''}
      ${held ? `<p class="small"><button type="button" class="linkish" id="tp-prob">${A('Report a problem with this order', 'Signaler un problème avec cette commande')}</button></p>` : ''}
      ${o.escrow_status === 'disputed' ? `<p class="small">${A('We have your message. Boutikwat will call you and the seller before deciding.', 'Nous avons ton message. Boutikwat t’appellera, ainsi que le vendeur, avant de décider.')}</p>` : ''}
      <p class="err" id="tp-err"></p></div>`;
}
function protTrackWire(o, code, phone, reload) {
  if ($('tp-pay')) $('tp-pay').onclick = async () => { $('tp-pay').disabled = true; const w = document.querySelector('input[name=tpw]:checked').value;
    const okPaid = await protPay(code, phone, w, '', $('tp-st')); if (okPaid) reload(); else $('tp-pay').disabled = false; };
  if ($('tp-ok')) $('tp-ok').onclick = async () => {
    if (!(await confirmBox(A('Release the payment to the seller? Do this only if you received your order and it is as described.', 'Débloquer le paiement au vendeur ? Fais-le seulement si tu as reçu ta commande et qu’elle est conforme.')))) return;
    const { error } = await sb.rpc('confirm_received', { p_code: code, p_phone: phone });
    if (error) { $('tp-err').textContent = errText(error); return; } reload(); };
  if ($('tp-prob')) $('tp-prob').onclick = async () => {
    const r = await promptBox(A('What went wrong? Boutikwat holds the money until this is sorted.', 'Qu’est-ce qui ne va pas ? Boutikwat garde l’argent jusqu’à ce que ce soit réglé.'));
    if (!r) return;
    const { error } = await sb.rpc('report_order_problem', { p_code: code, p_phone: phone, p_reason: r });
    if (error) { $('tp-err').textContent = errText(error); return; } reload(); };
}

/* ---------- admin: protected payments ---------- */
async function admProtectionCard() {
  const { data: c } = await sb.rpc('admin_protection');
  if (!c) return '';
  return `<h2>${A('Pay with Boutikwat (held until delivery)', 'Payer via Boutikwat (gardé jusqu’à la livraison)')}</h2>
    <div class="card" style="margin-bottom:22px"><p class="small">${A('When on, buyers can pay the full price to Boutikwat. The money is held, then released to the seller when the buyer confirms, or by itself a few days after delivery. You pay sellers and refund buyers from the Held money tab.', 'Activé, les clients peuvent payer tout le prix à Boutikwat. L’argent est gardé, puis débloqué au vendeur quand le client confirme, ou tout seul quelques jours après la livraison. Tu paies les vendeurs et rembourses les clients depuis l’onglet Fonds retenus.')}</p>
      <p class="small" style="color:var(--coral)"><b>${A('Before switching on:', 'Avant d’activer :')}</b> ${A('legal advice on holding buyers’ money (CEMAC rules), Flutterwave live for MTN and Orange, and a way to pay sellers out.', 'un avis juridique sur la garde de l’argent des clients (règles CEMAC), Flutterwave en réel pour MTN et Orange, et un moyen de payer les vendeurs.')}</p>
      <form id="pr-f" class="grid3" style="align-items:end;gap:12px">
        <label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" id="pr-on" ${c.enabled ? 'checked' : ''} style="width:auto;min-height:0"> <b>${c.enabled ? A('On', 'Activé') : A('Off', 'Désactivé')}</b></label>
        <div><label for="pr-fee">${A('Fee paid by the buyer (%)', 'Frais payés par le client (%)')}</label><input id="pr-fee" type="number" min="0" max="15" step="1" value="${c.fee_percent}"></div>
        <div><label for="pr-days">${A('Days after delivery before release', 'Jours après livraison avant déblocage')}</label><input id="pr-days" type="number" min="1" max="14" step="1" value="${c.release_days}"></div>
        <div><button type="submit">${t('save')}</button></div></form>
      ${c.updated_by ? `<p class="small muted">${A('Changed', 'Modifié')} ${dt(c.updated_at)} · ${esc(c.updated_by)}</p>` : ''}</div>`;
}
function admProtectionWire() {
  const f = $('pr-f'); if (!f) return;
  f.onsubmit = async e => { e.preventDefault();
    const on = $('pr-on').checked, fee = Math.max(0, Math.min(15, +$('pr-fee').value || 0)), days = Math.max(1, Math.min(14, +$('pr-days').value || 3));
    if (on && !(await confirmBox(A('Switch on Pay with Boutikwat? Buyers will be able to pay orders to Boutikwat from now on.', 'Activer Payer via Boutikwat ? Les clients pourront payer leurs commandes à Boutikwat dès maintenant.')))) return;
    PROT = null;
    await admAct('admin_set_protection', { p_enabled: on, p_fee: fee, p_days: days }, t('saved'));
  };
}
let HELD_FILTER = 'open';
async function admHeld() {
  const v = $('aview');
  const { data, error } = await sb.rpc('admin_held_orders', { p_filter: HELD_FILTER });
  if (error) { v.innerHTML = `<p class="err">${esc(errText(error))}</p>`; return; }
  const F = [['open', A('To handle', 'À traiter')], ['disputed', A('Problems', 'Problèmes')], ['released', A('To pay sellers', 'À payer aux vendeurs')], ['refund_due', A('To refund', 'À rembourser')], ['held', A('Held', 'Gardés')], ['paid_out', A('Paid out', 'Versés')], ['refunded', A('Refunded', 'Remboursés')], ['all', A('All', 'Tous')]];
  const L = { held: A('Held', 'Gardé'), disputed: A('Problem reported', 'Problème signalé'), released: A('Released: pay the seller', 'Débloqué : payer le vendeur'), refund_due: A('Refund the buyer', 'Rembourser le client'), refunded: A('Refunded', 'Remboursé'), paid_out: A('Paid to seller', 'Versé au vendeur'), awaiting_payment: A('Not paid', 'Non payé') };
  const NOTE = { 'confirmed by the buyer': A('confirmed by the buyer', 'confirmé par le client'), 'released automatically': A('released automatically after delivery', 'débloqué tout seul après la livraison'),
    'cancelled by the seller': A('cancelled by the seller', 'annulée par le vendeur'), 'released by Boutikwat': A('released by Boutikwat', 'débloqué par Boutikwat'), 'refunded by Boutikwat': A('refunded by Boutikwat', 'remboursé par Boutikwat'),
    'paid after the order expired; sold out': A('paid after the order expired; sold out', 'payé après l’expiration de la commande ; épuisé') };
  const sum = k => (data || []).filter(r => r.escrow_status === k).reduce((a, r) => a + (k === 'released' ? r.payout : r.total), 0);
  v.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-end"><div><h2>${A('Held money', 'Fonds retenus')}</h2>
      <p class="small muted">${A('Buyers’ payments made through Boutikwat. Pay the seller by MoMo once released, then record the reference. Refunds are made in Stripe or Flutterwave first, then recorded here.', 'Paiements des clients faits via Boutikwat. Paie le vendeur par MoMo une fois débloqué, puis note la référence. Les remboursements se font d’abord dans Stripe ou Flutterwave, puis se notent ici.')}</p></div>
      <select id="hf" style="width:auto">${F.map(([k, n]) => `<option value="${k}" ${k === HELD_FILTER ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    ${HELD_FILTER === 'open' ? `<div class="held-tiles"><div><b>${fmt(sum('held'))}</b><span>${A('held now', 'gardé maintenant')}</span></div><div><b>${fmt(sum('released'))}</b><span>${A('to pay sellers', 'à payer aux vendeurs')}</span></div><div><b>${fmt(sum('refund_due') + sum('disputed'))}</b><span>${A('refunds or problems', 'remboursements ou problèmes')}</span></div></div>` : ''}
    <div class="lb">${(data || []).map(r => `<div class="lb-row held-row"><div>
        <strong>${esc(r.product_name)}</strong> · <a href="?s=${encodeURIComponent(r.shop_handle)}" target="_blank" rel="noopener">${esc(r.shop_name)}</a> · <code>${esc(r.tracking_code)}</code>
        <div class="small muted">${dt(r.created_at)} · ${esc(r.buyer_name)} +${esc(r.buyer_phone)} · ${PAY[r.pay_method] || ''}${r.provider ? ' · ' + esc(r.provider) + (r.provider_ref ? ' ' + esc(r.provider_ref) : '') : ''} · ${t('s_' + r.status)}</div>
        <div class="small">${A('Buyer paid', 'Client a payé')} <b>${fmt(r.total)}</b>${r.fee ? ` (${A('fee', 'frais')} ${fmt(r.fee)})` : ''} · ${A('seller gets', 'vendeur reçoit')} <b>${fmt(r.payout)}</b> ${A('on MoMo', 'sur MoMo')} ${esc(r.shop_phone || '')}</div>
        ${r.dispute_reason ? `<div class="small" style="color:var(--coral)">${A('Buyer says:', 'Le client dit :')} “${esc(r.dispute_reason)}”</div>` : ''}
        ${r.release_at && r.escrow_status === 'held' ? `<div class="small muted">${A('Released by itself on', 'Débloqué tout seul le')} ${dt(r.release_at)}</div>` : ''}
        ${r.payout_ref ? `<div class="small muted">${A('Payout ref', 'Réf. versement')} ${esc(r.payout_ref)} · ${dt(r.paid_out_at)}</div>` : ''}${r.escrow_note ? `<div class="small muted">${esc(NOTE[r.escrow_note] || r.escrow_note)}</div>` : ''}</div>
      <div class="held-acts"><span class="pill ${['paid_out', 'refunded'].includes(r.escrow_status) ? 'ok' : ['disputed', 'refund_due', 'released'].includes(r.escrow_status) ? 'sun' : ''}">${L[r.escrow_status]}</span>
        ${['held', 'disputed'].includes(r.escrow_status) ? `<button class="ok" data-esc="release" data-id="${r.id}" style="min-height:36px;font-size:13px">${A('Release to seller', 'Débloquer au vendeur')}</button>` : ''}
        ${r.escrow_status === 'released' ? `<button class="sun" data-esc="paid_out" data-id="${r.id}" style="min-height:36px;font-size:13px">${A('Mark paid to seller', 'Marquer versé')}</button>` : ''}
        ${['held', 'disputed', 'refund_due'].includes(r.escrow_status) ? `<button class="ghost" data-esc="refund" data-id="${r.id}" style="min-height:36px;font-size:13px">${A('Mark refunded', 'Marquer remboursé')}</button>` : ''}</div></div>`).join('') || `<div class="empty">${A('Nothing here.', 'Rien ici.')}</div>`}</div>`;
  $('hf').onchange = e => { HELD_FILTER = e.target.value; admHeld(); };
  v.onclick = async e => {
    const b = e.target.closest('[data-esc]'); if (!b) return;
    const act = b.dataset.esc; let note = null;
    if (act === 'paid_out') { note = await promptBox(A('MoMo or transfer reference of the payment to the seller:', 'Référence MoMo ou du virement au vendeur :')); if (!note) return; }
    else if (act === 'refund') { if (!(await confirmBox(A('Have you refunded the buyer in Stripe or Flutterwave? This marks the order refunded and cancels it if not delivered.', 'As-tu remboursé le client dans Stripe ou Flutterwave ? La commande sera marquée remboursée et annulée si elle n’est pas livrée.')))) return; note = A('refunded by Boutikwat', 'remboursé par Boutikwat'); }
    else if (!(await confirmBox(A('Release this money to the seller?', 'Débloquer cet argent au vendeur ?')))) return;
    await admAct('admin_escrow', { p_order: b.dataset.id, p_action: act, p_note: note });
  };
}

setLang(lang);
}
