import json
from playwright.sync_api import sync_playwright
exec(open('/tmp/ads_ui.py').read().split('\nwith sync_playwright() as p:')[0])
PCFG={'enabled':True,'fee_percent':3,'release_days':3,'ways':{'card':True,'mtn':True,'orange':True}}
ORD.append(dict(ORD[0],id='o8',tracking_code='PROT0001',status='deposit_pending',buyer_name='Paula',pay_mode='protected',escrow_status='awaiting_payment',fee=200,deposit=6500,created_at='2027-01-01T08:00:00Z'))
ORD.append(dict(ORD[0],id='o9',tracking_code='PROT0002',status='delivered',buyer_name='Yves',pay_mode='protected',escrow_status='held',fee=200,deposit=6500,release_at='2027-01-04T08:00:00Z',created_at='2026-12-31T08:00:00Z'))
TRACK={'v':None}
HELD=[{'id':'o9','tracking_code':'PROT0002','created_at':'2026-12-31T08:00:00Z','shop_name':'Mimi Styles','shop_handle':'mimistyles','shop_phone':'677000000','product_name':'Ankara bucket hat','buyer_name':'Yves','buyer_phone':'677445566','status':'delivered','escrow_status':'released','total':6700,'fee':200,'payout':6500,'pay_method':'card','provider':'stripe','provider_ref':'pi_123','release_at':None,'released_at':'2027-01-01T08:00:00Z','paid_out_at':None,'payout_ref':None,'dispute_reason':None,'escrow_note':'confirmed by the buyer'},
      {'id':'o10','tracking_code':'PROT0003','created_at':'2026-12-31T09:00:00Z','shop_name':'Kmer Kicks','shop_handle':'kk','shop_phone':'699000000','product_name':'Sneakers','buyer_name':'Zoe','buyer_phone':'677001122','status':'delivered','escrow_status':'disputed','total':20600,'fee':600,'payout':20000,'pay_method':'mtn_momo','provider':'flutterwave','provider_ref':'99','release_at':'2027-01-03T09:00:00Z','released_at':None,'paid_out_at':None,'payout_ref':None,'dispute_reason':'Wrong size sent','escrow_note':None}]
def h7(route, req):
    u=req.url; J=lambda o: route.fulfill(status=200,content_type='application/json',body=json.dumps(o))
    for fn in ['confirm_received','report_order_problem','admin_set_protection','admin_escrow']:
        if '/rpc/'+fn in u: CALLS.append((fn, req.post_data)); return J(None)
    if '/rpc/track_order' in u: return J([TRACK['v']])
    if '/rpc/admin_protection' in u: return J({'id':True,'enabled':False,'fee_percent':3,'release_days':3,'updated_at':None,'updated_by':None})
    if '/rpc/admin_held_orders' in u: return J(HELD)
    if '/rpc/admin_payments' in u or '/rpc/admin_payment_methods' in u: return J([])
    return h4(route, req)
def fn7(route, req):
    if req.url.rstrip('/').endswith('/payments/order'):
        b=json.loads(req.post_data or '{}'); CALLS.append(('order:'+b.get('action',''), req.post_data))
        if b['action']=='config': return route.fulfill(status=200,content_type='application/json',body=json.dumps(PCFG))
        if b['action']=='pay': return route.fulfill(status=200,content_type='application/json',body=json.dumps({'payment_id':'op1','url':'about:blank#pay-order'}))
        return route.fulfill(status=200,content_type='application/json',body=json.dumps({'status':'paid'}))
    return fn_route(route, req)
T=dict(tracking_code='PROT0002',product_name='Ankara bucket hat',variant_label=None,shop_name='Mimi Styles',shop_handle='mimistyles',price=6500,discount=0,deposit=6500,rider_name='Junior',created_at='2026-12-31T08:00:00Z',delivered_at='2027-01-01T08:00:00Z',my_referral_code=None,can_review=True,pay_mode='protected',fee=200,pay_method='card')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for lang,w,tag in [('fr-FR',390,'m'),('en-GB',1280,'d')]:
        def page(signed):
            ctx=b.new_context(locale=lang,viewport={'width':w,'height':900}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
            pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
            pg.route('**/fonts.googleapis.com/**',lambda r:r.abort()); pg.route('**/*.supabase.co/rest/**',h7); pg.route('**/*.supabase.co/functions/**',fn7)
            pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
            pg.route('**/*.supabase.co/storage/**',lambda r:r.fulfill(status=200,body=''))
            if signed: pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
            return pg, errs
        # buyer: order sheet with the protected choice
        PCFG['enabled']=True
        pg,errs=page(False); pg.goto(APP+'?s=mimistyles'); pg.wait_for_selector('[data-buy]'); pg.click('[data-buy]'); pg.wait_for_selector('#o-sum')
        print(tag,'choice shown', pg.locator('.pm-choice label').count(), '| protected default', pg.is_checked('input[name=pm][value=protected]'), '| ways', pg.locator('#o-prot input').count(), '| direct hidden', pg.is_hidden('#o-direct'))
        print(tag,'sum', pg.inner_text('#o-sum').replace('\n',' | '))
        pg.click('input[name=pm][value=direct]'); print(tag,'direct sum', pg.inner_text('#o-sum').replace('\n',' | ')[:80], '| prot hidden', pg.is_hidden('#o-prot'))
        pg.click('input[name=pm][value=protected]'); pg.click('#o-prot label:has(input[value=card])')
        pg.screenshot(path=f'/tmp/pr_sheet_{tag}.png', full_page=True)
        pg.fill('#o-name','Ama'); pg.fill('#o-phone','677000111'); pg.fill('#o-hood','Akwa'); pg.check('#o-ok'); pg.click('#o-go'); pg.wait_for_timeout(1200)
        pay=[json.loads(c[1]) for c in CALLS if c[0]=='order:pay'][-1:]
        print(tag,'pay call', pay, '| went to checkout', pg.url.endswith('#pay-order'))
        print(tag,'buyer errors', errs)
        # config off: old sheet
        PCFG['enabled']=False
        pg,errs=page(False); pg.goto(APP+'?s=mimistyles'); pg.wait_for_selector('[data-buy]'); pg.click('[data-buy]'); pg.wait_for_selector('#o-sum')
        print(tag,'OFF: choice', pg.locator('.pm-choice').count(), '| direct visible', pg.is_visible('#o-direct'), errs)
        PCFG['enabled']=True
        # tracking: delivered + held -> confirm
        TRACK['v']=dict(T,status='delivered',escrow_status='held',release_at='2027-01-04T08:00:00Z')
        pg,errs=page(False); pg.add_init_script("localStorage.setItem('bayam.phone','677445566')"); pg.goto(APP+'?t=PROT0002'); pg.wait_for_selector('.prot-card')
        print(tag,'track card', pg.inner_text('.prot-card').replace('\n',' | ')[:220])
        pg.screenshot(path=f'/tmp/pr_track_{tag}.png', full_page=True)
        pg.click('#tp-ok'); pg.click('#cf-yes'); pg.wait_for_timeout(500)
        print(tag,'confirm sent', [c[1] for c in CALLS if c[0]=='confirm_received'][-1:])
        TRACK['v']=dict(T,status='deposit_pending',escrow_status='awaiting_payment',release_at=None,delivered_at=None,can_review=False,rider_name=None)
        pg.goto(APP+'?t=PROT0002'); pg.wait_for_selector('#tp-pay'); print(tag,'awaiting: pay button', pg.inner_text('#tp-pay'), '| ways', pg.locator('input[name=tpw]').count())
        print(tag,'track errors', errs)
        # seller orders
        ADMIN['v']=False; pg,errs=page(True); pg.goto(APP+'?sell'); pg.wait_for_selector('.todo')
        pg.evaluate("document.querySelector('[data-tab=orders]').click()"); pg.wait_for_selector('.card.order')
        cards=pg.locator('.card.order'); n=cards.count()
        for i in range(n):
            tx=cards.nth(i).inner_text()
            if 'Paula' in tx: print(tag,'seller protected pending: depReceived?', cards.nth(i).locator('[data-st=deposit_paid]').count(), '|', tx.replace('\n',' | ')[:200])
            if 'Yves' in tx: print(tag,'seller held delivered:', cards.nth(i).locator('.prot-line').inner_text())
        pg.screenshot(path=f'/tmp/pr_seller_{tag}.png', full_page=True)
        print(tag,'seller errors', errs)
        # admin
        ADMIN['v']=True; pg,errs=page(True); pg.goto(APP+'?admin'); pg.wait_for_selector('[data-atab=payments]')
        print(tag,'held tab badge', pg.inner_text('[data-atab=held]'))
        pg.click('[data-atab=payments]'); pg.wait_for_selector('#pr-f'); pg.check('#pr-on'); pg.fill('#pr-fee','2'); pg.click('#pr-f button[type=submit]'); pg.click('#cf-yes'); pg.wait_for_timeout(600)
        print(tag,'protection saved', [c[1] for c in CALLS if c[0]=='admin_set_protection'][-1:])
        pg.evaluate("document.getElementById('dlg').open && document.getElementById('dlg').close()")
        pg.click('[data-atab=held]'); pg.wait_for_selector('[data-esc]')
        print(tag,'held rows', pg.locator('#aview .lb-row').count(), '| buttons', [x.inner_text() for x in pg.locator('[data-esc]').all()])
        pg.screenshot(path=f'/tmp/pr_admin_{tag}.png', full_page=True)
        pg.click('[data-esc=paid_out]'); pg.wait_for_selector('#pb-v'); pg.fill('#pb-v','MTN 778899'); pg.click('#dlg-form button[type=submit]'); pg.wait_for_timeout(500)
        print(tag,'payout recorded', [c[1] for c in CALLS if c[0]=='admin_escrow'][-1:])
        print(tag,'admin errors', errs); ADMIN['v']=False
    b.close()
