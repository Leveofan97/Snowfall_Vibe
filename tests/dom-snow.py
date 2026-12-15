from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1000,'height':650}); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<style>'+ (root/'dist/snow.min.css').read_text() + '''</style><style>
 body {margin:0;background:#16283b} .ledge {position:absolute;background:#345a78;width:300px;height:40px;left:100px}
 #top {top:120px} #lower {top:260px} #ignored {left:450px;top:120px} #covered {left:450px;top:250px}
 #overlay {position:absolute;left:445px;top:240px;width:320px;height:65px;background:#222;z-index:5}
 #scroll {position:absolute;top:350px;left:100px;width:320px;height:170px;overflow:auto;background:#182331}
 #inside {margin:40px 10px 0;width:260px;height:30px;background:#456} #spacer {height:350px}
 #auto {position:absolute;left:500px;top:400px;width:100px;height:32px}
 </style><div class="ledge" id="top" data-snow-surface></div><div class="ledge" id="lower" data-snow-surface></div>
 <div data-snow-ignore><div class="ledge" id="ignored" data-snow-surface></div></div><div class="ledge" id="covered" data-snow-surface></div><div id="overlay"></div>
 <div id="scroll"><div id="inside" data-snow-surface></div><div id="spacer"></div></div><button id="auto">Auto</button>''')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 result=page.evaluate('''() => {
 const s=new ViewportSnow({domSnow:true,domSnowAuto:true,domSnowRate:100,domSnowShed:100,showSnowBalls:false,wind:0,gusts:0,frost:0,countSnowflake:1,brushRadius:20});cancelAnimationFrame(s.frame);
 const d=s.domSnow, el=id=>document.getElementById(id), state=id=>d.states.get(el(id)), scan=()=>d.refresh(performance.now(),true), check=(ok,msg)=>{if(!ok)throw Error(msg)}, sum=st=>st.h.reduce((a,b)=>a+b,0);
 scan();check(state('top')&&state('lower')&&state('inside')&&state('auto'),'discovery');check(!state('ignored')&&!state('covered'),'excluded and occluded');
 const hit=d.collision(140,90,160,150);check(hit?.st===state('top'),'swept diagonal collision');d.land(hit,1);check(sum(state('top'))>0,'deposition');
 const old=sum(state('top'));s.particles=[{x:160,y:116,vx:0,vy:120,depth:1,phase:0,spin:0,angle:0,crystal:false}];s.particleTime=100;s.paintWeather(165);check(sum(state('top'))>old,'actual weather deposition');
 d.paint();check(d.ctx.getImageData(160,118,1,1).data[3]>0,'rendered cap');
 const inside=state('inside');inside.h.fill(10);const oldY=inside.top;el('scroll').scrollTop=20;scan();check(state('inside')===inside&&inside.top===oldY-20&&sum(inside)>0,'scroll tracking');
 el('scroll').scrollTop=90;scan();check(!d.active.includes(inside)&&sum(inside)>0,'clipped state retained');el('scroll').scrollTop=0;scan();check(d.active.includes(inside),'return to view');
 const newEl=document.createElement('div');newEl.setAttribute('data-snow-surface','');newEl.style.cssText='position:absolute;left:800px;top:150px;width:100px;height:30px;background:#345';document.body.append(newEl);scan();check(d.states.has(newEl),'dynamic add');newEl.remove();scan();check(!d.states.has(newEl),'dynamic remove');
 s.updateOptions({domSnowAuto:false});scan();check(!state('auto')&&state('top'),'manual selectors');
 const prior=sum(state('top'));s.setPreviewMode(true);d.catchUp(60000);check(sum(state('top'))===prior&&d.canvas.style.visibility==='hidden','preview');s.setPreviewMode(false);
 s.updateOptions({domSnowMaxHeight:8});check(state('inside').h.every(h=>h<=8),'live height clamp');
 s.setManual(true);s.eraseStroke({x:110,y:116},{x:390,y:116});check(sum(state('top'))===0,'brush cap');s.setManual(false);
 // Deterministic eroded particle: moves from upper cap to lower ledge.
 s.updateOptions({domSnowMaxHeight:24,wind:100});state('top').h.fill(15);state('lower').h.fill(0);
 const before=sum(state('top')), rand=Math.random;Math.random=()=>0;d.lastStep=100;d.step(165);Math.random=rand;check(sum(state('top'))<before&&d.falling.length>0&&d.falling.every(f=>f.vx>0),'right shed');
 d.falling=[{x:170,y:250,vx:0,vy:200,mass:60,origin:state('top'),age:0}];s.updateOptions({wind:0});d.lastStep=200;d.step(265);check(sum(state('lower'))>0,'redeposition on lower ledge');
 s.updateOptions({wind:-100});state('top').h.fill(15);d.falling=[];Math.random=()=>0;d.lastStep=300;d.step(365);Math.random=rand;check(d.falling.length>0&&d.falling.every(f=>f.vx<0),'left shed');
 s.updateOptions({wind:0});s.startPlow();check(s.mode==='plow'&&s.route.bands[0].startY<120/s.ch&&s.covered===0,'DOM-only plow route');const r=s.route;s.advancePlow(r.start+r.duration+1);check(!d.hasSnow()&&s.mode==='normal','DOM cleanup');
 s.updateOptions({countSnowflake:180});d.catchUp(10000);check(d.hasSnow(),'elapsed catchup');s.updateOptions({catchUp:false});const n=sum(state('top'));d.catchUp(60000);check(sum(state('top'))===n,'catchup disabled');
 s.updateOptions({domSnow:false});check(!d.states.size&&!d.hasSnow()&&d.canvas.width===1,'disabled cleanup');s.destroy();check(!document.querySelector('.snow-viewport'),'destroy');
 return {surfaces:true,collision:true,scroll:true,clipping:true,dynamic:true,wind:true,redeposit:true,brush:true,plow:true,catchup:true};
 }''')
 assert not errors,errors
 print('PASS DOM:',result)
 b.close()
