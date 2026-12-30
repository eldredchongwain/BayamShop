import json
from playwright.sync_api import sync_playwright
exec(open('/tmp/ads_ui.py').read().split('\nwith sync_playwright() as p:')[0])
WK=[{'week':i+1,'from':f'2026-11-{4+7*i:02d}' if 4+7*i<=30 else f'2026-12-{4+7*i-30:02d}','to':'','sellers':min(8,3+i),'active':[3,4,5,6,6,5,6,6][i],'orders':[2,5,9,12,15,14,18,21][i],'buyers':[2,5,8,10,12,11,14,16][i],'returning':[0,0,1,2,3,3,5,6][i],'revenue':[0,0,2500,0,5000,1000,2500,3500][i]} for i in range(8)]
for w in WK: w['to']=w['from']
P={'start':'2026-11-04','today':'2026-12-29','days':56,'sellers':8,'retention':{'eligible':6,'kept':4,'pct':67},'active_7d':6,'orders_7d':21,'delivered_7d':17,'orders_per_active_seller_7d':3.5,'orders_total':96,'buyers':48,'repeat_buyers':10,'repeat_pct':21,'paying_sellers':1,'paying_pct':13,'revenue':14500,'revenue_plans':10000,'revenue_boosts':4500,'weeks':WK}
def h5(route, req):
    if '/rpc/admin_pilot' in req.url: CALLS.append(('admin_pilot', req.post_data)); return route.fulfill(status=200,content_type='application/json',body=json.dumps(P))
    if '/rpc/touch_seller_day' in req.url: CALLS.append(('touch', None)); return route.fulfill(status=200,content_type='application/json',body='null')
    return h4(route, req)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for lang,w,tag in [('fr-FR',390,'m'),('en-GB',1280,'d')]:
        ctx=b.new_context(locale=lang,viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort()); pg.route('**/*.supabase.co/rest/**',h5); pg.route('**/*.supabase.co/functions/**',fn_route)
        pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
        ADMIN['v']=False; pg.goto(APP+'?sell'); pg.wait_for_selector('.todo'); print(tag,'seller visit recorded', any(c[0]=='touch' for c in CALLS))
        ADMIN['v']=True; pg.goto(APP+'?admin'); pg.wait_for_selector('[data-atab=pilot]'); pg.click('[data-atab=pilot]'); pg.wait_for_selector('.pilot-card'); pg.wait_for_timeout(300)
        print(tag,'cards', [pg.locator('.pilot-card').nth(i).get_attribute('class') for i in range(4)])
        pg.screenshot(path=f'/tmp/p_{tag}.png', full_page=True)
        with pg.expect_download() as d: pg.click('#pl-csv')
        print(tag,'csv', d.value.suggested_filename)
        pg.fill('#pl-start','2026-11-10'); pg.dispatch_event('#pl-start','change'); pg.wait_for_timeout(500); print(tag,'start sent', [c for c in CALLS if c[0]=='admin_pilot'][-1][1])
        print(tag,'errors',errs)
    b.close()
