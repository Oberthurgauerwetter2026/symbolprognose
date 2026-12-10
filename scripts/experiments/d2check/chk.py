import sys, os, json, hashlib, io
sys.path.insert(0,'/dev-server/scripts')
import numpy as np, requests, eccodes
import _icon_d2 as d2, ingest_openmeteo as om
from datetime import datetime, timezone, timedelta
from PIL import Image
run=datetime(2026,12,10,18,tzinfo=timezone.utc)
LEADS=[225,795,1080,1650,2220,2790]
def get(var,m):
    p=f'{var}_{m:04d}.grib2'
    if not os.path.exists(p):
        r=requests.get(d2.file_url(var,run,m),timeout=60); r.raise_for_status(); open(p,'wb').write(r.content)
    return p
def read(p,keys=False):
    with open(p,'rb') as fh:
        h=eccodes.codes_grib_new_from_file(fh)
        k={x:eccodes.codes_get(h,x) for x in ['shortName','dataDate','dataTime','validityDate','validityTime','stepRange','stepType','typeOfStatisticalProcessing','lengthOfTimeRange','indicatorOfUnitForTimeRange','units']} if keys else None
        v=np.asarray(eccodes.codes_get_values(h),dtype=np.float64); eccodes.codes_release(h)
    return (v,k) if keys else v
clat=read(get('CLAT',0)); clon=read(get('CLON',0))
bbox=om._bbox(); print('bbox',bbox)
inb=(clat>=bbox['min_lat'])&(clat<=bbox['max_lat'])&(clon>=bbox['min_lon'])&(clon<=bbox['max_lon'])
print('native cells in map',int(inb.sum()))
z=np.load('/tmp/d2run/2026-12-10T180000Z-107x152.npz'); man=json.load(open('/tmp/d2run/forecast-d2.json'))
byt={f['t']:f for f in man['frames']}
lats,lons=d2.grid_axes(bbox,107,152); cells=d2.nearest_cells(clat,clon,lats,lons)
out=[]
for m in LEADS:
    (a1,k1)=read(get('TOT_PREC',m),True); (a0,k0)=read(get('TOT_PREC',m-15),True)
    rate=np.clip(a1-a0,0,None)*4
    r=rate[inb]; t=run+timedelta(minutes=m); iso=d2.iso(t)
    k=m//15-1
    grid=rate[cells]; npz=z['precip'][k]
    f=byt[iso]; fn=f['url'].rsplit('/',1)[1]; png=open('/tmp/d2run/radar/forecast-d2/'+fn,'rb').read()
    im=np.asarray(Image.open(io.BytesIO(png)).convert('RGBA'))
    wetpng=(im[...,3]>0)
    # PNG-Maske auf Raster (Zeile 0 = Nord)
    g=grid.reshape(107,152)[::-1]
    gi=np.asarray(Image.fromarray((g>0.1).astype(np.uint8)*255).resize((im.shape[1],im.shape[0]),Image.BILINEAR))>127
    agree=float((gi==wetpng).mean())
    rec=dict(local=(t+timedelta(hours=1)).strftime('%a %d.%m. %H:%M'),utc=iso,lead=f'+{m//60}h{m%60:02d}',
      grib=dict(run=f"{k1['dataDate']} {k1['dataTime']:04d}",valid=f"{k1['validityDate']} {k1['validityTime']:04d}",step=k1['stepRange'],stepType=k1['stepType'],stat=k1['typeOfStatisticalProcessing'],prev_valid=f"{k0['validityDate']} {k0['validityTime']:04d}",prev_step=k0['stepRange'],units=k1['units'],name=k1['shortName']),
      mean=round(float(r.mean()),3),max=round(float(r.max()),2),area=round(float((r>0.1).mean())*100,1),
      npz_maxdiff=float(np.abs(grid-npz).max()),png=fn,sha256=hashlib.sha256(png).hexdigest()[:20],hash_in_name=fn.split('-')[1][:20],png_wet=round(float(wetpng.mean())*100,1),mask_agree=round(agree*100,1))
    out.append(rec); print(json.dumps(rec,ensure_ascii=False))
    np.save(f'rate_{m}.npy',g)
json.dump(out,open('six.json','w'),ensure_ascii=False,indent=1)
# Ähnlichkeit der sechs Originalfelder untereinander
G=[np.load(f'rate_{m}.npy').ravel() for m in LEADS]
print('corr matrix'); print(np.round(np.corrcoef(G),2))
