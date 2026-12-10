import sys,json; sys.path.insert(0,'/dev-server/scripts')
import numpy as np, _advect_interp as ai, _advect_variant as av
from datetime import datetime,timezone,timedelta
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
d=np.load(sys.argv[1]); T=list(d["times"]); P=d["p"]
import _ch_winds as cw
W=cw.as_winds(json.load(open(sys.argv[2])),5,8)
KX=(4.2/96)*111.32*np.cos(np.radians(47.6)); KY=(2.0/66)*110.54
def best_shift(a,b,R=14):
    """Diagnose: starre Verschiebung mit kleinstem Fehler (nur zur Untersuchung)."""
    best=(1e9,0,0); sa,sb=np.sqrt(a),np.sqrt(b); h,w=a.shape
    for dy in range(-R,R+1):
        for dx in range(-R,R+1):
            ya=slice(max(0,-dy),min(h,h-dy)); yb=slice(max(0,dy),min(h,h+dy)); xa=slice(max(0,-dx),min(w,w-dx)); xb=slice(max(0,dx),min(w,w+dx))
            e=np.abs(sa[ya,xa]-sb[yb,xb]).mean()
            if e<best[0]: best=(e,dx,dy)
    e0=np.abs(sa-sb).mean()
    return best,e0
print("Stunde  Wind(aus°,km/h)  px/h(dx,dy) | fit | Fehler: Stillstand, starr a=.5/.75/1 | beste starre Versch. (dx,dy)->Richtung,km/h, Gewinn")
for i in range(len(T)-1):
    t=datetime.fromisoformat(T[i]+":00").replace(tzinfo=timezone.utc)
    p0,p1=np.flipud(P[i]).astype(float),np.flipud(P[i+1]).astype(float)
    disp=av.displacement(W,t,p0.shape,BBOX)
    if disp is None: print(T[i],"kein Wind"); continue
    dx,dy=disp; u=dx.mean()*KX; v=-dy.mean()*KY; sp=np.hypot(u,v); dr=(np.degrees(np.arctan2(-u,-v))+360)%360
    m=ai.fit_motion(p0,p1,dx,dy)
    ev=np.ones_like(p0,bool); base=ai._err(p0,p1,ev); es=[]
    for a in (.5,.75,1.0):
        pr,pv=ai.advect(p0,dx*a,dy*a,1.0); es.append(ai._err(np.where(pv,pr,p1),p1,ev)/base)
    (be,bx,by),e0=best_shift(p0,p1)
    bu=bx*KX; bv=-by*KY; bsp=np.hypot(bu,bv); bdr=(np.degrees(np.arctan2(-bu,-bv))+360)%360
    print(T[i][5:],"%3.0f° %3.0f | %5.1f %5.1f | %s | 1.00 %s | (%3d,%3d) aus %3.0f° %3.0f km/h Gewinn %.2f"%(dr,sp,dx.mean(),dy.mean(),("a=%.2f s=%.2f"%(m["alpha"],m["skill"])) if m else "abgelehnt  ", " ".join("%.2f"%e for e in es),bx,by,bdr,bsp,1-be/e0))
