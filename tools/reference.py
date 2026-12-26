"""사이트의 계산 코드와 따로, 기준값을 다시 계산한다.
자기장은 닫힌 식을 쓰지 않고 권선을 작은 조각으로 나눠 비오-사바르 법칙을 직접 더한다.
RLC는 이상적인 직렬 회로의 임피던스 식을 쓴다.  실행: python3 tools/reference.py
"""
import json,math,pathlib
mu=4e-7*math.pi
def loop(Rm,x,I,n=720):  # 고리 하나를 n조각으로 나눈 dl×r 합의 x성분 (T)
    s=0
    for k in range(n):
        a=2*math.pi*k/n; dl=2*math.pi*Rm/n; r=(x,-Rm*math.cos(a),-Rm*math.sin(a)); d=(0,-math.sin(a)*dl,math.cos(a)*dl)
        s+=(d[1]*r[2]-d[2]*r[1])/(r[0]**2+r[1]**2+r[2]**2)**1.5
    return mu*I/(4*math.pi)*s
def solB(x,I): # 630회를 길이 11.4 cm에 고르게 (권선 하나를 고리 하나로)
    return sum(loop(.016,x-(-.057+.114*(k+.5)/630),I,90) for k in range(630))*1e3
def coilB(x,I): return 210*loop(.057,x,I)*1e3
ref=[]
for p in(3,6,9,9.5,12,15): ref.append(dict(pkg='magnetic-field',run='solenoid',name=f'솔레노이드 {p} cm',state=dict(pos=p,iset=.5,panel=0),expect=dict(bx=round(solB((p+15-30)/100,.5),6))))
for p in(7,10,12,13.5,15): ref.append(dict(pkg='magnetic-field',run='coil',name=f'원형 코일 {p} cm',state=dict(pos=p,iset=1,panel=0),expect=dict(bx=round(coilB((p-15)/100,1),6))))
for p in(7,12,15,17.8,21): 
    ref.append(dict(pkg='magnetic-field',run='helmholtz',name=f'헬름홀츠 {p} cm',state=dict(pos=p,iset=1,panel=0),expect=dict(bx=round(coilB((p-15)/100,1)+coilB((p-20.7)/100,1),6))))
    ref.append(dict(pkg='magnetic-field',run='opposed',name=f'반대 방향 {p} cm',state=dict(pos=p,iset=1,panel=0),expect=dict(bx=round(coilB((p-15)/100,1)-coilB((p-20.7)/100,1),6))))
for f0 in (100,300,1000,2000,3000,4000,4500,5000,5500,6000,7000,10000,15000,20000):
    w=2*math.pi*f0; Z=complex(100,w*.01-1/(w*1e-7))
    ref.append(dict(pkg='rlc-dev-sample',name=f'RLC {f0} Hz',state=dict(freq=f0,R=100,L=.01,C=1e-7,rL=0),expect=dict(gain=round(100/abs(Z),6))))
out=pathlib.Path(__file__).parent.parent/'src/verify/reference.json'
note=json.loads(out.read_text())['note']
out.write_text(json.dumps(dict(note=note,cases=ref),ensure_ascii=False,indent=1)+'\n')
print(len(ref),'개를 썼습니다')
