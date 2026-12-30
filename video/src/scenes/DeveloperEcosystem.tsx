import {Activity,List,Box,FileCode2} from 'lucide-react';
import {Img,staticFile} from 'remotion';
import Camera from '../components/CameraRig';
import Panel from '../components/FloatingPanel';
import Cursor from '../components/ProductCursor';
import Terminal from '../components/Terminal';
import Title from '../components/CinematicText';
import {copy,radar,workflow,filters} from '../data';
import {C,mono} from '../theme';
import {t,pos,p} from '../motion';
function Workbench({f}:{f:number}){
 const press=t(f,1459,1462)-t(f,1462,1469);
 return <Panel width={1610} height={628} x={155} y={98}>
 <div style={{display:'flex',padding:'27px 45px',alignItems:'center',gap:18,fontSize:42,fontWeight:550}}><Activity size={46}/> Diff Radar
 <span style={{marginLeft:'auto',background:'white',color:'black',fontSize:27,padding:'10px 18px',borderRadius:9}}><List/> Table</span><span style={{fontSize:27,color:C.sub}}><Box/> 3D graph</span></div>
 <div style={{margin:'0 46px',height:10,background:'linear-gradient(90deg,#f43f5e 74.9%,#000 75%,#f59e0b 75.2%)',borderRadius:10}}/>
 <div style={{display:'flex',padding:'23px 46px',gap:20}}>{filters.map((v,i)=><div key={v} style={{borderRadius:9,color:[C.ink,C.red,C.amber,C.green,C.sub][i],fontFamily:mono,fontSize:26,padding:'8px 20px',border:'1px solid #ffffff2a',background:i?'transparent':'#ffffff14'}}>{v}</div>)}</div>
 {['Path|Classification|Type shift'.split('|'),...radar].map((row,i)=><div key={i} style={{display:'grid',gridTemplateColumns:'35% 39% 26%',alignItems:'center',padding:'0 46px',fontFamily:mono,fontSize:i?31:24,height:i?86:56,borderTop:'1px solid #ffffff15',textTransform:i?'none':'uppercase',color:i?C.ink:C.sub,background:i===3?'rgba(255,89,101,'+(.12*t(f,1452,1459)+press*.09)+')':'transparent'}}>
 {row.map((s,j)=><div key={s} style={{textAlign:j===2?'right':'left',color:i&&j===1?(i===4?C.amber:C.red):undefined}}>{s}</div>)}</div>)}
 <Cursor f={f} start={1437} end={1459} from={[955,1090]} to={[391,473]} click={1462}/>
 </Panel>
}
function Actions({f}:{f:number}){
 return <Panel x={175} y={99} width={1570} height={620}>
 <div style={{display:'flex',alignItems:'center',gap:20,padding:'29px 54px',fontFamily:mono,fontSize:32,background:'#ffffff09',borderBottom:'1px solid #ffffff20'}}><FileCode2 size={39}/>.github/workflows/driftmap.yml</div>
 {workflow.map((line,i)=><div key={line} style={{fontFamily:mono,fontSize:i===0?32:41,whiteSpace:'pre',display:'flex',alignItems:'center',height:81,background:i===4?'rgba(255,89,101,'+t(f,1536,1553)*.12+')':'transparent'}}>
 <span style={{color:'#777',width:110,textAlign:'center',fontSize:28,flexShrink:0}}>{i+1}</span>
 <span style={{color:i===4?C.red:'#ecf0f5'}}>{line.slice(0,line.indexOf(':')+1)}</span><span style={{color:C.sub}}>{line.slice(line.indexOf(':')+1)}</span>
 </div>)}</Panel>
}
export default function DeveloperEcosystem({f}:{f:number}){
 const cards=[<Workbench f={f}/>,<div style={{...pos(120,45),height:700,width:1680,overflow:'hidden',maskImage:'linear-gradient(black 88%, transparent)'}}><Terminal f={925}/></div>,<Actions f={f}/>,
 <Panel width={1580} height={610} x={170} y={105}><Img src={staticFile('product/commands.png')} style={{width:2300,transform:'translate(-'+(544+p(f,1574,1620)*70)+'px,-2px)'}}/></Panel>];
 return <>
 {cards.map((card,i)=>{
 const a=1440+45*i, b=a+45;
 if(f<a-7||f>=b+7)return null;
 const incoming=i===0?0:1-t(f,a-7,a+7),exiting=i===3?0:t(f,b-7,b+7),k=incoming-exiting;
 return <Camera key={i} x={k*1390} y={-Math.abs(k)*50} pan={-k*16} z={.94+.055*p(f,a,b)+.37*exiting-.24*incoming} focus={Math.abs(k)*11} alpha={1-Math.abs(k)**1.8} anchor="50% 37%">{card}</Camera>
 })}
 <div style={{...pos(0,747),width:1920,height:333,background:'linear-gradient(transparent,#030303e6 36%)'}}/>
 {copy.slice(6,8).map((s,i)=><Title key={s} text={s} f={f} start={1440+i*11} size={82} style={{...pos(0,782+i*89),textAlign:'center',width:1920}}/>)}
 </>
}
