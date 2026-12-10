import sys, os, time
sys.path.insert(0, '/dev-server/scripts')
import numpy as np, requests, eccodes
from scipy.spatial import cKDTree
import _ch_winds as cw
S = requests.Session()
r = S.get(f"{cw.API}/collections/ch.meteoschweiz.ogd-forecasting-icon-ch1/assets", headers=cw.HEADERS, timeout=60).json()
href = next(a["href"] for a in r["assets"] if a["id"].startswith("horizontal"))
raw = S.get(href, headers=cw.HEADERS, timeout=300).content; print("Gitterdatei MB", round(len(raw) / 1e6, 1)); f = {}
for m in cw.split_messages(raw):
    d = cw.decode(m)
    if d["shortName"] in ("tlat", "tlon"): f[d["shortName"]] = np.asarray(d["values"], dtype=np.float64)
lat, lon = f["tlat"], f["tlon"]
if np.abs(lat).max() < 3.2: lat, lon = np.degrees(lat), np.degrees(lon)
print("Zellen gesamt", lat.size, "im Kartenausschnitt", int(((lat >= 46.6) & (lat <= 48.6) & (lon >= 7.4) & (lon <= 11.6)).sum()))
c = np.cos(np.radians(47.6)); tree = cKDTree(np.c_[lat, lon * c])
inb = np.where((lat >= 47.0) & (lat <= 48.2) & (lon >= 8.5) & (lon <= 10.5))[0][::50]
dd, _ = tree.query(np.c_[lat[inb], lon[inb] * c], k=2); print("mittlerer Zellabstand km", round(float(dd[:, 1].mean() * 111.2), 2))
LA, LO = np.meshgrid(np.linspace(46.6, 48.6, 202), np.linspace(7.4, 11.6, 287), indexing="ij"); _, cells = tree.query(np.c_[LA.ravel(), LO.ravel() * c])
run = sys.argv[1]; out = {}
for lead in (3, 4):
    t0 = time.time(); h = cw.asset_href(S, "icon-ch1", "TOT_PREC", run, lead); raw = S.get(h, headers=cw.HEADERS, timeout=120).content
    hh = eccodes.codes_new_from_message(next(cw.split_messages(raw))); v = np.asarray(eccodes.codes_get_values(hh), dtype=np.float32); eccodes.codes_release(hh)
    out[lead] = v; print("TOT_PREC lead", lead, "Datei MB", round(len(raw) / 1e6, 2), "Sek", round(time.time() - t0, 1))
p = np.clip(out[4] - out[3], 0, None)[cells].reshape(202, 287)
om = np.load("front_ch1_202x287.npz")["precipitation"][2]    # 10 UTC = Lauf 06 + 4 h
print("MeteoSchweiz direkt vs. Open-Meteo-Archiv (1,1 km): Korrelation %.4f, mittlere Abweichung %.3f mm/h, max direkt %.2f / Archiv %.2f, Anteil exakt gleicher Rundung %.2f" % (np.corrcoef(p.ravel(), om.ravel())[0, 1], np.abs(p - om).mean(), p.max(), om.max(), (np.abs(np.round(p, 1) - om) < 0.051).mean()))
np.save("mch_p.npy", p)
