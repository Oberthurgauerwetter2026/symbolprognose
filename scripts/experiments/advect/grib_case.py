"""Falldaten in produktiver Auflösung (140×180) direkt aus ICON-CH1 (MeteoSchweiz), ein Lauf."""
import sys,os,json,time
sys.path.insert(0,'/dev-server/scripts')
import numpy as np, requests, eccodes
from datetime import datetime,timedelta,timezone
from concurrent.futures import ThreadPoolExecutor
from scipy.spatial import cKDTree
import _ch_winds as cw
name, run, l0, l1 = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}; NLAT,NLON=140,180
g=np.load("grid_icon-ch1.npz"); c=np.cos(np.radians(47.6)); tree=cKDTree(np.c_[g["lat"],g["lon"]*c])
lats=np.linspace(BBOX["min_lat"],BBOX["max_lat"],NLAT); lons=np.linspace(BBOX["min_lon"],BBOX["max_lon"],NLON)
LA,LO=np.meshgrid(lats,lons,indexing="ij"); _,idx=tree.query(np.c_[LA.ravel(),LO.ravel()*c]); cells=g["sel"][idx]
def field(var,lead):
    p=f"c/{run[:13]}_{var}_{lead:03d}.npy"
    if os.path.exists(p): return np.load(p)
    for k in range(4):
        try:
            S=requests.Session(); raw=S.get(cw.asset_href(S,"icon-ch1",var,run,lead),headers=cw.HEADERS,timeout=120).content
            h=eccodes.codes_new_from_message(next(cw.split_messages(raw))); eccodes.codes_set(h,"missingValue",-9999.0)
            v=np.asarray(eccodes.codes_get_values(h),dtype=np.float32)[cells]; eccodes.codes_release(h); np.save(p,v); return v
        except Exception as e: err=e; time.sleep(2)
    raise err
os.makedirs("c",exist_ok=True)
VARS=("TOT_PREC","SNOW_GSP","T_2M","TD_2M","HZEROCL")
jobs=[(v,l) for l in range(l0-1,l1+1) for v in VARS]
with ThreadPoolExecutor(6) as ex: list(ex.map(lambda j: field(*j),jobs))
for m in cw.split_messages(open("hconst_ch1.grib","rb").read()):
    d=cw.decode(m)
    if d["shortName"]=="h": elev=np.asarray(d["values"],dtype=np.float32)[cells]
R=datetime.fromisoformat(run.replace("Z","+00:00"))
out={k:[] for k in ("precipitation","snowfall","temperature_2m","dew_point_2m","freezing_level_height")}; times=[]
for l in range(l0,l1+1):
    times.append((R+timedelta(hours=l)).strftime("%Y-%m-%dT%H:%M"))
    out["precipitation"].append(np.clip(field("TOT_PREC",l)-field("TOT_PREC",l-1),0,None))
    out["snowfall"].append(0.7*np.clip(field("SNOW_GSP",l)-field("SNOW_GSP",l-1),0,None))
    out["temperature_2m"].append(field("T_2M",l)-273.15); out["dew_point_2m"].append(field("TD_2M",l)-273.15)
    z=field("HZEROCL",l).copy(); z[(z<-500)|(z>9000)]=np.nan; out["freezing_level_height"].append(z)
np.savez(f"{name}.npz",times=np.array(times),lats=lats,lons=lons,elev=elev.reshape(NLAT,NLON),**{k:np.array(v).reshape(len(times),NLAT,NLON) for k,v in out.items()})
P=np.array(out["precipitation"]); print(name,times[0],times[-1],"elev",float(elev.min()),float(elev.max()),"max mm/h",float(P.max()),"nass %",round(float((P>0.1).mean()*100),1),"fzl nan %",round(float(np.isnan(np.array(out['freezing_level_height'])).mean()*100),1))
