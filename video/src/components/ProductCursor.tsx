import {p,pos,t} from '../motion';
export default function ProductCursor({f,start,end,from,to,click}:{f:number,start:number,end:number,from:[number,number],to:[number,number],click?:number}){
 const u=t(f,start,end), bend=4*u*(1-u), press=click===undefined?0:p(f,click-3,click)-t(f,click,click+6);
 return <svg viewBox="0 0 72 88" width="82" height="100" style={{...pos(from[0]+u*(to[0]-from[0])-bend*86-5,from[1]+u*(to[1]-from[1])-bend*28-5),filter:'drop-shadow(0 5px 5px #000a)',transformOrigin:'5px 5px',transform:'scale('+(1-press*.16)+')',zIndex:30}}>
 <path d="M4 4 L62 43 L37 46 L52 77 L38 84 L23 52 L5 70 Z" fill="white" stroke="black" strokeWidth="4" strokeLinejoin="round"/></svg>
}
