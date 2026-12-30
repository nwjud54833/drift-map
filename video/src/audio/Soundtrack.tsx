import {Html5Audio,Sequence,staticFile} from 'remotion';
import {t} from '../motion';
import {keystrokes,checkFail} from '../data';
type Cue=[number,string,number,number?];
const cues:Cue[]=[
 [0,'metal',.18],[31,'air',.15],[81,'glide',.16],[117,'contact',.13],
 [203,'air',.13],[248,'key1',.12],[289,'key2',.14],[334,'warning',.16],
 [382,'glide',.14],[465,'drop',.58],[590,'rewind',.32],[642,'contact',.22],
 [665,'hover',.11],[680,'metal',.27],[770,'air',.22],
 ...keystrokes.map((at,i):Cue=>[at,'key'+(i%3),.056+.014*(i%4),1+(i%5)*.024]),
 [859,'enter',.21],[897,'warning',.13],[946,'hover',.10],[1006,'hover',.115,1.08],
 [1065,'glide',.15],[1074,'contact',.19],[1182,'warning',.14],[1194,'air',.15],
 [1214,'hover',.12],[1272,'contact',.105],[checkFail,'block',.51],
 [1433,'air',.16],[1462,'click',.23],[1480,'glide',.14,1.10],[1525,'glide',.13,.88],
 [1570,'air',.15,1.23],[1614,'glide',.19],[1648,'key2',.12],[1669,'success',.25],[1699,'air',.17],
 [1725,'signature',.48]
];
export default function Soundtrack(){
 return <>
 <Html5Audio src={staticFile('music.wav')} volume={f=>.35*t(f,0,16)*(1-t(f,454,465)+t(f,541,606))*(1-.57*t(f,1309,1320)+.57*t(f,1325,1366))*(1-t(f,1689,1782))}/>
 {cues.map(([frame,name,gain,speed=1],i)=><Sequence key={i} from={frame} durationInFrames={Math.min(1800-frame,name.startsWith('key')?5:90)} layout="none">
 <Html5Audio src={staticFile('sfx/'+name+'.wav')} volume={name==='signature'?(f)=>gain*(1-t(f,65,74)):gain} playbackRate={speed}/>
 </Sequence>)}
 </>
}
