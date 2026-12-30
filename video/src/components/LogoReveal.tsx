import {Img,staticFile} from 'remotion';
import {pos,settle,t} from '../motion';
import {sans} from '../theme';
export default function LogoReveal({f,start,x=960,y=430,width=640}:{f:number,start:number,x?:number,y?:number,width?:number}){
 const a=settle(f,start,24), b=t(f,start+4,start+21);
 return <div style={{...pos(x-width/2,y-width*.14),height:width*.28,width,display:'flex',alignItems:'center',justifyContent:'center',gap:width*.005}}>
 <Img style={{width:width*.31,opacity:a,transform:'perspective(800px) rotateY('+(1-a)*-68+'deg) translateX('+(1-b)*width*.33+'px) scale('+(.72+.28*a)+')'}} src={staticFile('branding/driftmap-icon.svg')}/>
 <div style={{fontFamily:sans,letterSpacing:'-.056em',fontSize:width*.164,fontWeight:650,clipPath:'inset(0 '+(100-100*b)+'% 0 0)',transform:'translateX('+(-18*(1-b))+'px)'}}>DriftMap</div>
 </div>
}
