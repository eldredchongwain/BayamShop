import json
from playwright.sync_api import sync_playwright
exec(open('/tmp/extras.py').read().split('\nwith sync_playwright() as p:')[0])
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for path in ['/', '/?admin']:
        ctx=b.new_context(viewport={'width':390,'height':844}); pg=ctx.new_page(); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/supabase-js@2.120.0/**',lambda r:r.fulfill(path='/tmp/sbjs/x/package/dist/umd/supabase.js',content_type='application/javascript'))
        pg.route('**/fonts.googleapis.com/**',lambda r:r.abort())
        pg.route('**/*.supabase.co/rest/**',h3); pg.route('**/*.supabase.co/auth/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
        pg.goto('http://localhost:8788'+path); pg.wait_for_timeout(2500)
        cdp=ctx.new_cdp_session(pg)
        man=cdp.send('Page.getAppManifest'); m=json.loads(man.get('data') or '{}')
        inst=cdp.send('Page.getInstallabilityErrors')
        print(path, '->', m.get('name'), '| id', m.get('id'), '| start', m.get('start_url'), '| icon', m['icons'][0]['src'], '| install problems:', [e['errorId'] for e in inst['installabilityErrors']], '| theme', pg.evaluate("document.querySelector('meta[name=theme-color]').content"), errs)
    b.close()
