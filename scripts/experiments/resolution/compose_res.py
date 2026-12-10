"""compose_res.py case suffix title sub out — setzt die drei Aufnahmen (3,4 / 2,1 / 1,1 km) nebeneinander; gepaart wird über die Zeitanzeige der Karte, nicht über die Bildnummer."""
import sys, os, json, re, subprocess, glob
from datetime import datetime, timedelta
from PIL import Image, ImageDraw, ImageFont
case, suf, title, sub, out = sys.argv[1:6]; suf = "" if suf == "-" else suf
B = ImageFont.truetype("DejaVuSans-Bold.ttf", 24); S = ImageFont.truetype("DejaVuSans.ttf", 18); BIG = ImageFont.truetype("DejaVuSans-Bold.ttf", 30)
sh = json.load(open(f"{case}_rshift.json")); first = datetime.fromisoformat(sh["first"]) + timedelta(hours=1)   # MEZ
WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
def mins(l):
    m = re.search(r"([A-Z][a-z]), (\d\d):(\d\d)$", l); return ((WD.index(m.group(1)) - 3) % 7) * 1440 + int(m.group(2)) * 60 + int(m.group(3)) - 22 * 60
KEYS = ("66x96", "107x152", "202x287")
CAP = {"66x96": ("3,4 km · heute live", "6 336 Abfragepunkte"), "107x152": ("2,1 km", "16 264 Abfragepunkte"), "202x287": ("1,1 km · Modellauflösung", "57 974 Abfragepunkte")}
P = {k: (sorted(glob.glob(f"cap/{case}{suf}-{k}/0*.png")), json.load(open(f"cap/{case}{suf}-{k}/labels.json"))) for k in KEYS}
G = {}
for k, (fs, ls) in P.items():
    g = {}
    for f, l in zip(fs, ls): g.setdefault(l, []).append(f)
    G[k] = g
ref = "66x96"; assert all(set(G[k]) == set(G[ref]) for k in G), {k: len(G[k]) for k in G}
occ = {}; IDX = []
for l in P[ref][1]:
    occ[l] = occ.get(l, -1) + 1; IDX.append((l, occ[l]))
def frame(k, i):
    l, j = IDX[i]; g = G[k][l]; return g[min(j, len(g) - 1)]
n = len(IDX); w, hgt = Image.open(P[ref][0][0]).size; CROP = min(948, hgt); HEAD = 150; FOOT = 58
d = f"o_{case}{suf}"; os.makedirs(d, exist_ok=True); os.makedirs("out", exist_ok=True)
for i in range(n):
    c = Image.new("RGB", (w * 3, HEAD + CROP + FOOT), (15, 35, 64)); dr = ImageDraw.Draw(c)
    dr.text((14, 10), title, fill="white", font=B); dr.text((14, 44), sub, fill=(246, 195, 67), font=S)
    for j, k in enumerate(KEYS):
        dr.text((j * w + 14, 82), CAP[k][0], fill="white", font=B); dr.text((j * w + 14, 116), CAP[k][1], fill=(190, 205, 225), font=S)
        c.paste(Image.open(frame(k, i)).convert("RGB").crop((0, 0, w, CROP)), (j * w, HEAD))
        if j: dr.line([(j * w, HEAD), (j * w, HEAD + CROP)], fill=(15, 35, 64), width=3)
    t = first + timedelta(minutes=mins(IDX[i][0]))
    dr.text((14, HEAD + CROP + 12), f"{WD[t.weekday()]} {t:%d.%m.%Y  %H:%M} Uhr", fill="white", font=BIG)
    dr.text((w * 3 - 14, HEAD + CROP + 20), "Oberthurgauer Wetter · Vergleichstest, nicht live", fill=(190, 205, 225), font=S, anchor="ra")
    c.save(f"{d}/{i:05d}.png")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-stream_loop", "2", "-framerate", "30", "-i", f"{d}/%05d.png", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "30",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", f"out/{out}.mp4"], check=True)
hours = [i for i, (l, j) in enumerate(IDX) if l.endswith(":00") and j == 0]
Image.open(f"{d}/{hours[len(hours) // 2]:05d}.png").save(f"out/Standbild_{out}.png"); print(out, n, os.path.getsize(f"out/{out}.mp4"), IDX[hours[len(hours) // 2]])
