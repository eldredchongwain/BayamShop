from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import cairosvg

CORAL, SUN, INK, CREAM = '#e9482c', '#ffc21a', '#1d140e', '#fff8f2'

def mark(bg=CORAL, fg='#ffffff', smile=CORAL, spark=SUN, rx=24):
    return f'''<rect width="100" height="100" rx="{rx}" fill="{bg}"/>
  <path d="M38 41v-5a12 12 0 0 1 24 0v5" fill="none" stroke="{fg}" stroke-width="7" stroke-linecap="round"/>
  <path d="M30 37h40a7 7 0 0 1 7 7.4l-1.6 26A8 8 0 0 1 67.4 78H41l-12 10 2.3-10.4A8 8 0 0 1 24.6 70.4L23 44.4A7 7 0 0 1 30 37z" fill="{fg}"/>
  <path d="M39.5 56.5q10.5 9.5 21 0" fill="none" stroke="{smile}" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M78 15q1.6 7.4 9 9q-7.4 1.6-9 9q-1.6-7.4-9-9q7.4-1.6 9-9z" fill="{spark}"/>'''

def word(text, size, x, y, fill):
    f = TTFont('package/files/sora-latin-800-normal.woff')
    gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f['head'].unitsPerEm
    k = size / upm; out = []; cx = x
    for ch in text:
        g = cmap[ord(ch)]; pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, cx, y)))
        out.append(pen.getCommands()); cx += gs[g].width * k
    return f'<path fill="{fill}" d="{" ".join(out)}"/>', cx

def svg(w, h, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{body}</svg>'

files = {}
files['logo-mark.svg'] = svg(100, 100, mark())
files['favicon.svg'] = files['logo-mark.svg']
files['logo-mark-white.svg'] = svg(100, 100, mark(bg='#ffffff', fg=CORAL, smile='#ffffff'))
w1, end = word('bayam', 78, 118, 76, INK)
files['logo.svg'] = svg(int(end) + 8, 100, mark() + w1)
w2, end2 = word('bayam', 78, 118, 76, '#ffffff')
files['logo-white.svg'] = svg(int(end2) + 8, 100, mark(bg='#ffffff', fg=CORAL, smile='#ffffff') + w2)
for n, c in files.items(): open(n, 'w').write(c)
for n, s in [('apple-touch-icon.png', 180), ('icon-192.png', 192), ('icon-512.png', 512), ('favicon-32.png', 32)]:
    body = mark(rx=0) if n == 'apple-touch-icon.png' else mark()
    cairosvg.svg2png(bytestring=svg(100, 100, body).encode(), write_to=n, output_width=s, output_height=s)
# preview sheet
w3, e3 = word('bayam', 78, 118, 76, INK); w4, e4 = word('bayam', 78, 118, 76, '#ffffff')
sheet = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" width="900" height="560">
<rect width="900" height="560" fill="{CREAM}"/>
<g transform="translate(60,60) scale(1.6)">{mark()}{w3}</g>
<rect x="0" y="260" width="900" height="150" fill="{CORAL}"/>
<g transform="translate(60,295) scale(0.8)">{mark(bg='#ffffff', fg=CORAL, smile='#ffffff')}{w4}</g>
<g transform="translate(560,282)"><g transform="scale(1.06)">{mark()}</g></g>
<g transform="translate(700,300) scale(0.7)">{mark()}</g>
<g transform="translate(810,318) scale(0.32)">{mark()}</g>
<g transform="translate(60,440) scale(0.8)">{mark(bg=INK, fg='#ffffff', smile=INK)}</g>
<g transform="translate(170,440) scale(0.8)">{mark()}</g>
<text x="290" y="485" font-family="sans-serif" font-size="20" fill="#6b5a4e">App icon · favicon · on coral · on dark</text>
</svg>'''
cairosvg.svg2png(bytestring=sheet.encode(), write_to='preview.png', output_width=1800, output_height=1120)
print('ok', {n: len(c) for n, c in files.items()})
