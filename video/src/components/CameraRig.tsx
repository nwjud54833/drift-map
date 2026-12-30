import type {ReactNode} from 'react';
import {pos} from '../motion';
type Rig={children:ReactNode,x?:number,y?:number,z?:number,tilt?:number,pan?:number,focus?:number,alpha?:number,anchor?:string};
export default function CameraRig({children,x=0,y=0,z=1,tilt=0,pan=0,focus=0,alpha=1,anchor='50% 50%'}:Rig){
 if(alpha<=0)return null;
 return <div style={{...pos(0,0),width:1920,height:1080,opacity:alpha,transformOrigin:anchor,
 filter:focus>0.04?'blur('+focus+'px)':undefined,
 transform:'translate3d('+x+'px,'+y+'px,0) perspective(3000px) rotateX('+tilt+'deg) rotateY('+pan+'deg) scale('+z+')'}}>{children}</div>
}
