import type {CSSProperties} from 'react';
import {ArrowRight, LockKeyhole, ReceiptText} from 'lucide-react';
import {p, pos, t} from '../motion';
import {C, sans, mono} from '../theme';
import {v1} from '../data';
import PriceCounter from './PriceCounter';

type Props = {f: number; wrong?: number; alert?: number; style?: CSSProperties};

export default function CheckoutCard({f, wrong = 0, alert = 0, style}: Props) {
  const brightness = t(f, 24, 59);
  const key = 164 * p(f,-8,95) - 9 - 137 * t(f,95,286) + 60 * t(f,388,596);
  const edge = 'rgba(255,89,101,' + alert * .78 + ')';
  const gloss = 'radial-gradient(ellipse 37% 28% at ' + key + '% 0%, rgba(255,255,255,.95), transparent 100%)';
  return (
    <div style={{position: 'absolute', width: 720, height: 550, transformOrigin: '0 0',
      borderRadius: 39, padding: 2, boxSizing: 'border-box', color: C.ink, fontFamily: sans,
      background: gloss + ',linear-gradient(136deg,#a9afb5,#292a2b 34%,#202224 74%,#676b70)',
      boxShadow: '0 3px 0 #252629, 0 8px 0 #080808, 0 25px 28px #0009, 0 65px 100px #000b, 0 0 42px rgba(255,46,61,' + alert * .14 + ')',
      ...style}}>
      <div style={{position: 'relative', width: '100%', height: '100%', borderRadius: 37,
        overflow: 'hidden', background: '#060606', boxShadow: 'inset 0 0 0 2px ' + edge}}>
        <div style={{position:'absolute', inset:2, borderRadius:35, opacity:brightness,
          background: 'radial-gradient(ellipse 90% 100% at 8% -15%,#292a2b,transparent 85%),linear-gradient(155deg,#161718,#0a0a0b 66%)'}}/>
        <div style={{position:'absolute',inset:0,
          background:'linear-gradient(111deg,transparent '+(key-34)+'%,rgba(255,255,255,'+(.017+.12*(1-brightness))+') '+key+'%,transparent '+(key+16)+'%)'}}/>
        <div style={{position:'absolute', inset:0, opacity:brightness}}>
          <div style={{...pos(48,44), right:48, display:'flex', alignItems:'center', gap:18,
            fontSize:36, fontWeight:550, letterSpacing:'-.035em'}}>
            <ReceiptText size={39} strokeWidth={1.55} color={C.sub}/>
            Order summary
            <span style={{marginLeft:'auto',fontFamily:mono,fontSize:26,letterSpacing:0,color:C.sub}}>{v1.order_id}</span>
          </div>
          <div style={{...pos(48,126),right:48,height:1,background:'#ffffff28',boxShadow:'0 1px #000'}}/>
          <div style={{...pos(50,163),right:50,display:'flex',alignItems:'center',
            fontSize:33,color:C.sub,fontWeight:470,letterSpacing:'-.02em'}}>
            Total
            <span style={{marginLeft:'auto',fontFamily:mono,fontSize:26,letterSpacing:0}}>{v1.currency}</span>
          </div>
          <div style={{...pos(44,199), color:'#fbfbfb'}}>
            <PriceCounter wrong={wrong}/>
          </div>
          <div style={{...pos(48,408),right:48,height:90,borderRadius:17,background:'linear-gradient(#fff,#e6e7ea)',
            boxShadow:'0 3px 10px #0008,inset 0 -2px 0 #b4b5b7',color:'#0c0c0c',
            display:'flex',justifyContent:'center',gap:13,alignItems:'center',
            fontSize:32,fontWeight:610,letterSpacing:'-.025em'}}>
            <LockKeyhole size={28} strokeWidth={2.1}/>Pay now
            <ArrowRight size={30} style={{position:'absolute',right:28}}/>
          </div>
        </div>
      </div>
    </div>
  );
}
