import sys, os, json, time, requests, numpy as np
name, start, end = sys.argv[1:4]
NLAT, NLON = 34, 71
LATS=[46.6+2.0*i/(NLAT-1) for i in range(NLAT)]; LONS=[7.4+4.2*j/(NLON-1) for j in range(NLON)]
PTS=[(la,lo) for la in LATS for lo in LONS]
VARS="precipitation,snowfall,temperature_2m,dew_point_2m,freezing_level_height"
out=[]; os.makedirs(name,exist_ok=True)
for i in range(0,len(PTS),100):
    ch=PTS[i:i+100]; cp=f"{name}/{i}.json"
    if os.path.exists(cp): out+=json.load(open(cp)); continue
    for a in range(40):
        r=requests.get("https://api.open-meteo.com/v1/forecast",params={
          "latitude":",".join("%.4f"%p[0] for p in ch),"longitude":",".join("%.4f"%p[1] for p in ch),
          "hourly":VARS,"models":"meteoswiss_icon_ch1","start_hour":start,"end_hour":end,"timezone":"UTC"},timeout=60)
        if r.status_code==200: break
        print("status",r.status_code,r.text[:120],flush=True); time.sleep(65)
    json.dump(r.json(),open(cp,"w")); out+=r.json(); print(name,i,flush=True); time.sleep(9)
times=out[0]["hourly"]["time"]
def arr(k): return np.array([[np.nan if v is None else v for v in loc["hourly"][k]] for loc in out],dtype=np.float32).T.reshape(len(times),NLAT,NLON)
np.savez(f"{name}.npz",times=np.array(times),lats=np.array(LATS),lons=np.array(LONS),
  elev=np.array([loc.get("elevation",np.nan) for loc in out],dtype=np.float32).reshape(NLAT,NLON),
  **{k:arr(k) for k in VARS.split(",")})
print("done",name,times[0],times[-1])
