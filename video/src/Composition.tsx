import {AbsoluteFill,useCurrentFrame} from 'remotion';
import Stage from './lighting/Stage';
import {Focus} from './transitions/Focus';
import {boundaries} from './data';
import {sans} from './theme';
import Soundtrack from './audio/Soundtrack';
import CheckoutWorks from './scenes/CheckoutWorks';
import ApiChanges from './scenes/ApiChanges';
import WrongPrice from './scenes/WrongPrice';
import BeforeMerge from './scenes/BeforeMerge';
import TerminalComparison from './scenes/TerminalComparison';
import PullRequest from './scenes/PullRequest';
import DeveloperEcosystem from './scenes/DeveloperEcosystem';
import FinalResolution from './scenes/FinalResolution';
const shots=[CheckoutWorks,ApiChanges,WrongPrice,BeforeMerge,TerminalComparison,PullRequest,DeveloperEcosystem,FinalResolution];
export default function Film(){
 const f=useCurrentFrame();
 return <AbsoluteFill style={{background:'black',overflow:'hidden',fontFamily:sans,color:'white',fontSynthesis:'none'}}>
 <style>{'*{box-sizing:border-box}'}</style>
 <Stage f={f}/>
 {shots.map((Shot,i)=><Focus key={i} f={f} i={i}><Shot f={Math.max(boundaries[i],Math.min(f,boundaries[i+1]-1))}/></Focus>)}
 <Soundtrack/>
 </AbsoluteFill>
}
