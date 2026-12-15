from playwright.sync_api import sync_playwright
from pathlib import Path
base=Path(__file__).resolve().parents[1] / 'examples'
def load(page, name):
 html=(base/name).read_text().replace('<link rel="stylesheet" href="../dist/snow.min.css" />', '<style>'+ (base.parent/'dist/snow.min.css').read_text()+'</style>').replace('<link rel="stylesheet" href="../dist/snow.min.css">', '<style>'+ (base.parent/'dist/snow.min.css').read_text()+'</style>').replace('<script src="../dist/Snow.min.js"></script>', '<script>'+ (base.parent/'dist/Snow.min.js').read_text()+'</script>')
 page.set_content(html)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM_PATH'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(viewport={'width':1000,'height':650}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 load(page,'viewport.html');page.evaluate("snow.destroy(); window.snow=new Snow({mode:'viewport',fullCoverMs:1000,plowDuration:1200,countSnowflake:20})")
 page.wait_for_timeout(1200);assert page.evaluate('snow.getCoverage()')==1
 assert page.locator('.snow-viewport-cover').evaluate('(c)=>c.getContext("2d").getImageData(1,1,1,1).data[3]')==255
 page.locator('#site-button').click();assert page.locator('#click-count').inner_text()=='0 нажатий'
 page.get_by_role('button',name='Протереть').click();page.mouse.move(100,300);page.mouse.down();page.mouse.move(800,300,steps=6);page.mouse.up()
 cov=page.evaluate('snow.getCoverage()');assert .65<cov<.99,cov
 page.keyboard.press('Escape');assert not page.locator('.snow-viewport').evaluate('(e)=>e.classList.contains("is-manual")')
 page.set_viewport_size({'width':800,'height':500});page.wait_for_timeout(100);assert page.evaluate('snow.getCoverage()')>.5
 page.get_by_role('button',name='Снегоуборщик').click();page.wait_for_timeout(500);assert page.locator('.snow-viewport-plow').is_visible();page.wait_for_function("!document.querySelector('.snow-viewport').classList.contains('is-plowing')");assert page.evaluate('snow.getCoverage()')<.3
 page.evaluate('snow.clear()');assert page.evaluate('snow.getCoverage()')==0
 page.locator('#site-button').click();assert '1 нажатий'==page.locator('#click-count').inner_text()
 page.evaluate('snow.destroy()');assert page.locator('.snow-viewport').count()==0
 # Simulate time passing while rAF isn't scheduled (system clock jump).
 page.evaluate("window.snow=new Snow({mode:'viewport',fullCoverMs:180000,idleDelayMs:20000}); window.realNow=Date.now; const t=Date.now(); Date.now=()=>t+210000")
 page.wait_for_timeout(100);assert page.evaluate('snow.getCoverage()')==1
 page.evaluate('Date.now=realNow;snow.destroy()')
 # Legacy smoke check.
 page=b.new_page();page.on('pageerror',lambda e:errors.append(str(e)));load(page,'snowflakes-with-snow-balls.html');assert page.locator('.snowflake').count()==100;assert page.locator('.snowball-box').count()==1
 assert not errors,errors
 # Touch interaction.
 mobile=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=2)
 load(mobile,'viewport.html');mobile.evaluate("snow.destroy();window.snow=new Snow({mode:'viewport',fullCoverMs:1000})");mobile.wait_for_timeout(1200);mobile.get_by_role('button',name='Протереть').tap();mobile.touchscreen.tap(140,320);assert mobile.evaluate('snow.getCoverage()')<1
 b.close()
 print('PASS: full coverage, canvas alpha, brush, Esc, resize, plow, clear, click-through, destroy, elapsed-time simulation, legacy smoke, mobile touch')
