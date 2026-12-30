import {CircleCheck} from 'lucide-react';
import {C,mono,sans} from '../theme';
import {t,p,pos,settle} from '../motion';
import JsonMorph from '../components/JsonMorph';
import CheckoutCard from '../components/CheckoutCard';
import Camera from '../components/CameraRig';
import Logo from '../components/LogoReveal';
import Title from '../components/CinematicText';
import {copy} from '../data';
export default function FinalResolution({f}:{f:number}){
 const land=settle(f,1620,28),pass=t(f,1668,1677),leave=t(f,1692,1717);
 return <>
 <Camera alpha={1-leave} x={60*(1-land)} z={1+.12*(1-land)-.24*leave} focus={12*leave}>
 <JsonMorph f={f} phase={1-p(f,1623,1666)} style={{...pos(155,189)}}/>
 <CheckoutCard f={f} wrong={1-p(f,1633,1667)} alert={1-pass} style={{...pos(1040,209)}}/>
 <div style={{...pos(0,843),width:1920,fontFamily:mono,fontSize:42,color:C.green,opacity:pass,display:'flex',gap:20,justifyContent:'center',alignItems:'center',transform:'translateY('+(1-pass)*20+'px)'}}><CircleCheck size={49}/> RESULT: PASS (exit 0)</div>
 </Camera>
 <div style={{...pos(0,0),height:1080,width:1920,background:'radial-gradient(ellipse 36% 48% at '+(37+t(f,1700,1760)*23)+'% 37%, #c0d4ed14,transparent)',opacity:leave}}/>
 <Logo f={f} start={1705} width={728} y={405}/>
 <Title text={copy[8]} f={f} start={1718} size={74} style={{...pos(0,564),width:1920,textAlign:'center',fontFamily:sans,fontWeight:520,letterSpacing:'-.04em'}}/>
 <div style={{...pos(0,692),width:1920,textAlign:'center',fontSize:40,fontFamily:sans,color:C.sub,letterSpacing:'-.025em',opacity:t(f,1722,1738)}}>{copy[9]}</div>
 </>
}
