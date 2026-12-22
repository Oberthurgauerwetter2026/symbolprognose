import { useContext, useId, useMemo } from 'react';
import { airTempRgb, atPressure, humidityRgb, speedRgb, thetaW, type AirHour } from '@/lib/atmosphere';
import { airProfile, pressureAtHeight } from '@/lib/convection';
import { bandValue, lowInversions } from '@/lib/atmosphere-contours';
import { sectionLabels } from '@/lib/atmosphere-section';
import type { Sample } from '@/lib/snowcast';
import { Barb, ChartPlain, Zoom } from './atmosphere-charts';
import { FieldImage, IsoLines } from './atmosphere-iso';

export type SpatialMode = 'temp' | 'wind' | 'moist' | 'theta' | 'low';
const W=960,H=430,L=65,R=35,T=25,B=65;
/** Same route and instant in every product; height coordinates allow a real terrain silhouette. */
export function SpatialSection({ columns, samples, marks, terrain, mode }: { columns: (AirHour|null)[]; samples: Sample[]; marks: {km:number;name:string}[]; terrain?: {km:number;z:number}[]; mode: SpatialMode }) {
  const plain=useContext(ChartPlain), id=useId(), top=mode==='low'?3000:12000;
  const x=(km:number)=>L+km/Math.max(1,samples.at(-1)?.km??1)*(W-L-R), y=(z:number)=>H-B-z/top*(H-T-B);
  const data=useMemo(()=>{
    const heights=Array.from({length:81},(_,i)=>i/80*top);
    const profiles=columns.map(h=>h?airProfile(h):[]);
    const grid=(pick:(a:NonNullable<ReturnType<typeof atPressure>>)=>number|null)=>profiles.map((profile,i)=>heights.map(z=>{
      const p=pressureAtHeight(profile,z); const a=p===null?null:atPressure(profile,p);return a?pick(a):null;
    }));
    const temp=grid(a=>a.t), value=mode==='wind'?grid(a=>a.ws):mode==='moist'||mode==='low'?grid(a=>a.rh):mode==='theta'?grid(a=>{const v=thetaW(a.t,a.rh,a.p);return v===null?null:v-273.15;}):temp;
    return {heights,profiles,temp,value,cloud:grid(a=>a.cc!=null&&a.cc>=50?a.cc:null)};
  },[columns,mode,top]);
  const xs=useMemo(()=>samples.map(s=>x(s.km)),[samples]), ys=useMemo(()=>data.heights.map(y),[data.heights,top]);
  const tone=mode==='wind'?(v:number)=>speedRgb(bandValue(v,10)):mode==='moist'||mode==='low'?(v:number)=>humidityRgb(bandValue(v,10)):airTempRgb;
  const surface=terrain?.length?terrain:samples.flatMap((s,i)=>{const z=columns[i]?.surface?.z;return z==null?[]:[{km:s.km,z}];});
  const path=surface.map((p,i)=>`${i?'L':'M'}${x(p.km)},${y(p.z)}`).join(' ');
  const line850=columns.map((h,i)=>{const l=h?.levels.find(l=>l.p===850);return l?{x:xs[i]!,y:y(l.z)}:null;}).reduce((o,p,i,a)=>o+(p?`${i===0||!a[i-1]?'M':'L'}${p.x},${p.y} `:''),'');
  const label=mode==='theta'?'θw':mode==='temp'?'Temperatur':mode==='wind'?'Wind':mode==='low'?'Untere Schichten':'Wolken & Feuchte';
  return <Zoom><svg role="img" aria-label={`Strecken-Höhenschnitt: ${label}`} data-testid={`air-spatial-${mode}`} viewBox={`0 0 ${W} ${H}`} className="block h-full w-full">
    <defs><clipPath id={id}><rect x={L} y={T} width={W-L-R} height={H-T-B}/></clipPath><pattern id={`${id}-inv`} width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 10L10 0" stroke="#fde047"/></pattern></defs>
    <g clipPath={`url(#${id})`}>
      <FieldImage xs={xs} ys={ys} grid={data.value} tone={tone}/>
      {mode==='moist'||mode==='low'?<FieldImage xs={xs} ys={ys} grid={data.cloud} tone={()=>[241,245,249]} opacity={0.75}/>:null}
      <IsoLines xs={xs} ys={ys} grid={data.value} step={mode==='wind'?10:mode==='moist'||mode==='low'?10:mode==='theta'?2:5} labelStep={mode==='wind'?20:mode==='theta'?4:10} size={plain?18:13} {...(mode==='moist'||mode==='low'?{levels:[70,90]}:{})} halo/>
      {mode==='moist'||mode==='low'?<IsoLines xs={xs} ys={ys} grid={data.temp} step={mode==='low'?1:5} labelStep={mode==='low'?2:5} size={plain?18:13} {...(mode==='moist'?{levels:[0]}:{})} boldTone="#38bdf8"/>:null}
      {mode==='low'?data.profiles.flatMap((p,i)=>lowInversions(p).map(v=><rect key={`${i}-${v.base}`} x={xs[i]} y={y(v.top)} width={Math.max(1,(xs[i+1]??xs[i]!)-xs[i]!)} height={y(v.base)-y(v.top)} fill={`url(#${id}-inv)`}/>)):null}
      {columns.map((h,i)=>i%2===0?h?.levels.filter(l=>l.z<top&&[925,850,700,500,300].includes(l.p)).map(l=><Barb key={`${i}-${l.p}`} level={l} x={xs[i]!} py={()=>y(l.z)} halo/>):null)}
      {path?<path data-testid="air-spatial-terrain" d={`${path} L${x(surface.at(-1)!.km)},${H-B} L${x(surface[0]!.km)},${H-B} Z`} fill="#334155" stroke="#cbd5e1" strokeWidth="1.2"/>:null}
      <path data-testid="air-spatial-850" d={line850} fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="8 5"/>
    </g>
    {Array.from({length:top/1000+1},(_,i)=>i*1000).filter((_,i)=>!plain||i%2===0).map(z=><g key={z}><line x1={L} x2={W-R} y1={y(z)} y2={y(z)} stroke="currentColor" opacity="0.15"/><text x={L-8} y={y(z)+4} textAnchor="end" fill="currentColor" fontSize={plain?18:12}>{z}</text></g>)}
    <text x={L} y="16" fill="currentColor" fontSize={plain?18:12}>m ü. M. · 850 hPa – –</text>
    {sectionLabels(marks,samples.at(-1)?.km??1,W-L-R,plain).map(({mark:m,row})=><text key={m.name} x={L+(m.km/Math.max(1,samples.at(-1)?.km??1)*(W-L-R))} y={H-38+row*22} textAnchor={m===marks[0]?'start':m===marks.at(-1)?'end':'middle'} fontSize={plain?20:13} fill="currentColor">{m.name}</text>)}
  </svg></Zoom>;
}
