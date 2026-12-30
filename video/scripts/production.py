"""Colab-only render functions. Called from render.ipynb, in sequence."""
import json, re, os, sys, shutil, time, subprocess as sp, hashlib, zipfile, threading, statistics
from pathlib import Path
from google.colab import files
from IPython.display import display,Video,Image
import psutil, numpy as np
from PIL import Image as PIL, ImageDraw
assert Path('/content').is_dir()
ROOT=Path('/content/driftmap_launch')
V=Path.cwd()
assert V.name=='video' and V.is_relative_to(ROOT)
R=ROOT/'renders'
R.mkdir(exist_ok=True)
M=R/'manifest.json'
manifest=json.loads(M.read_text()) if M.exists() else {}
def write():
    tmp=M.with_suffix('.tmp')
    tmp.write_text(json.dumps(manifest,indent=2))
    tmp.replace(M)
def cmd(*args,strict=True):
    r=sp.run([str(a) for a in args],stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
    if r.returncode and strict:raise RuntimeError(r.stdout[-3500:])
    return r.stdout
def nvidia():
    return cmd('nvidia-smi','--query-gpu=name,memory.total,memory.free,driver_version,utilization.gpu,memory.used','--format=csv,noheader,nounits').strip().splitlines()[0].split(', ')
def preflight():
    import torch
    info=nvidia()
    assert 'T4' in info[0],info
    manifest['system']=dict(gpu=info[0],totalMiB=info[1],freeMiB=info[2],driver=info[3],cuda=torch.cuda.is_available(),cpus=os.cpu_count(),availableRAM=psutil.virtual_memory().available,diskFree=shutil.disk_usage(ROOT).free)
    print(manifest['system'])
    for args in [('nvidia-smi',),('node','--version'),('npm','--version'),('ffmpeg','-version'),('npx','remotion','versions')]:
        print(cmd(*args)[:1300])
    print(cmd('npm','run','check'))
    print(cmd('node','scripts/check.mjs','--prepared'))
    print(cmd('npx','remotion','browser','ensure','--chrome-mode=chrome-for-testing')[-500:])
    print(cmd('npx','remotion','compositions','src/index.ts','--chrome-mode=chrome-for-testing')[-900:])
    write()
def diagnostics():
    reports={}
    for gl in ['angle-egl','vulkan']:
        r=sp.run(['npx','remotion','gpu','--chrome-mode=chrome-for-testing','--gl='+gl],capture_output=True,text=True)
        report=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr)
        (R/(gl+'.log')).write_text(report)
        print(gl,report[-2200:])
        reports[gl]=dict(code=r.returncode,report=report[-3000:])
    nv=sp.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=black:s=1920x1080:r=30:d=1','-c:v','h264_nvenc','-f','null','-'],capture_output=True,text=True)
    manifest.update(diagnostics=reports,nvencTest=(nv.returncode==0))
    print('NVENC actual encode',nv.returncode,nv.stderr[-600:])
    write()
def choose(gl,renderer):
    assert gl in ('angle-egl','vulkan','swangle','swiftshader')
    assert renderer.strip()
    if gl in ('angle-egl','vulkan'):assert not manifest['diagnostics'][gl]['code']
    manifest.update(gl=gl,renderer=renderer)
    write()
def flags():
    return ['--chrome-mode=chrome-for-testing','--gl='+manifest['gl'],'--overwrite','--timeout=120000']
def stills():
    for f in [105,540,1100,1760]:
        file=ROOT/f'DriftMap_Frame_{f:04}.png'
        print(cmd('npx','remotion','still','src/index.ts','DriftMap',file,'--frame='+str(f),'--image-format=png',*flags())[-250:])
        with PIL.open(file) as im:assert im.size==(1920,1080) and im.format=='PNG'
        display(Image(filename=str(file),width=1100))
    with zipfile.ZipFile(ROOT/'DriftMap_Stills.zip','w') as z:
        for file in ROOT.glob('DriftMap_Frame_*.png'):z.write(file,file.name)
    manifest['stillsHash']=fingerprint()
    write()
def source_files():
    for part in ('src','public','scripts'):
        for a in sorted(Path(part).rglob('*')):
            if a.is_file() and '__pycache__' not in a.parts:yield a
    for n in ['package.json','package-lock.json','tsconfig.json','remotion.config.ts','README.md','SPEC.md','ASSETS.md','render.ipynb']:
        if Path(n).is_file():yield Path(n)
bounds=[0,210,390,600,780,1200,1440,1620,1800]
scenes=['CheckoutWorks','ApiChanges','WrongPrice','BeforeMerge','TerminalComparison','PullRequest','DeveloperEcosystem','FinalResolution']
def fingerprint(i=None):
    audio=i=='audio'
    selected=set()
    def visit(file):
        file=file.resolve()
        if file in selected:return
        selected.add(file)
        if file.suffix not in ('.ts','.tsx'):return
        for spec in re.findall(r"""from\s+['"](\.[^'"]+)['"]""",file.read_text()):
            base=file.parent/spec
            item=next(x for x in (base,base.with_suffix('.ts'),base.with_suffix('.tsx'),base/'index.ts') if x.is_file())
            visit(item)
    if isinstance(i,int):
        for j,s in enumerate(scenes):
            if bounds[j]-6<(i+1)*300 and bounds[j+1]+6>i*300:visit(Path('src/scenes/'+s+'.tsx'))
    h=hashlib.sha256()
    if not audio:h.update((manifest['gl']+'-bt709-crf17-veryfast-30-png').encode())
    for file in source_files():
        path=file.as_posix()
        if audio:
            if not (path.startswith(('src/audio/','public/sfx/','public/music.')) or path in ['scripts/foley.py','package-lock.json','src/data.ts','src/motion/index.ts','src/Root.tsx']):continue
        else:
            if path.startswith(('src/audio/','public/sfx/','public/music.','scripts/')) or path.endswith(('.md','.ipynb')):continue
            if isinstance(i,int) and path.startswith(('src/scenes/','src/components/')) and file.resolve() not in selected:continue
        h.update(path.encode());h.update(file.read_bytes())
    return h.hexdigest()
def sha(file):
    with open(file,'rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def probe(file):
    return json.loads(cmd('ffprobe','-v','error','-count_frames','-show_streams','-show_format','-of','json',file))
def verify(file,n,audio=False):
    assert file.is_file() and file.stat().st_size>4096
    info=probe(file)
    v=info['streams'][0]
    assert v['codec_name']=='h264' and v['pix_fmt']=='yuv420p' and (v['width'],v['height'])==(1920,1080),v
    assert v['avg_frame_rate']==v['r_frame_rate']=='30/1' and int(v['nb_read_frames'])==n
    assert v['color_space']=='bt709' and abs(float(v['duration'])-n/30)<.001
    assert len(info['streams'])==1+int(audio)
    if audio:
        a=info['streams'][1]
        assert a['codec_name']=='aac' and a['channels']==2 and a['sample_rate']=='48000'
        assert abs(float(a['duration'])-60)<.03 and abs(float(info['format']['duration'])-60)<.03
        pts=np.array(json.loads(cmd('ffprobe','-v','error','-select_streams','v:0','-show_entries','frame=best_effort_timestamp_time','-of','json',file))['frames'])
        assert np.allclose([float(r['best_effort_timestamp_time']) for r in pts],np.arange(1800)/30,rtol=0,atol=.00001)
    cmd('ffmpeg','-nostdin','-xerror','-v','error','-i',file,'-f','null','-')
    return {k:v.get(k) for k in ('profile','level','time_base','color_space','color_transfer','color_primaries','pix_fmt')}
def run_segment(start,n,file):
    failures=[]
    for workers in ['100%','75%','50%','1']:
        records=[]
        initial=shutil.disk_usage(ROOT).used
        begin=time.monotonic()
        call=['npx','remotion','render','src/index.ts','DriftMap',str(file),'--frames='+str(start)+'-'+str(start+n-1),'--codec=h264','--muted','--concurrency='+workers,'--x264-preset=veryfast','--crf=17','--image-format=png','--color-space=bt709','--pixel-format=yuv420p','--disallow-parallel-encoding',*flags()]
        print(' '.join(call),flush=True)
        proc=sp.Popen(call,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
        def monitor():
            while proc.poll() is None:
                try:
                    gpu=nvidia()
                    records.append([time.monotonic()-begin,float(gpu[4]),int(gpu[5]),psutil.cpu_percent(),psutil.virtual_memory().used,shutil.disk_usage(ROOT).used-initial])
                except Exception:pass
                time.sleep(1)
        thread=threading.Thread(target=monitor,daemon=True);thread.start()
        lines=[]; encoded=None; drawn=None; first=None
        for msg in proc.stdout:
            sec=time.monotonic()-begin
            line=re.sub(r'\x1b\[[0-9;]*m','',msg).strip()
            lines.append(line)
            if re.search(r'Rendered\s+\d+',line) and first is None:first=sec
            if re.search(r'Rendered\s+'+str(n)+r'\s*/',line):drawn=sec
            if 'Encod' in line and drawn and encoded is None:encoded=sec
            if len(lines)%50==0:print(line[-100:],flush=True)
        status=proc.wait()
        end=time.monotonic()-begin
        thread.join(timeout=3)
        file.with_suffix('.log').write_text('\n'.join(lines))
        if status:
            failures.append([workers,lines[-5:]])
            print('Retry after',failures[-1]);continue
        try: settings=verify(file,n)
        except Exception as e:
            failures.append([workers,str(e)[-400:]]);continue
        stats=np.array(records)
        return dict(start=start,frames=n,seconds=end,fps=n/end,renderFPS=n/(drawn-first) if drawn and first and drawn>first else None,encodeFPS=n/(end-drawn) if drawn and end>drawn else None,workers=workers,failures=failures,bytes=file.stat().st_size,settings=settings,sha=sha(file),gpuAvg=float(stats[:,1].mean()),vramMiB=int(stats[:,2].max()),cpuAvg=float(stats[:,3].mean()),ramPeak=int(stats[:,4].max()),diskDeltaPeak=int(stats[:,5].max()),samples=records)
    raise RuntimeError(failures)
def approve():
    assert manifest.get('stillsHash')==fingerprint(),'Stills are stale'
    assert input('Only after explicit visual approval, type APPROVED: ').strip()=='APPROVED'
    manifest['approval']=fingerprint()
    write()
def benchmark():
    assert manifest.get('approval')==fingerprint()
    file=R/'benchmark.mp4'
    result=run_segment(600,150,file)
    result['fingerprint']=fingerprint()
    manifest['benchmark']=result;write()
    print({k:v for k,v in result.items() if k!='samples'})
    print('Simple 12x estimate in seconds',round(result['seconds']*12),'Allow variation for different scene complexity and six browser startups.')
    display(Video(str(file),embed=True,width=960))
def chunks(checkpoint=None):
    assert manifest.get('approval')==fingerprint()==manifest['benchmark']['fingerprint']
    for i in range(6):
        name=f'chunk_{i:02}.mp4';file=R/name
        key=fingerprint(i)
        record=manifest.get(name,{})
        if record.get('fingerprint')==key and file.exists() and record.get('sha')==sha(file):
            try:
                assert verify(file,300)==record['settings']
                print('Verified',name);continue
            except Exception as e: print('Invalid',name,e)
        result=run_segment(300*i,300,file)
        manifest[name]={**result,'fingerprint':key};write()
        if checkpoint:
            checkpoint.mkdir(parents=True,exist_ok=True)
            shutil.copy2(file,checkpoint/name);shutil.copy2(M,checkpoint/M.name)
    assert len({json.dumps(manifest[f'chunk_{i:02}.mp4']['settings']) for i in range(6)})==1
def measure(file):
    raw=cmd('ffmpeg','-hide_banner','-i',file,'-vn','-af','loudnorm=I=-14:TP=-1.6:LRA=10:print_format=json','-f','null','-')
    return json.loads(raw[raw.rindex('{'):raw.rindex('}')+1])
master=ROOT/'DriftMap_Audio_Master.wav'
final=ROOT/'DriftMap_Launch_60s_1080p30.mp4'
def mix():
    import wave
    raw=R/'raw.wav'
    key=fingerprint('audio')
    if not (master.exists() and manifest.get('mix')==key and manifest.get('mixSha')==sha(master)):
        print(cmd('npx','remotion','render','src/index.ts','DriftMapAudio',raw,'--codec=wav','--sample-rate=48000',*flags())[-500:])
        l=measure(raw)
        filt='loudnorm=I=-14:TP=-1.6:LRA=10:linear=true:measured_I={input_i}:measured_TP={input_tp}:measured_LRA={input_lra}:measured_thresh={input_thresh}:offset={target_offset},aresample=48000,apad,atrim=end_sample=2880000'.format(**l)
        cmd('ffmpeg','-v','error','-y','-i',raw,'-af',filt,'-ac','2','-ar','48000','-c:a','pcm_s16le',master)
    with wave.open(str(master)) as w:assert (w.getnframes(),w.getframerate(),w.getnchannels())==(2880000,48000,2)
    manifest.update(mix=key,mixSha=sha(master),masterLoudness=measure(master));write()
    print(manifest['masterLoudness'])
def assemble():
    assert manifest.get('approval')==fingerprint() and manifest['mix']==fingerprint('audio')
    for i in range(6):
        name=f'chunk_{i:02}.mp4'
        assert manifest[name]['fingerprint']==fingerprint(i) and sha(R/name)==manifest[name]['sha']
    listing=R/'concat.txt'
    listing.write_text(''.join(f"file 'chunk_{i:02}.mp4'\n" for i in range(6)))
    cmd('ffmpeg','-y','-v','error','-f','concat','-safe','0','-i',listing,'-i',master,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-ac','2','-ar','48000','-b:a','320k','-movflags','+faststart',final)
    manifest.update(verified=verify(final,1800,True),loudness=measure(final),finalSha=sha(final))
    write()
    loud=manifest['loudness']
    print(loud)
    assert -15.5<float(loud['input_i'])<-12.5 and float(loud['input_tp'])<=-1.0
