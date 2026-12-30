import Terminal, {focus, lineY} from '../components/Terminal';
import {mix, out, pos, t} from '../motion';

export default function TerminalComparison({f}:{f:number}) {
  const enter = out(f,780,802);
  const unfold = t(f,853,884);
  const {start,row,total,summary}=focus(f);
  const zoom = mix(mix(1.07,1,unfold)+.31*start+.15*total,1.095,summary);
  const targetX = mix(mix(840,697,start),840,summary);
  const targetY = mix(mix(mix(116,450,unfold),lineY(row),start),lineY(2),summary);
  const screenY = mix(540-85*total,472,summary);
  return <div style={{...pos(960-targetX*zoom,screenY-targetY*zoom),
    transformOrigin:'0 0',transform:`perspective(3000px) translateY(${(1-enter)*57}px) rotateX(${(1-enter)*6}deg) scale(${zoom})`}}>
    <Terminal f={f}/>
  </div>;
}
