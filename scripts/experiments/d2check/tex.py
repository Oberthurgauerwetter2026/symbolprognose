import os,json,io,math,urllib.request,numpy as np
from PIL import Image
from datetime import datetime,timedelta,timezone
root=os.environ['R2_PUBLIC_URL'].rstrip('/')
def get(u,p):
    if not os.path.exists(p): open(p,'wb').write(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'curl/8'}),timeout=30).read())
    return p
man=json.load(open(get(root+'/radar/forecast-d2.json','prod/manifest.json')))
loc=json.load(open('/tmp/d2run/forecast-d2.json'))
P={f['t']:f['url'].rsplit('/',1)[1] for f in man['frames']}; Lc={f['t']:f['url'].rsplit('/',1)[1] for f in loc['frames']}
common=[t for t in P if t in Lc]; same=[t for t in common if P[t]==Lc[t]]
print('prod manifest',man['run'],man['generatedAt'],len(P),'| gleiche Zeiten',len(common),'bytegleich',len(same),'erste Abweichung bis',max([t for t in common if P[t]!=Lc[t]],default=None))
L=json.load(open('/tmp/browser/vid2/B/labels.json'))
def shot(k): return np.asarray(Image.open(f'/tmp/browser/vid2/B/{k:05d}.png').convert('RGB')).astype(int)
dry=shot(191); H,W=dry.shape[:2]; print('shot',W,H)
merc=lambda la: math.log(math.tan(math.pi/4+math.radians(la)/2))
s=1/0.75
xs,xr=18*s,335*s; a=(xr-xs)/(9.6113-8.8403); b=xs-a*8.8403
yr,yv=233*s,620*s; c=(yv-yr)/(merc(47.1410)-merc(47.7819)); d=yr-c*merc(47.7819)
bb=dict(min_lat=46.6,max_lat=48.6,min_lon=7.4,max_lon=11.6)
yy,xx=np.mgrid[0:H:3,0:W:3]
lon=(xx-b)/a; m=(yy-d)/c; lat=np.degrees(2*np.arctan(np.exp(m))-math.pi/2)
print('Ausschnitt lon',lon.min().round(2),lon.max().round(2),'lat',lat.min().round(2),lat.max().round(2))
ui=(xx>W-90)&(yy<240)|((xx>W-90)&(yy>H-120))
def pngmask(t):
    fn=P[t]; im=np.asarray(Image.open(get(f'{root}/radar/forecast-d2/{fn}',f'prod/{fn}')).convert('RGBA'))
    h,w=im.shape[:2]
    px=np.clip(((lon-bb['min_lon'])/(bb['max_lon']-bb['min_lon'])*(w-1)).round().astype(int),0,w-1)
    py=np.clip(((bb['max_lat']-lat)/(bb['max_lat']-bb['min_lat'])*(h-1)).round().astype(int),0,h-1)
    return im[py,px,3]>0
want={'Do, 22:45':'2026-12-10T21:45','Fr, 08:15':'2026-12-11T07:15','Fr, 13:00':'2026-12-11T12:00','Fr, 22:30':'2026-12-11T21:30','Sa, 08:00':'2026-12-12T07:00','Sa, 17:30':'2026-12-12T16:30'}
res=[]
for lab,iso in want.items():
    k=next(i for i,l in enumerate(L) if l.endswith(lab)); sc=shot(k)[::3,::3]; wet=(np.abs(sc-dry[::3,::3]).sum(2)>45)
    t0=datetime.fromisoformat(iso+':00+00:00'); best=[]
    for dm in range(-60,61,15):
        t=(t0+timedelta(minutes=dm)).strftime('%Y-%m-%dT%H:%M:00Z')
        if t not in P: continue
        pm=pngmask(t); ok=~ui
        iou=(wet&pm&ok).sum()/max(1,((wet|pm)&ok).sum())
        best.append((round(float(iou),3),dm,P[t]))
    best.sort(reverse=True)
    r=dict(label=L[k],soll=iso,shot_wet=round(float(wet.mean())*100,1),best=best[:3],at_soll=[x for x in best if x[1]==0])
    res.append(r); print(json.dumps(r))
json.dump(res,open('tex.json','w'),indent=1)
