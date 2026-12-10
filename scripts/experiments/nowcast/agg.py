import json, sys, collections
import numpy as np
def load(f): return json.load(open(f))
def table(rows, reg="karte", filt=None, leads=(15,30,45,60,90,120), vars_=("pers","adv","cur","ten","ten_half","ten_fix","blend","blend_soft","model")):
    acc=collections.defaultdict(lambda: collections.defaultdict(float))
    for r in rows:
        if r["reg"]!=reg or (filt and not filt(r)): continue
        a=acc[(r["var"],r["lead"])]
        for k in ("h0.1","m0.1","f0.1","h1.0","m1.0","f1.0","ae","n","ps","os"): a[k]+=r[k]
        a["cnt"]+=1
    out={}
    for v in vars_:
        for l in leads:
            a=acc.get((v,l))
            if not a: continue
            csi=lambda t: a[f"h{t}"]/max(1,a[f"h{t}"]+a[f"m{t}"]+a[f"f{t}"])
            out[(v,l)]=(csi("0.1"),csi("1.0"),a["ae"]/a["n"],a["ps"]/max(a["os"],1e-9),int(a["cnt"]))
    return out
def show(out, title, leads=(15,30,45,60,90,120)):
    print("\n##",title)
    for mi,mn in ((0,"CSI>=0.1"),(1,"CSI>=1"),(2,"MAE mm/h"),(3,"Menge Prognose/Radar")):
        print(" ",mn, "Leads", leads)
        for v in dict.fromkeys(k[0] for k in out):
            print("   %-10s"%v, " ".join(("%.3f"%out[(v,l)][mi]) if (v,l) in out else "  -  " for l in leads))
    print("  Fälle:", next(iter(out.values()))[4] if out else 0)
if __name__=="__main__":
    for f in sys.argv[1:]:
        rows=load(f)
        show(table(rows),f+" ganze Karte")
        show(table(rows,"ost"),f+" Ostschweiz-Fenster")
        show(table(rows,filt=lambda r:r["kmh"]<15),f+" Karte, Zug <15 km/h")
        show(table(rows,filt=lambda r:r["kmh"]>=15),f+" Karte, Zug >=15 km/h")
        show(table(rows,filt=lambda r:r["t"]<"2026-12-09T06"),f+" Karte, 8.12. Schauer/Front")
        show(table(rows,filt=lambda r:"2026-12-09T06"<=r["t"]<"2026-12-10T03"),f+" Karte, 9.12. Stau")
        show(table(rows,filt=lambda r:r["t"]>="2026-12-10T03"),f+" Karte, 10.12. Nordwestlage")
