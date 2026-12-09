from common import *
NLAT,NLON=34,71
LATS=[46.6+2.0*i/(NLAT-1) for i in range(NLAT)]; LONS=[7.4+4.2*j/(NLON-1) for j in range(NLON)]
PTS=[(la,lo) for la in LATS for lo in LONS]
def fetch(start="2026-12-09T16:00", end="2026-12-10T12:00"):
    out=[]
    for i in range(0,len(PTS),100):
        ch=PTS[i:i+100]
        cp="mcache/%d.json"%i
        if os.path.exists(cp): out+=json.load(open(cp)); continue
        for a in range(8):
            r=requests.get("https://api.open-meteo.com/v1/forecast",params={
              "latitude":",".join("%.4f"%p[0] for p in ch),"longitude":",".join("%.4f"%p[1] for p in ch),
              "hourly":"precipitation,snowfall,temperature_2m","models":"meteoswiss_icon_ch1",
              "start_hour":start,"end_hour":end,"timezone":"UTC"},timeout=60)
            if r.status_code==200: break
            time.sleep(62)
        os.makedirs('mcache',exist_ok=True); json.dump(r.json(),open(cp,'w')); out+=r.json(); time.sleep(13)
    times=out[0]["hourly"]["time"]
    def arr(k): return np.array([[np.nan if v is None else v for v in loc["hourly"][k]] for loc in out],dtype=np.float32).T.reshape(len(times),NLAT,NLON)
    np.savez("model.npz",times=np.array(times),p=arr("precipitation"),s=arr("snowfall"),t=arr("temperature_2m"),elev=np.array([loc.get("elevation",np.nan) for loc in out],dtype=np.float32).reshape(NLAT,NLON))
    return times
if __name__=="__main__":
    t=fetch(); d=np.load("model.npz"); print(len(t),t[0],t[-1]); 
    for i,x in enumerate(t): print(x[11:16], "wet %.2f max %.1f nan %.2f snow %.2f"%((d["p"][i]>0.1).mean(), np.nanmax(d["p"][i]), np.isnan(d["p"][i]).mean(), (d["s"][i]>0).mean()))
