from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1000, 'height': 650})
    page.set_content('<style>' + (root/'dist/snow.min.css').read_text() + '</style>')
    page.add_script_tag(content=(root/'lib/ViewportSnow.js').read_text().replace('export default class', 'window.ViewportSnow = class'))
    results = page.evaluate('''() => {
      const s = new ViewportSnow({showSnowflakes:false, showSnowBalls:false, plowDuration:12000});
      const results = [];
      function check(name, ranges) {
        s.clear();
        for (const [a,b] of ranges) for(let y=a;y<b;y++) for(let x=0;x<s.cols;x++) {
          s.cells[y*s.cols+x]=1; s.covered++;
        }
        s.startPlow();
        const r=s.route, top=ranges[0][0];
        if(r.bands[0].startY!==top) throw Error(name+' wrong start');
        for(const band of r.bands) {
          if(!ranges.some(([a,b])=>a<band.endY&&b>band.startY)) throw Error(name+' empty band');
        }
        if(top>0 && r.duration>=s.plowDuration) throw Error(name+' duration not reduced');
        const y=new DOMMatrix(getComputedStyle(s.plow).transform).m42+32;
        if(y<top*s.ch-32) throw Error(name+' plow above snow');
        s.advancePlow(r.start+r.duration/2);
        if(s.covered===0 || s.getCoverage()>=ranges.reduce((n,[a,b])=>n+b-a,0)/s.rows) throw Error(name+' not progressive');
        s.advancePlow(r.start+r.duration+1);
        if(s.covered!==0 || s.mode!=='normal') throw Error(name+' snow remains');
        results.push({name, startY:Math.round(top*s.ch), passes:r.bands.length, duration:r.duration});
      }
      check('bottom 20%', [[Math.floor(s.rows*.8),s.rows]]);
      check('separated patches', [[20,25],[100,110]]);
      check('full screen', [[0,s.rows]]);
      s.destroy(); return results;
    }''')
    print(results)
    browser.close()
