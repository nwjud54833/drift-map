import type {CSSProperties, ReactNode} from 'react';
import {ArrowRight, FileJson2} from 'lucide-react';
import {pos, t} from '../motion';
import {C, mono} from '../theme';
import {v1, v2} from '../data';

type Props = {f: number; phase?: number; annotation?: number; style?: CSSProperties};
const keyInk = '#f2f2f3';
const valueInk = '#b8c9d6';
const numberInk = '#f0d7aa';
const char = 25.2;
const line = 68;
const oldValue = String(v1.total);
const newValue = v2.total;
const keyBefore = Object.keys(v1)[3];
const keyAfter = Object.keys(v2)[2];

function Row({children,row,style}: {children: ReactNode; row: number; style?: CSSProperties}) {
  return <div style={{...pos(49,132), transform:'translateY(' + row * line + 'px)',
    lineHeight:line+'px',whiteSpace:'pre',...style}}>{children}</div>;
}

function Token({x,children,style}: {x:number; children:ReactNode; style?:CSSProperties}) {
  return <span style={{...pos(0,0),transform:'translateX(' + (x*char) + 'px)',...style}}>{children}</span>;
}

export default function JsonMorph({f, phase=0, annotation=0, style}: Props) {
  const strike = t(phase,.015,.115);
  const removed = t(phase,.085,.23);
  const lift = t(phase,.12,.34);
  const rename = t(phase,.36,.56);
  const renameOut = t(phase,.33,.47);
  const renameIn = t(phase,.42,.60);
  const decimal = t(phase,.62,.80);
  const pad = t(phase,.72,.92);
  const quotes = t(phase,.80,.997);
  const newFile = t(phase,.02,.13);
  const highlight = t(f,91,105);
  const numberColor = 'color-mix(in srgb,' + numberInk + ', ' + valueInk + ' ' + quotes*100 + '%)';
  const quoteStyle: CSSProperties = {opacity:quotes,color:C.red,fontWeight:700,
    filter:quotes > 0 && quotes < 1 ? 'blur('+ (1-quotes)*5+'px)' : undefined};
  const syntax: CSSProperties = {color:keyInk};
  return (
    <div style={{position:'absolute',width:790,height:590,transformOrigin:'0 0',
      background:'linear-gradient(132deg,#1b1c1e,#0c0d0e 49%,#0b0b0c)',
      fontFamily:mono,fontWeight:450,fontSize:42,color:'#a1a6ab',
      boxShadow:'0 1px 0 #ffffff2a inset, 0 0 0 1.5px #434445, 0 8px 8px #0007, 0 48px 96px #000c',
      borderRadius:28,overflow:'hidden',...style}}>
      <div style={{...pos(0,0),width:'100%',height:103,borderBottom:'1px solid #ffffff24',
        background:'#ffffff03',display:'flex',alignItems:'center',paddingLeft:48,gap:18,
        fontSize:30,fontWeight:480,color:'#e7e8e9'}}>
        <FileJson2 size={37} strokeWidth={1.55} color={C.sub}/>
        <span>order.v<span style={{display:'inline-block',position:'relative'}}>
          <span style={{display:'inline-block',opacity:1-newFile,transform:'translateY('+(-16*newFile)+'px)'}}>1</span>
          <span style={{...pos(0,0),opacity:newFile,transform:'translateY('+(16*(1-newFile))+'px)'}}>2</span>
        </span>.json</span>
      </div>
      <Row row={0}>{'{'}</Row>
      <Row row={1}>
        <span style={syntax}>{'  "order_id"'}</span>{': '}
        <span style={{color:valueInk}}>{JSON.stringify(v1.order_id)}</span>,
      </Row>
      <Row row={2} style={{opacity:1-removed, transform:'translate('+(-58*removed)+'px,'+(line*2)+'px)',
        filter:removed>0 && removed<1 ? 'blur('+removed*4+'px)' : undefined}}>
        <span style={syntax}>{'  "currency"'}</span>{': '}
        <span style={{color:valueInk}}>{JSON.stringify(v1.currency)}</span>,
        <span style={{...pos(char*2,34),height:3,background:C.red,width:char*18,transformOrigin:'left',transform:'scaleX('+strike+')'}}/>
      </Row>
      <Row row={3-lift}>
        <span style={syntax}>{'  "total"'}</span>{': '}
        <span style={{...pos(11*char-9,5),height:58,width:(4+decimal+2*pad)*char+18,
          borderRadius:9,opacity:highlight,background:'rgba(255,255,255,.09)',
          boxShadow:'inset 0 0 0 1px #ffffff2c, inset 0 -2px rgba(255,89,101,'+quotes*.83+')'}}/>
        <Token x={11-(1-quotes)*.6} style={quoteStyle}>"</Token>
        {/* Keep the same four numerals while the point and string delimiters enter. */}
        <Token x={11+pad} style={{color:numberColor}}>{oldValue.slice(0,2)}</Token>
        <Token x={13+pad} style={{color:numberColor,opacity:decimal,top:10*(1-decimal)}}>{newValue[2]}</Token>
        <Token x={13+pad+decimal} style={{color:numberColor}}>{oldValue.slice(2)}</Token>
        <Token x={17+(1-quotes)*.65} style={quoteStyle}>"</Token>
        <Token x={15+decimal+2*pad}>,</Token>
      </Row>
      <Row row={4-lift}>
        <span style={syntax}>{'  "'+keyBefore.slice(0,8)}</span>
        <Token x={11} style={{color:C.amber,opacity:(1-renameOut)*renameOut*3}}>{keyBefore.slice(8,10)}</Token>
        <Token x={11} style={{color:keyInk,opacity:1-renameOut,top:-17*renameOut}}>{keyBefore.slice(8,10)}</Token>
        <Token x={11} style={{color:keyInk,opacity:renameIn,top:17*(1-renameIn)}}>{keyAfter[8]}</Token>
        <Token x={13-rename}><span style={syntax}>{'d"'}</span>{': '}<span style={{color:numberInk}}>{v2.customerId}</span></Token>
      </Row>
      <Row row={5-lift}>{'}'}</Row>
      <div style={{...pos(50,476),right:50,paddingTop:23,borderTop:'1px solid #ffffff22',display:'flex',
        alignItems:'center',gap:21,fontSize:32,color:C.sub,opacity:annotation,
        transform:'translateY('+(1-annotation)*13+'px)'}}>
        <span>number</span><ArrowRight size={34} strokeWidth={1.6}/><span style={{color:C.red}}>string</span>
      </div>
    </div>
  );
}
