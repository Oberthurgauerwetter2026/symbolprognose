"""TOT_PREC eines ICON-CH1-Laufs im produktiven Raster 66x96 (Zeile 0 = Süden wie im Import)."""
import sys,os,time
sys.path.insert(0,'/dev-server/scripts')
import numpy as np, requests, eccodes
from datetime import datetime,timedelta
from concurrent.futures import ThreadPoolExecutor
from scipy.spatial import cKDTree
import _ch_winds as cw
run,l0,l1=sys.argv[1],int(sys.argv[2]),int(sys.argv[3])
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}; NLAT,NLON=66,96
if not os.path.exists("grid.npz"):
    S=requests.Session()
    r=S.get(f"{cw.API}/collections/ch.meteoschweiz.ogd-forecasting-icon-ch1/assets",headers=cw.HEADERS,timeout=60).json()
    href=next(a["href"] for a in r["assets"] if a["id"].startswith("horizontal"))
    raw=S.get(href,headers=cw.HEADERS,timeout=300).content; f={}
    for m in cw.split_messages(raw):
        d=cw.decode(m)
        if d["shortName"] in("tlat","tlon"): f[d["shortName"]]=np.asarray(d["values"],dtype=np.float64)
    lat,lon=f["tlat"],f["tlon"]
    if np.abs(lat).max()<3.2: lat,lon=np.degrees(lat),np.degrees(lon)
    np.savez("grid.npz",lat=lat,lon=lon)
g=np.load("grid.npz"); c=np.cos(np.radians(47.6)); tree=cKDTree(np.c_[g["lat"],g["lon"]*c])
lats=np.linspace(BBOX["min_lat"],BBOX["max_lat"],NLAT); lons=np.linspace(BBOX["min_lon"],BBOX["max_lon"],NLON)
LA,LO=np.meshgrid(lats,lons,indexing="ij"); _,cells=tree.query(np.c_[LA.ravel(),LO.ravel()*c])
def field(lead):
    p=f"c/{run[:13]}_TP_{lead:03d}.npy"
    if os.path.exists(p): return np.load(p)
    for k in range(4):
        try:
            S=requests.Session(); raw=S.get(cw.asset_href(S,"icon-ch1","TOT_PREC",run,lead),headers=cw.HEADERS,timeout=120).content
            h=eccodes.codes_new_from_message(next(cw.split_messages(raw))); v=np.asarray(eccodes.codes_get_values(h),dtype=np.float32)[cells]; eccodes.codes_release(h); np.save(p,v); return v
        except Exception as e: err=e; time.sleep(2)
    raise err
with ThreadPoolExecutor(6) as ex: list(ex.map(field,range(l0-1,l1+1)))
R=datetime.fromisoformat(run.replace("Z","+00:00")); times=[];P=[]
for l in range(l0,l1+1):
    times.append((R+timedelta(hours=l)).strftime("%Y-%m-%dT%H")); P.append(np.clip(field(l)-field(l-1),0,None).reshape(NLAT,NLON))
np.savez(f"p_{run[:13]}.npz",times=np.array(times),p=np.array(P))
P=np.array(P); print(run,times[0],times[-1],"max",P.max(),"nass%",[(round(float((x>0.1).mean()*100))) for x in P])
