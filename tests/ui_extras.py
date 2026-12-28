import json, time, re
from playwright.sync_api import sync_playwright
exec(open('/tmp/redesign.py').read().split('\nwith sync_playwright() as p:')[0])
ADMIN={'v':False}
def h3(route, req):
    u=req.url
    if '/rpc/is_admin' in u: return route.fulfill(status=200,content_type='application/json',body=json.dumps(ADMIN['v']))
    if '/rpc/admin_overview' in u: return route.fulfill(status=200,content_type='application/json',body=json.dumps({'shops':12,'new_shops_7d':3,'pro':2,'premium':1,'paid_month':7500,'paid_total':15000,'orders_7d':9,'delivered_7d':5,'to_review':1,'open_requests':0}))
    if '/rpc/admin_alerts' in u: return route.fulfill(status=200,content_type='application/json',body='[]')
    if '/rpc/admin_insights' in u: return route.fulfill(status=200,content_type='application/json',body='null')
    return handler2(route, req)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    def page(lang, signed, w=390, h=844, base='http://localhost:8788/'):
        ctx=b.new_context(locale=lang,viewport={'width':w,'height':h})
        pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        pg.route('**/*.supabase.co/rest/**',h3)
        pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,body=''))
        if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
        return ctx, pg, errs
    # service worker + offline
    ctx,pg,errs=page('fr-FR',False); pg.goto('http://localhost:8788/'); pg.wait_for_selector('.pcard')
    pg.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.ready.then(()=>true)', timeout=15000); pg.reload(); pg.wait_for_selector('.pcard')
    print('SW controls page:', pg.evaluate('!!navigator.serviceWorker.controller'))
    ctx.set_offline(True); pg.reload(); pg.wait_for_timeout(1500); print('offline reload shows app shell:', pg.locator('header.top').count()==1, '| title', pg.title())
    pg.goto('http://localhost:8788/nowhere-xyz'); print('offline other page:', pg.inner_text('body')[:40].replace('\n',' '))
    ctx.set_offline(False)
    man=pg.evaluate("fetch('/manifest.webmanifest').then(r=>r.json())"); print('manifest shortcuts', [s['short_name'] for s in man['shortcuts']])
    # install chip hidden without prompt on desktop chrome
    print('install chip hidden (no prompt yet):', pg.evaluate("document.querySelector('[data-install]')?.hidden"), errs)
    # admin hint on ?sell (admin, no shop)
    MODE['shop']=False; ADMIN['v']=True
    ctx,pg,errs=page('fr-FR',True); pg.goto('http://localhost:8788/?sell'); pg.wait_for_selector('a[href="?admin"]'); print('ADMIN HINT:', pg.inner_text('main h2'), errs); pg.screenshot(path='/tmp/x_hint.png')
    MODE['shop']=True
    for w,tag in [(390,'m'),(1280,'d')]:
        ctx,pg,errs=page('en-GB',True,w,860); pg.goto('http://localhost:8788/?admin'); pg.wait_for_selector('#aview'); pg.wait_for_timeout(800); pg.screenshot(path=f'/tmp/x_admin_{tag}.png'); print('ADMIN', tag, errs)
    # seller with shop but admin=false still gets dashboard
    ADMIN['v']=False; ctx,pg,errs=page('fr-FR',True); pg.goto('http://localhost:8788/?sell'); pg.wait_for_selector('.todo'); print('seller dashboard ok', errs)
    b.close()
