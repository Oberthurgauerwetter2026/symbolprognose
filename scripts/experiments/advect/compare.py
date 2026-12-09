import sys, io, os, json, subprocess
sys.path.insert(0,'/dev-server/scripts')
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from datetime import datetime, timedelta, timezone
import ingest_openmeteo as om, _advect_interp as ai
D=np.load("model.npz"); W=np.load("winds_icon_d2.npz"); WT=list(W["times"])
times=[datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in D["times"]]
BBOX={"min_lat":46.6,"max_lat":48.6,"min_lon":7.4,"max_lon":11.6}
H,Wd=100,210
def up(a): return om._upsample_smooth(np.flipud(np.nan_to_num(a)),H,Wd).astype(np.float64)   # Zeile 0 = Norden
P=[up(x) for x in D["p"]]; S=[up(x) for x in D["s"]]; T=[up(x+60)-60 for x in D["t"]]; E=up(D["elev"])
def disp(i):
    k=WT.index(times[i].strftime("%Y-%m-%dT%H:00")); o=[]
    for kk in (k,k+1):
        u8,v8=ai.wind_uv(W["wind_speed_850hPa"][kk],W["wind_direction_850hPa"][kk]); u7,v7=ai.wind_uv(W["wind_speed_700hPa"][kk],W["wind_direction_700hPa"][kk]); o.append(ai.layer_mean(u8,v8,u7,v7))
    return ai.displacement_px(0.5*(o[0][0]+o[1][0]),0.5*(o[0][1]+o[1][1]),(H,Wd),BBOX)
def render(p,s,t,rough=True):
    orig=om._edge_roughen
    if not rough: om._edge_roughen=lambda a,**k: a
    try:
        f=lambda a: np.flipud(a).astype(np.float32).ravel().tolist()
        png=om._render_frame_png(H,Wd,f(p),snow_cm_row_major=f(s),temp_c_row_major=f(t),elev_row_major=f(E))
    finally: om._edge_roughen=orig
    return np.array(Image.open(io.BytesIO(png)).convert("RGBA"))
SNOW=[(210,194,232),(164,134,214)]; SLEET=[(176,192,212),(112,134,166)]
STRONG={c[:3] for th,c in om.PRECIP_SCALE if th>=2.0}
def display(rgba):
    """Phasencodes wie in der App einfärben; Deckkraft 0..1 getrennt."""
    rgb=rgba[...,:3].astype(np.float32).copy(); a=rgba[...,3]
    strong=np.zeros(a.shape,bool)
    for c in STRONG: strong|=(rgba[...,0]==c[0])&(rgba[...,1]==c[1])&(rgba[...,2]==c[2])
    for code,sc in ((215,SNOW),(230,SLEET)):
        m=a==code
        rgb[m&~strong]=sc[0]; rgb[m&strong]=sc[1]
    return rgb,(a>0).astype(np.float32)
X0,X1,Y0,Y1=180,600,120,340; SC=1.5
PW,PH=int((X1-X0)*SC),int((Y1-Y0)*SC)
BG=np.array([24,63,107],np.float32)
PLACES=[("St. Gallen",47.42,9.37),("Amriswil",47.55,9.30),("Zürich",47.37,8.54),("Ravensburg",47.78,9.61),("Säntis",47.25,9.34),("Chur",46.85,9.53),("Bregenz",47.50,9.75)]
try: FONT=ImageFont.truetype("DejaVuSans-Bold.ttf",15); FS=ImageFont.truetype("DejaVuSans.ttf",11)
except Exception: FONT=FS=ImageFont.load_default()
def panel(rgb,alpha,title,sub):
    c=rgb[Y0:Y1,X0:X1]; a=alpha[Y0:Y1,X0:X1][...,None]*0.85
    img=Image.fromarray((BG*(1-a)+c*a).astype(np.uint8)).resize((PW,PH),Image.BILINEAR)
    d=ImageDraw.Draw(img)
    for n,la,lo in PLACES:
        x=((lo-7.4)/4.2*840-X0)*SC; y=((48.6-la)/2*400-Y0)*SC
        d.ellipse([x-2,y-2,x+2,y+2],fill="white"); d.text((x+5,y-6),n,fill="white",font=FS)
    d.rectangle([0,0,PW,24],fill=(15,35,64)); d.text((8,4),title,fill="white",font=FONT)
    tw=d.textlength(sub,font=FONT); d.text((PW-tw-8,4),sub,fill=(246,195,67),font=FONT)
    return np.array(img)
def loc(t): return (t+timedelta(hours=1)).strftime("%H:%M")
def pace(p):
    t=max(0,min(1,(p-0.2)/0.6)); return t*t*(3-2*t)
def phase_mid(i,tau):
    r0=np.where(P[i]>0.02,S[i]/np.maximum(P[i],0.02),np.nan); r1=np.where(P[i+1]>0.02,S[i+1]/np.maximum(P[i+1],0.02),np.nan)
    r=np.where(np.isnan(r0),r1,np.where(np.isnan(r1),r0,(1-tau)*r0+tau*r1)); return np.nan_to_num(r), (1-tau)*T[i]+tau*T[i+1]
if __name__=="__main__":
    wet=[float((p>0.1)[30:85,45:150].mean()) for p in P]
    N=int(os.environ.get('NH','9')); best=max(range(len(P)-N),key=lambda i:sum(wet[i:i+N])); idx=list(range(best,best+N))
    print([round(w,2) for w in wet]); print("Fenster",times[idx[0]],"bis",times[idx[-1]],"UTC")
    orig={i:display(render(P[i],S[i],T[i])) for i in idx}
    orig_nr={i:display(render(P[i],S[i],T[i],rough=False)) for i in idx}
    quarters={}; info=[]
    for i in idx[:-1]:
        d=disp(i); got=ai.quarter_frames(P[i],P[i+1],d[0],d[1]) if d else None
        sp=float(np.hypot(d[0]*2.0*0.75*1.0,d[1]*2.0*1.11).mean()) if d else float('nan')  # km/h grob
        if got:
            fr=[]
            for k,tau in enumerate((.25,.5,.75)):
                r,tm=phase_mid(i,tau); p=got["frames"][k]; fr.append(display(render(p,r*p,tm)))
                assert p.max()<=max(P[i].max(),P[i+1].max())+1e-6
            quarters[i]=fr
            wetm=(P[i]>0.1)|(P[i+1]>0.1)
            info.append((loc(times[i]),"Zwischenbilder",got["motion"]["alpha"],round(got["motion"]["skill"],2),round(float(got["motion"]["weight"][wetm].mean()),2),round(sp)))
        else: info.append((loc(times[i]),"Rückfall Originalstunde",None,None,None,round(sp)))
    for r in info: print(r)
    json.dump(info,open("model_info.json","w"))
    # Randrauschen: Anteil veränderter Pixel
    ch=[float(((orig[i][0]!=orig_nr[i][0]).any(-1)|(orig[i][1]!=orig_nr[i][1])).sum()/max(1,(orig[i][1]>0).sum())) for i in idx]
    print("Randrauschen ändert Ø %.1f %% der nassen Pixel"%(100*np.mean(ch)))
    FPS=30; HOUR=18   # 600 ms je Modellstunde
    os.makedirs("f1",exist_ok=True); os.makedirs("f2",exist_ok=True); n=0
    for loop in range(3):
        for j,i in enumerate(idx[:-1]):
            for f in range(HOUR):
                pr=f/HOUR; w=pace(pr); a,b=orig[i],orig[i+1]
                al=(1-w)*a[1]+w*b[1]; rgb=((1-w)*a[0]*a[1][...,None]+w*b[0]*b[1][...,None])/np.maximum(al,1e-6)[...,None]
                p1=panel(rgb,al,"Bisher: Überblendung",loc(times[i]+timedelta(minutes=round(pr*12)*5)))
                p2=panel(*orig[i],"Bildsequenz: Originalstunden",loc(times[i]))
                q=int(pr*4)
                if i in quarters and q>0: p3=panel(*quarters[i][q-1],"Advektion: berechnetes Zwischenbild",loc(times[i]+timedelta(minutes=15*q)))
                elif i in quarters: p3=panel(*orig[i],"Advektion: Originalstunde",loc(times[i]))
                else: p3=panel(*orig[i],"Advektion: Rückfall Originalstunde",loc(times[i]))
                Image.fromarray(np.vstack([p1,p2,p3])).save("f1/%05d.png"%n); n+=1
        for f in range(15): Image.fromarray(np.vstack([panel(*orig[idx[-1]],t,loc(times[idx[-1]])) for t in ("Bisher: Überblendung","Bildsequenz: Originalstunden","Advektion: Originalstunde")])).save("f1/%05d.png"%n); n+=1
    n=0; HR=9   # 300 ms je Modellstunde
    for loop in range(5):
        for i in idx:
            fr=np.vstack([panel(*orig[i],"Bildsequenz mit Randrauschen",loc(times[i])),panel(*orig_nr[i],"Bildsequenz ohne Randrauschen",loc(times[i]))])
            for f in range(HR): Image.fromarray(fr).save("f2/%05d.png"%n); n+=1
    for d,o in (("f1","Vergleich_Animation.mp4"),("f2","Vergleich_Randrauschen.mp4")):
        subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate","30","-i",d+"/%05d.png","-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-crf","18",o],check=True)
    # Standbild: Stunde A, +30 min in drei Verfahren, Stunde B
    cand=[k for k in idx[:-1] if k in quarters] or idx[:-1]; i=max(cand,key=lambda k:min(wet[k],wet[k+1])); a,b=orig[i],orig[i+1]
    al=.5*a[1]+.5*b[1]; rgb=(.5*a[0]*a[1][...,None]+.5*b[0]*b[1][...,None])/np.maximum(al,1e-6)[...,None]
    row1=np.hstack([panel(*a,"Originalstunde",loc(times[i])),panel(*b,"Originalstunde",loc(times[i+1]))])
    row2=np.hstack([panel(rgb,al,"Überblendung, Mitte",loc(times[i]+timedelta(minutes=30))),panel(*(quarters[i][1] if i in quarters else a),"Advektion, berechnet",loc(times[i]+timedelta(minutes=30)))])
    Image.fromarray(np.vstack([row1,row2])).save("Vergleich_Standbild.png")
    print("fertig")
