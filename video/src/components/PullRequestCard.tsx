import type {CSSProperties} from 'react';
import {Bot, Check, ChevronDown, CircleCheck, CircleX, Clock3, Ellipsis, GitBranch, GitMerge, GitPullRequest, LockKeyhole} from 'lucide-react';
import {checkFail, commentRows, prTitle} from '../data';
import {mix, out, pos, t} from '../motion';
import {C, mono, sans} from '../theme';

const github = {bg:'#0d1117',border:'#3d444d',muted:'#aab3bd',ink:'#f0f6fc',success:'#3fb950',action:'#238636'};
const code:CSSProperties = {fontFamily:mono,background:'#656c7633',borderRadius:6,padding:'1px 7px',fontSize:'.91em'};
const flex:CSSProperties = {display:'flex',alignItems:'center'};
const columns = ['Severity','Path','Change','Baseline','Candidate','Explanation'];

function Review({f}:{f:number}) {
  const arrive = out(f,1205,1224);
  const scroll = t(f,1240,1263);
  const highlight = t(f,1264,1272);
  const impact = t(f,checkFail,checkFail+13);
  return <div style={{...pos(84,122),width:1392,height:376,boxSizing:'border-box',
    borderRadius:15,border:'2px solid '+github.border,overflow:'hidden',background:github.bg,
    transform:`translateY(${(1-arrive)*38}px)`,opacity:arrive}}>
    <div style={{...flex,height:60,padding:'0 24px',background:'#151b23',gap:13,
      borderBottom:'1px solid '+github.border,color:github.muted,fontSize:27}}>
      <Bot size={31}/><b style={{color:github.ink,fontWeight:600}}>github-actions</b>
      <span style={{borderRadius:22,border:'1px solid #545d69',padding:'0 10px',fontSize:22}}>bot</span>
      commented<Ellipsis size={32} style={{marginLeft:'auto'}}/>
    </div>
    <div style={{height:311,overflow:'hidden',position:'relative'}}>
      <div style={{...pos(26,12),width:1336,fontSize:29,lineHeight:1.28,whiteSpace:'nowrap',
        transform:`translateY(${-208*scroll}px)`}}>
        <div style={{fontWeight:650,fontSize:41,height:61,letterSpacing:'-.025em',
          borderBottom:'1px solid '+github.border,boxSizing:'border-box'}}>DriftMap contract review</div>
        <div style={{...pos(0,72)}}>
          <b style={{color:C.red}}>FAIL</b> · fail on <span style={code}>breaking</span> · response contract
        </div>
        <div style={pos(0,122)}>Baseline: <span style={code}>order.v1.json</span> (1 sample)</div>
        <div style={pos(0,158)}>Candidate: <span style={code}>order.v2.json</span> (1 sample)</div>
        <div style={{...pos(0,204),fontSize:32}}>
          <b style={{color:C.red}}>3 breaking</b> · <span style={{color:C.amber}}>1 warning</span> · 0 safe · 0 info
        </div>
        {/* The GitHub table is horizontally scrollable. Its first five columns
            are visible in this crop, with the long Explanation column beyond it. */}
        <div style={{...pos(0,259),width:1336,overflow:'hidden',borderRadius:5,
          boxShadow:'0 0 0 1px '+github.border}}>
          {[columns,...commentRows].map((cells,j)=>{
            const active=cells[1]==='/total';
            const accent=cells[0]==='WARNING'?C.amber:C.red;
            return <div key={j} style={{display:'grid',gridTemplateColumns:'202px 254px 438px 210px 232px 2200px',
              height:46,fontSize:28,boxSizing:'border-box',fontWeight:j===0?640:440,
              background:active?`rgba(255,89,101,${highlight*(.15-.05*impact)})`:j%2===0?'#151b23':github.bg,
              borderTop:j===0?undefined:'1px solid '+github.border,
              boxShadow:active?`inset 4px 0 rgba(255,89,101,${highlight})`:undefined}}>
              {cells.map((cell,k)=><div key={k} style={{...flex,paddingLeft:16,
                opacity:j!==0&&!active?1-.3*highlight:1,borderRight:'1px solid '+github.border,
                color:j!==0&&(k===0||(active&&k===4))?accent:github.ink}}>
                {k===1 && j!==0?<span style={code}>{cell}</span>:cell}
              </div>)}
            </div>;
          })}
        </div>
      </div>
    </div>
  </div>;
}

function Passed() {
  return <div style={{...pos(84,145),width:1392,height:330,boxSizing:'border-box',
    border:'2px solid '+github.border,borderRadius:16,overflow:'hidden'}}>
    {['All checks have passed','No conflicts with base branch'].map((title,i)=>
      <div key={title} style={{...flex,gap:30,height:163,boxSizing:'border-box',
        borderTop:i?'1px solid '+github.border:undefined,padding:'0 42px',fontSize:41,
        fontWeight:550,letterSpacing:'-.018em',background:i?github.bg:'#121a20'}}>
        {i===0?<CircleCheck size={58} color={github.success} strokeWidth={1.8}/>:<GitMerge size={58} color={github.success} strokeWidth={1.8}/>}
        {title}
        {i===0?<ChevronDown size={38} style={{marginLeft:'auto',color:github.muted}}/>:
          <Check size={37} color={github.success} style={{marginLeft:'auto'}}/>}
      </div>)}
  </div>;
}

export default function PullRequestCard({f,before=false,hover=0}:{f:number;before?:boolean;hover?:number}) {
  const failed=!before && f>=checkFail;
  const impact=out(f,checkFail,checkFail+13);
  const glow=failed?1-t(f,checkFail,checkFail+24):0;
  const color=failed?C.red:C.amber;
  return <section style={{position:'relative',width:1560,height:700,overflow:'hidden',boxSizing:'border-box',
    background:'linear-gradient(144deg,#1b2026,#0d1117 36%,#0b0f15)',fontFamily:sans,
    color:github.ink,borderRadius:24,whiteSpace:'nowrap',
    boxShadow:`inset 0 0 0 1.5px ${github.border},inset 0 2px 0 #ffffff50,0 4px 0 #262b31,0 42px 100px #000b,0 16px 64px rgba(255,89,101,${glow*.18})`}}>
    <div style={{...pos(84,32),...flex,width:1392,height:66,gap:25}}>
      <span style={{...flex,background:'#238636',color:'#fff',borderRadius:40,padding:'10px 22px',gap:11,fontSize:28,fontWeight:550}}>
        <GitPullRequest size={29}/>Open
      </span>
      <span style={{fontSize:46,fontWeight:590,letterSpacing:'-.034em'}}>{prTitle}</span>
      <span style={{...flex,marginLeft:'auto',gap:12,color:'#88bdff',background:'#388bfd23',fontFamily:mono,fontSize:27,
        padding:'7px 17px',borderRadius:9}}><GitBranch size={25}/>main</span>
    </div>
    {before?<Passed/>:<Review f={f}/>}
    <div style={{...pos(84,530),...flex,height:88,width:378,boxSizing:'border-box',borderRadius:13,
      fontSize:31,fontWeight:620,justifyContent:'space-between',color:before?'#fff':'#b8bec7',
      background:before?github.action:'#262c35',opacity:before?1:failed?.60:.81,
      boxShadow:`inset 0 0 0 1.5px #ffffff24,0 2px 5px #0006,inset 0 0 0 60px rgba(255,255,255,${.1*hover})`}}>
      <div style={{width:310,textAlign:'center'}}>Merge pull request</div>
      <span style={{...flex,justifyContent:'center',width:68,height:88,borderLeft:'1px solid #ffffff35'}}><ChevronDown size={32}/></span>
    </div>
    {!before && <div style={{...pos(500,523),...flex,height:102,width:976,gap:20,
      color,background:`linear-gradient(90deg,rgba(255,89,101,${.15*glow}),transparent)`,borderRadius:12}}>
      {failed?<CircleX size={52} style={{transform:`scale(${mix(1.21,1,impact)})`}}/>:
        <Clock3 size={49} style={{transform:`rotate(${mix(-30,60,t(f,1210,1319))}deg)`}}/>}
      <div style={{lineHeight:1.23}}>
        <div style={{fontWeight:630,fontSize:33,color:github.ink}}>DriftMap contract review</div>
        <div style={{fontWeight:500,fontSize:30}}>{failed?'Required check failed.':'Required check pending'}</div>
      </div>
      <div style={{...flex,gap:12,marginLeft:'auto',fontWeight:590,fontSize:32,letterSpacing:'-.025em',
        opacity:failed?1:0,transform:`translateX(${14*(1-impact)}px)`}}><LockKeyhole size={35}/>Merging is blocked</div>
    </div>}
    <div style={{...pos(0,661),width:1560,height:52,opacity:.65,background:
      `radial-gradient(ellipse 55% 100% at ${mix(15,89,t(f,1200,1439))}% 100%,${failed?'#ff596527':'#ffffff1c'},transparent)`}}/>
  </section>;
}
