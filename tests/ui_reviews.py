import json
from playwright.sync_api import sync_playwright
exec(open('/tmp/ads_ui.py').read().split('\nwith sync_playwright() as p:')[0])
REVS=[{'id':f'r{i}','buyer_name':n,'rating':rt,'body':b,'reply':rp,'hidden':False,'hidden_reason':None,'created_at':f'2026-12-{20+i}T10:00:00Z'} for i,(n,rt,b,rp) in enumerate([('Ama',5,'Très beau chapeau, livré vite.','Merci Ama !'),('Kevin',4,'Bien, un peu petit.',None),('Bob',1,'Nul',None)]+[('Client %d'%k,5,'Top',None) for k in range(9)])]
def h6(route, req):
    u=req.url; J=lambda o: route.fulfill(status=200,content_type='application/json',body=json.dumps(o))
    if '/rest/v1/reviews' in u: CALLS.append(('reviews', u)); return J(REVS[:10] if 'limit=10' in u else REVS)
    if '/rpc/shop_public_stats' in u: return J([{'rating':4.4,'reviews':12,'streak':3}])
    if '/rpc/shop_ratings' in u: CALLS.append(('ratings', req.post_data)); ids=json.loads(req.post_data)['p_ids']; return J([{'shop_id':i,'rating':4.6,'reviews':12} for i in ids])
    if '/rpc/reply_review' in u: CALLS.append(('reply', req.post_data)); return J(None)
    if '/rpc/admin_reviews' in u: return J([dict(r, shop_name='Mimi Styles', shop_handle='mimistyles') for r in REVS[:4]])
    if '/rpc/admin_hide_review' in u: CALLS.append(('hide', req.post_data)); return J(None)
    return h4(route, req)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for lang,w,tag in [('fr-FR',390,'m'),('en-GB',1280,'d')]:
        def page(signed):
            ctx=b.new_context(locale=lang,viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
            pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
            pg.route('**/fonts.googleapis.com/**',lambda r:r.abort()); pg.route('**/*.supabase.co/rest/**',h6); pg.route('**/*.supabase.co/functions/**',fn_route)
            pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
            pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,body=''))
            if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
            return pg, errs
        pg,errs=page(False); pg.goto(APP); pg.wait_for_selector('.pcard'); pg.wait_for_timeout(900)
        print(tag,'card stars', pg.locator('.prt').first.inner_text(), '| one ratings call', sum(1 for c in CALLS if c[0]=='ratings'))
        pg.goto(APP+'?s=mimistyles'); pg.wait_for_selector('#reviews'); pg.wait_for_timeout(300)
        print(tag,'shop: reviews shown', pg.locator('#reviews ~ .review').count(), '| reply shown', pg.locator('.rev-reply').count(), '| hidden filter in query', any('hidden=eq.false' in c[1] for c in CALLS if c[0]=='reviews'))
        pg.click('.shop-head a.stars'); pg.wait_for_timeout(200); pg.click('#all-revs'); pg.wait_for_selector('.rev-list'); print(tag,'see all', pg.locator('.rev-list .review').count()); pg.screenshot(path=f'/tmp/rv_shop_{tag}.png'); pg.click('#ar-x')
        print(tag,'buyer errors', errs)
        ADMIN['v']=False; pg,errs=page(True); pg.goto(APP+'?sell'); pg.wait_for_selector('.todo')
        if w<700: pg.click('.bnav [data-stab=more]'); pg.click('[data-mt=reviews]')
        else: pg.click('nav.tabs [data-tab=reviews]')
        pg.wait_for_selector('#rv-list form'); pg.fill('#rp-r1','Merci beaucoup Kevin !'); pg.locator('#rv-list form').nth(1).locator('button').click(); pg.wait_for_timeout(300)
        print(tag,'seller reply sent', [c[1] for c in CALLS if c[0]=='reply'][-1:], '| status', pg.locator('#rv-list [data-st]').nth(1).inner_text()); pg.screenshot(path=f'/tmp/rv_seller_{tag}.png', full_page=True)
        print(tag,'seller errors', errs)
        ADMIN['v']=True; pg,errs=page(True); pg.goto(APP+'?admin'); pg.wait_for_selector('[data-atab=reviews]'); pg.click('[data-atab=reviews]'); pg.wait_for_selector('[data-hide]')
        pg.locator('[data-hide]').nth(2).click(); pg.wait_for_selector('#pb-v'); pg.click('#dlg-form button[type=submit]'); pg.wait_for_timeout(400)
        print(tag,'admin hide', [c[1] for c in CALLS if c[0]=='hide'][-1:]); print(tag,'admin errors', errs); ADMIN['v']=False
    b.close()
