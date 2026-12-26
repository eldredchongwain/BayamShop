// Live sitemap of Boutikwat's public shops and products, for Google and other search engines.
// Named in https://boutikwat.ayongnestudio.com/robots.txt. Reads with the public (anon) key,
// and the database function sitemap_entries() lists only public shops and their approved, active products.
const SITE = 'https://boutikwat.ayongnestudio.com/';
const URL_ = Deno.env.get('SUPABASE_URL')!;
const KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const day = (d?: string) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);

type Entry = { kind: 'shop' | 'product'; key: string; created_at?: string };

export function build(entries: Entry[]): string {
  const urls = entries.slice(0, 50000).map((e) => {
    const shop = e.kind === 'shop';
    const loc = `${SITE}?${shop ? 's' : 'p'}=${encodeURIComponent(e.key)}`;
    const lm = day(e.created_at);
    return `  <url><loc>${esc(loc)}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}<changefreq>${shop ? 'daily' : 'weekly'}</changefreq><priority>${shop ? '0.7' : '0.6'}</priority></url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('method', { status: 405 });
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/sitemap_entries`, {
      method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: '{}',
    });
    if (!r.ok) throw new Error(`sitemap_entries: ${r.status} ${await r.text()}`);
    return new Response(req.method === 'HEAD' ? null : build(await r.json()), {
      headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' },
    });
  } catch (e) {
    console.error(e);
    return new Response('sitemap unavailable', { status: 503 });
  }
});
