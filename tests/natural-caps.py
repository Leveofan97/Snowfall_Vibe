from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':800,'height':500});errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<style>'+ (root/'dist/snow.min.css').read_text()+'''</style><style>body{background:#152438}.surface{position:absolute;background:#456;width:44px;height:44px;top:100px;border:0;padding:0;box-sizing:border-box}#round{left:100px;border-radius:50%}#rounded{left:200px;border-radius:13px}#flat{left:300px}#asym{left:400px;width:180px;height:80px;border-radius:4px 28px 8px 8px}#pill{left:100px;top:260px;width:150px;border-radius:999px}#hint{left:300px;top:260px}</style><button class="surface" data-snow-surface id="round"></button><button class="surface" data-snow-surface id="rounded"></button><button class="surface" data-snow-surface id="flat"></button><div class="surface" data-snow-surface id="asym"></div><button class="surface" data-snow-surface id="pill"></button><div class="surface" data-snow-surface data-snow-shape="round" id="hint"></div>''')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 result=page.evaluate('''() => {
 const s=new ViewportSnow({domSnow:true,domSnowAuto:false,showSnowBalls:false,showSnowflakes:false,showControls:false,domSnowMaxHeight:22,domSnowShed:0,frost:0});cancelAnimationFrame(s.frame);
 const d=s.domSnow;d.refresh(performance.now(),true);const el=id=>document.getElementById(id),st=id=>d.states.get(el(id)),check=(v,m)=>{if(!v)throw Error(m)};
 const circle=st('round'),round=st('rounded'),flat=st('flat'),asym=st('asym'),pill=st('pill');
 check(d.active.length===6,'discovery');check(circle.visible.every(Boolean),'round edge hit testing');check(circle.geometry.tl[0]===22&&circle.geometry.tl[1]===22,'percentage radii');check(circle.base[0]>circle.top+8&&circle.base[3]<circle.top+1,'round support');check(round.base[0]>round.top&&round.base[3]===round.top,'rounded support');check(flat.base.every(v=>v===flat.top),'flat support');check(asym.base.at(-1)>asym.base[0],'asymmetric radii');check(pill.geometry.tl[0]===22,'oversized radii normalized');check(st('hint').geometry.tl[0]===22,'shape override');
 const edgeX=circle.left+circle.bw*.5,midX=circle.left+circle.bw*3.5;
 check(d.collision(edgeX,70,edgeX,140).y>circle.top+8,'edge collision uses arc');check(d.collision(midX,70,midX,140).y<circle.top+1,'central collision');
 for(const a of d.active)for(let i=0;i<a.h.length;i++)d.deposit({st:a,i},100);
 check(circle.h[0]<circle.h[3]&&circle.h[3]<22,'small cap tapers');check(asym.h.every(h=>h<=22),'maximum height');
 d.paint();const alpha=(x,y)=>d.ctx.getImageData(x,y,1,1).data[3];check(alpha(122,96)>100,'paint crown');check(alpha(100,94)===0,'no unsupported slab at corner');check(alpha(122,101)>100,'lip meets button');
 const old=circle.h.reduce((a,b)=>a+b,0);d.cursorPath=[{x:edgeX,y:circle.base[0]-circle.h[0]/2,dx:1,dy:0,speed:100,travel:5}];d.disturbCursor();check(circle.h.reduce((a,b)=>a+b,0)<old,'cursor uses rounded contact');
 const bands=new Uint8Array(s.rows);d.markBands(bands);check(bands.some(Boolean),'plow bands');
 el('round').style.borderRadius='0';d.refresh(performance.now(),true);check(st('round')===circle&&circle.base.every(v=>v===circle.top),'live radius change retains state');
 s.clear();check(!d.hasSnow(),'clear');s.destroy();return 'geometry, asymmetric/percentage/normalized radii, edge collisions, taper, render contact, cursor, plow, live geometry';
 }''')
 assert not errors,errors
 print('PASS natural caps:',result);b.close()
