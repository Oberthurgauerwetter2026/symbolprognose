import sys, io, json, subprocess, os, numpy as np
from datetime import timedelta, datetime
from PIL import Image, ImageDraw, ImageFont
import eval4
from evalnc import *
PW,PH=640,305
F=lambda s,b=False: ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans%s.ttf"%("-Bold" if b else ""),s)
def rings(o):
    if isinstance(o,dict):
        for k in ("features","geometry","geometries","coordinates"):
            if k in o: yield from rings(o[k])
    elif isinstance(o,list):
        if o and isinstance(o[0],list) and o[0] and isinstance(o[0][0],(int,float)): yield o
        else:
            for x in o: yield from rings(x)
def xy(lon,lat): return ((lon-7.4)/4.2*(PW-1),(48.6-lat)/2.0*(PH-1))
base=Image.new("RGBA",(PW,PH),(24,63,107,255)); dr=ImageDraw.Draw(base)
for f,col,wd in (("switzerland.json",(255,255,255,170),1),("lake-full.json",(120,170,220,255),1),("region.json",(246,195,67,255),1)):
    try:
        for r in rings(json.load(open("/dev-server/src/data/"+f))):
            pts=[xy(p[0],p[1]) for p in r]
            if len(pts)>2: dr.line(pts+[pts[0]],fill=col,width=wd)
    except Exception as e: print("geo",f,e)
def panel(field,title,sub):
    with __import__("contextlib").redirect_stdout(io.StringIO()):
        png=ir.render_png(np.ascontiguousarray(field,dtype=np.float32),ir.PRECIP_SCALE)
    im=Image.open(io.BytesIO(png)).convert("RGBA").resize((PW,PH),Image.Resampling.BILINEAR)
    out=Image.alpha_composite(base,im); d=ImageDraw.Draw(out)
    d.rectangle((0,0,PW,24),fill=(12,30,56,235)); d.text((8,4),title,fill="white",font=F(13,True)); d.text((PW-8,5),sub,fill=(246,195,67),font=F(12),anchor="ra")
    return out
def make(t0,name,head):
    eval4.L4=tuple(range(5,125,5)); r=eval4.case(t0,"none")
    cur=rad(t0); wide=rad(t0,True); p15=rad(t0-timedelta(minutes=15)); m=r["motion"]
    dx,dy=shift_px(m,1.0); u=np.full((H,W),dx,np.float32); v=np.full((H,W),dy,np.float32)
    sx,sy=shift_px(m,15); rate=observed_tendency(p15,cur,15,sx,sy,m.get("quality",0))
    os.makedirs("fr_"+name,exist_ok=True); n=0
    names={"s1.0":"voller Radarvektor","s0.75":"3/4 des Vektors","s0.5":"halber Vektor","s0.25":"1/4 des Vektors","s0.0":"Stillstand","split":"stehender Anteil + ziehender Rest"}
    seq=[(0,cur,cur,cur)]+[(l,d["obs"],advect_with_inflow(evolve_intensity(cur,rate,l),wide,u,v,l,PAD),d["best"]) for l,d in sorted(r["leads"].items())]
    for l,obs,c,b in seq:
        tt=(t0+timedelta(minutes=l)+timedelta(hours=1)).strftime("%H:%M")
        im=Image.new("RGB",(3*PW+16,PH+56),(12,30,56)); d=ImageDraw.Draw(im)
        d.text((8,6),head,fill="white",font=F(15,True)); d.text((8,28),f"Start {(t0+timedelta(hours=1)):%d.%m. %H:%M} MEZ · Zug {m['kmh']:.0f} km/h aus {m['dirFromDeg']:.0f}° · Test wählt: {names[r['pick']]}",fill=(200,215,235),font=F(12))
        d.text((3*PW+8,10),f"{tt}  (+{l} min)",fill=(246,195,67),font=F(18,True),anchor="ra")
        for i,(f,t,s) in enumerate(((obs,"Gemessen (Radar)","Referenz"),(c,"Nowcast bisher","Verlagerung + gemessene Tendenz"),(b,"Nowcast Test","Rückblick wählt die Verlagerung"))):
            im.paste(panel(f,t,s).convert("RGB"),(i*(PW+8),52))
        for k in range(6 if l else 12): im.save(f"fr_{name}/{n:04d}.png"); n+=1
        if l==60: im.save(f"out/Standbild_{name}_plus60.png")
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate","12","-i",f"fr_{name}/%04d.png","-c:v","libx264","-pix_fmt","yuv420p","-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2",f"out/{name}.mp4"],check=True)
    print(name,r["pick"],m)
os.makedirs("out",exist_ok=True)
make(datetime(2026,12,9,12,tzinfo=UTC),"1_Nordweststau_9.12","Nowcast-Vergleich · Nordweststau 9.12.2026")
make(datetime(2026,12,10,10,tzinfo=UTC),"2_Nordwestlage_10.12","Nowcast-Vergleich · Nordwestlage 10.12.2026")
make(datetime(2026,11,29,22,tzinfo=UTC),"3_Westfront_29.11","Nowcast-Vergleich · Westfront 29.11.2026")
