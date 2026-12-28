import json, time, sys
from playwright.sync_api import sync_playwright
exec(open('/tmp/apptest.py').read().split('with sync_playwright() as p:')[0])
BROWSE=[dict(PROD[0],shop_name='Mimi Styles',hood='Bonamoussadi',verified=True,category='fashion'),dict(PROD[1],shop_name='Kmer Kicks',hood='Akwa',verified=False,category='fashion'),
        dict(PROD[0],id='p3-cccc',name='Braided wig, 22 inch',price=35000,shop_name='Glow Naturals',hood='Molyko',verified=True),dict(PROD[0],id='p4-dddd',name='Ndolé plate for 4',price=8000,shop_name='Mama Pat',hood='Bastos',verified=False)]
SHOP.update(fare_hood=500, fare_city=1500, deposit_percent=20)
ORD.append(dict(ORD[0],id='o2',status='deposit_paid',buyer_name='Kevin',hood='Akwa',created_at='2026-12-28T08:00:00Z'))
ORD.append(dict(ORD[0],id='o3',status='packed',buyer_name='Aïcha',hood='Logpom',created_at='2026-12-28T09:00:00Z'))
oh=handler
def handler2(route, req):
    u=req.url
    if '/rpc/' in u:
        fn=u.split('/rpc/')[1].split('?')[0]
        extra={'browse_products':BROWSE,'browse_featured':BROWSE[2:4],'browse_drops':[],'browse_shops':[{'shop_name':'Mimi Styles','handle':'mimistyles','verified':True,'hood':'Bonamoussadi','city':'Douala'}],'is_admin':False,
               'track_order':[{'tracking_code':'K7P2QX9M','product_name':'Ankara bucket hat','shop_name':'Mimi Styles','shop_handle':'mimistyles','status':'packed','price':6500,'discount':0,'deposit':1300,'rider_name':None,'my_referral_code':None,'can_review':False}]}
        if fn in extra: return route.fulfill(status=200,content_type='application/json',body=json.dumps(extra[fn]))
    if '/rest/v1/products' in u and re.search(r'[?&]id=eq\.', u) and req.method=='GET':
        pid=re.split(r'[?&]id=eq\.', u)[1].split('&')[0]
        return route.fulfill(status=200,content_type='application/json',body=json.dumps([x for x in PROD+BROWSE if x['id']==pid][:1]))
    return oh(route, req)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    def page(lang, signed, w=390, h=844):
        ctx=b.new_context(locale=lang,viewport={'width':w,'height':h},device_scale_factor=1)
        pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        pg.route('**/*.supabase.co/rest/**',handler2)
        pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,body=''))
        if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
        return pg, errs
    for lang,w,h,tag in [('fr-FR',390,844,'m_fr'),('en-GB',1280,860,'d_en')]:
        pg,errs=page(lang,False,w,h); pg.goto(APP); pg.wait_for_selector('.pcard'); pg.wait_for_timeout(400)
        pg.screenshot(path=f'/tmp/r_home_{tag}.png')
        pg.click('.pcard [data-fav]'); print(tag,'fav badge', pg.locator('.bnav [data-bn=fav] .badge').count() if w<700 else '-', 'favs', pg.evaluate("localStorage.getItem('bayam.favs')"))
        pg.goto(APP+'?p=p1-aaaa'); pg.wait_for_selector('#pd-buy'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/r_pdp_{tag}.png')
        pg.click('#pd-buy'); pg.wait_for_selector('#o-go'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/r_sheet_{tag}.png')
        pg.fill('#o-name','Kevin'); pg.fill('#o-phone','699000001'); pg.fill('#o-hood','Akwa'); pg.check('#o-ok'); pg.click('#o-go'); pg.wait_for_selector('.big-code'); pg.screenshot(path=f'/tmp/r_done_{tag}.png')
        pg.goto(APP+'?t=K7P2QX9M'); pg.fill('#tr-phone','677112233'); pg.click('#tr button[type=submit]'); pg.wait_for_selector('.timeline'); pg.screenshot(path=f'/tmp/r_track_{tag}.png', full_page=True)
        pg.goto(APP+'?s=mimistyles'); pg.wait_for_selector('.pcard'); pg.screenshot(path=f'/tmp/r_shop_{tag}.png')
        pg2,errs2=page(lang,True,w,h); pg2.goto(APP+'?sell'); pg2.wait_for_selector('.todo'); pg2.wait_for_timeout(300); pg2.screenshot(path=f'/tmp/r_today_{tag}.png', full_page=True)
        if w<700:
            pg2.click('.bnav [data-stab=more]'); pg2.wait_for_selector('.more-list'); pg2.wait_for_timeout(500); pg2.screenshot(path=f'/tmp/r_more_{tag}.png'); pg2.click('[data-mt=settings]'); pg2.wait_for_selector('#set')
            pg2.click('.bnav [data-stab=orders]'); pg2.wait_for_timeout(400); print(' orders view', pg2.inner_text('#view')[:40].replace('\n',' '))
            pg2.click('.bnav [data-stab=today]'); pg2.wait_for_selector('.todo'); pg2.click('#fab-add'); pg2.wait_for_timeout(500); print(' fab focus', pg2.evaluate('document.activeElement.id'))
        pg2.goto(APP+'?sell'); pg2.wait_for_selector('.todo'); pg2.click('.todo button[data-go=orders]'); pg2.wait_for_timeout(400); print(' tile->', pg2.evaluate('document.querySelector("[aria-selected=true]").dataset.tab'))
        print(tag,'errors',errs,errs2)
    b.close()
