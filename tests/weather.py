from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1000,'height':650})
 page.set_content('<style>'+ (root/'dist/snow.min.css').read_text() + '</style><button id="under">Test</button>')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 result=page.evaluate('''() => {
   const s = new ViewportSnow({fullCoverMs:10000,countSnowflake:180,wind:0,gusts:0,showSnowBalls:true});
   cancelAnimationFrame(s.frame);
   const now=Date.now(); s.advance(now+3000); s.paint();
   const cov=s.getCoverage(); if(cov<.25 || cov>.6) throw Error('accumulation');
   s.lastTime=Date.now(); s.updateOptions({wind:100,gusts:0,countSnowflake:300});
   if(s.getCoverage()<cov || s.particles.length>300) throw Error('lost snow');
   for(let i=1;i<100;i++) s.paintWeather(i*33);
   const vxR=s.particles.reduce((n,f)=>n+f.vx,0)/s.particles.length;
   s.updateOptions({wind:-100}); for(let i=100;i<200;i++) s.paintWeather(i*33);
   const vxL=s.particles.reduce((n,f)=>n+f.vx,0)/s.particles.length;
   if(vxR<100 || vxL>-100) throw Error('wind direction');
   s.setPreviewMode(true); const before=s.getCoverage(); s.advance(Date.now()+60000);
   if(s.getCoverage()!==before || s.canvas.style.visibility!=='hidden' || !s.controls.hidden) throw Error('preview');
   s.updateOptions({wind:50}); if(!s.controls.hidden) throw Error('preview lost');
   s.setPreviewMode(false); if(s.canvas.style.visibility==='hidden'||s.controls.hidden) throw Error('preview restore');
   s.updateOptions({showSnowBalls:false,showControls:false}); if(s.getCoverage()!==0||!s.controls.hidden) throw Error('decorative mode');
   s.updateOptions({showSnowBalls:true,showControls:true}); s.advance(Date.now()+20000); s.paint();
   if(s.getCoverage()!==1 || s.ctx.getImageData(0,0,1,1).data[3]!==255) throw Error('full');
   s.destroy(); if(document.querySelector('.snow-viewport')) throw Error('destroy');
   return {coverage:cov, windRight:Math.round(vxR),windLeft:Math.round(vxL),particleCount:300};
 }''')
 assert not errors,errors
 print('PASS weather, preview, live update, decorative mode, full cover, destroy:',result)
 b.close()
