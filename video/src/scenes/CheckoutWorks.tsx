import CheckoutCard from '../components/CheckoutCard';
import CinematicText from '../components/CinematicText';
import JsonMorph from '../components/JsonMorph';
import {mix, out, p, pos, t} from '../motion';
import {C} from '../theme';
import {copy} from '../data';

// The line starts at the total row and finishes at the checkout amount.
function Signal({f}: {f:number}) {
  const draw = t(f,96,121);
  const opacity = t(f,98,103) * (1 - .55*t(f,129,162));
  return (
    <svg style={{...pos(0,0),opacity}} width={1920} height={1080} fill="none">
      <path d="M984 580 H952 C911 580 938 530 897 530 H875"
        stroke="#dfe1e5" strokeWidth="2.5" pathLength={100}
        strokeDasharray="100 120" strokeDashoffset={110*(1-draw)} />
      <circle cx={984} cy={580} r={6} fill="#e7e9ec"/>
      <circle cx={875} cy={530} r={6*t(f,117,125)} fill="#e7e9ec"/>
    </svg>
  );
}

export default function CheckoutWorks({f}: {f:number}) {
  const push = t(f,-5,35);
  const arrive = t(f,32,81);
  const dock = t(f,62,99);
  const enter = out(f,85,105);
  const scale = mix(2.32 + push * .43,1.18,arrive) - .18*dock;
  const x = mix(180 - push * 155,537,arrive) - 382*dock;
  const y = mix(603 - push * 48,215,arrive) + 19*dock;
  const angle = -11*(1-arrive);
  return (
    <>
      <CheckoutCard f={f} style={{...pos(x,y),
        transform:'perspective(3000px) rotateZ('+angle+'deg) rotateX('+(53*(1-arrive))+'deg) scale('+scale+')',
        opacity: .57+.43*t(f,0,34)}}/>
      <JsonMorph f={f} style={{...pos(984 + 535*(1-enter),210 + 30*(1-enter)),
        opacity:t(f,85,96),filter:'blur('+(1-enter)*11+'px)',
        transform:'perspective(2450px) rotateY('+(-14*(1-enter))+'deg) scale('+(.92+.08*enter)+')'}}/>
      <Signal f={f}/>
      <CinematicText f={f} start={135} size={94} text={copy[0]} accent="works." color={C.silver}
        style={{...pos(155,849),opacity:1-p(f,207,210)}}/>
    </>
  );
}
