import {AbsoluteFill} from 'remotion';
import {p,t,pos} from '../motion';
export default function Stage({f}:{f:number}){
 const a=p(f,0,1800), key=22+48*a-19*t(f,596,751)+10*t(f,1700,1748);
 return <AbsoluteFill style={{background:'#000',overflow:'hidden'}}>
 <AbsoluteFill style={{opacity:.32+.68*t(f,18,62),background:'radial-gradient(ellipse 78% 89% at '+key+'% -10%,#343638 0%,#131417 44%,#030303 89%)'}}>
 {[0,1,2].map((i)=><div key={i} style={{...pos(-420+i*1140-a*(i+1)*89,-540),width:1240,height:2260,
 transform:'rotate(27deg)',borderLeft:'1px solid #ffffff12',
 background:'linear-gradient(90deg,#ffffff0e 0%, transparent 14%,#0002 88%,#0008)',boxShadow:'-70px 0 160px #0006'}}/>)}
 <div style={{...pos(-330,930),width:2550,height:420,transform:'perspective(960px) rotateX(65deg) rotateZ(-4deg)',transformOrigin:'50% 0',
 background:'radial-gradient(ellipse 49% 62% at '+(76-key*.54)+'% 0%,#91989e33,transparent),linear-gradient(#131416,#000)',borderTop:'2px solid #ffffff13'}}/>
 <AbsoluteFill style={{background:'radial-gradient(ellipse at 50% 50%,transparent 46%,#0007 99%)'}}/>
 </AbsoluteFill></AbsoluteFill>
}
