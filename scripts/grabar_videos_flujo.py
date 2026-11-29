# -*- coding: utf-8 -*-
"""Graba segmentos reales: simulador (3 preguntas), instalación/QR y paneles por plan."""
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

BOOT_LABELS = {1: 'Plan 1 · Respuestas automáticas', 2: 'Plan 2 · Cerebro IA', 3: 'Plan 3 · Registros y gráficas'}


def mock_api(route, plan):
    path = route.request.url
    if '/api/simulator/chat' in path:
        try:
            body = route.request.post_data_json or {}
        except Exception:
            body = {}
        msgs = [m for m in body.get('messages', []) if m.get('role') == 'user']
        n = len(msgs)
        replies = [
            '¡Hola! Somos Inmobiliaria Horizonte en Arequipa. ¿Buscas departamento o casa?',
            'Tenemos unidades de 2 y 3 dormitorios desde S/ 1,200 mensuales en la zona de la Unsa.',
            'Listo, agendo tu visita mañana a las 11:00. Te esperamos en nuestra oficina de Av. Ejército.',
        ]
        reply = replies[min(n - 1, len(replies) - 1)] if n else '¿En qué te ayudo?'
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'reply': reply}))
    if '/public/plan/bootstrap' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({
            'ok': True,
            'plan': {'label': BOOT_LABELS[plan]},
            'session': {'name': 'Piston Bot ' + str(2020 + plan - 1), 'port': str(2020 + plan - 1), 'slug': 'piston-bot-0' + str(plan)},
            'links': {'activateWa': 'https://wa.me/51930640071?text=ACTIVAR%20MI%20BOT',
                      'qrData': '/public/qr-data/demo',
                      'setup': '/public/setup/demo'},
            'downloads': [{'label': 'Descargar APK (Android)', 'url': '/public/download/apk'},
                          {'label': 'Descargar EXE (Windows)', 'url': '/public/download/exe'},
                          {'label': 'Descargar ZIP (portable)', 'url': '/public/download/zip'}],
            'usage': {'messages': 128},
        }))
    if '/qr-data/' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'dataUrl': DOMAIN + '/assets/logo-neon.png'}))
    if '/public/client/trees' in path:
        trees = [{'productLabel': 'Departamento 2 dorm.', 'trigger': 'disponible',
                  'stages': [{'name': 'Atención', 'say': 'Sí, sigue disponible'}, {'name': 'Interés', 'say': '¿Qué zona te interesa?'},
                             {'name': 'Deseo', 'say': 'Te puedo enviar fotos'}, {'name': 'Acción', 'say': 'Agendemos una visita'}]},
                 {'productLabel': 'Casa 3 dorm.', 'trigger': 'precio',
                  'stages': [{'name': 'Atención', 'say': 'El precio es S/ 1,800'}, {'name': 'Acción', 'say': '¿Coordinamos?'}]}]
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'total': 50, 'trees': trees}))
    if '/public/plan/directives' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'directives': [
            {'text': 'Responde siempre en español y con tono cercano.'},
            {'text': 'Si preguntan por disponibilidad, confirma con el inmueble.'},
            {'text': 'Nunca inventes precios fuera de la lista.'}]}))
    if '/public/plan/chats' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'chats': [
            {'jid': '51950111222', 'title': 'Rosa M.', 'number': '51950111222', 'lastText': '¿El departamento sigue disponible?'},
            {'jid': '51960111222', 'title': 'Carlos P.', 'number': '51960111222', 'lastText': 'Quiero agendar visita'},
            {'jid': '51970111222', 'title': 'María L.', 'number': '51970111222', 'lastText': '¿Aceptan Yape?'}]}))
    if '/public/plan/chat' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'meta': {'title': 'Rosa M.'}, 'events': [
            {'from': 'user', 'text': '¿El departamento sigue disponible?'},
            {'from': 'bot', 'text': 'Sí, sigue disponible. ¿Qué zona te interesa?'},
            {'from': 'user', 'text': 'Cerca de la Unsa'},
            {'from': 'bot', 'text': 'Tenemos uno a 3 cuadras. ¿Agendamos visita mañana?'}]}))
    if '/public/plan/sales' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'orders': [
            {'orderId': 'P-1042', 'status': 'Confirmado', 'planId': 'cerebro_ocr', 'totalLabel': 'S/ 120', 'createdAt': 'Hoy 10:24'},
            {'orderId': 'P-1041', 'status': 'Pendiente', 'planId': 'cerebro_sin_ocr', 'totalLabel': 'S/ 50', 'createdAt': 'Ayer 17:03'}]}))
    if '/public/client/payments' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payments': [
            {'ts': 'Hoy 10:20', 'status': 'Aprobado', 'planId': 'cerebro_ocr', 'amount': 'S/ 120', 'app': 'Yape', 'reference': '930640071'},
            {'ts': 'Ayer 16:58', 'status': 'Aprobado', 'planId': 'cerebro_sin_ocr', 'amount': 'S/ 50', 'app': 'Plin', 'reference': '930640071'}]}))
    if '/public/plan/analytics' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'approved': 12, 'total': 1180, 'egresos': 210,
            'byDay': {'Lun': 120, 'Mar': 180, 'Mié': 240, 'Jue': 160, 'Vie': 300, 'Sáb': 180},
            'note': 'Ejemplo ilustrativo del panel.'}))
    if '/public/plan/integrations' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'integrations': [
            {'label': 'Excel / CSV', 'status': 'Listo', 'url': '/public/export/csv'},
            {'label': 'Google Sheets', 'status': 'Conectado', 'wa': 'https://wa.me/51930640071'}]}))
    if '/public/pairing-code/' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'code': 'ABCD1234'}))
    if '/api/simulator/save' in path:
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
    return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))


def new_page(browser, plan):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720},
                              record_video_dir=TMP, record_video_size={'width': 1280, 'height': 720})
    ctx.add_init_script(CURSOR)
    page = ctx.new_page()
    page.route('**/public/**', lambda r: mock_api(r, plan))
    page.route('**/api/simulator/**', lambda r: mock_api(r, plan))
    return ctx, page


def save_clip(page, ctx, name):
    page.wait_for_timeout(700)
    video = page.video
    page.close()
    ctx.close()
    src = video.path()
    dst = os.path.join(TMP, name + '.webm')
    shutil.move(src, dst)
    print('CLIP', name, os.path.getsize(dst))


def move_click(page, selector):
    el = page.locator(selector).first
    el.scroll_into_view_if_needed()
    box = el.bounding_box()
    if box:
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, steps=8)
    page.wait_for_timeout(250)
    el.click()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)

    # 1) Simulador: entrenar con 3 preguntas
    ctx, page = new_page(browser, 1)
    page.goto(DOMAIN + '/piston-bot-simulator', wait_until='domcontentloaded', timeout=60000)
    page.wait_for_timeout(900)
    page.fill('#business', 'Inmobiliaria Horizonte')
    page.select_option('#rubro', label='Inmobiliarias')
    page.fill('#description', 'Alquiler de departamentos en Arequipa. 2 y 3 dormitorios desde S/ 1,200. Aceptamos Yape y Plin. Visitas de lunes a sábado.')
    move_click(page, 'button:has-text("Ver mi bot en acción")')
    page.wait_for_timeout(900)
    for q in ['¿Tienen departamentos cerca de la Unsa?', '¿Cuánto cuesta el de 2 dormitorios?', 'Quiero agendar una visita']:
        page.fill('#input', q)
        move_click(page, 'button:has-text("Enviar")')
        page.wait_for_timeout(1100)
    move_click(page, 'button:has-text("Ya probé, continuar")')
    page.wait_for_timeout(900)
    save_clip(page, ctx, 'seg-simulador')

    # 2) Instalación: descargas + código/QR
    ctx, page = new_page(browser, 1)
    page.goto(DOMAIN + '/panel-plan1?email=demo@piston.local&code=DEMO123', wait_until='domcontentloaded', timeout=60000)
    page.wait_for_timeout(1200)
    move_click(page, '.tabs button[data-k="instalacion"]')
    page.wait_for_timeout(900)
    page.fill('#pairPhone', '51950111222')
    move_click(page, 'button:has-text("Obtener código")')
    page.wait_for_timeout(1100)
    save_clip(page, ctx, 'seg-instalacion')

    # 3) Paneles por plan
    tabs = {
        1: ['resumen', 'arboles', 'directivas', 'conversaciones'],
        2: ['ventas', 'pagos', 'analisis'],
        3: ['ingresos', 'integraciones', 'crm'],
    }
    for plan in (1, 2, 3):
        ctx, page = new_page(browser, plan)
        page.goto(DOMAIN + '/panel-plan%d?email=demo@piston.local&code=DEMO123' % plan,
                  wait_until='domcontentloaded', timeout=60000)
        page.wait_for_timeout(1200)
        for tab in tabs[plan]:
            move_click(page, '.tabs button[data-k="%s"]' % tab)
            page.wait_for_timeout(950)
        save_clip(page, ctx, 'seg-panel%d' % plan)

    browser.close()
print('SEGMENTOS LISTOS')
