"""Execute in the namespace from production.py."""
import cv2
def select_renderer():
    results={}
    for gl in ['angle-egl','vulkan','swangle']:
        if gl in manifest['diagnostics'] and manifest['diagnostics'][gl]['code']:continue
        try:
            r=json.loads(cmd('node','scripts/gpu.mjs',gl).strip().splitlines()[-1])
            print(r)
            if not r.get('webgl') or not r['webgl']['ok']:continue
            renderer=r['webgl']['renderer']+' · '+str(r.get('glRenderer'))
            hw=bool(re.search('nvidia|tesla',renderer,re.I)) and not re.search('swiftshader|llvmpipe|software',renderer,re.I)
            score=int(hw)*10+int(r['features'].get('gpu_compositing','').startswith('enabled'))*2+int(gl=='angle-egl')
            results[gl]=[score,renderer,r]
        except Exception as e:print('Probe failed',gl,str(e)[-450:])
    assert results,'No functional browser backend. Review diagnostic logs before proceeding.'
    winner=max(results,key=lambda gl:results[gl][0])
    manifest['webglTests']=results
    choose(winner,results[winner][1])
    print('Selected',winner,manifest['renderer'])
def contact(samples,columns,width,name):
    h=round(width*9/16)
    result=PIL.new('RGB',(columns*width,(h+24)*((len(samples)+columns-1)//columns)),'#050505')
    draw=ImageDraw.Draw(result)
    for j,(num,frame) in enumerate(samples):
        x=j%columns*width;y=j//columns*(h+24)
        result.paste(frame.resize((width,h),PIL.Resampling.LANCZOS),(x,y))
        draw.text((x+6,y+h+4),f'{num:04}   {num/30:.2f}s',fill='#eee')
    result.save(name)
    display(result)
def inspect_video():
    heroes=[105,359,540,732,1100,1381,1458,1502,1552,1599,1685,1760]
    seams=[b+d for b in bounds[1:-1] for d in [-7,-3,-1,0,2,5,7]]
    selected=set(heroes+seams)
    frames={};cap=cv2.VideoCapture(str(final));last=None
    dark=[];deltas=[];i=0
    while True:
        ok,bgr=cap.read()
        if not ok:break
        if i in selected:frames[i]=PIL.fromarray(cv2.cvtColor(bgr,cv2.COLOR_BGR2RGB))
        small=cv2.resize(cv2.cvtColor(bgr,cv2.COLOR_BGR2GRAY),(360,203),interpolation=cv2.INTER_AREA)
        if small.max()<27:dark.append(i)
        if last is not None:deltas.append(float(cv2.absdiff(last,small).mean()))
        last=small;i+=1
    cap.release()
    assert i==1800
    still=[]
    for j in range(60,len(deltas)):
        if max(deltas[j-60:j])<.04 and (not still or j-still[-1]>60):still.append(j)
    print('Check dark frames',dark[:50],'and near-still windows ending at',still)
    manifest.update(dark=dark,nearStill=still);write()
    frames[1100].save(ROOT/'DriftMap_Thumbnail.png')
    contact([(n,frames[n]) for n in heroes],3,640,ROOT/'DriftMap_Contact_Sheet.png')
    contact([(n,frames[n]) for n in seams],7,244,R/'boundaries.png')
    contact([(n,frames[n]) for n in heroes],3,360,R/'phone.png')
    display(Video(str(final),embed=True,width=1056))
    display(Video(str(final),embed=True,width=360,html_attributes='controls muted playsinline'))
def package_delivery(notes):
    assert notes.strip() and sha(final)==manifest['finalSha']
    rows=[manifest[f'chunk_{i:02}.mp4'] for i in range(6)]
    metrics={
        'Duration':'60 s','Resolution':'1920 × 1080','Frame rate':'30 fps','Total frames':1800,
        'GPU':manifest['system']['gpu'],'Graphics renderer':manifest['renderer'],
        'Average GPU utilization':f"{statistics.mean(s[1] for r in rows for s in r['samples']):.1f}%",
        'Peak VRAM':str(max(r['vramMiB'] for r in rows))+' MiB',
        'Peak system RAM':str(round(max(r['ramPeak'] for r in rows)/2**30,2))+' GiB',
        'Total video rendering time (six successful chunks)':str(round(sum(r['seconds'] for r in rows),2))+' s',
        'File size':str(final.stat().st_size)+' bytes',
        'Audio loudness':manifest['loudness']['input_i']+' LUFS',
        'True peak':manifest['loudness']['input_tp']+' dBTP',
        'Validation status':'Decoded 1800 frames with 30 fps timestamps, verified stereo 48 kHz AAC and Rec.709 video.'}
    summary='# DriftMap launch film\n\n| Metric | Actual result |\n|---|---|\n'+''.join(f'| {k} | {v} |\n' for k,v in metrics.items())
    summary+='\n## Review\n\n'+notes+'\n\n## Diagnostics and render records\n\n'+json.dumps({k:({a:b for a,b in v.items() if a!='samples'} if isinstance(v,dict) else v) for k,v in manifest.items()},indent=2)
    (ROOT/'DriftMap_Render_Report.md').write_text(summary)
    print(summary[:850])
    shutil.copy2('render.ipynb',ROOT/'DriftMap_Render.ipynb')
    shutil.copy2('ASSETS.md',ROOT/'DriftMap_Asset_Licenses.md')
    with zipfile.ZipFile(ROOT/'DriftMap_Production_Source.zip','w',zipfile.ZIP_DEFLATED) as z:
        for path in source_files():z.write(path,Path('video')/path)
    with zipfile.ZipFile(ROOT/'DriftMap_Support.zip','w',zipfile.ZIP_DEFLATED) as z:
        for n in ['Audio_Master.wav','Thumbnail.png','Contact_Sheet.png','Production_Source.zip','Render.ipynb','Render_Report.md','Asset_Licenses.md']:
            path=ROOT/('DriftMap_'+n)
            z.write(path,path.name)
        z.write(M,M.name)
    files.download(str(final))
    files.download(str(ROOT/'DriftMap_Support.zip'))
