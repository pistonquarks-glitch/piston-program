# -*- coding: utf-8 -*-
"""Genera los 7 flyers del carrusel de difusión con la temática aprobada."""
import os, shutil, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
sys.stdout.reconfigure(encoding='utf-8')

BASE = Path(r'C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston program')
WWW = BASE / 'mobile' / 'www'
OUT = WWW / 'assets' / 'flyers'
HTML_DIR = BASE / 'work' / 'flyers_html'
OUT.mkdir(parents=True, exist_ok=True)
HTML_DIR.mkdir(parents=True, exist_ok=True)

LOGO = (WWW / 'assets' / 'logo-neon.png').as_uri()
ROBOT = (WWW / 'assets' / 'personajes' / 'piston-humanoide-vendedores.svg').as_uri()

DATA = 'WhatsApp +51 930640071 · correo piston-bot@pistonquarks.com'
WEB = 'pistonquarks.store/piston-bot'

CONVS = [
    ('Hoy', '¿Tienen disponibilidad?', 'Claro que sí, ¿mañana a las 11?', 'Visita agendada'),
    ('Hoy', '¿Cuánto cuesta el menú?', 'S/ 25 con delivery incluido', 'Pedido confirmado'),
    ('Hoy', '¿Aceptan Yape?', 'Sí, Yape y Plin. Te separo el pedido', 'Reserva lista'),
]

CSS = """
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden}
body{font-family:'Segoe UI',Outfit,Arial,sans-serif;color:#ecfdf5;
  background:radial-gradient(circle at 50% 38%,#123b31 0%,#0b1f1a 38%,#070b0a 78%);}
.wrap{width:1080px;height:1920px;padding:66px 64px 60px;display:flex;flex-direction:column;position:relative}
.glow{position:absolute;left:90px;top:430px;width:900px;height:900px;border-radius:50%;
  background:radial-gradient(circle,rgba(52,211,153,.16),transparent 68%);pointer-events:none}
.brand{display:flex;align-items:center;gap:16px;position:relative;z-index:2}
.brand img{width:70px;height:70px;filter:drop-shadow(0 0 14px rgba(34,211,238,.8))}
.brand span{font-size:30px;font-weight:800;letter-spacing:.04em}
.brand span b{color:#34d399}
h1{font-size:92px;line-height:.98;letter-spacing:-.04em;font-weight:900;margin-top:44px;position:relative;z-index:2;text-transform:uppercase}
h1 .g{color:#34d399}
.sub{font-size:46px;line-height:1.16;color:#a7f3d0;margin-top:30px;max-width:920px;position:relative;z-index:2;font-weight:600}
.scene{flex:1;position:relative;margin-top:40px;z-index:2}
.monitor{position:absolute;left:10px;top:40px;width:640px;height:430px;border:12px solid #1f2b28;border-radius:16px;
  background:#0d1715;box-shadow:0 30px 70px rgba(0,0,0,.6);overflow:hidden}
.mtop{height:48px;background:#101d1a;display:flex;align-items:center;gap:10px;padding:0 18px;border-bottom:1px solid rgba(52,211,153,.2)}
.dot{width:11px;height:11px;border-radius:50%;background:#34d399}
.mtop span{font-size:18px;color:#93b5ab;margin-left:10px}
.mbody{display:flex;height:100%}
.side{width:150px;background:#0a1412;border-right:1px solid rgba(52,211,153,.15);padding:18px 12px}
.side div{font-size:17px;color:#7fa79a;padding:12px 10px;border-radius:8px;margin-bottom:8px}
.side div.on{background:rgba(52,211,153,.16);color:#34d399;font-weight:700}
.panel{flex:1;padding:20px;display:grid;grid-template-columns:1fr 1fr;gap:12px;align-content:start}
.tile{background:#10201c;border:1px solid rgba(52,211,153,.22);border-radius:10px;padding:14px}
.tile b{display:block;color:#34d399;font-size:19px;margin-bottom:8px}
.tile i{display:block;height:11px;border-radius:6px;background:#1e3a33;margin:7px 0}
.tile i.g{background:#34d399;width:72%}
.robot{position:absolute;right:0;top:0;width:360px;height:auto;filter:drop-shadow(0 0 26px rgba(52,211,153,.35))}
.phones{position:absolute;left:0;right:0;bottom:10px;display:flex;justify-content:space-between;gap:18px}
.phone{width:300px;height:430px;border:9px solid #1e2b28;border-radius:34px;background:#d9f5e3;overflow:hidden;
  box-shadow:0 20px 45px rgba(0,0,0,.5);position:relative}
.notch{position:absolute;left:50%;transform:translateX(-50%);top:8px;width:110px;height:20px;background:#15201d;border-radius:0 0 14px 14px;z-index:3}
.phead{height:62px;background:#12806a;color:#fff;display:flex;align-items:center;gap:10px;padding:18px 16px 0;font-size:19px}
.phead .av{width:26px;height:26px;border-radius:50%;background:rgba(255,255,255,.3)}
.pdate{text-align:center;font-size:15px;color:#5c7a70;margin:10px 0}
.bub{max-width:86%;font-size:18px;line-height:1.2;padding:12px 14px;border-radius:16px;margin:10px 12px;box-shadow:0 2px 4px rgba(0,0,0,.08)}
.bub.u{background:#fff;color:#17332b;margin-left:auto}
.bub.b{background:#c8f7d8;color:#0d3526}
.tag{font-size:14px;color:#0d7a55;background:#a7f3d0;border-radius:999px;padding:5px 12px;margin:4px 12px 0 auto;width:max-content;font-weight:700}
.pinput{position:absolute;bottom:10px;left:12px;right:12px;height:42px;background:rgba(255,255,255,.85);border-radius:22px;display:flex;align-items:center;padding-left:18px;color:#7b9a90;font-size:16px}
.cards{position:absolute;left:20px;right:20px;bottom:20px;display:flex;gap:16px}
.card{flex:1;background:#10211c;border:1px solid rgba(52,211,153,.35);border-radius:18px;padding:22px 18px;min-height:230px}
.card .n{font-size:46px;color:#34d399;font-weight:900}
.card b{display:block;font-size:24px;margin:12px 0 8px}
.card p{font-size:18px;color:#a7f3d0;line-height:1.25}
.price{font-size:44px;color:#fbbf24;font-weight:900;line-height:1.1}
.bottom{margin-top:26px;padding-top:26px;border-top:1px solid rgba(52,211,153,.28);position:relative;z-index:2}
.cta{font-size:44px;font-weight:800;line-height:1.15}
.cta em{font-style:normal;color:#34d399}
.data{font-size:30px;color:#a7f3d0;margin-top:16px}
"""

FLYERS = [
 dict(id='01', title='AUTOMATIZA TU<br>WHATSAPP CON <span class="g">IA</span>',
      sub='Responde, califica y vende 24/7<br>sin estar pegado al celular',
      cta='Descubre cómo funciona — <em>pistonquarks.store/piston-bot</em>'),
 dict(id='02', title='¿RESPONDES<br>TARDE? <span class="g">PIERDES</span><br>CLIENTES',
      sub='Cada minuto cuenta: el cliente<br>ya escribió a otro negocio',
      cta='Descubre cómo evitarlo — <em>pistonquarks.store/piston-bot</em>'),
 dict(id='03', title='PON UN CHATBOT<br>EN TU WHATSAPP<br>EN <span class="g">3 PASOS</span>',
      sub='Sin código: entrenas, vinculas<br>y activas tu panel',
      cta='Ver los pasos — <em>pistonquarks.store/piston-bot</em>', mode='steps'),
 dict(id='04', title='PRUEBA<br>ANTES DE <span class="g">PAGAR</span>',
      sub='Simulador con IA 24/7,<br>aunque tu PC esté apagada',
      cta='Abrir simulador — <em>pistonquarks.store/piston-bot-simulator</em>'),
 dict(id='05', title='PRECIOS DE<br>INFARTO POR<br><span class="g">BLACK FRIDAY</span>',
      sub='Solo hoy y para los 20 primeros<br>clientes',
      cta='Elige tu plan — <em>pistonquarks.store/piston-bot</em>', mode='prices'),
 dict(id='06', title='ELIGE TU<br><span class="g">NIVEL</span>',
      sub='Arranque, Cerebro IA y Control:<br>sin módulos sueltos',
      cta='Ver los niveles — <em>pistonquarks.store/piston-bot</em>', mode='levels'),
 dict(id='07', title='ESCRÍBENOS Y<br>TE DECIMOS QUÉ<br><span class="g">PLAN VA CONTIGO</span>',
      sub='Prueba gratis, elige/plan y<br>activa sin instalaciones',
      cta='<em>+51 930640071</em> · piston-bot@pistonquarks.com', mode='contact'),
]


def phones_html():
    out = []
    for date, q, a, tag in CONVS:
        out.append(f'''<div class="phone"><div class="notch"></div>
          <div class="phead"><div class="av"></div>Cliente</div>
          <div class="pdate">{date}</div>
          <div class="bub u">{q}</div><div class="bub b">{a}</div>
          <div class="tag">{tag}</div><div class="pinput">Escribe un mensaje...</div></div>''')
    return ''.join(out)


def scene_html(f):
    mode = f.get('mode')
    if mode == 'steps':
        cards = ''.join(f'''<div class="card"><div class="n">{i}</div><b>{t}</b><p>{d}</p></div>''' for i,t,d in [
            ('1','Entrena','Tres preguntas reales de tu negocio.'),
            ('2','Vincula','Código de 8 dígitos o QR, sin cámara.'),
            ('3','Activa','Entras a tu panel y está listo.')])
        return f'<div class="monitor"><div class="mtop"><div class="dot"></div><span>Piston Bot · panel</span></div><div class="mbody"><div class="side"><div class="on">Resumen</div><div>Instalación</div><div>Conversaciones</div></div><div class="panel"><div class="tile"><b>Bot listo</b><i class="g"></i><i></i></div><div class="tile"><b>Sesión activa</b><i class="g"></i><i></i></div></div></div></div><img class="robot" src="{ROBOT}"><div class="cards">{cards}</div>'
    if mode == 'prices':
        cards = ''.join(f'''<div class="card"><div class="price">{p}</div><b>{t}</b><p>{d}</p></div>''' for p,t,d in [
            ('S/ 14,90','Respuestas','Automáticas'),('S/ 49,90','Cerebro IA','Sin OCR'),('S/ 1,999,90','IA en tu PC','Implementación local')])
        return f'<div class="monitor"><div class="mtop"><div class="dot"></div><span>Piston Bot · planes</span></div><div class="mbody"><div class="side"><div class="on">Planes</div><div>Pagos</div><div>Activación</div></div><div class="panel"><div class="tile"><b>20 primeros</b><i class="g"></i></div><div class="tile"><b>Black Friday</b><i class="g"></i></div></div></div></div><img class="robot" src="{ROBOT}"><div class="cards">{cards}</div>'
    if mode == 'levels':
        cards = ''.join(f'''<div class="card"><div class="n">{i}</div><b>{t}</b><p>{d}</p></div>''' for i,t,d in [
            ('1','Arranque','Gatillos y panel propio.'),
            ('2','Cerebro IA','Ventas, pagos y análisis.'),
            ('3','Control','Gráficas, CRM e integraciones.')])
        return f'<div class="monitor"><div class="mtop"><div class="dot"></div><span>Piston Bot · panel</span></div><div class="mbody"><div class="side"><div class="on">Niveles</div><div>Plan 1</div><div>Plan 2</div><div>Plan 3</div></div><div class="panel"><div class="tile"><b>3 niveles</b><i class="g"></i></div><div class="tile"><b>Sin módulos sueltos</b><i class="g"></i></div></div></div></div><img class="robot" src="{ROBOT}"><div class="cards">{cards}</div>'
    if mode == 'contact':
        return f'''<div class="monitor"><div class="mtop"><div class="dot"></div><span>Piston Quarks · contacto</span></div><div class="mbody"><div class="side"><div class="on">Contacto</div><div>WhatsApp</div><div>Correo</div></div><div class="panel"><div class="tile"><b>+51 930640071</b><i class="g"></i></div><div class="tile"><b>piston-bot@pistonquarks.com</b><i class="g"></i></div><div class="tile"><b>pistonquarks.store/piston-bot</b><i class="g"></i></div></div></div></div><img class="robot" src="{ROBOT}"><div class="cards"><div class="card"><b>1. Prueba</b><p>Simulador gratis.</p></div><div class="card"><b>2. Elige</b><p>Plan o PC propia.</p></div><div class="card"><b>3. Activa</b><p>Sin instalaciones.</p></div></div>'''
    return f'<div class="monitor"><div class="mtop"><div class="dot"></div><span>Piston Bot · panel</span></div><div class="mbody"><div class="side"><div class="on">Resumen</div><div>Árboles</div><div>Directivas</div><div>Instalación</div></div><div class="panel"><div class="tile"><b>Visita agendada</b><i class="g"></i><i></i></div><div class="tile"><b>Pedido confirmado</b><i class="g"></i><i></i></div><div class="tile"><b>Reserva lista</b><i class="g"></i></div><div class="tile"><b>Bot activo 24/7</b><i class="g"></i></div></div></div></div><img class="robot" src="{ROBOT}"><div class="phones">{phones_html()}</div>'


for f in FLYERS:
    html = f'''<!DOCTYPE html><html><head><meta charset="utf-8"><style>{CSS}</style></head>
    <body><div class="wrap"><div class="glow"></div>
    <div class="brand"><img src="{LOGO}"><span>PISTON <b>QUARKS</b></span></div>
    <h1>{f['title']}</h1><div class="sub">{f['sub']}</div>
    <div class="scene">{scene_html(f)}</div>
    <div class="bottom"><div class="cta">{f['cta']}</div><div class="data">{DATA}</div></div>
    </div></body></html>'''
    hp = HTML_DIR / ('flyer-' + f['id'] + '.html')
    hp.write_text(html, encoding='utf-8')
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        pg = b.new_page(viewport={'width':1080,'height':1920}, device_scale_factor=1)
        pg.goto(hp.as_uri(), wait_until='load')
        pg.wait_for_timeout(500)
        pg.screenshot(path=str(OUT / ('flyer-' + f['id'] + '.png')))
        b.close()
    print('FLYER', f['id'], (OUT / ('flyer-' + f['id'] + '.png')).stat().st_size)

# copiar a portable
pd = BASE / 'dist' / 'PistonBot-Portable-MVP' / 'mobile' / 'www' / 'assets' / 'flyers'
if pd.parent.exists():
    shutil.copytree(OUT, pd, dirs_exist_ok=True)
print('LISTO', len(FLYERS))
