"""Boutikwat logo and social pictures.
Needs: pip install cairosvg fonttools brotli; npm pack @fontsource/sora (unpacked in the current folder).
Run: python3 make_boutikwat.py OUT_DIR"""
import sys, os, cairosvg
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
CORAL, SUN, INK, WHITE = '#e9482c', '#ffc21a', '#1d140e', '#ffffff'
F = TTFont('package/files/sora-latin-800-normal.woff2')
GS, CMAP, UPM = F.getGlyphSet(), F.getBestCmap(), F['head'].unitsPerEm

def word(text, size, x, y, fill):
    k = size/UPM; out = []
    for ch in text:
        g = CMAP[ord(ch)]; pen = SVGPathPen(GS)
        GS[g].draw(TransformPen(pen, (k, 0, 0, -k, x, y))); out.append(pen.getCommands()); x += GS[g].width*k
    return f'<path fill="{fill}" d="{" ".join(out)}"/>', x
def width(t, s): return word(t, s, 0, 0, '')[1]
def bag(fg=WHITE, smile=CORAL):
    return f'''<path d="M38 41v-5a12 12 0 0 1 24 0v5" fill="none" stroke="{fg}" stroke-width="7" stroke-linecap="round"/>
<path d="M30 37h40a7 7 0 0 1 7 7.4l-1.6 26A8 8 0 0 1 67.4 78H41l-12 10 2.3-10.4A8 8 0 0 1 24.6 70.4L23 44.4A7 7 0 0 1 30 37z" fill="{fg}"/>
<path d="M39.5 56.5q10.5 9.5 21 0" fill="none" stroke="{smile}" stroke-width="5.5" stroke-linecap="round"/>
<circle cx="79" cy="23" r="9.5" fill="none" stroke="{SUN}" stroke-width="2.6" opacity=".75"/><circle cx="79" cy="23" r="5.2" fill="{SUN}"/>'''
def tile(bg=CORAL, fg=WHITE, smile=CORAL, rx=24): return f'<rect width="100" height="100" rx="{rx}" fill="{bg}"/>' + bag(fg, smile)
def svg(w, h, b): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{b}</svg>'
def name(size, x, y, c1, c2):
    a, e = word('bouti', size, x, y, c1); b, e = word('kwat', size, e, y, c2); return a+b, e
def png(n, s, w=None): cairosvg.svg2png(bytestring=s.encode(), write_to=f'{OUT}/{n}', output_width=w)
def rings(cx, cy, rs): return ''.join(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{SUN}" stroke-width="5" opacity="{o}"/>' for r, o in rs)
EN, FR = 'Shop your quarter on WhatsApp', 'Achète dans ton quartier sur WhatsApp'
def slogan(x, y, s, centre=None):
    k = .74; x1 = centre-width(EN, s)/2 if centre else x; x2 = centre-width(FR, s*k)/2 if centre else x
    return word(EN, s, x1, y, WHITE)[0] + word(FR, s*k, x2, y+s*1.25, '#ffe3a0')[0]

w, e = name(78, 118, 76, INK, CORAL);  L = svg(int(e)+8, 100, tile()+w)
w, e = name(78, 118, 76, WHITE, SUN);  D = svg(int(e)+8, 100, tile(WHITE, CORAL, WHITE)+w)
for n, s in (('logo', L), ('logo-white', D), ('logo-mark', svg(100, 100, tile())), ('logo-mark-white', svg(100, 100, tile(WHITE, CORAL, WHITE)))):
    open(f'{OUT}/{n}.svg', 'w').write(s)
png('boutikwat-logo.png', L, 1600)
# round crops cut the corners, so the bag sits smaller
png('boutikwat-profile-picture.png', svg(1024, 1024, f'<rect width="1024" height="1024" fill="{CORAL}"/><g transform="translate(44,35) scale(9)">{bag()}</g>'))
# X: picture covers the bottom-left
png('boutikwat-x-header.png', svg(1500, 500, f'<rect width="1500" height="500" fill="{CORAL}"/>'+rings(215, 500, ((230,.55),(300,.38),(380,.24)))+name(118, 640, 215, WHITE, SUN)[0]+slogan(646, 292, 37)))
# YouTube: phones show only the middle 1546 x 423
nm, e = name(170, 1010, 735, WHITE, SUN)
off = 1280-(640+e)/2
png('boutikwat-youtube-banner.png', svg(2560, 1440, f'<rect width="2560" height="1440" fill="{CORAL}"/><g transform="translate({off},0)"><g transform="translate(620,535) scale(3.5)">{bag()}</g>{nm}{slogan(1018, 815, 47)}</g>'))
# Facebook: picture covers the bottom-centre, phones crop the sides
nm, e = name(118, 0, 140, WHITE, SUN)
png('boutikwat-facebook-cover.png', svg(1640, 607, f'<rect width="1640" height="607" fill="{CORAL}"/><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset=".42" stop-color="{CORAL}"/><stop offset=".68" stop-color="{CORAL}" stop-opacity="0"/></linearGradient></defs>'+rings(820, 461, ((240,.6),(340,.45),(460,.33),(600,.22),(760,.14)))+f'<rect width="1640" height="607" fill="url(#g)"/><g transform="translate({820-e/2},0)">{nm}</g>'+slogan(0, 204, 39, 820)))
