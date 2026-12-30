"""Run only in Colab. Source footage stays out of the production repository."""
from pathlib import Path
import sys, subprocess, json
from google.colab import files
import cv2, numpy as np
from PIL import Image, ImageDraw
from IPython.display import display
folder=Path('/content/driftmap_refs')
folder.mkdir(exist_ok=True)
names=['Video-30627.mp4','DriftMap_45s_Commercial.mp4']
if not all((folder/n).exists() for n in names):
    print('Choose both reference MP4s in Downloads.')
    files.upload(target_dir=str(folder))
def sheet(samples,ncols,width):
    height=round(width*samples[0][1].shape[0]/samples[0][1].shape[1])
    board=Image.new('RGB',(width*ncols,(height+22)*((len(samples)+ncols-1)//ncols)), '#101010')
    draw=ImageDraw.Draw(board)
    for j,(stamp,bgr) in enumerate(samples):
        x=j%ncols*width
        y=j//ncols*(height+22)
        board.paste(Image.fromarray(cv2.cvtColor(cv2.resize(bgr,(width,height),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2RGB)),(x,y))
        draw.text((x+5,y+height+2),stamp,fill='white')
    return board
for name in names:
    src=folder/name
    cap=cv2.VideoCapture(str(src))
    fps=cap.get(cv2.CAP_PROP_FPS)
    assert fps>0, src
    frames=[]; stats=[]; last=None
    while True:
        ok,bgr=cap.read()
        if not ok: break
        thumb=cv2.resize(bgr,(384,round(384*bgr.shape[0]/bgr.shape[1])),interpolation=cv2.INTER_AREA)
        gray=cv2.cvtColor(thumb,cv2.COLOR_BGR2GRAY)
        frames.append(thumb)
        focus=cv2.Laplacian(gray,cv2.CV_32F).var()
        delta=0 if last is None else cv2.absdiff(gray,last).mean()
        if last is not None:
            flow=cv2.calcOpticalFlowFarneback(last,gray,None,0.5,3,15,3,5,1.2,0)
            speed=np.linalg.norm(flow,axis=2)
            moving=flow[speed>0.65]
            dx,dy=np.median(moving,axis=0) if len(moving) else (0,0)
            motion=np.percentile(speed,95)
        else: dx=dy=motion=0
        stats.append([len(frames)-1,(len(frames)-1)/fps,delta,focus,motion,dx,dy])
        last=gray
    cap.release()
    data=np.array(stats)
    pcm=subprocess.run(['ffmpeg','-loglevel','error','-i',str(src),'-vn','-ac','1','-ar','24000','-f','f32le','-'],capture_output=True)
    audio=np.frombuffer(pcm.stdout,dtype='<f4')
    rms=[np.sqrt(np.mean(a*a)) if a.size else 0 for a in (audio[round(i*24000/fps):round((i+1)*24000/fps)] for i in range(len(frames)))]
    out=src.with_suffix('')
    np.savetxt(str(out)+'.csv',np.column_stack([data,rms]),delimiter=',',header='frame,s,delta,focus,motion95,dx,dy,rms',fmt='%.4f')
    def sample(i):return f'{i:04}   {i/fps:.3f}s',frames[i]
    overview=sheet([sample(i) for i in np.linspace(0,len(frames)-1,30,dtype=int)],5,300)
    overview.save(str(out)+'-overview.jpg',quality=94)
    peaks=[]
    for i in np.argsort(-data[:,2]):
        if 5<i<len(frames)-6 and all(abs(i-j)>fps*.75 for j in peaks):peaks.append(int(i))
        if len(peaks)==6:break
    strip=sheet([sample(i+d) for i in sorted(peaks) for d in (-4,-2,-1,0,1,2,4)],7,204)
    strip.save(str(out)+'-motion.jpg',quality=94)
    print(name,'frames',len(frames),'fps',fps,'strong motion',sorted(peaks),'audio samples',audio.size)
    display(overview,strip)
    del frames
