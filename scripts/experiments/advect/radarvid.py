from validate import *
import subprocess
from PIL import Image, ImageDraw, ImageFont
from compare import PLACES, FONT, FS, BG, pace
SCALE=ir.PRECIP_SCALE
def colorize(g):
    rgb=np.zeros(g.shape+(3,),np.float32); a=np.zeros(g.shape,np.float32)
    for th,c in SCALE:
        m=g>=th; rgb[m]=c[:3]; a[m]=1
    return rgb,a
X0,X1,Y0,Y1=90,300,60,170; SC=3
def panel(g,title,sub,pre=None):
    rgb,a=pre if pre else colorize(g)
    c=rgb[Y0:Y1,X0:X1]; al=a[Y0:Y1,X0:X1][...,None]*0.85
    img=Image.fromarray((BG*(1-al)+c*al).astype(np.uint8)).resize(((X1-X0)*SC,(Y1-Y0)*SC),Image.NEAREST)
    d=ImageDraw.Draw(img)
    for n,la,lo in PLACES:
        x=((lo-7.4)/4.2*420-X0)*SC; y=((48.6-la)/2*200-Y0)*SC
        d.ellipse([x-2,y-2,x+2,y+2],fill="white"); d.text((x+5,y-6),n,fill="white",font=FS)
    d.rectangle([0,0,img.width,24],fill=(15,35,64)); d.text((8,4),title,fill="white",font=FONT)
    tw=d.textlength(sub,font=FONT); d.text((img.width-tw-8,4),sub,fill=(246,195,67),font=FONT)
    return np.array(img)
def make(a,b,out):
    t=datetime.fromisoformat(a).replace(tzinfo=timezone.utc); e=datetime.fromisoformat(b).replace(tzinfo=timezone.utc)
    os.makedirs("f3",exist_ok=True)
    for f in os.listdir("f3"): os.remove("f3/"+f)
    seq=[]
    while t<e:
        fr=[smooth(radar(t+timedelta(minutes=m))) for m in (0,15,30,45,60)]
        d=disp(t,fr[0].shape); got=ai.quarter_frames(fr[0],fr[4],d[0],d[1])
        seq.append((t,fr,got)); t+=timedelta(hours=1)
    n=0; HOUR=18; lt=lambda x:(x+timedelta(hours=1)).strftime("%H:%M")
    for loop in range(3):
        for t,fr,got in seq:
            ca,cb=colorize(fr[0]),colorize(fr[4])
            for f in range(HOUR):
                pr=f/HOUR; q=int(pr*4); w=pace(pr)
                al=(1-w)*ca[1]+w*cb[1]; rgb=((1-w)*ca[0]*ca[1][...,None]+w*cb[0]*cb[1][...,None])/np.maximum(al,1e-6)[...,None]
                p0=panel(fr[q],"Wirklichkeit: Radar alle 15 min",lt(t+timedelta(minutes=15*q)))
                p1=panel(None,"Bisher: Überblendung der Stundenbilder",lt(t+timedelta(minutes=round(pr*12)*5)),pre=(rgb,al))
                p2=panel(fr[0],"Bildsequenz: nur Stundenbilder",lt(t))
                if got and q>0: p3=panel(got["frames"][q-1],"Advektion: berechnetes Zwischenbild",lt(t+timedelta(minutes=15*q)))
                else: p3=panel(fr[0],"Advektion: Stundenbild" if got else "Advektion: Rückfall Stundenbild",lt(t))
                Image.fromarray(np.vstack([np.hstack([p0,p1]),np.hstack([p2,p3])])).save("f3/%05d.png"%n); n+=1
    subprocess.run(["ffmpeg","-y","-loglevel","error","-framerate","30","-i","f3/%05d.png","-vf","pad=ceil(iw/2)*2:ceil(ih/2)*2","-c:v","libx264","-pix_fmt","yuv420p","-crf","18",out],check=True)
    print(out,[(lt(t),bool(g)) for t,_,g in seq])
if __name__=="__main__":
    make("2026-11-29T20:00","2026-11-30T03:00","Validierung_Radar_Westlage.mp4")
    make("2026-11-25T04:00","2026-11-25T09:00","Validierung_Radar_Schauer.mp4")
