import {openBrowser} from '@remotion/renderer';
import {existsSync} from 'node:fs';
if (!existsSync('/content/driftmap_launch'))throw Error('Run inside the Colab notebook only');
const gl=process.argv[2];
const browser=await openBrowser('chrome',{chromeMode:'chrome-for-testing',chromiumOptions:{gl}});
try {
 const page=await browser.newPage({context:()=>null,logLevel:'error',indent:false,pageIndex:0,onBrowserLog:null,onLog:()=>{}});
 const webgl=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  const g=canvas.getContext('webgl2')??canvas.getContext('webgl');
  if(!g)return null;
  g.clearColor(0.25,0.5,0.75,1);g.clear(g.COLOR_BUFFER_BIT);
  const pixel=new Uint8Array(4);
  g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,pixel);
  const info=g.getExtension('WEBGL_debug_renderer_info');
  return {renderer:info?g.getParameter(info.UNMASKED_RENDERER_WEBGL):g.getParameter(g.RENDERER),ok:Math.abs(pixel[1]-128)<2};
 });
 const {value:{gpu}}=await browser.connection.send('SystemInfo.getInfo');
 console.log(JSON.stringify({gl,webgl,glRenderer:gpu.auxAttributes.glRenderer,features:gpu.featureStatus}));
} finally {await browser.close({silent:true})}
