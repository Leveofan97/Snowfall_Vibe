from pathlib import Path
from playwright.sync_api import sync_playwright
import os, math
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1000,'height':650}); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<style>'+ (root/'dist/snow.min.css').read_text() + '''</style><style>
 body {margin:0;background:#16283b} .ledge {position:absolute;background:#345a78;width:300px;height:40px;left:100px;border:0}
 #top {top:120px} #lower {top:260px}
 </style><button class="ledge" id="top" data-snow-surface>Click</button><div class="ledge" id="lower" data-snow-surface></div>''')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 page.evaluate('''() => {window.s=new ViewportSnow({domSnow:true,domSnowAuto:false,domSnowCursor:55,domSnowCursorRadius:18,domSnowShed:0,showSnowBalls:false,showSnowflakes:false,wind:0,gusts:0,frost:0});cancelAnimationFrame(s.frame);
 window.d=s.domSnow;d.refresh(performance.now(),true);window.topState=d.states.get(document.querySelector('#top'));window.lower=d.states.get(document.querySelector('#lower'));
 window.mass=()=>topState.h.reduce((a,b)=>a+b,0)*topState.bw;window.seed=()=>{topState.h.fill(18);lower.h.fill(0);d.falling=[];d.resetCursor();};window.process=()=>d.disturbCursor();window.clicks=0;document.querySelector('#top').addEventListener('click',()=>clicks++);seed();}''')
 before=page.evaluate('mass()');page.mouse.move(160,109);page.evaluate('process()');after=page.evaluate('mass()')
 assert 0<after<before,(before,after)
 assert math.isclose(before-after,page.evaluate('d.falling.reduce((a,f)=>a+f.mass,0)'),abs_tol=.001)
 assert page.evaluate('topState.h[0]===18 && topState.h.at(-1)===18')
 # A stationary pointer does not continually erode the cap.
 for _ in range(10):page.evaluate('process()')
 assert page.evaluate('mass()')==after
 # Continuous movement includes the swept path between mouse events.
 page.mouse.move(300,109);page.evaluate('process()')
 assert page.evaluate('topState.h.slice(6,16).every(h=>h<18)')
 assert page.evaluate('d.falling.some(f=>f.vx>0)')
 # Mouse events far below the cap do not affect it; clicks remain normal.
 page.evaluate('seed()');page.mouse.move(200,148);page.evaluate('process()');assert page.evaluate('mass()')==before
 page.mouse.click(200,148);assert page.evaluate('clicks')==1
 # Setting 0 disables hover and the same option updates in-place.
 page.evaluate('s.updateOptions({domSnowCursor:0});seed()');page.mouse.move(190,110);page.evaluate('process()');assert page.evaluate('mass()')==before
 page.evaluate('s.updateOptions({domSnowCursor:100,domSnowCursorRadius:32});seed()');page.mouse.move(210,110);page.evaluate('process()');assert page.evaluate('mass()')<before
 # Pressed mouse and touch are not hover.
 page.evaluate('seed()');page.mouse.down();page.mouse.move(260,110);page.evaluate('process()');page.mouse.up();assert page.evaluate('mass()')==before
 page.evaluate("document.body.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:220,clientY:110}));process()")
 assert page.evaluate('mass()')==before
 # Preview, manual and automatic modes do not also run passive erosion.
 for start,stop in [('s.setPreviewMode(true)','s.setPreviewMode(false)'),('s.setManual(true)','s.setManual(false)'),('s.startPlow()','s.stopMode()')]:
  page.evaluate('seed();'+start);page.mouse.move(230,110);page.evaluate('process()');assert page.evaluate('mass()')==before
  page.evaluate(stop)
 # Scroll/blur invalidates pending strokes.
 page.evaluate('seed()');page.mouse.move(240,110);page.evaluate("window.dispatchEvent(new Event('scroll'));process();d.refresh(performance.now(),true)");assert page.evaluate('mass()')==before
 # Particles removed by the cursor use the existing physical redeposition pipeline.
 page.mouse.move(250,110);page.evaluate('process()');assert page.evaluate('d.falling.length')>0
 page.evaluate('''() => {const f=d.falling[0];d.falling=[f];Object.assign(f,{x:200,y:250,vx:0,vy:200,age:0});d.lastStep=100;d.step(165)}''')
 assert page.evaluate('lower.h.some(h=>h>0)')
 # Capacity never exceeds the shared limit; snow is not removed without a particle slot.
 page.evaluate('seed();d.falling=Array.from({length:160},()=>({}));');page.mouse.move(270,110);page.evaluate('process()');assert page.evaluate('mass()')==before and page.evaluate('d.falling.length')==160
 page.evaluate('d.falling=[];s.destroy()');page.mouse.move(250,110);assert page.evaluate('d.cursorPath.length===0 && !document.querySelector(".snow-viewport")')
 assert not errors,errors
 print('PASS cursor: hover, mass, swept stroke, local trace, stationary, click, disabled, drag/touch, preview/manual/plow, scroll, redeposit, budget, destroy')
 b.close()
