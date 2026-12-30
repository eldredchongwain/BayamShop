import json
from playwright.sync_api import sync_playwright
exec(open('/tmp/apptest.py').read().split('\nwith sync_playwright() as p:')[0])
MODE['shop']=False
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); ctx=b.new_context(locale='fr-FR',viewport={'width':390,'height':844}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
    pg.route('**/fonts.googleapis.com/**',lambda r:r.abort()); pg.route('**/*.supabase.co/rest/**',handler); pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
    pg.add_init_script(f"localStorage.setItem('sb-tkgeuzmchtypmmpbyjkx-auth-token', {json.dumps(json.dumps(session))})")
    pg.goto(APP+'?sell'); pg.wait_for_selector('#su-handle')
    pg.focus('#su-handle'); pg.evaluate("(()=>{const dt=new DataTransfer(); dt.setData('text/plain','https://boutikwat.ayongnestudio.com/?s=nunus'); document.getElementById('su-handle').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));})()"); print('pasted ->', pg.input_value('#su-handle'))
    pg.fill('#su-handle',''); pg.type('#su-handle','https://boutikwat.ayongnestudio.com'); print('typed ->', pg.input_value('#su-handle'))
    pg.click('#su-name'); print('warning on leaving field:', pg.inner_text('#su-err')); pg.fill('#su-name','Nunus'); pg.fill('#su-phone','677112233'); pg.fill('#su-hood','Akwa'); pg.check('#su-ok')
    pg.click('#su-go'); pg.wait_for_timeout(400); print('error shown:', pg.inner_text('#su-err')); print('errors', errs)
    b.close()
