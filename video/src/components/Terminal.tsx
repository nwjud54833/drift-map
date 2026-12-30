import {ArrowRight, SquareTerminal} from 'lucide-react';
import {command, report, typed} from '../data';
import {mix, out, p, pos, t} from '../motion';
import {C, mono, sans} from '../theme';

// The camera uses terminal-local coordinates. The layout never depends on the
// preceding frame, a measured DOM rectangle or a system font's line metrics.
export const lineY = (line:number) => 199 + line * 49;
export const cell = 35 * .6;
const indent = 54;
const first = indent + 4 * cell;
const gutter = 22;

export const focus = (f:number) => {
  const start = t(f,930,946);
  const second = t(f,990,1006);
  const total = t(f,1050,1074);
  const summary = t(f,1170,1182);
  return {start,second,total,summary, row:6+second+total};
};

// Only wrap substrings for colour. Every character, including spaces between
// columns, comes from the published CLI capture.
function PaintedLine({line, hot}:{line:string;hot:number}) {
  const runs = line.split(/(RESULT: FAIL \(exit 1\)|3 breaking|1 warning|0 safe|0 info|\[!!\] BREAKING|\[~ \] WARNING|\/\w+|Required field removed|Type changed|missing|absent)/g);
  return <>{runs.map((part,i) => {
    const path = part.startsWith('/');
    const verdict = part.startsWith('RESULT:');
    const error = verdict || part==='missing' || /breaking/i.test(part);
    const change = part==='Type changed' || part==='Required field removed';
    const color = error ? C.red : /warning/i.test(part) ? C.amber : path ? C.ink :
      part==='0 safe' ? C.green : part==='0 info' || part==='absent' ? '#a4a4a9' :
      change && hot>.55 ? C.ink : undefined;
    return <span key={i} style={{color, fontWeight:verdict||path?700:change?mix(450,620,hot):undefined,
      background:change?`linear-gradient(transparent 90%,rgba(255,89,101,${hot*.94}) 90%) left bottom / ${hot*100}% 100% no-repeat`:undefined}}>{part}</span>;
  })}</>;
}

// An editorial annotation grows out of the two type columns. It is separate
// from the recorded output so an arrow never changes the report's spacing.
function TypeShift({f}:{f:number}) {
  const open = out(f,1071,1087);
  const close = t(f,1164,1176);
  const arrow = t(f,1077,1088);
  const string = out(f,1083,1097);
  if (open===0 || close===1) return null;
  return <div style={{...pos(first-gutter,lineY(8)+35),width:1160,height:180,
    opacity:open*(1-close),transform:`translateY(${12*(1-open)-10*close}px)`}}>
    <svg width={1160} height={58} style={pos(0,0)} fill="none">
      <path d="M883 0 V12 Q883 24 871 24 H262 Q250 24 250 36 V48"
        stroke="#919397" strokeWidth={1.6} pathLength={100} strokeDasharray="100 120" strokeDashoffset={100*(1-open)}/>
      <path d="M1051 0 V12 Q1051 24 1039 24 H914 Q902 24 902 36 V48"
        stroke={C.red} strokeWidth={1.6} pathLength={100} strokeDasharray="100 120" strokeDashoffset={100*(1-arrow)}/>
    </svg>
    <div style={{...pos(0,50),display:'flex',alignItems:'center',justifyContent:'center',gap:54,width:'100%',height:116,
      color:C.ink,fontSize:90,letterSpacing:'-.055em',fontWeight:510}}>
      <span style={{width:432,textAlign:'center',opacity:open}}>number</span>
      <ArrowRight size={104} strokeWidth={1.3} color={C.sub} style={{opacity:arrow,transform:`translateX(${-24*(1-arrow)}px)`}}/>
      <span style={{width:432,textAlign:'center',color:C.red,opacity:string,filter:`blur(${(1-string)*8}px)`,
        transform:`translateX(${(1-string)*28}px)`}}>string</span>
    </div>
  </div>;
}

export default function Terminal({f}:{f:number}) {
  const expanding=t(f,853,884);
  const promptSize=mix(45,35,expanding);
  const {start,row,total,summary}=focus(f);
  const selection=start*(1-summary);
  const shine=12+76*p(f,780,1199);
  const n=typed(f);
  return <section style={{position:'relative',width:1680,height:mix(232,900,expanding),overflow:'hidden',
    background:`linear-gradient(128deg,#292a2b 0%,#131415 10%,#0c0d0e 43%,#090a0b 90%,#101112)`,
    boxSizing:'border-box',borderRadius:26,fontFamily:mono,color:'#ececee',fontSize:35,fontWeight:450,
    fontVariantLigatures:'none',whiteSpace:'pre',
    boxShadow:'0 55px 110px #000b,0 12px 25px #0009,0 3px 0 #434447,0 7px 0 #171819,inset 0 0 0 1.5px #ffffff3d'}}>
    <div style={{...pos(0,0),width:'100%',height:74,borderBottom:'1px solid #ffffff23',fontFamily:sans,
      background:'linear-gradient(#ffffff13,#ffffff04)',display:'flex',alignItems:'center',justifyContent:'center',
      gap:12,fontSize:28,fontWeight:520,color:C.sub}}>
      <div style={{...pos(36,28),display:'flex',gap:12}}>{[0,1,2].map(i=><div key={i} style={{
        width:18,height:18,borderRadius:18,background:'linear-gradient(#bcbec1,#737477)',boxShadow:'0 1px 2px #000',opacity:.82-i*.16}}/>)}</div>
      <SquareTerminal size={28} strokeWidth={1.7}/>Terminal
    </div>
    <div style={{...pos(25,0),height:2,width:1630,background:`radial-gradient(ellipse 23% 3px at ${shine}% 0%,#fff,transparent)`}}/>
    <div style={{...pos(indent,mix(113,93,expanding)),fontSize:promptSize,lineHeight:1.35,opacity:1-.72*start,
      display:'flex',alignItems:'center',fontWeight:520}}>
      <span style={{color:'#aaabae'}}>{'$ '}</span>{command.slice(0,n)}
      {f<860 && <span style={{width:promptSize*.5,height:promptSize*1.1,background:C.ink,marginLeft:4}}/>}
    </div>
    <div style={{...pos(first-gutter,lineY(row)-24),height:48,width:1162,opacity:selection,
      background:`linear-gradient(90deg,#ff59651f,rgba(255,89,101,${.09+total*.065}),#ff596509)`,
      boxShadow:'inset 4px 0 #ff5965',borderRadius:3}}/>
    {report.map((line,i)=>{
      const arrival=out(f,860+i*4,871+i*4);
      if (!line || arrival<=0) return null;
      const distance=Math.abs(i-row);
      const hot=Math.max(0,1-distance)*selection;
      const summaryFocus=i===2?1:0;
      const dim=Math.max(0,start-hot-summary*summaryFocus);
      const focusedArea=Math.max(0,1-distance);
      const haze=dim*(1-focusedArea)*(.5+2.25*total)*(1-summary);
      const opacity=arrival*(1-dim*(.61+.27*total+.10*(i>8?total:0)));
      return <div key={i} style={{...pos(indent,lineY(i)-24),lineHeight:'48px',
        transform:`translateY(${(1-arrival)*12}px)`,color:[0,1,5,11].includes(i)?'#b6b7b9':'#eaebed',
        opacity:opacity*(i===2?1-selection:1),filter:arrival<1||haze>0?`blur(${(1-arrival)*4+haze}px)`:undefined}}>
        <PaintedLine line={line} hot={hot}/>
      </div>;
    })}
    <TypeShift f={f}/>
  </section>;
}
