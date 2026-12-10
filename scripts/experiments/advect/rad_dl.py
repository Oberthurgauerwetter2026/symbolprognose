from common import *
from concurrent.futures import ThreadPoolExecutor
UTC=timezone.utc
CASES={"A_Bise_26.11":("2026-11-26T02:00","2026-11-26T16:00"),"B_Westfront_29.11":("2026-11-29T17:00","2026-11-30T07:00"),
       "C_Front_8.12":("2026-12-08T13:00","2026-12-09T01:00"),"D_Stau_9.12":("2026-12-09T06:00","2026-12-10T03:00")}
if __name__=="__main__":
    ts=[]
    for a,b in CASES.values():
        t=datetime.fromisoformat(a).replace(tzinfo=UTC); e=datetime.fromisoformat(b).replace(tzinfo=UTC)
        while t<=e: ts.append(t); t+=timedelta(minutes=5)
    for d in sorted({t.strftime("%Y%m%d") for t in ts}): day_assets(d)
    def f(t):
        try: return radar(t) is not None
        except Exception as e: return False
    with ThreadPoolExecutor(8) as ex: ok=list(ex.map(f,ts))
    print(len(ts),sum(ok))
