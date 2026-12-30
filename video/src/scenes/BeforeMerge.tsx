import {GitPullRequest,FileCode2} from 'lucide-react';
import {C,mono} from '../theme';
import {pos,p,t,mix,settle} from '../motion';
import CheckoutCard from '../components/CheckoutCard';
import PullRequestCard from '../components/PullRequestCard';
import Cursor from '../components/ProductCursor';
import Logo from '../components/LogoReveal';
import Camera from '../components/CameraRig';
import Title from '../components/CinematicText';
import {copy,workflow} from '../data';
export default function BeforeMerge({f}:{f:number}){
 const pull=t(f,622,652), reveal=t(f,674,697), rewind=p(f,602,628);
 const z=mix(1.45,1,pull), code=t(f,614,627)-t(f,639,652);
 return <>
 <Camera z={z} tilt={-5*(1-pull)} alpha={t(f,632,648)*(1-reveal)} focus={8*(1-pull)+12*reveal} y={60*reveal}>
 <div style={pos(180,178)}><PullRequestCard f={f} before hover={t(f,660,666)}/></div>
 <Cursor f={f} start={643} end={666} from={[1120,1210]} to={[451,752]}/>
 </Camera>
 <CheckoutCard f={f} wrong={1-rewind} alert={1-rewind} style={{...pos(mix(146,789,pull),mix(210,442,pull)),opacity:1-t(f,621,636),transform:'scale('+mix(1.18,.24,pull)+')',filter:'blur('+(8*pull)+'px)'}}/>
 <div style={{...pos(mix(1090,680,pull),455),opacity:code,fontFamily:mono,fontSize:54,display:'flex',alignItems:'center',background:C.panel,border:'2px solid #ffffff32',borderRadius:18,padding:'29px 42px',boxShadow:'0 30px 90px #000',gap:24}}>
 <GitPullRequest size={48}/><span>"total": <span style={{color:C.red}}>"12.99"</span></span></div>
 <div style={{...pos(0,0),width:1920,height:1080,opacity:reveal,background:'radial-gradient(ellipse 37% 29% at 49% 32%,#dfeaff21,transparent)'}}/>
 <Logo f={f} start={678} y={272} width={520}/>
 <Title f={f} start={692} text={copy[4]} size={102} accent="breaking" color={C.red} style={{...pos(0,408),width:1920,textAlign:'center'}}/>
 <div style={{...pos(240,653),width:1440,opacity:t(f,677,692),overflow:'hidden',borderRadius:20,border:'1px solid #ffffff38',background:'#0c0c0eee',boxShadow:'0 33px 80px #0008',transform:'translateY('+(1-settle(f,676,707-676))*75+'px)',fontFamily:mono}}>
 <div style={{padding:'20px 39px',fontSize:28,display:'flex',alignItems:'center',gap:16,color:C.sub,background:'#ffffff09',borderBottom:'1px solid #ffffff16'}}><FileCode2 size={32}/>.github/workflows/driftmap.yml</div>
 <div style={{fontSize:30,whiteSpace:'nowrap',padding:'27px 39px',overflow:'hidden'}}><span style={{color:C.sub}}>- uses: </span>{workflow[0].slice(8)}</div></div>
 </>
}
