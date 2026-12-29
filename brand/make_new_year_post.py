"""New year Boutikwat post, 1080 x 1350, for sellers. Same setup as make_boutikwat.py.
Run: python3 make_new_year_post.py OUT_DIR"""
import os
here = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(here, 'make_boutikwat.py')).read().split("w, e = name(78")[0])
F6 = TTFont('package/files/sora-latin-600-normal.woff2')
def t6(t, s, x, y, c):
    global GS, CMAP
    a, b = GS, CMAP; GS, CMAP = F6.getGlyphSet(), F6.getBestCmap(); r = word(t, s, x, y, c); GS, CMAP = a, b; return r
T = lambda t, s, x, y, c: word(t, s, x, y, c)[0]
mid = lambda t, s, cx, y, c: t6(t, s, cx-t6(t, s, 0, 0, '')[1]/2, y, c)[0]
W, H, M = 1080, 1350, 76
b = f'<rect width="{W}" height="{H}" fill="{CORAL}"/>' + rings(1000, 90, ((150, .5), (230, .34), (320, .2)))
b += f'<g transform="translate({M},62) scale(.92)">{tile(WHITE, CORAL, WHITE)}</g>' + name(58, M+112, 128, WHITE, SUN)[0]
b += T('New year,', 124, M-4, 318, WHITE) + T('new shop.', 124, M-4, 446, WHITE) + T('Nouvelle année, nouvelle boutique.', 45, M, 526, '#ffe3a0')
# a small shop front: striped awning, sign and three products
X, Y, SW = M, 584, W-2*M
b += f'<rect x="{X+26}" y="{Y+60}" width="{SW-52}" height="426" rx="26" fill="#fff8f2"/>'
n = 8; u = SW/n
for i in range(n):
    c = SUN if i % 2 == 0 else WHITE
    b += f'<path d="M{X+i*u} {Y}h{u}v96a{u/2} {u/2} 0 0 1 {-u} 0z" fill="{c}"/>'
p = lambda d, **k: f'<path d="{d}" fill="{k.get("f","none")}" stroke="{k.get("s","none")}" stroke-width="{k.get("w",0)}" stroke-linecap="round" stroke-linejoin="round"/>'
dress = p('M-22-58L-12-58Q0-44 12-58L22-58L34-30L20-20L18-2L46 56H-46L-18-2L-20-20L-34-30Z', f=CORAL) + p('M-18-2H18', s=SUN, w=9)
phone = f'<rect x="-34" y="-62" width="68" height="122" rx="14" fill="{INK}"/><rect x="-25" y="-49" width="50" height="88" rx="5" fill="{SUN}"/><circle cy="49" r="5" fill="{WHITE}"/>'
food = p('M-58-6H58Q54 56 0 56T-58-6Z', f=CORAL) + p('M-66-6H66', s=INK, w=10) + p('M-24-26q-10-12 0-24M0-26q-10-12 0-24M24-26q-10-12 0-24', s=SUN, w=8)
for i, (art, en, fr) in enumerate(((dress, 'Fashion', 'Mode'), (phone, 'Phones', 'Téléphones'), (food, 'Food', 'Nourriture'))):
    cw = 258; x = X+52+i*(cw+25); y = Y+178; cx = x+cw/2
    b += f'<rect x="{x}" y="{y}" width="{cw}" height="184" rx="24" fill="#ffe9d6"/><g transform="translate({cx},{y+92}) scale(1.12)">{art}</g>'
    b += mid(en, 34, cx, y+228, INK) + mid(fr, 29, cx, y+266, CORAL)
b += f'<rect x="{M}" y="1106" width="{W-2*M}" height="180" rx="36" fill="{INK}"/>'
b += T('boutikwat.ayongnestudio.com', 47, M+44, 1184, SUN) + t6('Free, in 5 minutes  ·  Gratuit, en 5 minutes', 34, M+45, 1242, WHITE)[0]
png('boutikwat-new-year.png', svg(W, H, b))
