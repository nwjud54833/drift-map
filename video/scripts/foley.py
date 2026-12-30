"""Original nonmusical effects. Generate once in Colab before any rendering."""
from pathlib import Path
import numpy as np, wave
from scipy.signal import butter,sosfilt
from google.colab import files
sr=48000
root=Path('public/sfx')
root.mkdir(parents=True,exist_ok=True)
def effect(name,duration,partials=(),noise=0,band=(500,8500),decay=18,center=None):
    n=round(duration*sr)
    x=np.arange(n)/sr
    rng=np.random.default_rng(20261230+sum(map(ord,name)))
    channels=[]
    for side in (-1,1):
        hiss=sosfilt(butter(2,band,fs=sr,btype='bandpass',output='sos'),rng.standard_normal(n))
        env=np.exp(-x*decay) if center is None else np.exp(-((x-center)*decay)**2)
        y=noise*hiss*env
        for freq,end,weight,damp in partials:
            phase=end*x+(freq-end)*(1-np.exp(-25*x))/25
            y+=weight*np.sin(2*np.pi*phase*(1+side*.0007))*np.exp(-x*damp)
        y*=np.minimum(1,x*950)*np.clip((duration-x)*45,0,1)
        channels.append(y)
    pcm=np.stack(channels,axis=-1)
    pcm=(pcm*26500/max(.0001,abs(pcm).max())).astype('<i2')
    with wave.open(str(root/(name+'.wav')),'wb') as w:
        w.setparams((2,2,sr,0,'NONE','not compressed'))
        w.writeframes(pcm.tobytes())
for i in range(3):
    effect('key'+str(i),.108,[(920+i*170,420+i*90,.25,86),(270,130,.19,48)],.7,(1700,8900),119)
effect('enter',.21,[(680,180,.26,34)],.62,(690,6800),68)
effect('contact',.28,[(450,165,.27,22),(1580,1410,.07,34)],.3,decay=60)
effect('click',.112,[(2150,1100,.24,84)],.6,(1300,9000),100)
effect('hover',.15,[(1360,740,.17,54)],.22,decay=64)
effect('metal',1.7,[(v,v*.996,.07,3+i*.7) for i,v in enumerate([1393,2084,4218,6188])],.11,(5500,12500),6)
effect('air',.61,noise=1,band=(250,2800),decay=8,center=.225)
effect('glide',.41,noise=1,band=(120,1150),decay=10,center=.16)
effect('rewind',1.1,noise=1,band=(110,4200),decay=4,center=.51)
effect('drop',1.65,[(154,42,.95,3.7),(360,85,.38,7),(530,78,.11,18)],.68,(50,920),12)
effect('block',1.2,[(184,55,.86,5),(521,114,.4,11)],1.3,(150,2400),24)
effect('warning',.45,[(840,630,.42,14),(851,644,.26,16)],.05)
effect('success',.78,[(604,926,.34,8),(1638,1792,.12,7)],.05)
