from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1000,'height':650},device_scale_factor=1.5)
 page.set_content('<style>'+(root/'dist/snow.min.css').read_text()+'</style><button data-snow-surface style="position:absolute;top:200px;left:100px;width:180px;height:60px;border-radius:20px">Surface</button>')
 page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class','window.ViewportSnow = class'))
 print(page.evaluate('''() => {
 const s=new ViewportSnow({countSnowflake:600,wind:100,gusts:100,domSnow:true,showSnowBalls:false,showControls:false});cancelAnimationFrame(s.frame);
 const d=s.domSnow;const st=d.active[0],check=(x,msg)=>{if(!x)throw Error(msg)};check(st,'surface');st.h.fill(10);d.paint();const old=st.capCache;d.paint();check(st.capCache===old,'cache reused');
 st.h[2]+=2;d.paint();check(st.capCache!==old,'cache invalidated');
 const full=s.flakes.width,staticWidth=s.canvas.width;let t=100;s.adaptQuality(t);for(let i=0;i<100;i++){t+=50;s.adaptQuality(t)}
 check(s.fxQuality===.55&&s.flakes.width<full,'adaptive downscale');check(s.canvas.width===staticWidth,'static quality');
 s.paintWeather(100);check(s.particles.length===600,'count preserved');for(let i=0;i<400;i++){t+=16;s.adaptQuality(t)}check(s.fxQuality>.55,'quality recovery');
 s.updateOptions({adaptiveQuality:false});s.adaptQuality(t+16);check(s.fxQuality===1&&s.flakes.width===full,'opt-out');
 s.clear();check(!d.hasSnow(),'clear');s.destroy();return 'PASS performance: cache reuse, invalidation, adaptive scaling, static resolution, 600 particles, recovery, opt-out';
 }'''));b.close()
