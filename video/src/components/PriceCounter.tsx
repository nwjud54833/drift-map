import {p, t} from '../motion';
import {sans} from '../theme';
import {v1, v2} from '../data';

// Coercion happens in this example checkout, never in DriftMap.
const dollars = (value: number | string) => (Number(value) / 100).toFixed(2);
const before = dollars(v1.total);
const after = dollars(v2.total).padStart(before.length, ' ');

function Wheel({index, wrong}: {index: number; wrong: number}) {
  const start = Number(before[index]);
  const end = Number(after[index]);
  const steps = (start - end + 10) % 10;
  const shift = p(wrong, index * .031, .73 + index * .0675);
  const travel = t(shift, 0, 1);
  const blur = 4 * travel * (1 - travel) * Math.min(7, steps * 1.1);
  return (
    <span style={{width: '.612em', display: 'block', overflow: 'hidden', height: '1.12em',
      opacity: after[index] === ' ' ? 1 - t(wrong, .08, .45) : 1}}>
      <span style={{display: 'block', transform: 'translateY(' + ((travel - 1) * steps * 1.12) + 'em)',
        filter: blur > .025 ? 'blur(' + blur + 'px)' : undefined}}>
        {Array.from({length: steps + 1}, (_, i) =>
          <span key={i} style={{display: 'block', textAlign: 'center', height: '1.12em'}}>
            {(start - steps + i + 10) % 10}
          </span>)}
      </span>
    </span>
  );
}

export default function PriceCounter({wrong, size = 175}: {wrong: number; size?: number}) {
  return (
    <div style={{display: 'flex', alignItems: 'center', fontFamily: sans, fontSize: size,
      fontWeight: 570, fontVariantNumeric: 'tabular-nums', lineHeight: 1.12, whiteSpace: 'nowrap'}}>
      <span style={{width: '.58em', textAlign: 'center',
        transform: 'translateX(' + (.612 * t(wrong, .20, .83)) + 'em)'}}>$</span>
      {Array.from(before, (c, index) => c === '.'
        ? <span key={index} style={{width: '.24em', textAlign: 'center'}}>.</span>
        : <Wheel key={index} wrong={wrong} index={index}/>)}
    </div>
  );
}
