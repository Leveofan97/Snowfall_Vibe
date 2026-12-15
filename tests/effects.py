from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1000,'height':650}); errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.set_content('<style>'+ (root/'dist/snow.min.css').read_text() + '</style><body style="background:#192b40"><button id="under">Test</button></body>')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 result=page.evaluate('''() => {
 const s=new ViewportSnow({fullCoverMs:10000, frostMs:1000, frost:100, snowSpray:100,snowDrift:100,wind:100});
 cancelAnimationFrame(s.frame);
 const t=Date.now();s.advance(t+2500);s.paint();
 const count=s.covered, mass=()=>s.cells.reduce((a,b)=>a+b,0), moment=()=>s.cells.reduce((a,b,i)=>a+b*(i%s.cols),0);
 const m0=moment();let moved=0;for(let i=0;i<30;i++) moved+=s.transportSnow();
 if(!moved || moment()<=m0 || s.covered!==count || mass()!==count) throw Error('right drift/mass');
 s.wind=-100;const m1=moment();for(let i=0;i<30;i++)s.transportSnow();if(moment()>=m1||mass()!==count)throw Error('left drift/mass');
 if(s.frostPlants.some(f=>f.age!==1))throw Error('frost growth');
 const alpha=()=>s.frostCtx.getImageData(0,0,s.frost.width,s.frost.height).data.some((v,i)=>i%4===3&&v>0);
 if(!alpha())throw Error('frost pixels');
 s.debris.length=0;s.setManual(true);s.eraseStroke({x:100,y:550},{x:800,y:550});
 if(s.covered>=count||!s.debris.some(p=>p.kind==='brush'))throw Error('manual spray');
 const f=s.frostPlants[0];s.eraseStroke({x:f.x,y:f.y},{x:f.x,y:f.y});if(f.age!==0)throw Error('manual frost');
 s.setManual(false);s.debris.length=0;s.startPlow();const r=s.route;s.advancePlow(r.start+r.duration*.4);
 if(!s.debris.some(p=>p.kind==='plow'))throw Error('plow spray');
 s.advancePlow(r.start+r.duration+1);if(s.covered||s.frostPlants.some(f=>f.age))throw Error('cleanup');
 s.updateOptions({snowSpray:0,snowDrift:0,frost:0});s.advance(Date.now()+3000);s.paint();s.debris.length=0;
 if(s.transportSnow()||alpha())throw Error('disabled');
 s.setManual(true);s.eraseStroke({x:300,y:630},{x:600,y:630});if(s.debris.length)throw Error('spray disabled');
 s.setManual(false);s.updateOptions({frost:100});s.setPreviewMode(true);const ages=s.frostPlants.map(f=>f.age);s.advance(Date.now()+60000);
 if(s.frostPlants.some((f,i)=>f.age!==ages[i])||s.frost.style.visibility!=='hidden')throw Error('preview frost');
 s.setPreviewMode(false);s.advance(Date.now()+2000);s.paint();if(!alpha())throw Error('frost restore');
 s.clear();if(alpha()||s.debris.length||s.covered)throw Error('reset');
 s.destroy();return {movedRight:moved, mass:count, frost:true, spray:true};
 }''')
 assert not errors, errors
 print('PASS effects:',result)
 b.close()
