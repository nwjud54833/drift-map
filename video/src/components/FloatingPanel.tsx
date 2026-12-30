import type {ReactNode} from 'react';
import {pos} from '../motion';
export default function FloatingPanel({children,width,height,x,y}:{children:ReactNode,width:number,height:number,x:number,y:number}){
 return <div style={{...pos(x,y),width,height,borderRadius:24,background:'#090909',border:'2px solid #ffffff31',overflow:'hidden',boxShadow:'inset 0 1px #ffffff20,0 5px 0 #161618,0 48px 102px #000b'}}>{children}</div>
}
