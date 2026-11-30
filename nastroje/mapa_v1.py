import random, math
from PIL import Image, ImageDraw, ImageFont
random.seed(7)
T=16; W,H=48,32
img=Image.new("RGB",(W*T,H*T)); d=ImageDraw.Draw(img)

# --- terrain grid ---
def n(x,y,s=0.35): return math.sin(x*0.7+y*0.3)*s+math.cos(y*0.9-x*0.4)*s
g=[['grass']*W for _ in range(H)]
for y in range(H):
    for x in range(W):
        # ocean: west & south coast
        coast = 4+2.2*math.sin(y*0.45)+n(x,y)
        south = H-4-1.8*math.sin(x*0.3)+n(x,y)
        if x<coast or y>south: g[y][x]='water'
        elif x<coast+1.3 or y>south-1.3: g[y][x]='sand'
        # north mountains
        elif y<6+1.5*math.sin(x*0.5)+n(x,y): g[y][x]='snow' if y<3+math.sin(x) else 'mount'
        # west forest
        elif (x-12)**2/40+(y-14)**2/30+n(x,y)<1: g[y][x]='forest'
        # south-east swamp
        elif (x-36)**2/50+(y-24)**2/12+n(x,y)<1: g[y][x]='swamp'
        # light trees
        elif random.random()<0.06: g[y][x]='forest'
# lake in the mountains
for y in range(6,9):
    for x in range(30,35):
        if (x-32)**2/6+(y-7)**2/2<1: g[y][x]='water'
# river from lake down to the sea
rx=32
for y in range(8,H):
    rx+= random.choice([-1,0,0,1]) if y%2 else 0
    rx=max(26,min(34,rx))
    for xx in (rx,):
        if g[y][xx]!='water': g[y][xx]='river'
river_cols={y:[x for x in range(W) if g[y][x]=='river'] for y in range(H)}

def path(pts):
    for (x0,y0),(x1,y1) in zip(pts,pts[1:]):
        x,y=x0,y0
        while (x,y)!=(x1,y1):
            if g[y][x]=='river': g[y][x]='bridge'
            elif g[y][x] not in ('water',): g[y][x]='path'
            if x!=x1 and (y==y1 or random.random()<0.6): x+=1 if x1>x else -1
            else: y+=1 if y1>y else -1
        if g[y][x] not in('water','river','bridge'): g[y][x]='path'
village=(19,19); castle=(40,13); cave=(24,4); ruins=(10,13); tower=(37,24); port=(8,25)
path([village,(24,18),(31,15),castle])
path([village,(21,11),(24,6)])
path([village,(15,16),(12,14)])
path([village,(26,23),(35,24)])
path([village,(13,23),(9,25)])

# --- palette ---
C=dict(g1=(92,168,72),g2=(76,148,60),g3=(120,190,88),w1=(48,96,180),w2=(70,124,206),w3=(160,200,240),
 s1=(230,212,150),s2=(210,190,128),f1=(36,104,52),f2=(24,80,40),tr=(96,64,36),m1=(128,118,110),m2=(96,88,84),
 sn=(240,244,250),sn2=(196,210,228),sw1=(74,98,64),sw2=(58,80,62),sw3=(98,120,70),p1=(196,160,104),p2=(172,136,86),
 wd=(140,96,52),wd2=(110,72,40),rf=(180,56,48),rf2=(140,40,36),st=(150,150,160),st2=(110,110,124),dk=(30,26,34))
R=lambda x,y,w,h,c: d.rectangle([x,y,x+w-1,y+h-1],fill=c)
def px(x,y,c): img.putpixel((x,y),c)

def grass(X,Y):
    R(X,Y,T,T,C['g1'])
    for _ in range(4):
        a,b=random.randrange(1,14),random.randrange(2,15); px(X+a,Y+b,C['g2']);px(X+a+1,Y+b-1,C['g2'])
    if random.random()<0.15: px(X+random.randrange(3,13),Y+random.randrange(3,13),random.choice([(240,220,80),(240,120,140),(250,250,250)]))
def water(X,Y,deep=True):
    R(X,Y,T,T,C['w1'])
    for _ in range(2):
        a,b=random.randrange(1,11),random.randrange(2,14); d.line([X+a,Y+b,X+a+3,Y+b],fill=C['w2'])
    if random.random()<0.3: px(X+random.randrange(2,13),Y+random.randrange(2,13),C['w3'])
def sand(X,Y):
    R(X,Y,T,T,C['s1'])
    for _ in range(6): px(X+random.randrange(16),Y+random.randrange(16),C['s2'])
def tree(X,Y):
    d.ellipse([X+2,Y+1,X+13,Y+11],fill=C['f1']); d.ellipse([X+4,Y+3,X+9,Y+7],fill=(60,132,64))
    d.arc([X+2,Y+1,X+13,Y+11],20,160,fill=C['f2'])
    R(X+7,Y+11,2,4,C['tr'])
def forest(X,Y): grass(X,Y); tree(X,Y)
def mount(X,Y,snow=False):
    (sand if False else grass)(X,Y) if not snow else R(X,Y,T,T,C['sn2'])
    d.polygon([(X,Y+15),(X+8,Y+1),(X+15,Y+15)],fill=C['m1']); d.polygon([(X+8,Y+1),(X+15,Y+15),(X+9,Y+15)],fill=C['m2'])
    d.polygon([(X+5,Y+6),(X+8,Y+1),(X+11,Y+6),(X+9,Y+5),(X+7,Y+7)],fill=C['sn'])
def snow(X,Y):
    R(X,Y,T,T,C['sn'])
    for _ in range(5): px(X+random.randrange(16),Y+random.randrange(16),C['sn2'])
    if random.random()<0.5: mount(X,Y,True)
def swamp(X,Y):
    R(X,Y,T,T,C['sw1'])
    d.ellipse([X+3,Y+5,X+11,Y+10],fill=C['sw2'])
    for _ in range(3): a=random.randrange(1,14); b=random.randrange(3,14); d.line([X+a,Y+b,X+a,Y+b-3],fill=C['sw3'])
def pathT(X,Y):
    grass(X,Y); R(X+2,Y+2,12,12,C['p1'])
    for _ in range(4): px(X+random.randrange(3,13),Y+random.randrange(3,13),C['p2'])
def bridge(X,Y):
    water(X,Y); R(X,Y+3,T,10,C['wd'])
    for i in range(0,16,4): d.line([X+i,Y+3,X+i,Y+12],fill=C['wd2'])
    d.line([X,Y+3,X+15,Y+3],fill=C['wd2']); d.line([X,Y+12,X+15,Y+12],fill=C['wd2'])

F={'grass':grass,'water':water,'river':water,'sand':sand,'forest':forest,'mount':mount,'snow':snow,'swamp':swamp,'path':pathT,'bridge':bridge}
for y in range(H):
    for x in range(W):
        t=g[y][x]; X,Y=x*T,y*T
        if t=='mount': grass(X,Y); mount(X,Y)
        else: F[t](X,Y)
        if t=='sand':  # foam edges
            for dx,dy in((1,0),(-1,0),(0,1),(0,-1)):
                xx,yy=x+dx,y+dy
                if 0<=xx<W and 0<=yy<H and g[yy][xx]=='water':
                    if dx==1: d.line([X+15,Y,X+15,Y+15],fill=C['sn'])
                    if dx==-1: d.line([X,Y,X,Y+15],fill=C['sn'])
                    if dy==1: d.line([X,Y+15,X+15,Y+15],fill=C['sn'])
                    if dy==-1: d.line([X,Y,X+15,Y],fill=C['sn'])

# --- buildings ---
def house(X,Y,roof=C['rf']):
    R(X+2,Y+7,12,8,(220,200,160)); d.polygon([(X+1,Y+8),(X+8,Y+1),(X+15,Y+8)],fill=roof)
    d.line([(X+1,Y+8),(X+8,Y+1)],fill=C['rf2']); R(X+7,Y+10,3,5,C['wd2']); R(X+3,Y+9,2,2,(120,180,230)); R(X+11,Y+9,2,2,(120,180,230))
def tile(x,y): return x*T,y*T
vx,vy=village
for dx,dy,r in [(-1,-1,C['rf']),(1,-1,(60,90,170)),(-2,1,C['rf']),(1,1,(160,110,50)),(0,-2,(60,90,170))]:
    X,Y=tile(vx+dx,vy+dy); grass(X,Y); house(X,Y,r)
# well
X,Y=tile(vx,vy); pathT(X,Y); d.ellipse([X+4,Y+4,X+11,Y+11],fill=C['st']); d.ellipse([X+6,Y+6,X+9,Y+9],fill=C['w1'])

# castle 3x3
cx,cy=castle
for yy in range(cy-2,cy+1):
    for xx in range(cx-1,cx+2): grass(*tile(xx,yy))
X,Y=tile(cx-1,cy-2)
R(X+4,Y+14,40,32,C['st']); 
for i in range(0,40,6): R(X+4+i,Y+10,4,4,C['st'])
for tx in (X+1,X+37):
    R(tx,Y+4,10,42,C['st2']); d.polygon([(tx-1,Y+5),(tx+5,Y-4),(tx+11,Y+5)],fill=(60,70,150))
R(X+18,Y,12,46,C['st']); d.polygon([(X+16,Y+1),(X+24,Y-10),(X+32,Y+1)],fill=(60,70,150))
d.line([X+24,Y-10,X+24,Y-16],fill=C['dk']); d.polygon([(X+24,Y-16),(X+30,Y-14),(X+24,Y-12)],fill=(220,40,40))
R(X+20,Y+34,8,12,C['dk']); d.pieslice([X+20,Y+30,X+27,Y+38],180,360,fill=C['dk'])
for wx,wy in((X+22,Y+10),(X+22,Y+20),(X+4,Y+14),(X+40,Y+14)): R(wx,wy,3,4,C['dk'])

# dragon cave
X,Y=tile(*cave); d.ellipse([X-6,Y-4,X+22,Y+18],fill=C['m2']); d.pieslice([X+1,Y+2,X+15,Y+22],180,360,fill=C['dk'])
for i in range(3): px(X+5+i*3,Y+10,(255,80,40))
# ruins
X,Y=tile(*ruins)
for ox,h in((1,10),(6,6),(11,12)): R(X+ox,Y+16-h,3,h,C['st']); R(X+ox,Y+16-h,3,1,C['sn'])
# dark tower in swamp
X,Y=tile(*tower); R(X+4,Y-10,8,26,(70,50,90)); d.polygon([(X+2,Y-10),(X+8,Y-20),(X+14,Y-10)],fill=(120,40,140))
R(X+7,Y-6,2,3,(240,220,80)); R(X+6,Y+10,4,6,C['dk'])
# port
X,Y=tile(*port); house(X,Y,(60,90,170))
X,Y=tile(port[0]-2,port[1]+1); R(X+2,Y+8,24,3,C['wd']); 
d.polygon([(X-8,Y+12),(X+8,Y+12),(X+5,Y+16),(X-5,Y+16)],fill=C['wd2']); d.line([X,Y+12,X,Y],fill=C['wd2']); d.polygon([(X+1,Y+1),(X+7,Y+9),(X+1,Y+9)],fill=C['sn'])

# --- enemy encounter markers (slimes, skeleton, bat) ---
def slime(X,Y,c):
    d.pieslice([X+3,Y+5,X+12,Y+16],180,360,fill=c); R(X+3,Y+10,10,3,c); px(X+6,Y+8,C['dk']); px(X+9,Y+8,C['dk'])
for p,c in[((26,20),(90,200,90)),((15,12),(90,200,90)),((34,22),(150,80,190)),((22,9),(220,80,60)),((40,19),(80,150,230))]:
    slime(*tile(*p),c)
# hero
X,Y=tile(vx+1,vy+1); 
R(X+5,Y+2,6,5,(240,200,160)); R(X+4,Y+1,8,2,(120,70,30)); R(X+4,Y+7,8,6,(40,90,200)); R(X+5,Y+13,2,3,C['dk']); R(X+9,Y+13,2,3,C['dk'])
px(X+6,Y+4,C['dk']); px(X+9,Y+4,C['dk']); d.line([X+13,Y+3,X+13,Y+11],fill=(210,210,220)); R(X+12,Y+10,3,1,C['wd'])

# --- upscale ---
S=2; big=img.resize((W*T*S,H*T*S),Image.NEAREST)
# frame + labels
def font(sz):
    for f in["/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf","/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf"]:
        try: return ImageFont.truetype(f,sz)
        except: pass
    return ImageFont.load_default()
fb=font(20); ft=font(30)
D=ImageDraw.Draw(big)
def label(tx,ty,text,col=(255,240,200)):
    x,y=tx*T*S,ty*T*S; bb=D.textbbox((0,0),text,font=fb); w=bb[2]-bb[0]+16; h=bb[3]-bb[1]+12
    x-=w//2
    D.rectangle([x,y,x+w,y+h],fill=(28,22,40)); D.rectangle([x,y,x+w,y+h],outline=(230,190,90),width=3)
    D.text((x+8,y+3),text,font=fb,fill=col)
label(19.5,21.2,"Vesnice Lipová (start)")
label(40.5,14.3,"Hrad Korunov")
label(24.5,5.4,"Dračí sluj",(255,140,110))
label(10.5,14.2,"Prastaré ruiny")
label(37.5,25.3,"Věž temného mága",(220,170,255))
label(8.5,27.4,"Přístav")
label(13,10,"Šerý hvozd",(190,240,190))
label(32,1.0,"Ledové štíty",(220,235,255))
label(41.5,26.6,"Mlžné bažiny",(200,230,170))
label(32.5,9.3,"Horské jezero",(200,230,255))
# title banner
D.rectangle([W*T*S-560,H*T*S-90,W*T*S-20,H*T*S-20],fill=(28,22,40),outline=(230,190,90),width=4)
D.text((W*T*S-540,H*T*S-80),"KRONIKY LIPOVÉ — mapa světa",font=ft,fill=(255,220,120))
# outer frame
out=Image.new("RGB",(big.width+24,big.height+24),(60,40,24)); out.paste(big,(12,12))
ImageDraw.Draw(out).rectangle([4,4,out.width-5,out.height-5],outline=(230,190,90),width=4)
out.save(__import__("os").path.join(__import__("os").path.dirname(__file__), "..", "navrhy", "mapa_v1.png")); print(out.size)
