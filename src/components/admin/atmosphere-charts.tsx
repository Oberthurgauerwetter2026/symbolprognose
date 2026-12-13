import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { Button } from '@/components/ui/button';
import { atPressure, dewpoint, thetaE, thetaW, type AirHour, type AirLevel } from '@/lib/atmosphere';
import { tempRgb } from '@/lib/snowcast-view';
import type { ReactNode } from 'react';
const W=960,H=370,L=65,R=35,T=25,B=40;
const y=(p:number)=>T+Math.log(1000/p)/Math.log(1000/300)*(H-T-B);
const ticks=[1000,925,850,700,600,500,400,300];
export const airTime=(n:number)=>new Intl.DateTimeFormat('de-CH',{timeZone:'Europe/Zurich',weekday:'short',hour:'2-digit',minute:'2-digit'}).format(n);
function Zoom({children}:{children:ReactNode}) {
 return <TransformWrapper minScale={1} maxScale={4} wheel={{step:0.05}} doubleClick={{disabled:true}} panning={{velocityDisabled:true}}>
 {({zoomIn,zoomOut,resetTransform})=><><div className="mb-2 flex justify-end gap-1"><Button size="sm" variant="outline" aria-label="Diagramm vergrössern" onClick={()=>zoomIn()}>+</Button><Button size="sm" variant="outline" aria-label="Diagramm verkleinern" onClick={()=>zoomOut()}>−</Button><Button size="sm" variant="ghost" onClick={()=>resetTransform()}>Ansicht zurücksetzen</Button></div><TransformComponent wrapperStyle={{width:'100%',touchAction:'none'}} contentStyle={{width:'100%'}}>{children}</TransformComponent></>}
 </TransformWrapper>;
}
function Grid(){return <>{ticks.map(p=><g key={p}><line x1={L} x2={W-R} y1={y(p)} y2={y(p)} stroke="currentColor" opacity="0.15"/><text x={L-10} y={y(p)+4} textAnchor="end" fill="currentColor" fontSize="12">{p}</text></g>)}<text x="10" y="15" fill="currentColor" fontSize="12">hPa</text></>}
function Barb({level,x}:{level:AirLevel;x:number}){
 if(level.ws===null||level.wd===null)return null;
 const knots=level.ws/1.852,n=Math.round(knots/5),flags=Math.floor(n/10),full=Math.floor((n%10)/2),half=n%2;
 return <g transform={`translate(${x},${y(level.p)}) rotate(${level.wd})`} stroke="currentColor" fill="currentColor" strokeWidth="1.4"><title>{`${level.p} hPa: ${Math.round(level.ws)} km/h aus ${Math.round(level.wd)}°`}</title>{n===0?<circle r="3" fill="none"/>:<><line y2="-23"/>{Array.from({length:flags},(_,i)=><path key={`f${i}`} d={`M0 ${-23+i*6} l9 4 l-9 2 Z`}/>)}{Array.from({length:full},(_,i)=><line key={`b${i}`} y1={-23+flags*6+i*4} x2="9" y2={-19+flags*6+i*4}/>)}{half?<line y1={-23+flags*6+full*4} x2="5" y2={-21+flags*6+full*4}/>:null}</>}</g>
}
export function TimeHeight({hours,index,onPick}:{hours:AirHour[];index:number;onPick:(n:number)=>void}){
 const first=hours[0]!.time,last=hours.at(-1)!.time,span=Math.max(1,last-first),x=(time:number)=>L+(time-first)/span*(W-L-R);
 const cells=hours.flatMap((h,i)=>Array.from({length:70},(_,j)=>{
   const p=1000*Math.exp(-j/70*Math.log(1000/300)),pn=1000*Math.exp(-(j+1)/70*Math.log(1000/300)),a=atPressure(h.levels,(p+pn)/2);if(!a)return null;
   const td=dewpoint(a.t,a.rh),rgb=tempRgb(a.t),x0=i===0?L:(x(hours[i-1]!.time)+x(h.time))/2,x1=i===hours.length-1?W-R:(x(hours[i+1]!.time)+x(h.time))/2;
   return <g key={`${i}-${j}`}><rect x={x0} y={y(p)} width={x1-x0+0.3} height={y(pn)-y(p)+0.3} fill={`rgb(${rgb.join(',')})`} opacity="0.72"/>{td!==null&&a.t-td<2?<rect x={x0} y={y(p)} width={x1-x0+0.3} height={y(pn)-y(p)+0.3} fill="url(#air-moist)"/>:null}</g>;
 }));
 const contours=[0,-10].map(th=>hours.flatMap(h=>h.levels.slice(1).flatMap((b,i)=>{const a=h.levels[i]!;if((a.t-th)*(b.t-th)>0||a.t===b.t)return [];const f=(th-a.t)/(b.t-a.t),p=a.p*Math.exp(Math.log(b.p/a.p)*f);return [<circle key={`${th}-${h.time}-${i}`} cx={x(h.time)} cy={y(p)} r={th===0?2.4:1.6} fill={th===0?'white':'#cbd5e1'}/>];})));
 return <Zoom><svg role="img" aria-label="Zeit-Höhen-Schnitt der nächsten 48 Stunden" viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{minHeight:230}}><defs><pattern id="air-moist" width="7" height="7" patternUnits="userSpaceOnUse"><path d="M0 7 L7 0" stroke="white" strokeWidth="1" opacity="0.6"/></pattern></defs>{cells}<Grid/>{contours}{hours.filter((_,i)=>i%6===0).map(h=><g key={h.time}>{h.levels.filter(l=>[925,850,700,600,400,300].includes(l.p)).map(l=><Barb key={l.p} level={l} x={x(h.time)}/>)}<text x={x(h.time)} y={H-12} textAnchor="middle" fontSize="12" fill="currentColor">{h===hours[0]?'Jetzt':airTime(h.time)}</text></g>)}<line x1={x(hours[index]!.time)} x2={x(hours[index]!.time)} y1={T} y2={H-B} stroke="currentColor" strokeWidth="2"/>{hours.map((h,i)=><rect key={`hit${h.time}`} x={i===0?L:(x(hours[i-1]!.time)+x(h.time))/2} y={T} width={Math.max(6,(W-L-R)/hours.length)} height={H-T-B} fill="transparent" onClick={()=>onPick(i)} style={{cursor:'pointer'}}><title>{airTime(h.time)} wählen</title></rect>)}</svg></Zoom>;
}
export function Sounding({hour}:{hour:AirHour}){
 const x=(v:number)=>L+(v+70)/120*(W-L-R-90);
 const curve=(get:(l:AirLevel)=>number|null)=>hour.levels.reduce((out,l)=>{const v=get(l);return v===null?out:out+`${out?'L':'M'}${x(v)},${y(l.p)} `;},'');
 return <Zoom><svg role="img" aria-label="Momentaufnahme mit Temperatur, Taupunkt und Wind" viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{minHeight:230}}><Grid/>{[-60,-40,-20,0,20,40].map(t=><g key={t}><line x1={x(t)} x2={x(t)} y1={T} y2={H-B} stroke="currentColor" opacity={t===0?0.5:0.1}/><text x={x(t)} y={H-15} textAnchor="middle" fill="currentColor" fontSize="12">{t} °C</text></g>)}<path d={curve(l=>l.t)} stroke="#fb7185" strokeWidth="3" fill="none"/><path d={curve(l=>dewpoint(l.t,l.rh))} stroke="#38bdf8" strokeWidth="3" fill="none"/><path d={curve(l=>{const v=thetaW(l.t,l.rh,l.p);return v===null?null:v-273.15})} stroke="#c4b5fd" strokeWidth="2" strokeDasharray="5 3" fill="none"/>{hour.levels.map(l=><Barb key={l.p} level={l} x={W-60}/>)}</svg></Zoom>;
}
export function LevelTable({hour}:{hour:AirHour}){
 return <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr className="border-b border-border text-muted-foreground">{['hPa','m ü. M.','T °C','Td °C','θe K','θw °C','Wind km/h','aus °'].map(s=><th className="px-2 py-2 font-medium" key={s}>{s}</th>)}</tr></thead><tbody>{hour.levels.map(l=><tr className="border-b border-border/40" key={l.p}>{[l.p,Math.round(l.z),l.t,dewpoint(l.t,l.rh),thetaE(l.t,l.rh,l.p),(()=>{const w=thetaW(l.t,l.rh,l.p);return w===null?null:w-273.15})(),l.ws,l.wd].map((v,i)=><td key={i} className="whitespace-nowrap px-2 py-2">{v===null?'–':i<=1?String(v):v.toFixed(1)}</td>)}</tr>)}</tbody></table></div>;
}
