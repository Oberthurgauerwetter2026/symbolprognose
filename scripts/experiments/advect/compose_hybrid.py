import sys, os, json, subprocess, glob, re, datetime, bisect
from PIL import Image, ImageDraw, ImageFont
case, title, outname = sys.argv[1:4]
T = ["1  Bisher: «Fliessend»", "2  Advektion ohne Randrauschen", "3  Neu: «Natürlich – Hybrid»"]
F = ImageFont.truetype("DejaVuSans-Bold.ttf", 22); FS = ImageFont.truetype("DejaVuSans.ttf", 18)
WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]; TODAY = int(os.environ.get("TODAY_WD", "2"))
def ltime(l):
    m = re.search(r"([A-Z][a-z]), (\d\d):(\d\d)$", l)
    return (((WD.index(m.group(1)) - TODAY) + 3) % 7 - 3) * 1440 + int(m.group(2)) * 60 + int(m.group(3))
def est(labels):
    """Datenzeit je Bild: innerhalb gleicher Uhrzeit linear bis zur nächsten Uhrzeit."""
    t = [ltime(l) for l in labels]; out = []; i = 0
    while i < len(t):
        j = i
        while j < len(t) and t[j] == t[i]: j += 1
        nxt = t[j] if j < len(t) else t[i]
        out += [t[i] + (nxt - t[i]) * (k - i) / (j - i) for k in range(i, j)]; i = j
    return out
sets = [sorted(glob.glob(f"cap3/{case}-{v}/0*.png")) for v in "123"]
labels = [json.load(open(f"cap3/{case}-{v}/labels.json")) for v in "123"]
times = [est(l) for l in labels]
print("Bilder je Variante", [len(s) for s in sets])
master = times[2]; n = len(master)
pick = [[max(0, min(len(times[v]) - 1, bisect.bisect_right(times[v], master[k] + 1e-6) - 1)) for k in range(n)] for v in range(3)]
dev = [max(abs(times[v][pick[v][k]] - master[k]) for k in range(n)) for v in range(3)]
print("grösste Zeitabweichung zur Hybrid-Uhr (min):", [round(d, 1) for d in dev])
w, h = Image.open(sets[0][0]).size
BAR, HEAD = 40, 64
d0 = f"vid2/{case}"; os.makedirs(d0, exist_ok=True)
for f in glob.glob(d0 + "/*.png"): os.remove(f)
for k in range(n):
    canvas = Image.new("RGB", (3 * w, HEAD + h + BAR), (15, 35, 64)); d = ImageDraw.Draw(canvas)
    d.text((14, 8), title, fill="white", font=F)
    d.text((14, 36), "Echte App-Ansicht · gleiche Daten, gleicher Ausschnitt, gleiche Farben · auf gleiche Datenzeit synchronisiert · Uhrzeit MEZ", fill=(246, 195, 67), font=FS)
    for i in range(3):
        d.text((i * w + 12, HEAD + 8), T[i], fill="white", font=F)
        canvas.paste(Image.open(sets[i][pick[i][k]]).convert("RGB"), (i * w, HEAD + BAR))
    canvas.save(f"{d0}/{k:05d}.png")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-stream_loop", "2", "-framerate", "30", "-i", f"{d0}/%05d.png",
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", outname], check=True)
print("fertig", outname, canvas.size, n, "Bilder")
