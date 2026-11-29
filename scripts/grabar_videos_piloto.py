# -*- coding: utf-8 -*-
"""Dos vídeos piloto con contenido propio por rubro: entrenamiento y panel."""
import os, shutil, json, sys
from playwright.sync_api import sync_playwright
sys.stdout.reconfigure(encoding='utf-8')

BASE = r'C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston program'
TMP = os.path.join(BASE, 'work', 'grabaciones')
os.makedirs(TMP, exist_ok=True)
DOMAIN = 'https://pistonquarks.store'

CURSOR = """
document.addEventListener('DOMContentLoaded',function(){
  var d=document.createElement('div');
  d.style.cssText='position:fixed;width:14px;height:14px;border-radius:50%;background:#34d399;box-shadow:0 0 16px #34d399;pointer-events:none;z-index:99999;transform:translate(-50%,-50%);transition:left .08s linear,top .08s linear';
  document.body.appendChild(d);
  document.addEventListener('mousemove',function(e){d.style.left=e.clientX+'px';d.style.top=e.clientY+'px';});
});
"""

PROFILES = {
 'inmobiliarias': {
  'plan': 2, 'label': 'Plan 2 · Cerebro IA', 'session': 'Inmobiliaria Horizonte', 'port': '2021', 'slug': 'piston-bot-02',
  'business': 'Inmobiliaria Horizonte', 'rubro': 'Inmobiliarias',
  'description': 'Alquiler de departamentos en Arequipa. 2 y 3 dormitorios desde S/ 1,200. Aceptamos Yape y Plin. Visitas de lunes a sábado.',
  'qa': [
   ('¿Tienen departamentos cerca de la Unsa?', 'Sí, tenemos unidades de 2 dormitorios a tres cuadras de la Unsa, desde S/ 1,200.'),
   ('¿Cuánto cuesta el de 2 dormitorios?', 'El de 2 dormitorios está en S/ 1,200 mensuales y aceptamos Yape o Plin.'),
   ('Quiero agendar una visita', 'Listo, agendamos mañana a las 11:00. Te esperamos en Av. Ejército.'),
  ],
  'trees': [{'productLabel':'Departamento 2 dorm.','trigger':'disponible','stages':[{'name':'Atención','say':'Sí, sigue disponible'},{'name':'Interés','say':'¿Qué zona te interesa?'},{'name':'Acción','say':'Agendemos la visita'}]},
            {'productLabel':'Departamento 3 dorm.','trigger':'precio','stages':[{'name':'Atención','say':'Desde S/ 1,800'},{'name':'Acción','say':'¿Coordinamos?'}]}],
  'chats': [{'jid':'1','title':'Rosa M.','number':'51950111222','lastText':'¿El departamento sigue disponible?'},
            {'jid':'2','title':'Carlos P.','number':'51960111222','lastText':'Quiero agendar visita'}],
  'sales': [{'orderId':'V-21','status':'Visita agendada','planId':'inmobiliarias','totalLabel':'S/ 1,200','createdAt':'Hoy 10:24'}],
  'tabs': ['ventas','pagos','analisis'],
 },
 'restaurantes': {
  'plan': 1, 'label': 'Plan 1 · Respuestas automáticas', 'session': 'Picantería La Flor', 'port': '2020', 'slug': 'piston-bot-01',
  'business': 'Picantería La Flor', 'rubro': 'Restaurantes',
  'description': 'Picantería en Arequipa. Menú del día S/ 25, platos típicos y delivery en el centro. Atendemos de 11am a 9pm. Aceptamos Yape y Plin.',
  'qa': [
   ('¿Qué hay en el menú hoy?', 'Hoy hay adobo, chicharrón y sopita, con pan y chicha. El menú del día cuesta S/ 25.'),
   ('¿Hacen delivery?', 'Sí, hacemos delivery en el centro de Arequipa con un recargo de S/ 5.'),
   ('¿A qué hora cierran?', 'Cerramos a las 9 de la noche. ¿Quieres que te separe tu pedido?'),
  ],
  'trees': [{'productLabel':'Menú del día','trigger':'menu','stages':[{'name':'Atención','say':'Hoy hay adobo y sopita'},{'name':'Acción','say':'Cuesta S/ 25'}]},
            {'productLabel':'Delivery','trigger':'delivery','stages':[{'name':'Atención','say':'Sí, entregamos en el centro'},{'name':'Acción','say':'Recargo de S/ 5'}]}],
  'chats': [{'jid':'1','title':'Cliente del centro','number':'51950111222','lastText':'¿Hacen delivery?'},
            {'jid':'2','title':'María L.','number':'51970111222','lastText':'¿Qué hay en el menú?'}],
  'sales': [],
  'tabs': ['resumen','arboles','conversaciones'],
 },
}


def mock(route, prof):
    path = route.request.url
    def done(obj):
        return route.fulfill(status=200, content_type='application/json', body=json.dumps(obj, ensure_ascii=False))
    if '/api/simulator/chat' in path:
        try: body = route.request.post_data_json or {}
        except Exception: body = {}
        n = len([m for m in body.get('messages', []) if m.get('role') == 'user'])
        qa = prof['qa']
        reply = qa[min(n - 1, len(qa) - 1)][1] if n else '¿En qué te ayudo?'
        return done({'ok': True, 'reply': reply})
    if '/public/plan/bootstrap' in path:
        return done({'ok': True, 'plan': {'label': prof['label']},
          'session': {'name': prof['session'], 'port': prof['port'], 'slug': prof['slug']},
          'links': {'activateWa':'https://wa.me/51930640071?text=ACTIVAR%20MI%20BOT',
                    'qrData':'/public/qr-data/demo','setup':'/public/setup/demo'},
          'downloads':[{'label':'Descargar APK (Android)','url':'/public/download/apk'},
                       {'label':'Descargar EXE (Windows)','url':'/public/download/exe'},
                       {'label':'Descargar ZIP (portable)','url':'/public/download/zip'}],
          'usage': {'messages': 128}})
    if '/qr-data/' in path:
        return done({'dataUrl': DOMAIN + '/assets/logo-neon.png'})
    if '/public/client/trees' in path:
        return done({'ok': True, 'total': 50, 'trees': prof['trees']})
    if '/public/plan/directives' in path:
        return done({'ok': True, 'directives': [{'text':'Responde siempre en español y con tono cercano.'},
                                                {'text':'Usa solo los precios y horarios del negocio.'}]})
    if '/public/plan/chats' in path:
        return done({'ok': True, 'chats': prof['chats']})
    if '/public/plan/chat' in path:
        return done({'ok': True, 'meta': {'title': prof['chats'][0]['title']},
                     'events': [{'from':'user','text':prof['chats'][0]['lastText']},
                                {'from':'bot','text':prof['qa'][0][1]}]})
    if '/public/plan/sales' in path:
        return done({'ok': True, 'orders': prof['sales'] or [
            {'orderId':'P-1042','status':'Confirmado','planId':'restaurantes','totalLabel':'S/ 25','createdAt':'Hoy 13:10'}]})
    if '/public/client/payments' in path:
        return done({'ok': True, 'payments': [{'ts':'Hoy 10:20','status':'Aprobado','planId':prof['label'][:6],'amount':'S/ 50','app':'Yape','reference':'930640071'}]})
    if '/public/plan/analytics' in path:
        return done({'ok': True, 'approved':12,'total':1180,'egresos':210,
                     'byDay':{'Lun':120,'Mar':180,'Mié':240,'Jue':160,'Vie':300},'note':'Ejemplo ilustrativo del panel.'})
    if '/public/plan/integrations' in path:
        return done({'ok': True,'integrations':[{'label':'Excel / CSV','status':'Listo','url':'/public/export/csv'},
                                                 {'label':'Google Sheets','status':'Conectado','wa':'https://wa.me/51930640071'}]})
    if '/public/pairing-code/' in path:
        return done({'ok': True, 'code':'ABCD1234'})
    return done({'ok': True})


def new_page(browser, prof):
    ctx = browser.new_context(viewport={'width':1280,'height':720},
                              record_video_dir=TMP, record_video_size={'width':1280,'height':720})
    ctx.add_init_script(CURSOR)
    page = ctx.new_page()
    page.route('**/public/**', lambda r: mock(r, prof))
    page.route('**/api/simulator/**', lambda r: mock(r, prof))
    return ctx, page


def save(page, ctx, name):
    page.wait_for_timeout(700)
    v = page.video; page.close(); ctx.close()
    dst = os.path.join(TMP, name + '.webm')
    shutil.move(v.path(), dst)
    print('CLIP', name)


def move_click(page, selector):
    el = page.locator(selector).first
    el.scroll_into_view_if_needed()
    b = el.bounding_box()
    if b: page.mouse.move(b['x']+b['width']/2, b['y']+b['height']/2, steps=8)
    page.wait_for_timeout(220)
    el.click()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    for key, prof in PROFILES.items():
        ctx, page = new_page(browser, prof)
        page.goto(DOMAIN + '/piston-bot-simulator', wait_until='domcontentloaded', timeout=60000)
        page.wait_for_timeout(800)
        page.fill('#business', prof['business'])
        page.select_option('#rubro', label=prof['rubro'])
        page.fill('#description', prof['description'])
        move_click(page, 'button:has-text("Ver mi bot en acción")')
        page.wait_for_timeout(850)
        for q, _ in prof['qa']:
            page.fill('#input', q)
            move_click(page, 'button:has-text("Enviar")')
            page.wait_for_timeout(1050)
        move_click(page, 'button:has-text("Ya probé, continuar")')
        page.wait_for_timeout(800)
        save(page, ctx, 'seg-sim-' + key)

        ctx, page = new_page(browser, prof)
        page.goto(DOMAIN + '/panel-plan%d?email=demo@piston.local&code=DEMO123' % prof['plan'],
                  wait_until='domcontentloaded', timeout=60000)
        page.wait_for_timeout(1100)
        for tab in prof['tabs']:
            move_click(page, '.tabs button[data-k="%s"]' % tab)
            page.wait_for_timeout(900)
        save(page, ctx, 'seg-panel-' + key)
    browser.close()
print('PILOTOS GRABADOS')
