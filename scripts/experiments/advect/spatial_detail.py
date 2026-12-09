import sys,glob; sys.path.insert(0,'/dev-server/scripts')
import numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import uniform_filter
import ingest_openmeteo as om, _advect_interp as ai
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
g=np.load("grid_icon-ch1.npz"); c=np.cos(np.radians(47.6)); tree=cKDTree(np.c_[g["lat"],g["lon"]*c])
def idx(nlat,nlon):
    lats=np.linspace(BBOX["max_lat"],BBOX["min_lat"],nlat); lons=np.linspace(BBOX["min_lon"],BBOX["max_lon"],nlon)
    LA,LO=np.meshgrid(lats,lons,indexing="ij"); d,i=tree.query(np.c_[LA.ravel(),LO.ravel()*c]); return i
H,W=om.FORECAST_OUT_H,om.FORECAST_OUT_W
I_pix=idx(H,W); I_prod=idx(140,180); I_nat=idx(200,290)
# mittlerer Zellabstand
d,_=tree.query(np.c_[g["lat"],g["lon"]*c],k=2); print("Zellabstand ICON-CH1 Ø %.2f km; produktive Abtastung %.2f × %.2f km; Bildpunkt %.2f × %.2f km"%(d[:,1].mean()*111.2, 222/139, 318/179, 222/H, 318/W))
print("genutzte Modellzellen im Ausschnitt: produktiv %d von %d (%.0f %%), bei 200×290 %d (%.0f %%)"%(len(set(I_prod)),len(set(I_pix)),100*len(set(I_prod))/len(set(I_pix)),len(set(I_nat)),100*len(set(I_nat))/len(set(I_pix))))
rows=[]
for run in ("2026-12-09T06","2026-12-09T18"):
    fs=sorted(glob.glob(f"p/icon-ch1_{run}_*.npy"))
    for k in range(1,len(fs)):
        tot1,tot0=np.load(fs[k]),np.load(fs[k-1]); p=np.clip(tot1-tot0,0,None)
        truth=p[I_pix].reshape(H,W)
        if (truth>=0.1).mean()<0.05: continue
        prod=om._upsample_smooth(p[I_prod].reshape(140,180),H,W); fine=om._upsample_smooth(p[I_nat].reshape(200,290),H,W)
        def hp(a): return a-uniform_filter(a,size=(int(6/(222/H)),int(6/(318/W))))  # Strukturen < ~6 km
        def stats(a):
            return [np.corrcoef(a.ravel(),truth.ravel())[0,1], np.abs(a-truth).mean()/truth.mean(), hp(a).std()/hp(truth).std(),
                    (a>=0.1).mean()/(truth>=0.1).mean(), np.percentile(a,99.9)/np.percentile(truth,99.9)]
        # Wirkung 3×3-Glättung der Farbstufen (bisheriger Hybrid) und der Verlagerungs-Abtastung
        sm=uniform_filter(prod,size=3)
        rows.append(stats(prod)+stats(fine)+[hp(sm).std()/hp(prod).std()])
r=np.mean(rows,axis=0); print(len(rows),"nasse Stunden")
print("                              Korrelation  rel. Fehler  Feinstruktur<6km  Nassfläche  Spitzen(99.9%)")
print("produktiv 140×180 → Bild        %.3f       %.2f         %.2f              %.2f        %.2f"%tuple(r[:5]))
print("nativ    200×290 → Bild        %.3f       %.2f         %.2f              %.2f        %.2f"%tuple(r[5:10]))
print("3×3-Glättung (Hybrid bisher): Feinstruktur bleibt zu %.2f"%r[10])
# Glättung durch die Zwischenbilder: Feinstruktur der berechneten Bilder relativ zu den Originalstunden
import json
