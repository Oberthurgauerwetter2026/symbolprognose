from common import *
LATS=[48.6,48.1,47.6,47.1,46.6]; LONS=[7.4,8.0,8.6,9.2,9.8,10.4,11.0,11.6]
def fetch_winds(model="icon_d2", past_days=15, forecast_days=3):
    pts=[(la,lo) for la in LATS for lo in LONS]
    r=requests.get("https://api.open-meteo.com/v1/forecast",params={
        "latitude":",".join(str(p[0]) for p in pts),"longitude":",".join(str(p[1]) for p in pts),
        "hourly":"wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa",
        "models":model,"past_days":past_days,"forecast_days":forecast_days,"timezone":"UTC","wind_speed_unit":"ms"},timeout=60)
    d=r.json(); times=d[0]["hourly"]["time"]
    def arr(k): return np.array([[np.nan if v is None else v for v in loc["hourly"][k]] for loc in d],dtype=float).T.reshape(len(times),len(LATS),len(LONS))
    out={"times":np.array(times)}
    for k in ("wind_speed_850hPa","wind_direction_850hPa","wind_speed_700hPa","wind_direction_700hPa"): out[k]=arr(k)
    np.savez("winds_%s.npz"%model,**out); return out
if __name__=="__main__":
    o=fetch_winds(); print(o["times"][0],o["times"][-1], np.isnan(o["wind_speed_850hPa"]).mean())
    import _advect_interp as ai
    for t in ["2026-11-25T06:00","2026-11-25T18:00","2026-11-26T07:00","2026-11-29T22:00","2026-11-30T01:00","2026-12-09T09:00","2026-12-09T14:00"]:
        i=list(o["times"]).index(t)
        u8,v8=ai.wind_uv(o["wind_speed_850hPa"][i],o["wind_direction_850hPa"][i]); u7,v7=ai.wind_uv(o["wind_speed_700hPa"][i],o["wind_direction_700hPa"][i])
        u,v=ai.layer_mean(u8,v8,u7,v7)
        sp=np.hypot(u,v); dr=(np.degrees(np.arctan2(-u.mean(),-v.mean()))+360)%360
        print(t,"Wind aus %3.0f° %.0f km/h (min %.0f max %.0f)"%(dr,sp.mean()*3.6,sp.min()*3.6,sp.max()*3.6))
