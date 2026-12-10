import sys, os, json, re, subprocess, glob
from datetime import datetime, timedelta
from PIL import Image, ImageDraw, ImageFont
case, title, sub, lefthint, out = sys.argv[1:6]
B = ImageFont.truetype("DejaVuSans-Bold.ttf", 24); S = ImageFont.truetype("DejaVuSans.ttf", 18); BIG = ImageFont.truetype("DejaVuSans-Bold.ttf", 30)
sh = json.load(open(f"/tmp/d2/x/{case}_shift.json")); first = datetime.fromisoformat(sh["first"]) + timedelta(hours=1)   # MEZ
WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
def mins(l):
    m = re.search(r"([A-Z][a-z]), (\d\d):(\d\d)$", l); return ((WD.index(m.group(1)) - 3) % 7) * 1440 + int(m.group(2)) * 60 + int(m.group(3)) - 23 * 60
P = {k: (sorted(glob.glob(f"w_{case}-{k}/0*.png")), json.load(open(f"w_{case}-{k}/labels.json"))) for k in ("ch1", "d2", "radar")}
n = min(len(v[0]), len(v[1])) if False else len(P["ch1"][1])
G = {}
for k, (fs, ls) in P.items():
    g = {}
    for f, l in zip(fs, ls): g.setdefault(l, []).append(f)
    G[k] = g
assert all(set(G[k]) == set(G["ch1"]) for k in G), "Zustände fehlen"
occ = {}; IDX = []
for l in P["ch1"][1]:
    occ[l] = occ.get(l, -1) + 1; IDX.append((l, occ[l]))
def frame(k, i):
    l, j = IDX[i]; g = G[k][l]; return g[min(j, len(g) - 1)]
CAP = {"ch1": ("ICON-CH1 · Hybrid", lefthint), "d2": ("ICON-D2 · native 15 Minuten", "Originalfelder des DWD-Modells, nichts berechnet"), "radar": ("Radar (Messung)", "Mittel der letzten 15 Minuten, nur zum Vergleich")}
CROP = 948; HEAD = 150; FOOT = 58
for tag, keys, loops, fps in (("2", ("ch1", "d2"), 4, 30), ("3", ("ch1", "d2", "radar"), 3, 15)):
    d = f"o_{case}_{tag}"; os.makedirs(d, exist_ok=True); w = Image.open(P["ch1"][0][0]).size[0]
    for i in range(n):
        c = Image.new("RGB", (w * len(keys), HEAD + CROP + FOOT), (15, 35, 64)); dr = ImageDraw.Draw(c)
        dr.text((14, 10), title, fill="white", font=B); dr.text((14, 44), sub, fill=(246, 195, 67), font=S)
        for j, k in enumerate(keys):
            dr.text((j * w + 14, 82), CAP[k][0], fill="white", font=B); dr.text((j * w + 14, 116), CAP[k][1], fill=(190, 205, 225), font=S)
            c.paste(Image.open(frame(k, i)).convert("RGB").crop((0, 0, w, CROP)), (j * w, HEAD))
            if j: dr.line([(j * w, HEAD), (j * w, HEAD + CROP)], fill=(15, 35, 64), width=3)
        t = first + timedelta(minutes=mins(P["ch1"][1][i]))
        dr.text((14, HEAD + CROP + 12), f"{WD[t.weekday()]} {t:%d.%m.%Y  %H:%M} Uhr", fill="white", font=BIG)
        dr.text((w * len(keys) - 14, HEAD + CROP + 20), "Oberthurgauer Wetter · Vergleichstest, nicht live", fill=(190, 205, 225), font=S, anchor="ra")
        c.save(f"{d}/{i:05d}.png")
    name = f"{out}_{'CH1-Hybrid_vs_ICON-D2' if tag == '2' else 'mit_Radar_halbes_Tempo'}.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-stream_loop", str(loops - 1), "-framerate", str(fps), "-i", f"{d}/%05d.png", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "30",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", f"out/{name}"], check=True)
    Image.open(f"{d}/{n // 2:05d}.png").save(f"out/still_{case}_{tag}.png"); print(name, os.path.getsize(f"out/{name}"))
