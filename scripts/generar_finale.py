# -*- coding: utf-8 -*-
"""Final estilizado 2D: dueño alegre saliendo del local + pensamiento + Piston hablando."""
import os, sys, subprocess
from PIL import Image, ImageDraw, ImageFont
sys.stdout.reconfigure(encoding='utf-8')

BASE = r'C:\Users\USER\Desktop\HERRAMIENTAS DE IA\Proyectos\piston program'
WORK = os.path.join(BASE, 'work', 'finale')
os.makedirs(WORK, exist_ok=True)
W, H = 2560, 1440
F_BIG = r'C:\Windows\Fonts\arialbd.ttf'
F_TXT = r'C:\Windows\Fonts\arial.ttf'
F_SEMI = r'C:\Windows\Fonts\segoeui.ttf'


def fnt(path, size): return ImageFont.truetype(path, size)


def rounded(d, box, r, fill, outline=None, width=1):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def gradient_bg():
    img = Image.new('RGB', (W, H))
    px = img.load()
    top = (8, 28, 26); mid = (16, 58, 48); bot = (120, 74, 42)
    for y in range(H):
        t = y / (H - 1)
        if t < 0.65:
            u = t / 0.65
            c = tuple(int(top[i] + (mid[i] - top[i]) * u) for i in range(3))
        else:
            u = (t - 0.65) / 0.35
            c = tuple(int(mid[i] + (bot[i] - mid[i]) * u) for i in range(3))
        for x in range(W): px[x, y] = c
    return img


def draw_shop(d):
    # fachada y suelo
    d.rectangle([1560, 300, 2440, 1140], fill=(26, 46, 44), outline=(52, 211, 153), width=5)
    d.rectangle([1560, 300, 2440, 430], fill=(15, 30, 28))
    for i in range(11):
        x = 1560 + i * 80
        d.rectangle([x, 300, x + 40, 420], fill=(209, 68, 60) if i % 2 == 0 else (244, 244, 238))
    d.rectangle([1620, 500, 1880, 1130], fill=(12, 24, 23), outline=(52, 211, 153), width=4)
    d.rectangle([1960, 500, 2380, 1130], fill=(10, 20, 19), outline=(52, 211, 153), width=4)
    d.rectangle([2000, 560, 2340, 900], fill=(30, 66, 58))
    d.text((2050, 640), 'ABIERTO', font=fnt(F_BIG, 78), fill=(167, 243, 208))
    d.line([0, 1140, W, 1140], fill=(52, 211, 153), width=5)
    d.text((2140, 1040), 'Piston Bot', font=fnt(F_BIG, 26), fill=(147, 181, 171))


def draw_owner(d):
    # dueño alegre saliendo del local, estilo 2D plano
    cx, cy = 1780, 660
    d.ellipse([cx - 95, cy - 190, cx + 95, cy], fill=(226, 168, 126))
    d.ellipse([cx - 105, cy - 210, cx + 105, cy - 90], fill=(48, 34, 28))
    d.arc([cx - 60, cy - 150, cx + 60, cy - 70], 15, 165, fill=(20, 20, 20), width=9)
    d.ellipse([cx - 55, cy - 135, cx - 30, cy - 115], fill=(16, 16, 16))
    d.ellipse([cx + 30, cy - 135, cx + 55, cy - 115], fill=(16, 16, 16))
    d.rectangle([cx - 110, cy, cx + 110, cy + 310], fill=(241, 245, 240))
    d.rectangle([cx - 120, cy + 300, cx - 20, cy + 560], fill=(38, 52, 62))
    d.rectangle([cx + 20, cy + 300, cx + 120, cy + 560], fill=(38, 52, 62))
    d.line([cx + 100, cy + 60, cx + 210, cy + 190], fill=(226, 168, 126), width=34)
    d.line([cx - 100, cy + 60, cx - 180, cy + 200], fill=(226, 168, 126), width=34)
    d.polygon([(cx - 110, cy + 20), (cx + 110, cy + 20), (cx + 70, cy + 150), (cx - 70, cy + 150)], fill=(13, 116, 92))


def draw_robot_base():
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x, y = 470, 780
    d.rounded_rectangle([x - 210, y - 300, x + 210, y + 90], radius=90, fill=(17, 40, 35, 255), outline=(52, 211, 153, 255), width=8)
    d.rounded_rectangle([x - 150, y - 230, x + 150, y - 60], radius=60, fill=(6, 18, 15, 255))
    for ex in (x - 75, x + 75):
        d.ellipse([ex - 26, y - 175, ex + 26, y - 123], fill=(52, 211, 153, 255))
    d.rounded_rectangle([x - 190, y + 90, x + 190, y + 460], radius=60, fill=(11, 32, 28, 255), outline=(52, 211, 153, 255), width=7)
    d.ellipse([x - 60, y + 190, x + 60, y + 310], outline=(52, 211, 153, 255), width=10)
    d.ellipse([x - 22, y + 228, x + 22, y + 272], fill=(52, 211, 153, 255))
    d.line([x - 190, y + 150, x - 300, y + 330], fill=(52, 211, 153, 255), width=30)
    d.line([x + 190, y + 150, x + 300, y + 330], fill=(52, 211, 153, 255), width=30)
    return img, (x, y)


def mouth_layer(center, open_):
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    x, y = center
    if open_:
        d.ellipse([x - 56, y - 110, x + 56, y - 26], fill=(6, 18, 15, 255), outline=(52, 211, 153, 255), width=8)
        d.rectangle([x - 40, y - 102, x + 40, y - 84], fill=(236, 253, 245, 255))
    else:
        d.line([x - 48, y - 70, x + 48, y - 70], fill=(52, 211, 153, 255), width=12)
    return img


def bubble(d, text):
    rounded(d, [1300, 50, 2470, 470], 46, (6, 20, 17, 240), (52, 211, 153, 255), 6)
    d.ellipse([1360, 455, 1440, 535], fill=(6, 20, 17, 240), outline=(52, 211, 153, 255), width=5)
    d.ellipse([1410, 515, 1460, 565], fill=(6, 20, 17, 240), outline=(52, 211, 153, 255), width=5)
    d.text((1380, 105), 'LO QUE DICE EL DUEÑO', font=fnt(F_BIG, 34), fill=(52, 211, 153))
    words = text.split()
    lines, cur = [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if len(t) > 30: lines.append(cur); cur = w
        else: cur = t
    if cur: lines.append(cur)
    yy = 180
    for ln in lines[:3]:
        d.text((1380, yy), ln, font=fnt(F_SEMI, 42), fill=(236, 253, 245))
        yy += 62


PROFILES = {
 'inmobiliarias': 'Ahora el bot responde y agenda visitas mientras estoy en la calle. Ya no pierdo clientes.',
 'restaurantes': 'El bot toma pedidos y responde el menú mientras cocino. Cierro el local tranquilo.',
}

for slug, quote in PROFILES.items():
    bg = gradient_bg()
    d = ImageDraw.Draw(bg, 'RGBA')
    draw_shop(d)
    d.ellipse([140, 430, 860, 1260], fill=(52, 211, 153, 22))
    draw_owner(d)
    bubble(d, quote)
    d.text((760, 1150), 'TU BOT YA ESTÁ LISTO', font=fnt(F_BIG, 62), fill=(52, 211, 153))
    d.text((760, 1250), 'Entrenado, conectado y respondiendo solo', font=fnt(F_TXT, 40), fill=(236, 253, 245))
    bg.convert('RGB').resize((1280, 720), Image.LANCZOS).save(os.path.join(WORK, slug + '-bg.png'))

    robot, center = draw_robot_base()
    robot.resize((1280, 720), Image.LANCZOS).save(os.path.join(WORK, slug + '-robot.png'))
    cx, cy = center
    mouth_layer((cx, cy), True).resize((1280, 720), Image.LANCZOS).save(os.path.join(WORK, slug + '-boca-abierta.png'))
    mouth_layer((cx, cy), False).resize((1280, 720), Image.LANCZOS).save(os.path.join(WORK, slug + '-boca-cerrada.png'))
    print('FINAL', slug)

# crear segmentos con movimiento suave de cámara y boca animada
for slug in PROFILES:
    bg = os.path.join(WORK, slug + '-bg.png')
    robot = os.path.join(WORK, slug + '-robot.png')
    mo = os.path.join(WORK, slug + '-boca-abierta.png')
    mc = os.path.join(WORK, slug + '-boca-cerrada.png')
    f = os.path.join(WORK, 'f-' + slug + '.txt')
    open(f, 'w', encoding='utf-8').write(
      "[0:v]zoompan=z='min(zoom+0.0007,1.06)':d=180:s=1280x720:fps=30,setsar=1[bg];"
      "[bg][1:v]overlay=0:0[con];"
      "[con][2:v]overlay=0:0:enable='lt(mod(t,0.5),0.25)'[a];"
      "[a][3:v]overlay=0:0:enable='gte(mod(t,0.5),0.25)'[vo]")
    out = os.path.join(WORK, slug + '-finale.mp4')
    r = subprocess.run(['ffmpeg','-y','-loop','1','-i',bg,'-loop','1','-i',robot,'-loop','1','-i',mo,
                        '-loop','1','-i',mc,'-filter_complex_script',f,'-map','[vo]',
                        '-c:v','libx264','-preset','slow','-crf','17','-pix_fmt','yuv420p','-t','6',out],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if r.returncode != 0: print('FFMPEG FAIL', slug, r.stderr.decode('utf-8', errors='ignore')[-400:])
    else: print('VIDEO FINAL', slug, os.path.getsize(out))
