// Viewport accumulation extension. Original snowflake and plow artwork: Alaev-Co (MIT).
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const number = (value, fallback, min, max) => Number.isFinite(value) ? clamp(value, min, max) : fallback;

// The top of a rounded CSS box is an elliptical arc, not its bounding rectangle.
// Read used radii in CSS pixels and normalize overlapping corners like CSS does.
function snowSurfaceGeometry(el, r, style) {
  const w=r.width,h=r.height;
  const lw=el.offsetWidth||w,lh=el.offsetHeight||h;
  const read=value=>{
    const [a,b=a]=value.trim().split(/\s+/);
    const px=(v,size,scale)=>Math.max(0,parseFloat(v)||0)*(v.endsWith('%')?size/100:scale);
    return [px(a,w,w/lw),px(b,h,h/lh)];
  };
  const corners=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius].map(read);
  const [tl,tr,br,bl]=corners;
  const scale=Math.min(1,w/(tl[0]+tr[0]||1),w/(bl[0]+br[0]||1),h/(tl[1]+bl[1]||1),h/(tr[1]+br[1]||1));
  for(const c of corners){c[0]*=scale;c[1]*=scale;}
  // Optional developer override for custom-drawn or masked icons. Actual CSS radii
  // remain the default; shape hints never change the element's layout.
  const hint=el.getAttribute('data-snow-shape');
  if(hint==='flat'){tl.fill(0);tr.fill(0);}
  else if(hint==='round'){tl[0]=tr[0]=w/2;tl[1]=tr[1]=h/2;}
  else if(hint==='rounded'&&tl[0]+tr[0]<1){tl[0]=tr[0]=Math.min(w/2,h*.25);tl[1]=tr[1]=Math.min(h/2,w*.25);}
  return {tl,tr,w,h,compact:w<=96&&h<=96,rounded:tl[0]+tr[0]>1};
}
function snowSupport(g,x) {
  const u=clamp(x,0,g.w);
  const arc=(distance,[rx,ry])=>rx>0&&ry>0&&distance<rx?ry*(1-Math.sqrt(Math.max(0,1-(1-distance/rx)**2))):0;
  return Math.max(arc(u,g.tl),arc(g.w-u,g.tr));
}
// DOM snow: bounded, element-local snow profiles with swept particle collisions.
// This layer is decorative; it never changes target styles, layout or hit testing.
class DomSnow {
  constructor(snow) {
    this.s = snow; this.states = new Map(); this.active = []; this.buckets = new Map();
    this.surfaceSerial=0; this.paintDirty=true; this.lastCapPaint=0; this.falling = []; this.cursorPath = []; this.cursorLast = null; this.lastScan = -Infinity; this.dirty = true; this.lastStep = 0;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'snow-viewport-dom';
    this.canvas.setAttribute('aria-hidden', 'true'); this.ctx = this.canvas.getContext('2d');
    snow.root.insertBefore(this.canvas, snow.canvas);
    snow.on(window, 'scroll', () => { this.dirty = true; this.resetCursor(); }, {capture:true, passive:true});
    snow.on(window, 'pointermove', e => this.queueCursor(e), {capture:true, passive:true});
    snow.on(window, 'pointerdown', () => this.resetCursor(), {capture:true, passive:true});
    snow.on(window, 'pointercancel', () => this.resetCursor(), {passive:true});
    snow.on(window, 'pointerout', e => { if(!e.relatedTarget)this.resetCursor(); }, {passive:true});
    snow.on(window, 'blur', () => this.resetCursor());
    snow.on(document, 'visibilitychange', () => this.resetCursor());
    this.configure();
  }
  configure() {
    const c=this.s.config;
    const wasEnabled=this.enabled, wasAuto=this.auto;
    this.enabled=c.domSnow===true;
    this.auto=c.domSnowAuto!==false;
    this.maxHeight=number(c.domSnowMaxHeight,22,4,50);
    this.rate=number(c.domSnowRate,100,0,200);
    this.shed=number(c.domSnowShed,70,0,100);
    this.cursorStrength=number(c.domSnowCursor,55,0,100);
    this.cursorRadius=number(c.domSnowCursorRadius,18,6,40);
    this.resetCursor();this.paintDirty=true;
    if(!this.enabled && wasEnabled!==false) this.clear(true);
    else for(const state of this.states.values()) for(let i=0;i<state.h.length;i++) state.h[i]=Math.min(state.h[i],this.limit(state,i));
    if(wasEnabled!==this.enabled||wasAuto!==this.auto){this.dirty=true;this.lastScan=-Infinity;if(this.s.width)this.resize();}
  }
  resize() {
    const w=this.enabled?this.s.canvas.width:1,h=this.enabled?this.s.canvas.height:1;
    if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}
    this.dirty=true; this.paintDirty=true; this.lastScan=-Infinity; this.resetCursor();
  }
  clear(drop=false) {
    this.resetCursor();
    if(drop){this.states.clear();this.active=[];this.buckets.clear();}
    else for(const state of this.states.values()) state.h.fill(0);
    this.falling.length=0; this.paintDirty=true; this.lastCapPaint=0; this.ctx.setTransform(1,0,0,1,0,0);this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);
  }
  // Re-measure only at a bounded cadence; no observer on the entire Vue tree.
  refresh(now,force=false) {
    if(!this.enabled || this.s.preview || (!force&&this.s.covered===this.s.cells.length&&this.s.mode==='normal')) return;
    if(!force && now-this.lastScan<(this.dirty?65:650)) return;
    this.lastScan=now;this.dirty=false;
    const s=this.s;
    for(const [el] of this.states) if(!el.isConnected || el.closest('[data-snow-ignore]')||el.getAttribute('data-snow-surface')==='off'||(!this.auto&&!el.hasAttribute('data-snow-surface'))) this.states.delete(el);
    const explicit=document.querySelectorAll('[data-snow-surface]');
    const automatic=this.auto?document.querySelectorAll('button, [role="button"], article, .ant-card, .ant-avatar, .ant-tabs-nav, [role="toolbar"], [role="tab"], [data-snow-auto]'):[];
    const candidates=new Set();
    for(const nodes of [explicit,automatic]) for(const el of nodes){if(candidates.size>=500)break;candidates.add(el);}
    const active=[];let checks=0;
    const clipCache=new Map();
    const clipFor=el=>{
      if(!el||el===document.body||el===document.documentElement)return {left:0,top:0,right:s.width,bottom:s.height};
      if(clipCache.has(el))return clipCache.get(el);
      const clip={...clipFor(el.parentElement)},style=getComputedStyle(el);
      if(/hidden|clip|scroll|auto/.test(style.overflowX+' '+style.overflowY)){
        const r=el.getBoundingClientRect(), left=r.left+el.clientLeft,top=r.top+el.clientTop;
        if(/hidden|clip|scroll|auto/.test(style.overflowX)){clip.left=Math.max(clip.left,left);clip.right=Math.min(clip.right,left+el.clientWidth);}
        if(/hidden|clip|scroll|auto/.test(style.overflowY)){clip.top=Math.max(clip.top,top);clip.bottom=Math.min(clip.bottom,top+el.clientHeight);}
      }
      clipCache.set(el,clip);return clip;
    };
    for(const el of candidates) {
      if(active.length>=90 || checks>=1000)break;
      if(s.root.contains(el)||el.closest('[data-snow-ignore]')||el.getAttribute('data-snow-surface')==='off')continue;
      const r=el.getBoundingClientRect();
      if(r.width<12||r.height<10||r.top<0||r.top>=s.height||r.right<=0||r.left>=s.width)continue;
      const style=getComputedStyle(el);
      if(style.visibility!=='visible'||style.display==='none'||Number(style.opacity)===0)continue;
      // A point just inside the top edge must belong to this element. This rejects
      // clipped/covered items, including scroll panes and modal occlusion.
      const clip=clipFor(el.parentElement);
      if(r.top<clip.top||r.top>=clip.bottom||r.right<=clip.left||r.left>=clip.right)continue;
      const geometry=snowSurfaceGeometry(el,r,style);
      const n=Math.max(2,Math.min(48,Math.ceil(r.width/(geometry.compact?6:12)))), bw=r.width/n;
      const base=Float32Array.from({length:n},(_,i)=>r.top+snowSupport(geometry,(i+.5)*bw));
      const visible=new Uint8Array(n);let seen=0;
      for(let i=0;i<n&&checks<1000;i++) {
        const x=r.left+(i+.5)*bw;
        if(x<clip.left||x>=clip.right)continue;
        checks++;
        const y=Math.min(s.height-.5,base[i]+Math.min(2.5,r.height/5));
        let hit=document.elementFromPoint(x,y);
        if(hit&&s.root.contains(hit))hit=document.elementsFromPoint(x,y).find(e=>!s.root.contains(e));
        if(hit&&(hit===el||el.contains(hit))&&!hit.closest('[data-snow-ignore]')){visible[i]=1;seen++;}
      }
      if(!seen)continue;
      let st=this.states.get(el);
      if(!st){if(this.states.size>=180){const oldest=[...this.states].find(([_,v])=>!active.includes(v));if(oldest)this.states.delete(oldest[0]);else continue;}st={el,h:new Float32Array(n),seed:++this.surfaceSerial*2.39996323};this.states.set(el,st);}
      if(st.h.length!==n){const old=st.h;st.h=Float32Array.from({length:n},(_,i)=>old[Math.min(old.length-1,Math.floor((i+.5)*old.length/n))]);}
      Object.assign(st,{left:r.left,top:r.top,width:r.width,bw,visible,clip,geometry,base});
      for(let i=0;i<n;i++)st.h[i]=Math.min(st.h[i],this.limit(st,i));
      active.push(st);
    }
    this.active=active;this.paintDirty=true;this.buckets.clear();
    for(const st of active) for(let k=Math.floor(Math.max(0,st.left)/64);k<=Math.floor(Math.min(s.width,st.left+st.width)/64);k++) {
      if(!this.buckets.has(k))this.buckets.set(k,[]);this.buckets.get(k).push(st);
    }
  }
  limit(st,i) {
    const g=st.geometry;if(!g||!g.compact)return this.maxHeight;
    // Small icons cannot carry the same slab as a full-width panel. Reduce
    // capacity towards curved shoulders to form a crown instead of a visor.
    const u=(i+.5)/st.h.length;
    const crown=g.rounded?.28+.72*Math.sin(Math.PI*u)**.65*(1+.12*Math.sin(st.seed+u*5)):1;
    return Math.min(this.maxHeight,g.w*.34,g.h*.46)*Math.min(1,crown);
  }
  canGrow() {
    const s=this.s;
    return this.enabled&&!s.preview&&s.mode==='normal'&&(!document.hidden||s.catchUp)&&Date.now()>=s.lastActivity+s.idleDelayMs;
  }
  // Crossings are tested against the current cap, not the DOM element's entire box.
  collision(x0,y0,x1,y1,skip=null) {
    if(!this.enabled||this.s.preview||y1<=y0||!this.active.length)return null;
    let best=null;
    const first=Math.floor(Math.min(x0,x1)/64),last=Math.floor(Math.max(x0,x1)/64);
    const seen=first===last?null:new Set();
    for(let k=first;k<=last;k++)for(const st of this.buckets.get(k)||[]) {
      if(st===skip||seen?.has(st))continue;if(seen)seen.add(st);
      if(y0>st.top+Math.max(st.geometry.tl[1],st.geometry.tr[1])+1||y1<st.top-this.maxHeight)continue;
      const min=Math.max(0,Math.floor((Math.min(x0,x1)-st.left)/st.bw));
      const max=Math.min(st.h.length-1,Math.floor((Math.max(x0,x1)-st.left)/st.bw));
      for(let i=min;i<=max;i++) {
        if(!st.visible[i]||(!this.rate&&st.h[i]<.25))continue;
        const y=Math.max(st.clip.top,st.base[i]-st.h[i]),t=(y-y0)/(y1-y0);
        if(t<0||t>1||(best&&t>=best.t))continue;
        const x=x0+(x1-x0)*t;
        const s=this.s,c=Math.floor(x/s.cw),r=Math.floor(y/s.ch);
        if(c>=0&&c<s.cols&&r>=0&&r<s.rows&&s.cells[r*s.cols+c])continue;
        if(x>=st.left+i*st.bw&&x<st.left+(i+1)*st.bw&&x>=st.clip.left&&x<st.clip.right)best={st,i,x,y,t};
      }
    }
    return best;
  }
  deposit(hit,amount) {
    const {st,i}=hit; this.paintDirty=true; st.h[i]=Math.min(this.limit(st,i),st.h[i]+amount);
    // Small lateral settling, keeping the cap from forming needle-like spikes.
    for(const j of [i-1,i+1])if(j>=0&&j<st.h.length&&st.visible[j]&&st.h[i]-st.h[j]>5){const m=Math.min((st.h[i]-st.h[j]-5)*.24,Math.max(0,this.limit(st,j)-st.h[j]));st.h[i]-=m;st.h[j]+=m;}
  }
  land(hit,depth) {
    if(this.canGrow()&&this.rate>0)this.deposit(hit,(1.4+depth*2.8)*this.rate/100);
  }
  catchUp(elapsed) {
    const s=this.s;
    if(!this.enabled||!s.catchUp||s.preview||s.mode!=='normal'||s.config.showSnowflakes===false||s.reduceMotion||elapsed<1000||!this.rate)return;
    // Approximate missed landings on the last known visible surfaces, not a replay.
    this.paintDirty=true;
    const height=elapsed/1000*s.intensity/180*this.rate/100*.65;
    for(const st of this.active)for(let i=0;i<st.h.length;i++)if(st.visible[i])st.h[i]=Math.min(this.limit(st,i),st.h[i]+height*(.8+.2*Math.sin(i*1.6+1)));
  }
  resetCursor() { this.cursorLast=null; this.cursorPath.length=0; }
  cursorAllowed() {
    const s=this.s;
    return this.enabled&&this.cursorStrength>0&&!s.preview&&s.mode==='normal'&&!s.reduceMotion&&!document.hidden;
  }
  queueCursor(e) {
    // Observe hover only. Never capture the pointer or cancel a site event.
    if(!this.cursorAllowed()||e.pointerType!=='mouse'||e.buttons!==0||this.s.root.contains(e.target)) {this.resetCursor();return;}
    const p={x:e.clientX,y:e.clientY,t:performance.now()};
    const last=this.cursorLast;
    if(last&&Math.hypot(p.x-last.x,p.y-last.y)<.5)return;
    this.cursorLast=p;
    // Long gaps and teleporting cursors are not continuous strokes.
    const continuous=last&&p.t-last.t<=220&&Math.hypot(p.x-last.x,p.y-last.y)<=320;
    const a=continuous?last:p;
    const dx=p.x-a.x,dy=p.y-a.y,len=Math.hypot(dx,dy);
    const speed=continuous?Math.min(280,len/Math.max(.016,(p.t-a.t)/1000)):0;
    const count=Math.max(1,Math.ceil(len/Math.min(5,this.cursorRadius*.45)));
    // Queue bounded samples; physical work happens in the existing animation loop.
    for(let i=1;i<=count;i++)this.cursorPath.push({x:a.x+dx*i/count,y:a.y+dy*i/count,dx:len?dx/len:0,dy:len?dy/len:0,speed,travel:len?len/count:Math.min(5,this.cursorRadius*.45)});
    if(this.cursorPath.length>96)this.cursorPath.splice(0,this.cursorPath.length-96);
  }
  disturbCursor() {
    if(!this.cursorAllowed()){this.resetCursor();return;}
    if(!this.cursorPath.length)return;
    if(this.dirty){this.resetCursor();return;} // do not touch stale geometry after scrolling
    const path=this.cursorPath.splice(0),r=this.cursorRadius,s=this.s;
    const detached=new Map();let slots=160-this.falling.length;
    if(slots<=0)return;
    for(const p of path){
      if(p.x<0||p.y<0||p.x>=s.width||p.y>=s.height)continue;
      const visited=new Set();
      for(let k=Math.floor((p.x-r)/64);k<=Math.floor((p.x+r)/64);k++)for(const st of this.buckets.get(k)||[]){
        if(visited.has(st))continue;visited.add(st);
        if(p.y<st.top-this.maxHeight-r||p.y>st.top+Math.max(st.geometry.tl[1],st.geometry.tr[1])+r)continue;
        const min=Math.max(0,Math.floor((p.x-r-st.left)/st.bw)),max=Math.min(st.h.length-1,Math.floor((p.x+r-st.left)/st.bw));
        for(let i=min;i<=max;i++){
          const h=st.h[i];if(!st.visible[i]||h<.25)continue;
          const x=st.left+(i+.5)*st.bw;
          const top=Math.max(st.clip.top,st.base[i]-h),bottom=Math.min(st.clip.bottom,st.base[i]+this.contact(st,i));
          if(x<st.clip.left||x>=st.clip.right||bottom<=top)continue;
          const y=clamp(p.y,top,bottom),distance=Math.hypot(x-p.x,y-p.y);
          if(distance>=r)continue;
          const col=Math.floor(x/s.cw),row=Math.floor(y/s.ch);
          if(col>=0&&col<s.cols&&row>=0&&row<s.rows&&s.cells[row*s.cols+col])continue;
          const falloff=(1-distance/r)**1.4;
          const fraction=1-Math.exp(-p.travel/5*this.cursorStrength/100*falloff*.46);
          const amount=h*fraction;if(amount<.015)continue;
          let bins=detached.get(st),f=bins?.get(i);
          if(!f){
            if(slots<=0)continue;slots--;
            if(!bins){bins=new Map();detached.set(st,bins);}
            const side=Math.sign(x-p.x)||Math.sign(p.dx)|| (i%2?1:-1);
            f={x,y:Math.max(st.clip.top,st.base[i]-h-1),vx:p.dx*(55+p.speed*.72)+side*38,vy:-25-Math.abs(p.dy)*18-p.speed*.09,mass:0,origin:st,age:0};
            bins.set(i,f);
          }
          // Aggregate actual removed snow into one physical particle per bin/frame.
          this.paintDirty=true;st.h[i]=Math.max(0,h-amount);f.mass+=(h-st.h[i])*st.bw;
        }
      }
    }
    for(const bins of detached.values())for(const f of bins.values())if(f.mass>0)this.falling.push(f);
  }
  step(timestamp) {
    const s=this.s,dt=this.lastStep?clamp((timestamp-this.lastStep)/1000,0,.065):0;this.lastStep=timestamp;
    if(!this.enabled||s.preview){this.resetCursor();return;}
    this.disturbCursor();
    const force=Math.abs(s.wind)/100*this.shed/100;
    if(s.mode==='normal'&&force>.20&&this.falling.length<160&&!s.reduceMotion) {
      const direction=Math.sign(s.wind);
      for(const st of this.active) {
        // Exposed caps erode in gusts; detached powder can settle on a lower ledge.
        for(let i=0;i<st.h.length;i++) {
          if(this.falling.length>=160)break;
          if(!st.visible[i]||st.h[i]<.8||Math.random()>dt*force*1.7)continue;
          const amount=Math.min(st.h[i],.8+force*2.8);st.h[i]-=amount;this.paintDirty=true;
          this.falling.push({x:st.left+(i+.5)*st.bw,y:st.base[i]-st.h[i]-1,vx:direction*(80+force*220),vy:-15-Math.random()*30,mass:amount*st.bw,origin:st,age:0});
        }
      }
    }
    for(let i=this.falling.length-1;i>=0;i--) {
      const f=this.falling[i],x=f.x,y=f.y;f.age+=dt;
      f.vx+=(s.wind*3.5-f.vx)*(1-Math.exp(-dt*1.8));f.vy+=220*dt;f.x+=f.vx*dt;f.y+=f.vy*dt;
      const hit=this.collision(x,y,f.x,f.y,f.origin);
      const col=Math.floor(f.x/s.cw),row=Math.floor(f.y/s.ch);
      const ground=col>=0&&col<s.cols&&(row>=s.rows||(row>=0&&s.cells[row*s.cols+col]));
      if(hit&&!ground&&s.mode==='normal'){this.deposit(hit,f.mass/hit.st.bw);this.falling.splice(i,1);}
      else if(ground||f.y>s.height+10||f.x<-30||f.x>s.width+30||f.age>7){
        if(ground&&s.config.showSnowBalls!==false&&s.mode==='normal'&&col>=0&&col<s.cols&&s.next[col]>=0)s.credit[col]+=f.mass/(s.cw*s.ch);
        this.falling.splice(i,1);
      }
    }
  }
  erase(a,b,r,kind='brush') {
    if(!this.enabled)return;
    const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy,s=this.s,samples=[];let removed=0;
    for(const st of this.active)for(let i=0;i<st.h.length;i++){
      if(!st.visible[i]||st.h[i]<=0)continue;
      const x=st.left+(i+.5)*st.bw,y=st.base[i]-st.h[i]/2;
      const t=len?clamp(((x-a.x)*dx+(y-a.y)*dy)/len,0,1):0;
      if(Math.hypot(x-a.x-t*dx,y-a.y-t*dy)<=r+Math.min(4,st.bw/2)){removed+=st.h[i]*st.bw/(s.cw*s.ch);if(samples.length<16)samples.push({x,y});st.h[i]=0;this.paintDirty=true;}
    }
    s.emitRemoved(samples,removed,dx,dy,kind);
  }
  hasSnow(){return this.active.some(st=>st.h.some((h,i)=>h>.25&&st.visible[i]));}
  markBands(occupied){
    for(const st of this.active)for(let i=0;i<st.h.length;i++)if(st.visible[i]&&st.h[i]>.25){
      const y0=clamp(Math.floor((st.base[i]-st.h[i])/this.s.ch),0,occupied.length-1),y1=clamp(Math.floor((st.base[i]+this.contact(st,i))/this.s.ch),0,occupied.length-1);
      for(let y=y0;y<=y1;y++)occupied[y]=1;
    }
  }
  contact(st,i) {
    // A small snow lip overlaps the face instead of hovering above it.
    return Math.min(st.geometry.compact?4.5:6,st.h[i]*.32,st.geometry.h*.14);
  }
  paintCap(ctx,st,start,end) {
    const g=st.geometry,step=st.bw,upper=[],lower=[],support=[];
    const cap=Math.max(...st.h.slice(start,end));
    const x0=st.left+start*step,x1=st.left+end*step;
    // Taper into the shoulders of compact rounded objects and into freshly
    // cleared gaps. No straight horizontal baseline across rounded corners.
    const inset=g.compact&&g.rounded?Math.min(g.w*.065,3):0;
    const left=x0+(start===0?inset:0),right=x1-(end===st.h.length?inset:0);
    const add=(x,thickness,lip)=>{
      const base=st.top+snowSupport(g,x-st.left);
      upper.push([x,base-thickness]);lower.push([x,base+lip]);support.push([x,base]);
    };
    add(left,0,0);
    for(let j=start;j<end;j++){
      const x=st.left+(j+.5)*step;
      // Fixed small ripples (no random changes between frames).
      const ripple=1+.10*Math.sin(j*2.7+st.seed)+.045*Math.sin(j*5.1+g.h+st.seed);
      add(clamp(x,left,right),st.h[j]*ripple,this.contact(st,j)*(1+.18*Math.sin(j*2.1+st.seed)));
    }
    add(right,0,0);
    const curve=(points)=>{
      for(let j=1;j<points.length-1;j++){
        const a=points[j],b=points[j+1];ctx.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2);
      }
      ctx.lineTo(...points[points.length-1]);
    };
    const outline=()=>{ctx.beginPath();ctx.moveTo(...upper[0]);curve(upper);curve([...lower].reverse());ctx.closePath();};
    // Paint a contact shadow along the curved support, limited to the snow lip.
    // A narrow translucent band is cheaper than an expensive blurred shadow.
    ctx.beginPath();ctx.moveTo(...lower[0]);curve(lower);
    const shadow=lower.map(([x,y],j)=>[x,y+(j===0||j===lower.length-1?0:Math.min(3,cap*.25))]).reverse();
    curve(shadow);ctx.closePath();ctx.fillStyle='rgba(6,20,37,.14)';ctx.fill();
    ctx.beginPath();ctx.moveTo(...lower[0]);curve(lower);
    curve(lower.map(([x,y],j)=>[x,y+(j===0||j===lower.length-1?0:Math.min(1.4,cap*.13))]).reverse());
    ctx.closePath();ctx.fillStyle='rgba(6,20,37,.18)';ctx.fill();
    const top=Math.min(...upper.map(p=>p[1])),bottom=Math.max(...lower.map(p=>p[1]));
    const gradient=ctx.createLinearGradient(0,top,0,Math.max(top+1,bottom));
    gradient.addColorStop(0,'#ffffff');gradient.addColorStop(.28,'#f9fcff');gradient.addColorStop(.66,'#edf4fa');gradient.addColorStop(1,'#b7cddd');
    outline();ctx.fillStyle=gradient;ctx.fill();
    ctx.save();ctx.clip();
    // Local contact shading follows the support instead of applying a flat
    // blue stripe across the whole cap. Subtle stable grain adds powder texture.
    ctx.beginPath();ctx.moveTo(...support[0]);curve(support);curve([...lower].reverse());ctx.closePath();
    ctx.fillStyle='rgba(105,143,171,.08)';ctx.fill();
    const grains=Math.min(80,Math.ceil((right-left)*Math.min(cap,18)/19));
    for(let group=0;group<2;group++){
      ctx.fillStyle=group?'rgba(255,255,255,.55)':'rgba(91,140,177,.17)';ctx.beginPath();
      for(let j=0;j<grains;j++){
        if((j%3===0)!==(group===0))continue;
        const x=left+(right-left)*((j*.61803398875+.19+st.seed)%1);
        const k=clamp(Math.floor((x-st.left)/step),start,end-1);
        const y=st.top+snowSupport(g,x-st.left)-st.h[k]*((j*.41421356+.21+st.seed)%1),r=.25+(j%3)*.17;
        ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,Math.PI*2);
      }ctx.fill();
    }
    ctx.restore();
  }
  capSprite(st, scale) {
    const g=st.geometry, q=Array.from(st.h,(h,i)=>st.visible[i]&&h>=.25?Math.max(1,Math.round(h*2)):0);
    if(!q.some(Boolean)){st.capCache=null;return null;}
    const pad=Math.ceil(this.maxHeight+8), width=Math.ceil(g.w+4),height=Math.ceil(pad+Math.max(g.tl[1],g.tr[1])+12);
    // Limit cached surface memory: at most 90k pixels per tracked node.
    scale=Math.min(scale,Math.sqrt(88000/(width*height)),2046/width,2046/height);
    const key=[g.w,g.h,...g.tl,...g.tr,scale,this.maxHeight,...q].join(',');
    if(st.capCache?.key===key)return st.capCache;
    const canvas=st.capCache?.canvas||document.createElement('canvas');
    const w=Math.max(1,Math.ceil(width*scale)),h=Math.max(1,Math.ceil(height*scale));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    ctx.setTransform(scale,0,0,scale,2*scale,pad*scale);
    const local={...st,left:0,top:0};
    for(let i=0;i<q.length;){if(!q[i]){i++;continue;}const start=i;while(i<q.length&&q[i])i++;this.paintCap(ctx,local,start,i);}
    return st.capCache={key,canvas,pad,scale};
  }
  paint(force=true) {
    const ctx=this.ctx,w=this.canvas.width,h=this.canvas.height,s=this.s;
    if(!this.enabled)return;
    if(!force&&(!this.paintDirty||(!this.dirty&&s.mode==='normal'&&performance.now()-this.lastCapPaint<(s.fxQuality<.9?150:100))))return;
    this.paintDirty=false;this.lastCapPaint=performance.now();
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    if(s.preview)return;
    const scale=w/s.width;ctx.setTransform(scale,0,0,h/s.height,0,0);
    for(const st of this.active) {
      if(!st.h.some((v,i)=>v>=.25&&st.visible[i]))continue;
      const cap=this.capSprite(st,Math.min(1.5,scale));
      ctx.save();ctx.beginPath();ctx.rect(st.clip.left,st.clip.top,Math.max(0,st.clip.right-st.clip.left),Math.max(0,st.clip.bottom-st.clip.top));ctx.clip();
      if(cap)ctx.drawImage(cap.canvas,st.left-2,st.top-cap.pad,cap.canvas.width/cap.scale,cap.canvas.height/cap.scale);
      else for(let i=0;i<st.h.length;){if(!st.visible[i]||st.h[i]<.25){i++;continue;}const start=i;while(i<st.h.length&&st.visible[i]&&st.h[i]>=.25)i++;this.paintCap(ctx,st,start,i);}
      ctx.restore();
    }
    ctx.setTransform(1,0,0,1,0,0);
  }
}

export default class ViewportSnow {
  constructor(config) {
    this.config = { ...config };
    this.wind = number(config.wind, 0, -100, 100);
    this.gusts = number(config.gusts, 35, 0, 100);
    this.intensity = number(config.countSnowflake, 100, 0, 600);
    this.flakeSpeed = number(config.flakeSpeed, 1, .3, 3);
    this.particles = []; this.particleTime = 0; this.weatherTime = 0; this.weatherSprites=null; this.weatherDrawn=false; this.fxQuality=1; this.frameSampleStart=0; this.frameSampleCount=0; this.goodSamples=0;
    this.debris = []; this.driftTime = 0; this.frostDirty = true;
    this.readEffects();
    this.reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.fullCoverMs = number(config.fullCoverMs, 180000, 1000, 86400000);
    this.brushRadius = number(config.brushRadius, 58, 12, 180);
    this.plowDuration = number(config.plowDuration, 14000, 1000, 120000);
    this.idleDelayMs = number(config.idleDelayMs, 0, 0, 86400000);
    this.catchUp = config.catchUp !== false;
    this.mode = 'normal';
    this.preview = false;
    this.destroyed = false;
    this.lastTime = this.lastActivity = Date.now();
    this.lastPaint = 0;
    this.listeners = [];
    this.root = document.createElement('div');
    this.root.className = 'snow-viewport';
    this.root.style.zIndex = String(number(config.zIndex, 2147483000, 1, 2147483646));
    this.flakes = document.createElement('canvas');
    this.flakes.className = 'snow-viewport-flakes';
    this.flakes.setAttribute('aria-hidden', 'true');
    this.flakeCtx = this.flakes.getContext('2d');
    this.smoothMask = document.createElement('canvas');
    this.smoothCtx = this.smoothMask.getContext('2d');
    this.edgeMask = document.createElement('canvas');
    this.edgeCtx = this.edgeMask.getContext('2d');
    this.sprite = document.createElement('canvas'); this.sprite.width = this.sprite.height = 48;
    const sprite = this.sprite.getContext('2d');
    sprite.translate(24,24); sprite.strokeStyle = config.iconColor || '#eaf7ff'; sprite.lineWidth = 2.2; sprite.lineCap = 'round';
    for (let i=0;i<6;i++) {
      sprite.rotate(Math.PI/3); sprite.beginPath(); sprite.moveTo(0,0); sprite.lineTo(0,-20);
      sprite.moveTo(-5,-12); sprite.lineTo(0,-16); sprite.lineTo(5,-12); sprite.stroke();
    }
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'snow-viewport-cover';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d');
    this.mask = document.createElement('canvas');
    this.maskCtx = this.mask.getContext('2d');
    this.texture = document.createElement('canvas');
    this.textureCtx = this.texture.getContext('2d');
    this.frost = document.createElement('canvas'); this.frost.className = 'snow-viewport-frost';
    this.effects = document.createElement('canvas'); this.effects.className = 'snow-viewport-effects';
    this.frost.setAttribute('aria-hidden','true'); this.effects.setAttribute('aria-hidden','true');
    this.frostCtx = this.frost.getContext('2d'); this.effectsCtx = this.effects.getContext('2d');
    this.plow = document.createElement('div');
    this.plow.className = 'snow-viewport-plow';
    this.plow.innerHTML = config.snowPlowImage;
    this.plow.hidden = true;
    this.plow.setAttribute('aria-hidden', 'true');
    this.controls = document.createElement('div');
    this.controls.className = 'snow-viewport-controls';
    this.controls.setAttribute('role', 'group');
    this.controls.setAttribute('aria-label', 'Управление снегом');
    this.status = document.createElement('span');
    this.status.className = 'snow-viewport-status';
    this.manualButton = this.button('Протереть', () => this.setManual(this.mode !== 'manual'));
    this.manualButton.setAttribute('aria-pressed', 'false');
    this.autoButton = this.button('Снегоуборщик', () => this.startPlow());
    this.resetButton = this.button('Сброс', () => this.clear());
    this.controls.prepend(this.status);
    this.root.append(this.flakes, this.canvas, this.frost, this.plow, this.effects, this.controls);
    if (config.showControls === false) this.controls.hidden = true;
    document.body.append(this.root);
    this.domSnow = new DomSnow(this);
    this.resize();
    this.on(window, 'resize', () => { this.advance(Date.now()); this.resize(); });
    this.on(document, 'visibilitychange', () => {
      const now = Date.now();this.frameSampleStart=0;this.frameSampleCount=0;this.goodSamples=0;this.particleTime=0;this.domSnow.lastStep=0;
      if (document.hidden) this.advance(now);
      else { if (!this.catchUp) this.lastTime = now; this.advance(now); this.domSnow.dirty=true; this.domSnow.refresh(performance.now(),true); this.paint(); }
    });
    // Prevent accidental clicks on visually hidden site controls, without trapping keyboard focus.
    {
      const guard = e => {
        if (this.preview || this.config.blockCovered === false || this.root.contains(e.target) || e.target?.closest?.('[data-snow-ignore]') || !this.covered || (e.type === 'click' && e.detail === 0)) return;
        const x = Math.floor(e.clientX / this.cw), y = Math.floor(e.clientY / this.ch);
        if (x >= 0 && x < this.cols && y >= 0 && y < this.rows && this.cells[y * this.cols + x]) {
          e.preventDefault(); e.stopImmediatePropagation();
        }
      };
      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu']) this.on(window, type, guard, true);
    }
    this.on(window, 'pointerdown', () => this.activity(), { passive: true });
    this.on(window, 'pointermove', () => this.activity(), { passive: true });
    this.on(window, 'wheel', () => this.activity(), { passive: true });
    this.on(window, 'keydown', e => {
      this.activity();
      if (e.key === 'Escape' && this.mode !== 'normal') { this.stopMode(); this.paint(); }
    });
    this.on(this.canvas, 'pointerdown', e => {
      if (this.mode !== 'manual' || this.pointerId != null || e.button !== 0) return;
      e.preventDefault(); this.pointerId = e.pointerId;
      this.canvas.setPointerCapture(e.pointerId);
      this.pointer = this.point(e); this.eraseStroke(this.pointer, this.pointer); this.paint();
    });
    this.on(this.canvas, 'pointermove', e => {
      if (this.mode !== 'manual' || this.pointerId !== e.pointerId) return;
      const p = this.point(e); this.eraseStroke(this.pointer, p); this.pointer = p; this.paint();
    });
    const endPointer = e => {
      if (e.pointerId === this.pointerId) { this.pointerId = null; this.pointer = null; }
    };
    this.on(this.canvas, 'pointerup', endPointer);
    this.on(this.canvas, 'pointercancel', endPointer);
    this.on(this.canvas, 'lostpointercapture', endPointer);
    this.tick = timestamp => {
      if (this.destroyed) return;
      if(!document.hidden)this.adaptQuality(timestamp);
      if (!document.hidden && timestamp - this.lastPaint >= (this.mode === 'plow' ? 16 : 33)) {
        this.lastPaint = timestamp; this.advance(Date.now()); this.domSnow.refresh(timestamp); this.paintWeather(timestamp); this.domSnow.step(timestamp); this.paintFalling(); this.paint(false); this.paintEffects();
      }
      this.frame = requestAnimationFrame(this.tick);
    };
    this.paint(); this.frame = requestAnimationFrame(this.tick);
  }

  on(target, event, fn, options) {
    target.addEventListener(event, fn, options);
    this.listeners.push(() => target.removeEventListener(event, fn, options));
  }
  button(label, fn) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    this.on(b, 'click', fn); this.controls.append(b); return b;
  }
  activity() {
    if (!this.idleDelayMs || this.destroyed) return;
    const now = Date.now(); this.advance(now); this.lastActivity = now;
  }
  point(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  resize() {
    const old = this.cells, oldCols = this.cols, oldRows = this.rows;
    const restartingPlow = this.mode === 'plow';
    this.width = Math.max(1, this.root.clientWidth);
    this.height = Math.max(1, this.root.clientHeight);
    // Bound simulation size even on large displays; independent of device pixel ratio.
    const cell = Math.max(5, Math.sqrt(this.width * this.height / 120000));
    this.cols = Math.ceil(this.width / cell); this.rows = Math.ceil(this.height / cell);
    this.cw = this.width / this.cols; this.ch = this.height / this.rows;
    this.cells = new Uint8Array(this.cols * this.rows);
    this.next = new Int32Array(this.cols); this.credit = new Float32Array(this.cols);
    this.rates = new Float32Array(this.cols); this.landings = new Float32Array(this.cols); this.covered = 0;
    if (old) {
      for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) {
        const v = old[Math.min(oldRows - 1, Math.floor(y * oldRows / this.rows)) * oldCols + Math.min(oldCols - 1, Math.floor(x * oldCols / this.cols))];
        this.cells[y * this.cols + x] = v; this.covered += v;
      }
    }
    for (let x = 0; x < this.cols; x++) {
      this.next[x] = this.rows - 1; this.findNext(x);
      const u = x / this.cols;
      this.rates[x] = 1.04 + .10 * (1 + Math.sin(u * 16 + 1)) + .035 * (1 + Math.sin(u * 39 + 2));
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(4000000 / (this.width * this.height)));
    this.canvas.width = Math.max(1, Math.round(this.width * dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * dpr));
    this.smoothMask.width = this.edgeMask.width = this.canvas.width;
    this.smoothMask.height = this.edgeMask.height = this.canvas.height;
    // Moving particles need fewer pixels than static snow edges, particularly on HiDPI.
    this.fxBaseScale=Math.min(dpr,1,Math.sqrt(1500000/(this.width*this.height)));
    this.resizeDynamicLayers();
    this.particles = []; this.particleTime = 0; this.debris.length = 0;
    this.frost.width = this.canvas.width;this.frost.height = this.canvas.height;
    this.makeFrost();
    this.mask.width = this.cols; this.mask.height = this.rows;
    this.image = this.maskCtx.createImageData(this.cols, this.rows);
    this.texture.width = this.canvas.width; this.texture.height = this.canvas.height;
    this.makeTexture(); this.dirty = true; this.domSnow.resize(); this.domSnow.refresh(performance.now(),true);
    if (restartingPlow) this.beginRoute(Date.now());
    this.paint();
  }
  resizeDynamicLayers() {
    const scale=this.fxBaseScale*this.fxQuality;
    const w=Math.max(1,Math.round(this.width*scale)),h=Math.max(1,Math.round(this.height*scale));
    for(const canvas of [this.flakes,this.effects])if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  }
  adaptQuality(timestamp) {
    if(this.config.adaptiveQuality===false){if(this.fxQuality!==1){this.fxQuality=1;this.resizeDynamicLayers();}return;}
    if(!this.frameSampleStart){this.frameSampleStart=timestamp;this.frameSampleCount=0;return;}
    this.frameSampleCount++;
    const elapsed=timestamp-this.frameSampleStart;if(elapsed<1200)return;
    const mean=elapsed/Math.max(1,this.frameSampleCount);this.frameSampleStart=timestamp;this.frameSampleCount=0;
    let next=this.fxQuality;
    if(mean>26){next=Math.max(.55,this.fxQuality*.8);this.goodSamples=0;}
    else if(mean<19){if(++this.goodSamples>=3){next=Math.min(1,this.fxQuality+.15);this.goodSamples=0;}}
    else this.goodSamples=0;
    if(next!==this.fxQuality){this.fxQuality=next;this.resizeDynamicLayers();}
  }
  makeTexture() {
    const ctx = this.textureCtx, w = this.texture.width, h = this.texture.height;
    const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
    g.addColorStop(0, '#fbfdff'); g.addColorStop(0.55, '#edf5fb'); g.addColorStop(1, '#dbe8f3');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    let seed = 92;
    const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    // Subtle overlapping mounds + fine crystalline grain; deterministic across frames.
    for (let i=0;i<Math.min(240, w*h/7000);i++) {
      const x=rand()*w, y=rand()*h, r=20+rand()*95;
      const mound=ctx.createRadialGradient(x,y,0,x,y,r);
      mound.addColorStop(0,i%3 ? 'rgba(255,255,255,.25)' : 'rgba(108,150,185,.10)');
      mound.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=mound; ctx.fillRect(x-r,y-r,r*2,r*2);
    }
    const n=Math.min(30000,Math.floor(w*h/55)),points=[];
    for(let i=0;i<n;i++)points.push([rand()*w,rand()*h,.35+rand()*1.35]);
    for(let group=0;group<2;group++){
      ctx.fillStyle=group?'rgba(255,255,255,.65)':'rgba(116,164,193,.12)';ctx.beginPath();
      for(let i=0;i<n;i++){if((i%3===0)!==(group===0))continue;const [x,y,r]=points[i];ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,Math.PI*2);}ctx.fill();
    }
  }
  findNext(x) {
    while (this.next[x] >= 0 && this.cells[this.next[x] * this.cols + x]) this.next[x]--;
  }
  advance(now) {
    if (this.destroyed) return;
    const previous = this.lastTime; this.lastTime = now;
    if (!this.preview && this.mode === 'normal' && (!document.hidden || this.catchUp) && this.frostStrength > 0) {
      const dt = Math.max(0, now - previous);
      // Frost grows independently of the snow mask and never blocks interaction.
      let changed = false;
      for (const f of this.frostPlants) {
        const old = Math.floor(f.age * 24);
        f.age = Math.min(1, f.age + dt / this.frostMs);
        if (Math.floor(f.age * 24) !== old) changed = true;
      }
      if (changed) this.frostDirty = true;
    }
    if (this.mode === 'plow') { this.advancePlow(now); return; }
    this.domSnow.catchUp(Math.max(0, now - Math.max(previous, this.lastActivity + this.idleDelayMs)));
    if (this.preview || this.mode !== 'normal' || this.covered === this.cells.length || this.config.showSnowBalls === false || (document.hidden && !this.catchUp)) return;
    const elapsed = Math.max(0, now - Math.max(previous, this.lastActivity + this.idleDelayMs));
    if (!elapsed) return;
    this.driftTime += Math.min(elapsed, 200);
    if (this.driftTime >= 130) { this.transportSnow(); this.driftTime %= 130; }
    for (let x = 0; x < this.cols; x++) {
      if (this.next[x] < 0) continue;
      // Visible landings bias local deposition; a calibrated background snowfall
      // guarantees accumulation even when rAF is throttled or flakes are disabled.
      const u = x / Math.max(1, this.cols - 1);
      const drift = Math.abs(this.wind)/100 * .22 * this.driftStrength/100 * (this.wind>0?u:1-u);
      const landed = Math.min(.12, this.landings[x] * .012);
      this.credit[x] += Math.min(elapsed / this.fullCoverMs, 2) * this.rows * (this.rates[x] + drift + landed);
      this.landings[x] *= Math.exp(-elapsed / 1800);
      while (this.credit[x] >= 1 && this.next[x] >= 0) {
        this.cells[this.next[x] * this.cols + x] = 1;
        this.covered++; this.credit[x]--; this.next[x]--; this.findNext(x); this.dirty = true;
      }
    }
  }
  readEffects() {
    this.sprayStrength = number(this.config.snowSpray, 75, 0, 100);
    this.driftStrength = number(this.config.snowDrift, 65, 0, 100);
    this.frostStrength = number(this.config.frost, 45, 0, 100);
    this.frostMs = number(this.config.frostMs, 120000, 1000, 86400000);
  }
  sampleRemoved(samples, n, x, y) {
    // Reservoir sample keeps effects proportional to the erased area, even on large displays.
    if (!this.sprayStrength || this.reduceMotion) return;
    const i = n <= 16 ? n-1 : Math.floor(Math.random()*n);
    if(i<16) samples[i] = {x:(x+.5)*this.cw,y:(y+.5)*this.ch};
  }
  emitRemoved(samples, removed, dx, dy, kind) {
    if (!removed || !samples.length || this.preview || this.reduceMotion) return;
    const n=Math.min(36, Math.ceil(Math.sqrt(removed)*2*this.sprayStrength/100));
    const speed=Math.hypot(dx,dy), ux=speed?dx/speed:0, uy=speed?dy/speed:-.5;
    for(let i=0;i<n;i++) {
      const p=samples[i%samples.length], a=Math.random()*Math.PI*2;
      const v=30+Math.random()*110+Math.min(130,speed*2);
      this.addDebris(p.x,p.y,ux*v+Math.cos(a)*70,uy*v*.35-Math.random()*100+(kind==='plow'?-45:Math.sin(a)*45),kind);
    }
  }
  addDebris(x,y,vx,vy,kind) {
    if(this.debris.length>=360 || this.reduceMotion || this.preview) return;
    const life=kind==='drift'?.4+Math.random()*.7:.35+Math.random()*.65;
    this.debris.push({x,y,vx,vy,life,maxLife:life,r:1+Math.random()* (kind==='plow'?3.5:2.5),kind});
  }
  transportSnow() {
    // Transfer whole cells, never create mass. Leave manually carved cavities intact.
    if (!this.driftStrength || Math.abs(this.wind)<25 || this.preview || this.mode!=='normal' || !this.covered) return 0;
    const direction=Math.sign(this.wind), force=Math.abs(this.wind)/100*this.driftStrength/100;
    const attempts=Math.ceil(this.cols*force*.22), stride=Math.max(1,Math.round(force*5));
    let moved=0,solid=0;for(let i=0;i<this.cols;i++)solid+=this.rows-1-this.next[i];
    const contiguous=solid===this.covered;
    for(let i=0;i<attempts;i++) {
      const x=Math.floor(Math.random()*this.cols), target=clamp(x+direction*stride,0,this.cols-1);
      if(target===x || this.next[target]<0) continue;
      const from=this.next[x]+1, to=this.next[target];
      if(from>=this.rows || from<0 || !this.cells[from*this.cols+x]) continue;
      // Limit the angle of repose; downwind snow can form small ridges.
      if(from-to>Math.max(2,Math.round(force*4))) continue;
      // The target must be an exposed surface, not a cavity inside a manually cleared bank.
      let cavity=false;
      for(let y=0;!contiguous&&y<to;y++) if(this.cells[y*this.cols+target]) { cavity=true; break; }
      if(cavity) continue;
      for(let y=0;!contiguous&&y<from;y++) if(this.cells[y*this.cols+x]) { cavity=true; break; }
      if(cavity) continue;
      this.cells[from*this.cols+x]=0; this.next[x]=from; this.credit[x]=0;
      this.cells[to*this.cols+target]=1; this.next[target]--; this.findNext(target);
      this.dirty=true; moved++;
      if(Math.random()<.6) this.addDebris((x+.5)*this.cw,from*this.ch,direction*(100+force*240),-15-Math.random()*35,'drift');
    }
    return moved;
  }
  paintEffects() {
    const ctx=this.effectsCtx,w=this.effects.width,h=this.effects.height;
    if(!this.debris.length && !this.effectsDrawn) {this.effectsTime=this.weatherTime;return;}
    ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,w,h); this.effectsDrawn=this.debris.length>0;
    if(this.preview || this.reduceMotion) { this.debris.length=0; return; }
    const dt=this.effectsTime==null?0:clamp(this.weatherTime-this.effectsTime,0,.065);
    this.effectsTime=this.weatherTime;
    ctx.setTransform(w/this.width,0,0,h/this.height,0,0);
    for(let i=this.debris.length-1;i>=0;i--) {
      const p=this.debris[i];
      if ((p.kind==='drift'&&!this.driftStrength)||(p.kind!=='drift'&&!this.sprayStrength)) {this.debris.splice(i,1);continue;}
      p.life-=dt; p.vx+=(this.wind*3-p.vx)*(1-Math.exp(-dt*1.7));
      p.vy+=(p.kind==='drift'?65:330)*dt; p.x+=p.vx*dt; p.y+=p.vy*dt;
      if(p.life<=0 || p.y>this.height+20 || p.x<-40 || p.x>this.width+40) {this.debris.splice(i,1);continue;}
      ctx.globalAlpha=Math.min(1,p.life/p.maxLife*1.6)*.9;
      ctx.fillStyle='#f7fcff'; ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill();
      if(Math.abs(p.vx)>100){ctx.strokeStyle='rgba(220,240,255,.55)';ctx.lineWidth=p.r;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(p.x-p.vx*.025,p.y-p.vy*.025);ctx.lineTo(p.x,p.y);ctx.stroke();}
    }
    ctx.globalAlpha=1;ctx.setTransform(1,0,0,1,0,0);
  }
  makeFrost() {
    const old=this.frostPlants||[]; this.frostPlants=[];
    // Stable procedural fern-like ice crystals growing inward from the glass perimeter.
    let seed=372; const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let side=0;side<4;side++) {
      const length=side%2?this.height:this.width, count=Math.max(1,Math.ceil(length/75));
      const previous=old.filter(f=>f.side===side);
      for(let i=0;i<count;i++) {
        const u=(i+.18+rand()*.65)/count;
        const x=side===1?this.width:side===3?0:u*this.width;
        const y=side===0?0:side===2?this.height:u*this.height;
        const angle=[Math.PI/2,Math.PI,-Math.PI/2,0][side]+(rand()-.5)*.8;
        const size=Math.min(Math.min(this.width,this.height)*.24,45+rand()*105);
        const f={side,x,y,angle,size,age:previous.length?previous[Math.min(previous.length-1,Math.floor(i*previous.length/count))].age:0,branches:[]};
        for(let j=1;j<=6;j++) f.branches.push({at:j/8,length:(1-j/9)*(.28+rand()*.18),tilt:.65+rand()*.35});
        this.frostPlants.push(f);
      }
    }
    this.frostDirty=true;
  }
  clearFrost() { for(const f of this.frostPlants)f.age=0; this.frostDirty=true; }
  eraseFrost(a,b,r) {
    const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
    for(const f of this.frostPlants) {
      if(!f.age)continue;
      const fx=f.x+Math.cos(f.angle)*f.size*f.age*.45,fy=f.y+Math.sin(f.angle)*f.size*f.age*.45;
      const t=len?clamp(((fx-a.x)*dx+(fy-a.y)*dy)/len,0,1):0;
      if(Math.hypot(fx-a.x-t*dx,fy-a.y-t*dy)<=r+f.size*f.age*.35){f.age=0;this.frostDirty=true;}
    }
  }
  paintFrost() {
    if(!this.frostDirty)return;this.frostDirty=false;
    const ctx=this.frostCtx,w=this.frost.width,h=this.frost.height;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    if(!this.frostStrength)return;
    ctx.setTransform(w/this.width,0,0,h/this.height,0,0);
    const strength=this.frostStrength/100;
    for(const f of this.frostPlants) {
      if(f.age<.025)continue;
      const size=f.size*f.age*(.55+strength*.65);
      ctx.save();ctx.translate(f.x,f.y);ctx.rotate(f.angle);
      const glow=ctx.createRadialGradient(0,0,0,0,0,size*.9);glow.addColorStop(0,`rgba(214,239,255,${.35*strength*f.age})`);glow.addColorStop(1,'rgba(214,239,255,0)');
      ctx.fillStyle=glow;ctx.fillRect(-size,-size,size*2,size*2);
      ctx.lineCap='round';ctx.strokeStyle=`rgba(222,246,255,${(.35+.55*strength)*Math.min(1,f.age*2)})`;
      ctx.lineWidth=.9+strength*.7;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(size,0);
      for(const br of f.branches) for(const side of [-1,1]) {
        const base=size*br.at, l=size*br.length, ex=base+l*Math.cos(br.tilt),ey=side*l*Math.sin(br.tilt);
        ctx.moveTo(base,0);ctx.lineTo(ex,ey);
        for(let k=1;k<=3;k++) {const u=k/4,bx=base+(ex-base)*u,by=ey*u;ctx.moveTo(bx,by);ctx.lineTo(bx+l*.22,by+side*l*.14);ctx.moveTo(bx,by);ctx.lineTo(bx+l*.17,by-side*l*.17);}
      }
      ctx.stroke();ctx.restore();
    }
    ctx.setTransform(1,0,0,1,0,0);
  }
  eraseCell(x, y) {
    const idx = y * this.cols + x;
    if (!this.cells[idx]) return;
    this.cells[idx] = 0; this.covered--; this.next[x] = Math.max(this.next[x], y);
    this.credit[x] = 0; this.dirty = true; return true;
  }
  eraseStroke(a, b) {
    const r = this.brushRadius, dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - r) / this.cw));
    const x1 = Math.min(this.cols - 1, Math.floor((Math.max(a.x, b.x) + r) / this.cw));
    const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - r) / this.ch));
    const y1 = Math.min(this.rows - 1, Math.floor((Math.max(a.y, b.y) + r) / this.ch));
    let removed = 0; const samples = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = (x + .5) * this.cw - a.x, py = (y + .5) * this.ch - a.y;
      const t = len ? clamp((px * dx + py * dy) / len, 0, 1) : 0;
      if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= r * r && this.eraseCell(x, y)) {
        this.sampleRemoved(samples, ++removed, x, y);
      }
    }
    this.emitRemoved(samples, removed, dx, dy, 'brush');
    this.eraseFrost(a,b,r);
    this.domSnow.refresh(performance.now()); this.domSnow.erase(a,b,r);
  }
  getCoverage() { return this.covered / this.cells.length; }
  paint(force=true) {
    if (this.destroyed) return;
    if (this.dirty && (force || this.covered===this.cells.length || this.mode!=='normal' || !this.groundPaintAt || performance.now()-this.groundPaintAt>=100)) {
      this.groundPaintAt=performance.now();
      const ctx=this.ctx,w=this.canvas.width,h=this.canvas.height,scale=w/this.width;
      ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,w,h);
      if(this.covered===this.cells.length){ctx.drawImage(this.texture,0,0);}
      else if(this.covered){
        let solid=0;for(let x=0;x<this.cols;x++)solid+=this.rows-1-this.next[x];
        if(solid===this.covered){
          const heights=new Float32Array(this.cols);let top=h;
          for(let x=0;x<this.cols;x++){
            let sum=0,weight=0;for(let j=-3;j<=3;j++){const k=clamp(x+j,0,this.cols-1),q=4-Math.abs(j);sum+=(this.next[k]+1)*h/this.rows*q;weight+=q;}
            heights[x]=sum/weight;top=Math.min(top,heights[x]);
          }
          const dx=w/this.cols,path=new Path2D();path.moveTo(0,heights[0]);
          for(let x=0;x<this.cols-1;x++)path.quadraticCurveTo((x+.5)*dx,heights[x],(x+1)*dx,(heights[x]+heights[x+1])*.5);
          path.lineTo(w,heights[this.cols-1]);
          const region=new Path2D(path);region.lineTo(w,h);region.lineTo(0,h);region.closePath();
          const y=Math.max(0,Math.floor(top)-2);ctx.save();ctx.clip(region);
          if(h>y)ctx.drawImage(this.texture,0,y,w,h-y,0,y,w,h-y);
          ctx.strokeStyle='rgba(255,255,255,.82)';ctx.lineWidth=12*scale;ctx.stroke(path);ctx.restore();
        }else{
          // Free-form brush holes still need the old softened mask. Allocate work
          // lazily here, not on every ordinary snowfall update.
          const data=this.image.data;for(let i=0;i<this.cells.length;i++)data[i*4+3]=this.cells[i]?255:0;
          this.maskCtx.putImageData(this.image,0,0);
          const smooth=this.smoothCtx,edge=this.edgeCtx;
          smooth.clearRect(0,0,w,h);edge.clearRect(0,0,w,h);smooth.imageSmoothingEnabled=true;
          smooth.filter=`blur(${Math.max(1.5,3.8*scale)}px)`;smooth.drawImage(this.mask,0,0,w,h);smooth.filter='none';smooth.drawImage(this.mask,0,0,w,h);
          edge.filter=`blur(${2.1*scale}px)`;edge.drawImage(this.smoothMask,0,0);edge.filter='none';
          ctx.drawImage(this.texture,0,0);
          smooth.clearRect(0,0,w,h);smooth.drawImage(this.edgeMask,0,0);smooth.globalCompositeOperation='destination-out';smooth.drawImage(this.edgeMask,0,Math.round(9*scale));
          smooth.globalCompositeOperation='source-in';smooth.fillStyle='rgba(255,255,255,.95)';smooth.fillRect(0,0,w,h);smooth.globalCompositeOperation='source-over';
          ctx.drawImage(this.smoothMask,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(this.edgeMask,0,0);ctx.globalCompositeOperation='source-over';
        }
      }
      this.dirty = false;
    }
    this.domSnow.paint(force); this.paintFrost();
    const percent = Math.floor(this.getCoverage() * 100);
    const label = this.mode === 'manual' ? `Очистка · ${percent}%` : this.mode === 'plow' ? `Уборка · ${percent}%` : `Снег ${percent}%`;
    if (this.status.textContent !== label) this.status.textContent = label;
  }
  setPreviewMode(enabled = true) {
    if(this.destroyed || this.preview === Boolean(enabled)) return;
    this.advance(Date.now()); this.stopMode(); this.preview=Boolean(enabled);
    this.canvas.style.visibility=this.frost.style.visibility=this.effects.style.visibility=this.domSnow.canvas.style.visibility=this.preview?'hidden':'';
    this.domSnow.dirty=true; if(!this.preview)this.domSnow.refresh(performance.now(),true);
    this.debris.length=0; this.paintEffects();
    this.controls.hidden=this.preview || this.config.showControls===false;
    this.paint();
  }
  updateOptions(options = {}) {
    if (this.destroyed) return;
    this.advance(Date.now());
    const oldFrost=this.frostStrength;
    const domChanged=Object.keys(options).some(k=>k.startsWith('domSnow')&&options[k]!==this.config[k]);
    Object.assign(this.config, options);
    this.readEffects();if(domChanged){this.domSnow.configure();this.domSnow.refresh(performance.now());}
    if(oldFrost!==this.frostStrength){this.frostDirty=true;if(!this.frostStrength)this.clearFrost();}
    if (!this.sprayStrength && !this.driftStrength) this.debris.length=0;
    this.fullCoverMs = number(this.config.fullCoverMs,180000,1000,86400000);
    this.idleDelayMs = number(this.config.idleDelayMs,0,0,86400000);
    this.brushRadius = number(this.config.brushRadius,58,12,180);
    this.plowDuration = number(this.config.plowDuration,14000,1000,120000);
    this.catchUp = this.config.catchUp !== false;
    this.wind = number(this.config.wind,0,-100,100);
    this.gusts = number(this.config.gusts,35,0,100);
    this.intensity = number(this.config.countSnowflake,100,0,600);
    this.flakeSpeed = number(this.config.flakeSpeed,1,.3,3);
    this.controls.hidden = this.preview || this.config.showControls === false;
    this.root.style.zIndex = String(number(this.config.zIndex,2147483000,1,2147483646));
    if (this.config.showSnowBalls === false && this.covered) { this.cells.fill(0); this.next.fill(this.rows-1); this.credit.fill(0); this.landings.fill(0); this.covered=0; this.dirty=true; }
    if (this.mode==='plow') this.beginRoute(Date.now());
    if (this.config.showSnowflakes === false) { this.particles.length=0; this.flakeCtx.clearRect(0,0,this.flakes.width,this.flakes.height);this.weatherDrawn=false; }
    this.paint();
  }
  spawnParticle(initial = false) {
    const depth = .35 + Math.random()*.65;
    const side = !initial && Math.random() < Math.abs(this.wind)/160;
    return { x:side ? (this.wind>0 ? -12 : this.width+12) : Math.random()*this.width,
      y:initial || side ? Math.random()*this.height : -12-Math.random()*30,
      vx:0, vy:0, depth, phase:Math.random()*Math.PI*2, spin:(Math.random()-.5)*1.8,
      angle:Math.random()*Math.PI*2, crystal:Math.random()<.28 };
  }
  paintFalling() {
    if(this.preview||!this.domSnow.falling.length)return;
    const ctx=this.flakeCtx;ctx.setTransform(this.flakes.width/this.width,0,0,this.flakes.height/this.height,0,0);
    ctx.fillStyle='#f0f8ff';ctx.beginPath();for(const f of this.domSnow.falling){const r=Math.min(3.3,1+Math.sqrt(f.mass)*.22);ctx.moveTo(f.x+r,f.y);ctx.arc(f.x,f.y,r,0,Math.PI*2);}ctx.fill();
    this.weatherDrawn=true;ctx.setTransform(1,0,0,1,0,0);
  }
  getWeatherSprites() {
    const color=this.config.iconColor||'#f0f8ff';
    if(this.weatherSprites?.color===color)return this.weatherSprites;
    const make=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
    const dot=make(32,32),d=dot.getContext('2d');d.fillStyle=color;d.beginPath();d.arc(16,16,15,0,Math.PI*2);d.fill();
    const crystals=Array.from({length:16},(_,i)=>{const c=make(64,64),x=c.getContext('2d');x.translate(32,32);x.rotate(i*Math.PI*2/16);x.drawImage(this.sprite,-24,-24);return c;});
    return this.weatherSprites={color,dots:Array(8).fill(dot),crystals};
  }
  paintWeather(timestamp) {
    const ctx=this.flakeCtx, w=this.flakes.width, h=this.flakes.height;
    const dt=this.particleTime ? clamp((timestamp-this.particleTime)/1000,0,.065) : 0;
    this.particleTime=timestamp; this.weatherTime+=dt;
    if (this.config.showSnowflakes===false || this.reduceMotion || (!this.preview && this.covered===this.cells.length) || !this.intensity) {
      if(this.weatherDrawn){ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);this.weatherDrawn=false;}return;
    }
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);this.weatherDrawn=true;
    const count=Math.round(this.intensity);
    if (this.particles.length>count) this.particles.length=count;
    while(this.particles.length<count) this.particles.push(this.spawnParticle(true));
    ctx.setTransform(w/this.width,0,0,h/this.height,0,0);
    const t=this.weatherTime,ease=1-Math.exp(-dt*3.4);
    const sprites=this.getWeatherSprites();
    const gust = this.gusts/100 * (Math.sin(t*.85)*.65+Math.sin(t*2.15+1)*.35);
    const trails=Array.from({length:8},()=>[]);
    for(let i=0;i<this.particles.length;i++) {
      const f=this.particles[i];
      const vx=(this.wind*4.8 + gust*(35+Math.abs(this.wind)*2.1) + Math.sin(t*1.9+f.phase)*25)*(.55+f.depth*.45);
      const vy=(35+f.depth*85)*this.flakeSpeed;
      f.vx+=(vx-f.vx)*ease; f.vy+=(vy-f.vy)*ease;
      const oldX=f.x, oldY=f.y;
      f.x+=f.vx*dt; f.y+=f.vy*dt; f.angle+=f.spin*dt;
      // Swept collision, so fast blizzard flakes cannot tunnel through the snow mask.
      const steps=Math.max(1,Math.ceil(Math.hypot(f.x-oldX,f.y-oldY)/Math.min(this.cw,this.ch)));
      let hit=false;
      const domHit=this.domSnow.collision(oldX,oldY,f.x,f.y);
      for(let j=1;j<=steps;j++) {
        if(domHit && domHit.t<=j/steps){this.domSnow.land(domHit,f.depth);hit=true;break;}
        const x=Math.floor((oldX+(f.x-oldX)*j/steps)/this.cw), y=Math.floor((oldY+(f.y-oldY)*j/steps)/this.ch);
        if(x>=0&&x<this.cols&&(y>=this.rows||(!this.preview&&y>=0&&this.cells[y*this.cols+x]))) {
          if(!this.preview && this.mode==='normal') this.landings[x]=Math.min(12,this.landings[x]+1);
          hit=true; break;
        }
      }
      if(hit || f.x < -35 || f.x > this.width+35 || f.y > this.height+20) { this.particles[i]=this.spawnParticle(); continue; }
      const sizeIndex=Math.min(7,Math.max(0,Math.round((f.depth-.35)/.65*7))), v=Math.abs(f.vx);
      ctx.globalAlpha=.32+f.depth*.60;
      if(v>115)trails[sizeIndex].push(f);
      if(f.crystal&&v<200){
        const index=((Math.round(f.angle*16/(Math.PI*2))%16)+16)%16,size=5+f.depth*9;
        ctx.drawImage(sprites.crystals[index],f.x-size*.5,f.y-size*.5,size,size);
      }else{
        const radius=.65+f.depth*2.7;ctx.drawImage(sprites.dots[sizeIndex],f.x-radius,f.y-radius,radius*2,radius*2);
      }
    }
    ctx.strokeStyle=this.config.iconColor||'#e3f2ff';ctx.lineCap='round';
    for(let i=0;i<trails.length;i++)if(trails[i].length){const depth=.35+.65*i/7;ctx.globalAlpha=.32+depth*.60;ctx.lineWidth=(.65+depth*2.7)*.85;ctx.beginPath();for(const f of trails[i]){ctx.moveTo(f.x-f.vx*.027,f.y-f.vy*.027);ctx.lineTo(f.x,f.y);}ctx.stroke();}
    ctx.globalAlpha=1; ctx.setTransform(1,0,0,1,0,0);
  }
  stopMode() {
    if (this.pointerId != null && this.canvas.hasPointerCapture(this.pointerId)) this.canvas.releasePointerCapture(this.pointerId);
    this.pointerId = null; this.pointer = null;
    this.domSnow.resetCursor();
    this.mode = 'normal'; this.plow.hidden = true; this.route = null;
    this.root.classList.remove('is-manual', 'is-plowing');
    this.manualButton.textContent = 'Протереть'; this.manualButton.setAttribute('aria-pressed', 'false');
    this.autoButton.disabled = false; this.manualButton.disabled = false;
    this.lastTime = this.lastActivity = Date.now();
  }
  setManual(enabled = true) {
    if (this.destroyed || this.preview) return;
    this.advance(Date.now()); this.stopMode();
    if (enabled) {
      this.mode = 'manual'; this.root.classList.add('is-manual');
      this.manualButton.textContent = 'Готово'; this.manualButton.setAttribute('aria-pressed', 'true');
    }
    this.paint();
  }
  startPlow() {
    if (this.destroyed || this.preview || this.mode === 'plow') return;
    this.advance(Date.now()); this.stopMode();
    this.domSnow.refresh(performance.now(),true);
    if (!this.covered && !this.domSnow.hasSnow()) { this.clearFrost(); this.domSnow.clear(); this.paint(); return; }
    this.mode = 'plow'; this.root.classList.add('is-plowing');
    this.manualButton.disabled = true; this.autoButton.disabled = true; this.plow.hidden = false;
    this.beginRoute(Date.now()); this.paint();
  }
  beginRoute(now) {
    // Build the route from the actual snow mask, not the viewport bounds.
    // This also handles holes left by manual cleaning and window resizes.
    const occupied = new Uint8Array(this.rows);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.cells[y * this.cols + x]) { occupied[y] = 1; break; }
      }
    }
    this.domSnow.markBands(occupied);
    const fullBands = Math.max(1, Math.ceil(this.height / 74));
    const bandRows = Math.max(1, Math.ceil(this.rows / fullBands));
    const bands = [];
    for (let y = 0; y < this.rows;) {
      if (!occupied[y]) { y++; continue; }
      const startY = y;
      const limit = Math.min(this.rows, y + bandRows);
      let endY = startY + 1;
      for (; y < limit; y++) if (occupied[y]) endY = y + 1;
      bands.push({ startY, endY });
    }
    if (!bands.length) { this.clear(); return; }
    // Keep approximately the same travel speed regardless of snow depth.
    const duration = this.plowDuration * Math.min(1, bands.length / fullBands);
    this.route = { bands, duration, start: now, previous: 0 };
    this.positionPlow(0);
  }
  positionPlow(progress) {
    const r = this.route, index = Math.min(r.bands.length - 1, Math.floor(progress));
    const band = r.bands[index];
    const f = clamp(progress - index, 0, 1), leftward = index % 2 === 0;
    const x = (leftward ? 1 - f : f) * (this.width + 100) - 50;
    const center = (band.startY + band.endY) * this.ch / 2;
    // Keep the 64px vehicle visible even for very shallow snow at the bottom.
    const y = this.height >= 64 ? clamp(center, 32, this.height - 32) : this.height / 2;
    this.plow.style.transform = `translate(${x - 50}px, ${y - 32}px) scaleX(${leftward ? 1 : -1})`;
  }
  advancePlow(now) {
    const r = this.route;
    if (!r) return;
    const count = r.bands.length;
    const progress = clamp((now - r.start) / r.duration, 0, 1) * count;
    if (progress <= r.previous) return;
    for (let index = Math.floor(r.previous); index < Math.min(count, Math.ceil(progress)); index++) {
      const { startY, endY } = r.bands[index];
      const f0 = clamp(r.previous - index, 0, 1), f1 = clamp(progress - index, 0, 1);
      const x0 = index % 2 === 0 ? (1 - f0) * (this.width + 100) - 50 : f0 * (this.width + 100) - 50;
      const x1 = index % 2 === 0 ? (1 - f1) * (this.width + 100) - 50 : f1 * (this.width + 100) - 50;
      const startX = Math.max(0, Math.floor(Math.min(x0, x1) / this.cw));
      const endX = Math.min(this.cols - 1, Math.floor(Math.max(x0, x1) / this.cw));
      let removed=0; const samples=[];
      for (let y = startY; y < endY; y++) for (let x = startX; x <= endX; x++) {
        if(this.eraseCell(x,y)) this.sampleRemoved(samples,++removed,x,y);
      }
      this.emitRemoved(samples,removed,x1-x0,0,'plow');
      const center=(startY+endY)*this.ch/2;
      this.eraseFrost({x:x0,y:center},{x:x1,y:center},Math.max(32,(endY-startY)*this.ch/2));
      this.domSnow.erase({x:x0,y:center},{x:x1,y:center},Math.max(12,(endY-startY)*this.ch/2),'plow');
    }
    r.previous = progress; this.positionPlow(progress);
    if (progress >= count) { this.clearFrost(); this.domSnow.clear(); this.stopMode(); this.paint(); }
  }
  clear() {
    if (this.destroyed) return;
    this.stopMode(); this.cells.fill(0); this.next.fill(this.rows - 1); this.credit.fill(0); this.landings.fill(0);
    this.covered = 0; this.dirty = true; this.domSnow.clear(); this.clearFrost(); this.debris.length=0; this.paintEffects(); this.paint();
  }
  destroy() {
    if (this.destroyed) return;
    this.stopMode(); this.destroyed = true; cancelAnimationFrame(this.frame);
    this.domSnow.clear(true); this.listeners.forEach(remove => remove()); this.listeners.length = 0; this.root.remove();
  }
}
