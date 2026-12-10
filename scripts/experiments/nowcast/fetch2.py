import fetch, common
from fetch import *
ts=[]
for a,b in ((datetime(2026,11,26,1,30,tzinfo=UTC),datetime(2026,11,26,18,tzinfo=UTC)),(datetime(2026,11,29,16,tzinfo=UTC),datetime(2026,11,30,9,tzinfo=UTC))):
    t=a
    while t<=b: ts.append(t); t+=timedelta(minutes=5)
for d in sorted({t.strftime("%Y%m%d") for t in ts}): common.day_assets(d)
with ThreadPoolExecutor(8) as ex: ok=list(ex.map(radar_job,ts))
print("radar",len(ts),sum(ok))
