import type {ReactNode} from 'react';
import {boundaries} from '../data';
import CameraRig from '../components/CameraRig';
import {t} from '../motion';
export const directions=[[0,0],[-54,.045],[58,.05],[0,-.065],[-42,.04],[0,-.06],[-84,0],[-75,0]];
export function Focus({f,i,children}:{f:number,i:number,children:ReactNode}){
 const start=boundaries[i],end=boundaries[i+1];
 if(f<start-6 || f>=end+6)return null;
 const enter=i>0?1-t(f,start-6,start+6):0;
 const exit=i<7?t(f,end-6,end+6):0;
 const [dx,dz]=directions[i], [ex,ez]=directions[i+1]??[0,0];
 const alpha=1-enter-exit;
 return <CameraRig x={ex*exit-dx*enter} z={1+ez*exit-dz*enter} alpha={Math.min(1,alpha*1.17)} focus={14*(enter+exit)}>{children}</CameraRig>
}
