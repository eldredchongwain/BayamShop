"""First Boutikwat post, 1080 x 1350, for sellers. Same setup as make_boutikwat.py.
Run: python3 make_welcome_post.py OUT_DIR"""
import os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(here, 'make_boutikwat.py')).read().split("w, e = name(78")[0])
F6 = TTFont('package/files/sora-latin-600-normal.woff2')
def t6(t, s, x, y, c):
    global GS, CMAP
    a, b = GS, CMAP; GS, CMAP = F6.getGlyphSet(), F6.getBestCmap(); r = word(t, s, x, y, c)[0]; GS, CMAP = a, b; return r
T = lambda t, s, x, y, c: word(t, s, x, y, c)[0]
W, H, M = 1080, 1350, 76
b = f'<rect width="{W}" height="{H}" fill="{CORAL}"/>' + rings(1000, 90, ((150, .5), (230, .34), (320, .2)))
b += f'<g transform="translate({M},62) scale(.92)">{tile(WHITE, CORAL, WHITE)}</g>' + name(58, M+112, 128, WHITE, SUN)[0]
b += T('You sell on', 116, M-4, 318, WHITE) + T('WhatsApp?', 116, M-4, 440, WHITE) + T('Tu vends sur WhatsApp ?', 57, M, 526, '#ffe3a0')
b += f'<rect x="{M}" y="580" width="{W-2*M}" height="494" rx="40" fill="#fff8f2"/>'
for i, (en, fr) in enumerate((('Open your free shop', 'Ouvre ta boutique gratuite'), ('Add your products', 'Ajoute tes produits'), ('Share one link', 'Partage un seul lien'))):
    y = 658 + i*152
    b += f'<circle cx="{M+82}" cy="{y+10}" r="44" fill="{SUN}"/>' + T(str(i+1), 46, M+82-width(str(i+1), 46)/2, y+26, INK) + T(en, 50, M+156, y+4, INK) + t6(fr, 36, M+157, y+54, CORAL)
b += f'<rect x="{M}" y="1106" width="{W-2*M}" height="180" rx="36" fill="{INK}"/>'
b += T('boutikwat.ayongnestudio.com', 47, M+44, 1184, SUN) + t6('Free to start  ·  Gratuit pour commencer', 35, M+45, 1242, WHITE)
png('boutikwat-welcome.png', svg(W, H, b))
