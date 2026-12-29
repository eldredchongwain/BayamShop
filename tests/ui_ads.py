import json, time, re
from playwright.sync_api import sync_playwright
exec(open('/tmp/redesign.py').read().split('\nwith sync_playwright() as p:')[0])
for p in PROD: p['review_status']='ok'
ADS=[{'id':'ad-b1','kind':'banner','title':'MTN MoMo: 0 frais ce mois','body':'Paie tes achats sans frais','cta':'Découvrir','link_url':'https://mtn.cm','advertiser':'MTN Cameroon','image_path':None},
     {'id':'ad-p1','kind':'promo','title':'Envoie un cadeau au pays','body':'Livraison à ta famille','cta':'Essayer','link_url':'?gift','advertiser':None,'image_path':None},
     {'id':'ad-s1','kind':'shop','shop_id':'s-glow','shop_name':'Glow Naturals','shop_handle':'glownat','city':'Buea','hood':'Molyko','verified':True},
     {'id':'ad-x1','kind':'product','product_id':'p9-zzzz','name':'Robe kaba wax','price':9000,'photo_path':None,'shop_id':'s-kaba','shop_name':'Kaba Queen','hood':'Akwa','city':'Douala','verified':True,'category':'fashion'}]
CLS=[{'id':'c1','title':'Frigo Samsung 300 L','body':'Bon état, à récupérer à Akwa.\nPrix à débattre.','price':120000,'category':'item','city':'Douala','hood':'Akwa','phone':'+237677112233','photo_paths':[],'created_at':'2026-12-28T10:00:00Z'},
     {'id':'c2','title':'Cherche vendeuse boutique','body':'Boutique de mode à Bonamoussadi cherche vendeuse, 6 jours sur 7.','price':None,'category':'job','city':'Douala','hood':'Bonamoussadi','phone':'+237699000111','photo_paths':[],'created_at':'2026-12-27T10:00:00Z'}]
MINE=[dict(CLS[0],status='live',expires_at='2027-01-27T10:00:00Z',approved_at='2026-12-28T10:00:00Z',owner_id='u1',review_note=None),
      dict(CLS[1],id='c3',status='pending',expires_at='2027-01-27T10:00:00Z',approved_at=None,owner_id='u1',review_note=None)]
CALLS=[]
ADMIN={'v':False}
def h4(route, req):
    u=req.url; J=lambda o: route.fulfill(status=200,content_type='application/json',body=json.dumps(o))
    if '/rpc/' in u:
        fn=u.split('/rpc/')[1].split('?')[0]; CALLS.append((fn, req.post_data))
        if fn=='public_ads':
            pl=json.loads(req.post_data or '{}').get('p_placement')
            return J([a for a in ADS if (pl in('home',) ) or (pl=='search' and a['kind']=='product') or (pl=='product' and a['kind']=='product') or (pl=='annonces' and a['kind'] in('banner','promo'))])
        if fn=='ad_seen': return J(None)
        if fn=='browse_classifieds': return J(CLS)
        if fn=='post_classified': return J('c9')
        if fn=='my_classified_action': return J(None)
        if fn=='report_classified': return J(None)
        if fn=='my_ads': return J([{'id':'m1','kind':'product','product_id':'p1-aaaa','status':'active','starts_at':'2026-12-27T00:00:00Z','ends_at':'2027-01-03T00:00:00Z','views':120,'clicks':9},{'id':'m2','kind':'shop','product_id':None,'status':'active','starts_at':'2026-12-01T00:00:00Z','ends_at':'2026-12-08T00:00:00Z','views':300,'clicks':12}])
        if fn=='is_admin': return J(ADMIN['v'])
        if fn=='admin_classifieds': return J([{'c':dict(MINE[1],flags=['copie:r4']),'owner_email':'kev@x.cm','reports':0}])
        if fn=='admin_ads': return J([{'ad':{'id':'m1','kind':'product','status':'active','starts_at':'2026-12-27T00:00:00Z','ends_at':'2027-01-03T00:00:00Z','placements':['home','search','product'],'price':1000,'views':120,'clicks':9,'city':'Douala'},'shop_name':'Mimi Styles','shop_handle':'mimistyles','product_name':'Ankara bucket hat'},
                                       {'ad':{'id':'b1','kind':'banner','status':'active','title':'MTN MoMo','advertiser':'MTN','starts_at':'2026-12-27T00:00:00Z','ends_at':'2027-01-10T00:00:00Z','placements':['home','annonces'],'price':50000,'views':900,'clicks':40,'city':None},'shop_name':None,'shop_handle':None,'product_name':None}])
        if fn=='admin_overview': return J({'shops':12,'new_shops_7d':3,'pro':2,'premium':1,'paid_month':7500,'paid_total':15000,'orders_7d':9,'delivered_7d':5,'to_review':1,'open_requests':0})
        if fn=='admin_alerts': return J([])
        if fn=='admin_save_ad': return J('new-ad')
        if fn=='admin_set_classified': return J(None)
    if '/rest/v1/classifieds' in u: return J(MINE)
    return handler2(route, req)
def fn_route(route, req):
    b=json.loads(req.post_data or '{}'); CALLS.append(('fn:'+b.get('action',''), req.post_data))
    if b.get('action')=='config': return route.fulfill(status=200,content_type='application/json',body=json.dumps({'card':'stripe','mobile':None,'mobile_soon':True,'off':[],'boost_prices':{'product':{'7':1000,'30':3500},'shop':{'7':2500,'30':8000}}}))
    if b.get('action')=='boost': return route.fulfill(status=200,content_type='application/json',body=json.dumps({'payment_id':'pay1','url':'about:blank#stripe'}))
    return route.fulfill(status=200,content_type='application/json',body='{}')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    def page(lang, signed, w=390, h=844):
        ctx=b.new_context(locale=lang,viewport={'width':w,'height':h})
        pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        pg.route('**/*.supabase.co/rest/**',h4); pg.route('**/*.supabase.co/functions/**',fn_route)
        pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{"Key":"x"}'))
        if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
        return pg, errs
    for lang,w,h,tag in [('fr-FR',390,844,'m'),('en-GB',1280,860,'d')]:
        pg,errs=page(lang,False,w,h); pg.goto(APP); pg.wait_for_selector('.banner'); pg.wait_for_selector('.pcard.sponsored'); pg.wait_for_timeout(400)
        idx=pg.evaluate("[...document.querySelectorAll('#h-grid > *')].findIndex(e=>e.classList.contains('sponsored'))")
        print(tag,'home: banners',pg.locator('.banner').count(),'| pub tag',pg.locator('.pubtag').count(),'| featured shops',pg.locator('.spon-shop').count(),'| sponsored card at position',idx,'| views counted', any(c[0]=='ad_seen' for c in CALLS))
        pg.screenshot(path=f'/tmp/a_home_{tag}.png', full_page=False)
        pg.fill('#h-q','robe'); pg.click('#h-search button[type=submit]'); pg.wait_for_timeout(700)
        print(tag,'search: first card sponsored', pg.evaluate("document.querySelector('#h-grid > *').classList.contains('sponsored')"))
        pg.goto(APP+'?p=p1-aaaa'); pg.wait_for_selector('#pd-spon .pcard', timeout=5000); print(tag,'product page sponsored', pg.locator('#pd-spon .pcard').count())
        pg.goto(APP+'?ads'); pg.wait_for_selector('#an-grid .pcard'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/a_ann_{tag}.png')
        print(tag,'annonces', pg.locator('#an-grid .pcard').count(), '| bnav on', pg.evaluate("document.querySelector('.bnav .on')?.dataset.bn") if w<700 else '-')
        pg.click('#an-grid [data-an=c1]'); pg.wait_for_selector('#an-report'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/a_andlg_{tag}.png')
        print(tag,'wa link', pg.get_attribute('.dlg-actions a.btn.wa','href')[:40])
        pg.click('#an-report'); pg.wait_for_selector('#ra-why'); pg.click('#dlg-form button[type=submit]'); pg.wait_for_selector('#ra-ok'); print(tag,'report sent', any(c[0]=='report_classified' for c in CALLS)); pg.click('#ra-ok')
        pg.goto(APP+'?ads&post'); pg.wait_for_selector('#as-email'); print(tag,'post needs sign-in ok')
        print(tag,'errors',errs)
        # signed in
        pg,errs=page(lang,True,w,h); pg.goto(APP+'?ads&post'); pg.wait_for_selector('#pa-title')
        pg.fill('#pa-title','Vélo enfant'); pg.fill('#pa-phone','677112233'); pg.fill('#pa-body','Vélo pour enfant de 6 ans, très bon état.'); pg.check('#pa-ok'); pg.click('#pa-go'); pg.wait_for_selector('#ma')
        post=[c for c in CALLS if c[0]=='post_classified'][-1]; print(tag,'posted', json.loads(post[1])['p_title'], '| my annonces', pg.locator('#ma .ocard').count()); pg.screenshot(path=f'/tmp/a_mine_{tag}.png')
        # seller Pub tab
        pg.goto(APP+'?sell'); pg.wait_for_selector('.todo'); pg.click('.qa [data-go=ads]'); pg.wait_for_selector('#bp'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/a_pub_{tag}.png', full_page=True)
        pg.click('#bp button[type=submit]'); pg.wait_for_selector('#bm-go'); pg.wait_for_timeout(200); pg.screenshot(path=f'/tmp/a_boostdlg_{tag}.png')
        print(tag,'boost dialog: mtn disabled', pg.is_disabled('[name=bm][value=mtn]'), '| card checked', pg.is_checked('[name=bm][value=card]'))
        pg.click('#bm-go'); pg.wait_for_timeout(800); bc=[c for c in CALLS if c[0]=='fn:boost'][-1]; print(tag,'boost call', json.loads(bc[1]))
        pg.goto(APP+'?sell'); pg.wait_for_selector('.todo'); (pg.click('.bnav [data-stab=products]') if w<700 else pg.click('nav.tabs [data-tab=products]')); pg.wait_for_selector('[data-boost]'); pg.click('[data-boost]'); pg.wait_for_selector('#bp'); print(tag,'promote from product list picks', pg.input_value('#bp-prod'))
        print(tag,'seller errors',errs)
        ADMIN['v']=True; pg,errs=page(lang,True,w,h); pg.goto(APP+'?admin'); pg.wait_for_selector('[data-atab=adverts]'); pg.click('[data-atab=adverts]'); pg.wait_for_selector('#adm-an'); pg.wait_for_timeout(300); pg.screenshot(path=f'/tmp/a_admin_{tag}.png', full_page=True)
        pg.click('[data-an-ok]'); pg.wait_for_timeout(500); print(tag,'admin approve called', any(c[0]=='admin_set_classified' for c in CALLS))
        pg.click('[data-atab=adverts]'); pg.wait_for_selector('#ad-new'); pg.click('#ad-new'); pg.wait_for_selector('#af-title'); pg.fill('#af-title','Promo Noël'); pg.fill('#af-body','Livraison offerte'); pg.fill('#af-link','?gift'); pg.screenshot(path=f'/tmp/a_adform_{tag}.png'); pg.click('#af-go'); pg.wait_for_timeout(600)
        sv=[c for c in CALLS if c[0]=='admin_save_ad'][-1]; print(tag,'banner saved', json.loads(sv[1])['p']['placements'], json.loads(sv[1])['p']['kind'])
        print(tag,'admin errors',errs); ADMIN['v']=False
    b.close()
