import type {CSSProperties} from 'react';
import {out,p} from '../motion';
import {display,C} from '../theme';
type Props={f:number,start:number,text:string,size:number,accent?:string,color?:string,style?:CSSProperties};
export default function CinematicText({f,start,text,size,accent,color=C.silver,style}:Props){
 const hit=accent?text.indexOf(accent):-1;
 return <div style={{fontFamily:display,fontSize:size,letterSpacing:'-0.054em',lineHeight:1.08,fontWeight:600,color:C.ink,whiteSpace:'pre',...style}}>
 {Array.from(text,(ch,i)=>{
 const delay=start+i*.875, a=out(f,delay,delay+9),r=p(f,delay,delay+5);
 const lit=hit>=0 && i>=hit && i<hit+(accent?.length??0);
 return <span key={i} style={{display:'inline-block',color:lit?color:undefined,opacity:r,
 transform:a===1?undefined:'translate3d('+((1-a)*(7+i*.65))+'px,'+((1-a)*(lit?-.12:.14)*size)+'px,0)',
 filter:a===1?undefined:'blur('+((1-a)*9)+'px)'}}>{ch}</span>
 })}</div>
}
