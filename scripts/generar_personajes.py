# -*- coding: utf-8 -*-
"""Genera el personaje Piston humanoide con variantes de vestuario por rubro."""
import os, shutil, sys
sys.stdout.reconfigure(encoding='utf-8')

BASE = r'C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston program'
DEST = os.path.join(BASE, 'mobile', 'www', 'assets', 'personajes')
os.makedirs(DEST, exist_ok=True)

VARIANTS = {
    'base':         ('#34d399', '#0f766e', 'none'),
    'inmobiliarias':('#38bdf8', '#1e3a5f', 'key'),
    'restaurantes': ('#fb7185', '#7f1d1d', 'menu'),
    'clinicas':     ('#a7f3d0', '#e2e8f0', 'stetho'),
    'comercio':     ('#c084fc', '#4c1d95', 'bag'),
    'hoteles':      ('#fbbf24', '#1c1917', 'bell'),
    'empresas':     ('#22d3ee', '#0f172a', 'chart'),
    'vendedores':   ('#4ade80', '#14532d', 'phone'),
}

PROPS = {
    'none': '',
    'key': '''<g transform="translate(360 300)"><circle cx="0" cy="0" r="13" fill="none" stroke="#fbbf24" stroke-width="7"/><path d="M12 6 L34 30 L44 20 L32 8 Z" fill="#fbbf24"/><rect x="4" y="30" width="9" height="8" fill="#fbbf24"/></g>''',
    'menu': '''<g transform="translate(352 292)"><rect width="58" height="74" rx="7" fill="#fff7ed"/><rect x="8" y="12" width="42" height="6" rx="3" fill="#fb7185"/><rect x="8" y="26" width="34" height="5" rx="2" fill="#9ca3af"/><rect x="8" y="38" width="42" height="5" rx="2" fill="#9ca3af"/><rect x="8" y="50" width="26" height="5" rx="2" fill="#9ca3af"/></g>''',
    'stetho': '''<g transform="translate(330 268)" fill="none" stroke="#e2e8f0" stroke-width="7"><path d="M0 0 C0 44 18 56 34 56 C50 56 60 44 60 24"/><circle cx="62" cy="16" r="10" fill="#94a3b8" stroke="none"/></g>''',
    'bag': '''<g transform="translate(356 300)"><path d="M6 16 H56 L50 76 H12 Z" fill="#7e22ce"/><path d="M20 18 C20 2 42 2 42 18" fill="none" stroke="#d8b4fe" stroke-width="6"/></g>''',
    'bell': '''<g transform="translate(366 288)"><path d="M8 46 C8 18 14 8 30 8 C46 8 52 18 52 46 Z" fill="#fbbf24"/><rect x="2" y="44" width="56" height="8" rx="4" fill="#f59e0b"/><circle cx="30" cy="60" r="6" fill="#f59e0b"/></g>''',
    'chart': '''<g transform="translate(360 300)"><rect width="58" height="70" rx="7" fill="#0f172a" stroke="#22d3ee" stroke-width="3"/><rect x="9" y="44" width="9" height="16" fill="#22d3ee"/><rect x="24" y="32" width="9" height="28" fill="#34d399"/><rect x="39" y="20" width="9" height="40" fill="#fbbf24"/></g>''',
    'phone': '''<g transform="translate(366 292)"><rect width="48" height="76" rx="9" fill="#052e16" stroke="#4ade80" stroke-width="3"/><rect x="7" y="14" width="34" height="7" rx="3" fill="#4ade80"/><rect x="7" y="28" width="26" height="6" rx="3" fill="#86efac"/><rect x="7" y="42" width="32" height="6" rx="3" fill="#86efac"/></g>''',
}


def svg(accent, outfit, prop):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Piston humanoide vestido para el rubro">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0b1f1a"/><stop offset="1" stop-color="#04100c"/></linearGradient>
  <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#d9fbe9"/><stop offset=".5" stop-color="#6ee7b7"/><stop offset="1" stop-color="#0f766e"/></linearGradient>
  <filter id="glow"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<rect width="512" height="512" rx="36" fill="url(#bg)"/>
<circle cx="256" cy="250" r="180" fill="{accent}" opacity=".07"/>
<path d="M256 30 V74" stroke="{accent}" stroke-width="12" stroke-linecap="round"/>
<circle cx="256" cy="26" r="12" fill="{accent}" filter="url(#glow)"/>
<rect x="170" y="72" width="172" height="132" rx="52" fill="url(#metal)"/>
<rect x="186" y="108" width="140" height="58" rx="28" fill="#04140f"/>
<circle cx="222" cy="137" r="12" fill="{accent}" filter="url(#glow)"/>
<circle cx="290" cy="137" r="12" fill="{accent}" filter="url(#glow)"/>
<path d="M214 176 Q256 200 298 176" fill="none" stroke="{accent}" stroke-width="6" stroke-linecap="round"/>
<path d="M150 224 Q256 184 362 224 L382 400 Q256 430 130 400 Z" fill="{outfit}"/>
<path d="M196 230 L256 282 L316 230" fill="none" stroke="{accent}" stroke-width="8" stroke-linejoin="round"/>
<circle cx="256" cy="306" r="26" fill="#04140f" stroke="{accent}" stroke-width="5"/>
<circle cx="256" cy="306" r="10" fill="{accent}" filter="url(#glow)"/>
<path d="M150 236 L96 320 L116 344 L172 288 Z" fill="{outfit}"/>
<path d="M362 236 L416 306 L398 332 L344 284 Z" fill="{outfit}"/>
<circle cx="106" cy="332" r="17" fill="url(#metal)"/>
<circle cx="407" cy="320" r="17" fill="url(#metal)"/>
{PROPS[prop]}
<rect x="16" y="16" width="480" height="480" rx="30" fill="none" stroke="{accent}" stroke-opacity=".32" stroke-width="3"/>
</svg>'''

for name, (accent, outfit, prop) in VARIANTS.items():
    path = os.path.join(DEST, 'piston-humanoide-' + name + '.svg')
    with open(path, 'w', encoding='utf-8') as f:
        f.write(svg(accent, outfit, prop))
    print('OK', os.path.basename(path))

try:
    import cairosvg
    for f in os.listdir(DEST):
        if f.endswith('.svg'):
            cairosvg.svg2png(url=os.path.join(DEST, f), write_to=os.path.join(DEST, f.replace('.svg', '.png')), output_width=512, output_height=512)
    print('PNG generados')
except Exception as e:
    print('PNG opcional no generado:', type(e).__name__)

pdest = os.path.join(BASE, 'dist', 'PistonBot-Portable-MVP', 'mobile', 'www', 'assets', 'personajes')
if os.path.isdir(os.path.dirname(pdest)):
    shutil.copytree(DEST, pdest, dirs_exist_ok=True)
    print('Copiado a portable')
