import CheckoutCard from '../components/CheckoutCard';
import CinematicText from '../components/CinematicText';
import JsonMorph from '../components/JsonMorph';
import {mix, p, pos, t} from '../motion';
import {C} from '../theme';
import {copy} from '../data';

export default function ApiChanges({f}: {f:number}) {
  const focus = t(f,210,248);
  const phase = p(f,231,336);
  const zoom = 1+.22*focus;
  return (
    <>
      <CheckoutCard f={f} style={{...pos(mix(155,-177,focus),234+27*focus),
        opacity:1-.67*focus,filter:'blur('+focus*8+'px)',
        transform:'perspective(2200px) rotateY('+(focus*10)+'deg) scale('+(1-.09*focus)+')'}}/>
      <JsonMorph f={f} phase={phase} annotation={t(f,330,342)}
        style={{...pos(mix(984,620,focus),mix(210,104,focus)),transform:'scale('+zoom+')'}}/>
      <CinematicText f={f} start={296} size={94} text={copy[1]} accent="changes." color={C.red}
        style={{...pos(620,864),opacity:1-t(f,382,390)}}/>
    </>
  );
}
