import json, re, time
from playwright.sync_api import sync_playwright
APP='file:///home/claude/bayamshop/app/index.html'
SHOP={'id':'11111111-1111-1111-1111-111111111111','owner_id':'u1','name':'Mimi Styles','handle':'mimistyles','phone':'677000000','city':'Douala','hood':'Bonamoussadi','verified':False,'plan':'free','show_on_leaderboard':True}
PROD=[{'id':'p1-aaaa','shop_id':SHOP['id'],'name':'Ankara bucket hat','price':6500,'stock':3,'photo_path':None,'active':True},{'id':'p2-bbbb','shop_id':SHOP['id'],'name':'Thrift denim jacket','price':12000,'stock':0,'photo_path':None,'active':True}]
ORD=[{'id':'o1','tracking_code':'K7P2QX9M','shop_id':SHOP['id'],'product_id':'p1-aaaa','product_name':'Ankara bucket hat','buyer_name':'Brenda','buyer_phone':'677112233','hood':'Makepe','pay_method':'mtn_momo','price':6500,'discount':0,'deposit':1300,'status':'deposit_pending','rider_name':None,'created_at':'2026-12-19T10:00:00Z'}]
calls=[]
def handler(route, req):
    u=req.url; calls.append((req.method,u.split('/rest/v1/')[-1][:60]))
    obj='vnd.pgrst.object' in (req.headers.get('accept') or '')
    def ok(data): route.fulfill(status=200, content_type='application/json', body=json.dumps(data))
    if '/rpc/' in u:
        fn=u.split('/rpc/')[1].split('?')[0]
        return ok({'my_stats':[{'week_sales':6500,'open_orders':1,'streak':3,'delivered_days':['2026-12-18']}],
          'leaderboard':[{'shop_name':'Mimi Styles','handle':'mimistyles','total':6500},{'shop_name':'Kmer Kicks','handle':'kk','total':9000}],
          'shop_public_stats':[{'rating':4.5,'reviews':2,'streak':8}],
          'place_order':[{'tracking_code':'ZZ99AA11','price':6500,'discount':0,'deposit':1300,'balance':5200,'shop_name':'Mimi Styles','pay_method':'orange_money'}],
          'track_order':[{'tracking_code':'K7P2QX9M','product_name':'Ankara bucket hat','shop_name':'Mimi Styles','shop_handle':'mimistyles','status':'delivered','price':6500,'discount':0,'deposit':1300,'rider_name':'Junior','my_referral_code':'MIMIST4K9P','can_review':True}]}.get(fn,None))
    t=u.split('/rest/v1/')[1].split('?')[0]
    data={'shops':[SHOP] if MODE['shop'] else [],'products':PROD,'orders':ORD,'drops':[],'reviews':[{'buyer_name':'Aïcha','rating':5,'body':'Top','created_at':'2026-12-18'}],'referral_codes':[]}.get(t,[])
    if obj: return ok(data[0]) if data else route.fulfill(status=406,content_type='application/json',body=json.dumps({'code':'PGRST116','message':'none'}))
    ok(data)
MODE={'shop':True}
session={'access_token':'x','refresh_token':'y','expires_at':int(time.time())+3600,'expires_in':3600,'token_type':'bearer','user':{'id':'u1','email':'m@x.com','aud':'authenticated'}}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    def page(lang, signed):
        ctx=b.new_context(locale=lang,viewport={'width':400,'height':860})
        pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        pg.route('**/*.supabase.co/rest/**',handler)
        pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,body=''))
        if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
        return pg, errs
    # 1 landing FR
    pg,errs=page('fr-FR',False); pg.goto(APP+'?sell'); pg.wait_for_selector('#signin'); print('LANDING', pg.inner_text('h1'), errs)
    # 2 sign-up (no shop)
    MODE['shop']=False; pg,errs=page('en-GB',True); pg.goto(APP+'?sell'); pg.wait_for_selector('#su'); pg.fill('#su-name','Glow Naturals Buea'); print('SIGNUP handle ->', pg.input_value('#su-handle'), errs)
    # 3 dashboard
    MODE['shop']=True; pg,errs=page('fr-FR',True); pg.goto(APP+'?sell'); pg.wait_for_selector('nav.tabs',state='attached'); print('DASH', pg.inner_text('nav.tabs').replace('\n',' | '))
    for tab in ['cards','orders','drops','leader','grow','settings']:
        pg.evaluate(f"document.querySelector('[data-tab={tab}]').click()"); pg.wait_for_timeout(500)
        print(' ',tab, '->', pg.inner_text('#view')[:90].replace('\n',' / '))
    pg.evaluate("document.querySelector('[data-tab=cards]').click()"); pg.wait_for_timeout(800); pg.screenshot(path='/tmp/cards.png')
    pg.evaluate("document.querySelector('[data-tab=orders]').click()"); pg.wait_for_timeout(300); pg.click('button[data-st=deposit_paid]'); pg.wait_for_timeout(500)
    print('  status rpc called:', [c for c in calls if 'set_order_status' in c[1]][-1:], 'errors', errs)
    # 4 shop page + order
    pg,errs=page('en-GB',False); pg.goto(APP+'?s=mimistyles'); pg.wait_for_selector('[data-buy]'); print('SHOP', pg.inner_text('.shop-head').replace('\n',' '))
    pg.click('[data-buy="p1-aaaa"]'); pg.fill('#o-name','Kevin'); pg.fill('#o-phone','699 00 00 01'); pg.fill('#o-hood','Akwa'); pg.check('input[value=orange_money]'); pg.check('#o-ok'); pg.click('#o-go'); pg.wait_for_selector('.big-code')
    print('  ordered:', pg.inner_text('#dlg-form')[:220].replace('\n',' / ')); pg.screenshot(path='/tmp/order.png'); print('  errs',errs)
    # 5 track
    pg,errs=page('fr-FR',False); pg.goto(APP+'?t=K7P2QX9M'); pg.fill('#tr-phone','677112233'); pg.click('#tr button[type=submit]'); pg.wait_for_selector('#rv'); print('TRACK', pg.inner_text('#tr-out')[:160].replace('\n',' / '), errs)
    b.close()
