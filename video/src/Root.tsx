import {Composition} from 'remotion';
import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';
import {fonts} from './theme';
import {duration,fps} from './data';
import Film from './Composition';
import Soundtrack from './audio/Soundtrack';
for(const [family,file,weight] of fonts)void loadFont({family,url:staticFile('fonts/'+file),weight});
const settings={durationInFrames:duration,fps,width:1920,height:1080};
export default function Root(){
 return <>
 <Composition id="DriftMap" component={Film} {...settings}/>
 <Composition id="DriftMapAudio" component={Soundtrack} {...settings}/>
 </>
}
