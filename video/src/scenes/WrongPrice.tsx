import {CodeXml} from 'lucide-react';
import CheckoutCard from '../components/CheckoutCard';
import CinematicText from '../components/CinematicText';
import JsonMorph from '../components/JsonMorph';
import {mix, p, pos, t} from '../motion';
import {C, mono} from '../theme';
import {copy, v2} from '../data';

export default function WrongPrice({f}: {f:number}) {
  const focus = t(f,390,419);
  const code = t(f,403,421);
  const wrong = p(f,423,465);
  const alert = t(f,463,475);
  const pull = t(f,390,427);
  const settle = t(f,438,465);
  const scale = mix(.91,1.10,pull) + .08*settle;
  const leave = 1 - t(f,584,600);
  const words = copy[3].split(' ');
  return (
    <>
      <JsonMorph f={f} phase={1} annotation={1} style={{
        ...pos(620+690*focus,104+54*focus),transform:'scale('+(1.22-.23*focus)+')',
        opacity:1-focus,filter:'blur('+12*focus+'px)'}}/>
      <CheckoutCard f={f} wrong={wrong} alert={alert} style={{
        ...pos(mix(-177,175,pull)-29*settle,mix(261,232,pull)-22*settle),
        opacity:.33+.67*focus,filter:'blur('+8*(1-focus)+'px)',
        transform:'perspective(2200px) rotateY('+(10*(1-focus))+'deg) scale('+scale+')'}}/>
      <div style={{...pos(1067,0),width:755,height:1080,opacity:leave,
        transform:'translateX('+(1-leave)*110+'px)'}}>
        <div style={{...pos(0,668),fontFamily:mono,whiteSpace:'nowrap',
          opacity:code,transform:'translateY('+(1-code)*22+'px)'}}>
          <div style={{display:'flex',gap:15,alignItems:'center',color:C.sub,fontSize:28}}>
            <CodeXml size={34} strokeWidth={1.6}/> Checkout code
          </div>
          <div style={{marginTop:16,fontSize:39,color:C.sub}}>
            (<span style={{color:C.ink}}>{JSON.stringify(v2.total)}</span> / <span style={{color:'#f0d7aa'}}>100</span>).toFixed(2)
          </div>
        </div>
        <CinematicText f={f} start={475} size={77} text={copy[2]} style={{...pos(0,256)}}/>
        <CinematicText f={f} start={498} size={110} text={words.slice(0,2).join(' ')} style={{...pos(-4,359)}}/>
        <CinematicText f={f} start={506} size={110} text={words.slice(2).join(' ')} accent="wrong" color={C.red}
          style={{...pos(-4,471)}}/>
      </div>
    </>
  );
}
