// Cloudflare Pages Function for the home address "/" (all Boutikwat pages live at "/?...").
// 1. Old addresses (bayam.ayongnestudio.com, bayamshop.pages.dev) move permanently to boutikwat.ayongnestudio.com.
// 2. Shop (?s=) and product (?p=) links get their own title, description and picture in the page's HTML,
//    so WhatsApp, Facebook, X and Google show the shop or product, not the general Boutikwat preview.
//    Only public data is read, with the publishable key; the database rules hide unlisted shops and products under review.
const MAIN = 'boutikwat.ayongnestudio.com';
const OLD = new Set(['bayam.ayongnestudio.com', 'bayamshop.pages.dev', 'www.boutikwat.ayongnestudio.com']);
const SB = 'https://tkgeuzmchtypmmpbyjkx.supabase.co';
const KEY = 'sb_publishable_9jZbzkevI7-6quwim_M5wQ_thYFovhR';
const SITE = `https://${MAIN}/`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE = /^[a-z0-9][a-z0-9-]{0,59}$/;

const fcfa = (n) => Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';
const photo = (p) => (p ? `${SB}/storage/v1/object/public/product-photos/${p.split('/').map(encodeURIComponent).join('/')}` : '');

async function rest(path, base) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2000);
  try {
    const r = await fetch(`${base}/rest/v1/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Accept: 'application/json' },
      signal: ctl.signal, cf: { cacheTtl: 300, cacheEverything: true },
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

// What a shop or product link should show, or null for the general preview.
export async function pageInfo(params, base = SB) {
  const s = params.get('s'), p = params.get('p');
  if (p && UUID.test(p)) {
    const prod = await rest(`products?select=id,name,price,photo_path,shop_id&id=eq.${p}&active=eq.true&review_status=eq.ok&limit=1`, base);
    if (!prod) return null;
    const shop = await rest(`shops?select=name,handle,city,hood,listed&id=eq.${prod.shop_id}&limit=1`, base);
    if (!shop || shop.listed === false) return null;
    return {
      title: `${prod.name} · ${shop.name}`,
      desc: `${prod.name} à ${fcfa(prod.price)} chez ${shop.name}, ${shop.hood}, ${shop.city}. Commande sur Boutikwat : petit acompte par MoMo ou Orange Money, le reste à la livraison.`,
      url: `${SITE}?p=${encodeURIComponent(prod.id)}`, image: photo(prod.photo_path), type: 'product',
    };
  }
  if (s && HANDLE.test(s)) {
    const shop = await rest(`shops?select=id,name,handle,city,hood,listed&handle=eq.${s}&limit=1`, base);
    if (!shop || shop.listed === false) return null;
    const first = await rest(`products?select=photo_path&shop_id=eq.${shop.id}&active=eq.true&review_status=eq.ok&photo_path=not.is.null&order=created_at.desc&limit=1`, base);
    return {
      title: `${shop.name} · Boutikwat`,
      desc: `${shop.name}, boutique WhatsApp à ${shop.hood}, ${shop.city}, Cameroun. Commande sur Boutikwat : petit acompte par MoMo ou Orange Money, le reste à la livraison.`,
      url: `${SITE}?s=${encodeURIComponent(shop.handle)}`, image: first ? photo(first.photo_path) : '', type: 'website',
    };
  }
  return null;
}

function rewrite(res, info) {
  const set = (attr, val) => ({ element(el) { el.setAttribute(attr, val); } });
  let r = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(info.title); } })
    .on('meta[name="description"]', set('content', info.desc))
    .on('link[rel="canonical"]', set('href', info.url))
    .on('meta[property="og:title"]', set('content', info.title))
    .on('meta[property="og:description"]', set('content', info.desc))
    .on('meta[property="og:url"]', set('content', info.url))
    .on('meta[property="og:type"]', set('content', info.type));
  if (info.image) {
    r = r.on('meta[property="og:image"]', set('content', info.image))
      .on('meta[property="og:image:width"]', { element(el) { el.remove(); } })
      .on('meta[property="og:image:height"]', { element(el) { el.remove(); } });
  }
  return r.transform(res);
}

export async function onRequestGet(ctx) {
  const url = new URL(ctx.request.url);
  if (OLD.has(url.hostname)) {
    url.hostname = MAIN; url.protocol = 'https:'; url.port = '';
    return Response.redirect(url.toString(), 301);
  }
  const res = await ctx.next();
  if (!url.searchParams.has('s') && !url.searchParams.has('p')) return res;
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
  const info = await pageInfo(url.searchParams, ctx.env.SB_URL || SB);
  if (!info) return res;
  const out = rewrite(res, info);
  const headers = new Headers(out.headers);
  headers.set('x-boutikwat-preview', info.type);
  return new Response(out.body, { status: out.status, headers });
}
