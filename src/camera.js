/* Camera motion, pointer gestures, renderer selection and the animation clock. */
(() => {
  'use strict';
  const mix = (a,b,k) => a + (b-a)*k;
  const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
  const sat = x => clamp(x,0,1);
  const smooth = x => (x=sat(x),x*x*(3-2*x));
  const ease = x => x*x*x*(10+x*(6*x-15));
  const wrap = a => Math.atan2(Math.sin(a),Math.cos(a));
  const props = ['cx','cy','r','tilt','roll','yaw','heat','blue','dots','exposure','ivory','passage','special'];
  function blend(a,b,k) {
    const c={};
    for(const p of props)c[p]=mix(a[p],b[p],k);
    return c;
  }
  // Shape-preserving non-uniform cubic interpolation. Avoids overshooting the
  // thin disk when a camera path passes across the equatorial plane.
  function sample(path,t) {
    let i=0;
    while(i<path.length-2 && path[i+1][0]<t)i++;
    const [ta,a]=path[i], [tb,b]=path[i+1];
    const h=tb-ta, u=sat((t-ta)/h), e=smooth(u);
    const v=blend(a,b,e);
    const slope=(l,r)=>l*r>0?2*l*r/(l+r):0;
    for(const p of props) {
      const d=(b[p]-a[p])/h;
      const m=i?slope(d,(a[p]-path[i-1][1][p])/(ta-path[i-1][0])):0;
      const n=i+2<path.length?slope(d,(path[i+2][1][p]-b[p])/(path[i+2][0]-tb)):0;
      v[p]+=h*u*(1-u)*((1-u)*m-u*n);
    }
    return v;
  }
  function shot(name,ar) {
    const ph=1-smooth((ar-.72)/.55);
    const portrait=ar<.90, base=Math.min(.3392+.026*smooth((ar-2.05)/.74),ar*.383);
    const y=mix(.544,.548,ph);
    const x=mix(.7075-.055*smooth((ar-2.08)/.81),.593,ph);
    const take=(cx,cy,r,tilt,roll,yaw=0,heat=0,blue=0,dots=1,exposure=1,ivory=1,passage=1,special=1-ivory)=>
      ({cx,cy,r,tilt,roll,yaw,heat,blue,dots,exposure,ivory,passage,special});
    switch(name) {
      // The optical centre sits beyond the shared sidebar and biography.
      // On compact screens it drops down to the right of the contacts.
      case 'about':
        if(ar<=1 && innerWidth<1100)return take(.799,.83,.265*ar,.12,.32,.8,0,0,.7,.91);
        if(innerWidth<=810||ar<=.8)return take(.87,.67,.31,.115,.29,.77,0,0,.68,.85);
        return take(.805,.52,Math.min(.274,.137*ar),.098,.215,.77,0,0,.68,.91);
      case 'projects':return portrait?take(1.045,.884,.46*ar,.154,-.17,2.25,0,0,1,.82):
        take(.942,.713,Math.min(.349,.212*ar),.15,-.208,2.23,0,0,1,.90);
      case 'far':return take(mix(.594,.527,ph),y,Math.min(.178,ar*.231),.157,.185,.36,0,0,.38);
      case 'pole':return take(mix(.61,.555,ph),y,Math.min(.353,ar*.395),.98,.58,.9);
      case 'rim':return take(.505,mix(.392,.559,ph),Math.min(.524,ar*.387),.013,.002,1.6,1,0,.05,1,0,1);
      case 'near':return take(mix(1.20,1.217,ph),mix(.485,.528,ph),Math.min(1.134,.835*ar),.162,-.045,-.52,.124,.98,.66,1,0,1);
      case 'bank':return take(mix(.847,.747,ph),mix(.492,.555,ph),base*1.24,.327,-.14,-.23,.03,.08,.97,1,.19,1);
      case 'horizon':return take(.5,mix(.409,.54,ph),Math.min(.506,ar*.372),.052,.035,-.94,.48,0,.15,1,.35,1);
      case 'under':return take(mix(.575,.525,ph),y,Math.min(.307,.426*ar),-.226,.34,-1.24,.04,0,.85);
      case 'white':return take(mix(.689,.732,ph),y,Math.min(.394,.47*ar),.101,.237,-.62,.75,0,.18);
      case 'turn':return take(mix(.625,.538,ph),y,Math.min(.315,ar*.389),1.1,.54,.82,0,0,.99);
      default:return take(x,y,base,.071,.223,0,0,0,.34);
    }
  }
  function unroll(cam,anchor) {
    return {...cam,roll:anchor.roll+wrap(cam.roll-anchor.roll),yaw:anchor.yaw+wrap(cam.yaw-anchor.yaw)};
  }
  // Travel along the projected tangent as the camera pulls away.
  // The screen-space tangent and radius follow one-way paths. Keep these
  // separate from the colour response to allow a clean pointer hand-off.
  const introSeconds=5.65;
  function reveal(seconds,ar){
    const home=shot('origin',ar);
    const u=sat(seconds/introSeconds),t=u*introSeconds;
    if(u===1)return home;
    const ph=1-smooth((ar-.72)/.55);
    const radius=mix(3.12,2.45*ar,ph)+Math.max(0.,1.98*ar-2.868)*Math.exp(-2.77*t);
    const k=1-(1-u)**2*(1+.622*u+1.248*u*u);
    const r=home.r*(radius/home.r)**(1-k);
    const edge=home.cx-home.r*Math.cos(home.roll)/ar;
    const reach=1-Math.exp(-t*2.22)*(1-u)**2;
    const left=mix(.042,edge,reach);
    const progress=.58*(1-Math.exp(-t*2.36)*(1-u)**2)+.42*smooth((u-.18)/.82);
    const originY=home.r*Math.sin(home.roll);
    const y=mix(mix(.308,.399,ph),home.cy+originY,progress);
    const sy=mix(-Math.min(.079,.084*ar),originY,progress);
    const roll=Math.asin(sy/r);
    const ivory=ease(sat((t-3.42)/1.59));
    const passage=u;
    return {
      cx:left+r*Math.cos(roll)/ar,cy:y-sy,r,roll,yaw:1.06*(1-k),
      tilt:mix(.028,home.tilt,smooth(t/3.31)),passage,ivory,
      blue:(1-smooth((t-2.11)/.34)),heat:0,special:0,
      dots:mix(1.45,home.dots,ivory),exposure:1
    };
  }

  function itinerary(ar,start) {
    const plan=[[0,'start'],[1.9,'under'],[3.54,'horizon'],[5.27,'rim'],[6.46,'white'],
       [7.77,'near'],[8.84,'bank'],[11.1,'turn'],[13.4,'far'],[15.6,'origin']];
    let last=null;
    return plan.map(([time,name])=>{
      const next=name==='start'?{...start}:shot(name,ar);
      if(last)next.roll=last.roll+wrap(next.roll-last.roll);
      if(last)next.yaw=last.yaw+wrap(next.yaw-last.yaw);
      last=next;
      return [time,next];
    });
  }
  function track(flight,ar){
    return flight.kind==='intro'?reveal(flight.elapsed,ar):sample(flight.frames,flight.elapsed);
  }
  window.makeCamera=function makeCamera(stage,initialPage,onState,onTick) {
    let canvas=stage.querySelector('canvas'), renderer, quality=1, mode='light';
    let view,goal,flight=null,transition=null,previousHome,currentPreset='origin';
    let page=initialPage, suspended=null;
    // Only writing and the gallery replace the sky. The biography
    // and the rest of the site share one scene and its animation clock.
    const covered=()=>page==='gallery'||page==='writing';
    const reduceQuery=matchMedia('(prefers-reduced-motion: reduce)');
    let reduced=reduceQuery.matches, paused=reduced;
    let w=innerWidth,h=innerHeight,ar=w/h,animTime=9.6;
    let lastStamp=0,frameId=null,dirty=true,allocating=false;
    let tMove=0,relX=0,relY=0,dx=0,dy=0,vx=0,vy=0,travel=0;
    let exposure=1,pattern=.65,live,fade=-1,resizeId;
    let lowCount=0,highCount=0,pacing=[],lastAllocation=0;
    let lastDraw=0, lastTap=-1000,lastXY=[0,0],lastUser=0;
    const pointers=new Map();
    const notify=()=>onState({paused,mode,preset:currentPreset,flying:flight?.kind==='fly',intro:flight?.kind==='intro',page,reduced});
    const request=()=>{if(!document.hidden && !covered() && frameId===null)frameId=requestAnimationFrame(frame)};
    const refresh=()=>{dirty=true;request()};
    function allocate(){
      const px=mode==='cpu'?Math.min(1,Math.sqrt(1450000/(w*h))):
        Math.min(Math.max(devicePixelRatio||1,1),3,Math.sqrt((ar<.85?3496000:8388608)/(w*h)),8192/Math.max(w,h))*quality;
      const nw=Math.max(2,Math.round(w*px)),nh=Math.max(2,Math.round(h*px));
      if(canvas.width!==nw||canvas.height!==nh){canvas.width=nw;canvas.height=nh}
      pacing=[];lastAllocation=performance.now();dirty=true;
    }
    function switchRenderer(next,failover=false) {
      if(allocating||renderer && next===mode)return;
      allocating=true;
      const oldCanvas=canvas,old=renderer;
      const c=oldCanvas.cloneNode(false);
      let item=null,actual=next;
      const options=next==='cpu'?['cpu']:[next,next==='light'?'ink':'light','cpu'];
      for(const attempt of options){
        try{
          const factory=attempt==='light'?window.createScene:attempt==='ink'?window.createInk:window.createFallback;
          if(!factory)continue;
          canvas=attempt==='cpu'?c.cloneNode(false):c;
          item=factory(canvas);actual=attempt;break;
        }catch(e){console.warn('Rendering option unavailable',attempt,e.message)}
      }
      if(!item){canvas=oldCanvas;allocating=false;return}
      renderer=item;mode=actual;
      allocate();
      canvas.addEventListener('webglcontextlost',event=>{
        event.preventDefault();
        if(event.currentTarget===canvas && !allocating){
          switchRenderer('cpu',true);
        }
      });
      if(mode!=='cpu' && failover===false)quality=Math.max(.82,quality);
      oldCanvas.replaceWith(canvas);
      if(old){
        try{old.destroy()}catch(e){}
        const gl=oldCanvas.getContext('webgl2');
        if(gl && !gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext();
        oldCanvas.width=1;oldCanvas.height=1;
      }
      allocating=false;
      if(view)paint();
      refresh();notify();
    }
    function resize() {
      const oa=ar;
      w=Math.max(1,stage.clientWidth);h=Math.max(1,stage.clientHeight);ar=w/h;
      function convert(cam) {
        const old=shot('origin',oa),next=shot('origin',ar);
        const p={...cam};
        p.r*=next.r/old.r;
        // Keep the same side of the arc in view on orientation change,
        // including a shot interrupted with the centre outside the frame.
        const ratio=cam.r/old.r;
        const offset=(cam.cx-old.cx)-(cam.r-old.r)/oa;
        p.cx=ratio>1?next.cx+(p.r-next.r)/ar+offset:cam.cx+next.cx-old.cx;
        p.cx=clamp(p.cx,.24,.79+p.r/ar);
        p.cy=clamp(p.cy+next.cy-old.cy,.26,.75);
        return p;
      }
      if(previousHome)previousHome=previousHome.name?{name:previousHome.name,...shot(previousHome.name,ar)}:convert(previousHome);
      if(flight) {
        flight.start=convert(flight.start);
        if(flight.kind!=='intro')flight.frames=itinerary(ar,flight.start);
        goal=view=track(flight,ar);
      }else{
        transition=null;
        if(page!=='home'||currentPreset) view=shot(page==='home'?currentPreset:page,ar);
        else view=convert(view);
        goal={...view};
      }
      allocate();refresh();
    }
    function stopMotion() {
      vx=vy=0;relX=relY=dx=dy=0;
    }
    function revealNavigation() {
      document.body.classList.remove('opening');
    }
    window.addEventListener('keydown',revealNavigation);
    window.addEventListener('pointerdown',revealNavigation,{passive:true});
    function beginFlight(kind) {
      suspended=null;
      document.body.classList.toggle('opening',kind==='intro');
      transition=null;stopMotion();currentPreset='';
      const frames=kind==='intro'?null:itinerary(ar,view);
      flight={kind,elapsed:0,start:{...view},frames,duration:frames?frames[frames.length-1][0]:introSeconds};
      view=track(flight,ar);goal={...view};
      notify();refresh();
    }
    function endFlight(requestHome=false) {
      if(!flight)return;
      flight=null;goal={...view};currentPreset='';lastUser=performance.now();
      if(requestHome)moveTo('origin',.76);
      notify();refresh();
    }
    function go(target,duration) {
      suspended=null;
      transition=null;flight=null;stopMotion();
      goal=unroll(target,view);
      if(reduced||duration===0)view={...goal};
      else transition={start:{...view},elapsed:0,duration};
      refresh();notify();
    }
    function moveTo(key,duration=.92) {
      if(page!=='home')return;
      currentPreset=key;
      go(shot(key,ar),duration);
    }
    function setPage(next,instant=false) {
      if(page===next){if(next==='home')moveTo('origin');return}
      if(page==='home') {
        previousHome=flight?{name:'origin',...shot('origin',ar)}:{...goal,name:currentPreset};
        pointers.clear();stage.classList.remove('engaged');
      }
      const fromCover=covered();
      page=next;
      if(covered()){
        if(frameId!==null)cancelAnimationFrame(frameId);
        lastStamp=0;frameId=null;
        suspended=flight=transition=null;
        stopMotion();revealNavigation();notify();
        return;
      }
      const dest=next==='home'?(previousHome||shot('origin',ar)):shot(page,ar);
      if(next==='home')currentPreset=previousHome?.name??'origin';
      go(dest,instant||fromCover?0:.93);
      if(!renderer)switchRenderer('light');
      else if(fromCover)paint();
    }
    // A bounded spring controls the secondary visual response to a pointer.
    // Camera angle and dolly are always retained on release or when leaving a page.
    function orbit(x,y,zoomStep=0){
      goal.roll+=x*1.64;
      goal.yaw-=x*3.08;
      goal.tilt=clamp(goal.tilt+y*2.24,-1.49,1.49);
      // Preserve the light field when a visitor grabs a cinematic shot.
      // Large gestures steer out of the pass, a tiny movement keeps it.
      const motion=Math.hypot(x,y)+.28*Math.abs(zoomStep);
      const altitude=Math.abs(goal.tilt);
      const crest=1-smooth((altitude-.012)/.13);
      const heat=crest*(.57+smooth((goal.r/shot('origin',ar).r-1)*3.5)*.43);
      const colorResponse=1-Math.exp(-motion*13.5);
      goal.heat=mix(goal.heat,heat,colorResponse);
      const settle=1-Math.exp(-motion*5.2);
      if(goal.passage<1) {
        // Keep the projected tangent stationary during manual takeover.
        settleLight();
      } else {
        goal.ivory=mix(goal.ivory,1,settle);
        goal.special*=1-settle;
      }
      goal.blue*=Math.exp(-motion*2.8);
      goal.dots=mix(goal.dots,1-.94*goal.heat-.19*goal.blue,colorResponse);
    }
    function zoom(delta){
      const home=shot('origin',ar);
      const ratio=goal.r/home.r;
      const next=clamp(ratio*Math.exp(delta),.42,Math.max(4.85,ratio));
      const dolly=x=>mix(.512,home.cx,smooth((x-.46)/.54))+Math.max(0,x-1)*(home.r/ar+.028);
      const reduce=Math.min(1,next/ratio);
      goal.r=home.r*next;
      goal.cx=dolly(next)+(goal.cx-dolly(ratio))*reduce;
      goal.cy=home.cy+(goal.cy-home.cy)*reduce+.041*(smooth((ratio-1)/.98)-smooth((next-1)/.98));
      orbit(0,0,Math.log(next/ratio));
    }
    // Taking the wheel arrests camera travel immediately. Settle the
    // exposure separately so no intermediate film response can get stuck.
    function settleLight() {
      const grazing=goal.special>.5;
      goal.special=grazing ? 1 : 0;
      goal.ivory=1-goal.special;
      if(!grazing && goal.passage<1) {
        goal.dots=.34;
        goal.heat=0;
        goal.blue=0;
      }
    }
    function interrupt() {
      suspended=null;
      const changed=!!flight||!!currentPreset;
      if(flight || transition) {
        flight=null;transition=null;goal={...view};
      }
      if(goal.ivory>0 && goal.ivory<1)settleLight();
      if(changed){currentPreset='';notify()}
      lastUser=performance.now();refresh();
    }
    function toggle(play) {
      paused=typeof play==='boolean'?!play:!paused;
      if(paused){
        if(flight?.kind==='intro')suspended=flight;
        if(flight)endFlight(false);
        stopMotion();
      }else if(suspended){
        flight=suspended;suspended=null;
        goal=view=track(flight,ar);
      }
      lastStamp=0;refresh();notify();
    }
    function advance(dt){
      if(!paused || flight)animTime+=dt;
      if(flight) {
        flight.elapsed+=dt;
        goal=view=track(flight,ar);
        if(flight.elapsed>=flight.duration){
          flight=null;currentPreset='origin';goal={...view};
          lastUser=performance.now();notify();
        }
      }else if(transition) {
        const step=transition.elapsed+=dt;
        const u=sat(step/transition.duration);
        view=blend(transition.start,goal,ease(u));
        if(u===1){transition=null;lastUser=performance.now()}
      }else{
        if(!pointers.size && (Math.abs(vx)+Math.abs(vy))>.0004) {
          orbit(vx*dt,vy*dt);
          const damp=Math.exp(-dt*6.75);vx*=damp;vy*=damp;
        }
        if(!pointers.size && !suspended && goal.special>0 && goal.special<1 &&
           Math.abs(vx)+Math.abs(vy)<.001 && performance.now()-lastUser>180)settleLight();
        const s=reduced?1:1-Math.exp(-dt*(pointers.size?23:12));
        for(const p of props)view[p]=Math.abs(view[p]-goal[p])<.00004?goal[p]:mix(view[p],goal[p],s);
      }
      if(!flight && !transition && !suspended && view.ivory===1 && goal.ivory===1) {
        goal.passage=view.passage=1;
      }
      const follow=1-Math.exp(-dt*4.6);
      dx=mix(dx,relX,follow);dy=mix(dy,relY,follow);
    }
    function paint(){
      if(flight?.kind!=='intro'||flight.elapsed>4.33) {
        if(document.body.classList.contains('opening'))revealNavigation();
      }
      const drifting=view.passage===1 && currentPreset!=='origin' && !reduced && !flight && !transition && !paused && page==='home' && !pointers.size;
      const breathe=drifting?smooth((performance.now()-lastUser)/1700):0;
      const r=view.r;
      const m=page==='about' ? .66 : page==='home' && !flight ? 1:0;
      live={...view,w,h,t:animTime,r,
        blue:view.blue*mix(1,smooth((Math.abs(view.tilt)-.014)/.102),view.passage),
        tilt:view.tilt+Math.sin(animTime*.17)*.007*breathe*(1-view.heat)+dy*.021*m,
        roll:view.roll+Math.sin(animTime*.107)*.009*breathe+dx*.024*m,
        cx:view.cx+dx*.012*m,cy:view.cy+dy*.011*m,
        dots:sat(view.dots*(mode==='ink'?.15+pattern*.85:pattern)),
        printMix:smooth((pattern-.65)/.35),
        exposure:exposure*view.exposure};
      const darken=Math.round(50*clamp(Math.max(live.heat*1.65,.18+live.blue*1.72,Math.abs(live.tilt)*1.19,Math.abs(Math.sin(live.roll))*.95),.49,1))/50;
      if(fade!==darken){document.getElementById('shade').style.setProperty('--scene-fade',darken);fade=darken}
      try{renderer.draw(live)}catch(e){
        if(mode==='cpu')throw e;
        console.warn('Switching to the software scene.',e.message);
        switchRenderer('cpu',true);
      }
      if(onTick)onTick(animTime,paused && !flight);
    }
    function pace(stamp,interval){
      if(mode==='cpu'||page!=='home'||paused||stamp-lastAllocation<1300 || interval>100)return;
      pacing.push(interval);
      if(pacing.length<80)return;
      const sorted=pacing.sort((a,b)=>a-b);
      const midpoint=sorted[40];
      pacing=[];
      if(midpoint>24) {lowCount++;highCount=0}
      else if(midpoint<17.6){highCount++;lowCount=0}
      else {lowCount=highCount=0}
      if(lowCount>=1 && quality>.66 && (!flight||midpoint>39)) {quality=Math.max(.66,quality*.89);lowCount=0;allocate()}
      else if(highCount>5 && quality<.99){quality=Math.min(1,quality+.06);highCount=0;allocate()}
    }
    function frame(stamp) {
      frameId=null;
      if(document.hidden||covered())return;
      const interval=lastStamp?stamp-lastStamp:16.667;
      const cap=mode==='cpu'?38:page!=='home' && !transition?31:14;
      if(!dirty && stamp-lastDraw<cap){request();return}
      const dt=clamp(interval/1000,0,.065);
      lastStamp=stamp;lastDraw=stamp;
      pace(stamp,interval);advance(dt);paint();dirty=false;
      const busy=flight||transition||Math.abs(vx)+Math.abs(vy)>.0004||props.some(p=>view[p]!==goal[p]);
      if(!paused||busy)request();else lastStamp=0;
    }
    function pinch(){
      const [a,b]=pointers.values();
      return [Math.hypot(a.x-b.x,a.y-b.y),Math.atan2(a.y-b.y,a.x-b.x)];
    }
    // Let the sky react to movement without taking over page scroll,
    // selecting text or following a link. No extra animation loop is needed.
    const sheet=document.getElementById('about-sheet');
    sheet?.addEventListener('pointermove',e=>{
      if(!reduced && !paused && e.pointerType==='mouse'){
        relX=e.clientX/w*2-1;relY=e.clientY/h*2-1;
      }
    },{passive:true});
    sheet?.addEventListener('pointerleave',()=>{relX=relY=0});
    stage.addEventListener('pointerdown',e=>{
      if(page!=='home'||e.button!==0||pointers.size>=2)return;
      interrupt();stage.setPointerCapture(e.pointerId);
      stage.classList.add('engaged');
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      stopMotion();travel=pointers.size>1?100:0;tMove=e.timeStamp;
    });
    stage.addEventListener('pointermove',e=>{
      if(page!=='home')return;
      const ptr=pointers.get(e.pointerId);
      if(!ptr){
        if(flight?.kind==='intro' && e.pointerType==='mouse'&&(Math.abs(e.movementX)+Math.abs(e.movementY)>2)){
          revealNavigation();
        }
        if(!reduced && !paused && e.pointerType==='mouse' && !flight && !pointers.size){
          relX=e.clientX/w*2-1;relY=e.clientY/h*2-1;
        }
        return;
      }
      const before=pointers.size===2?pinch():null;
      const a=e.clientX-ptr.x,b=e.clientY-ptr.y;
      ptr.x=e.clientX;ptr.y=e.clientY;
      travel+=Math.hypot(a,b);
      if(before){
        const after=pinch();
        if(Math.min(before[0],after[0])>14){
          zoom(Math.log(after[0]/before[0]));
          goal.roll-=wrap(after[1]-before[1]);
        }
      }else{
        const dt=clamp((e.timeStamp-tMove)/1000,.008,.1);
        const x=a/Math.min(w,h*1.67),y=b/Math.min(h,w*1.52);
        orbit(x,y);
        vx=mix(vx,clamp(x/dt,-1.7,1.7),.38);
        vy=mix(vy,clamp(y/dt,-1.4,1.4),.38);
      }
      lastUser=performance.now();tMove=e.timeStamp;refresh();
    });
    function release(e){
      if(!pointers.delete(e.pointerId))return;
      if(pointers.size) {vx=vy=0;return}
      stage.classList.remove('engaged');
      if(e.type!=='pointerup'||e.timeStamp-tMove>75||travel<10||reduced||paused)vx=vy=0;
      if(e.type==='pointerup'&&travel<7&&e.pointerType==='touch') {
        if(e.timeStamp-lastTap<330 && Math.hypot(lastXY[0]-e.clientX,lastXY[1]-e.clientY)<34){
          moveTo('origin');lastTap=-1000;
        }else{lastTap=e.timeStamp;lastXY=[e.clientX,e.clientY]}
      }
      lastUser=performance.now();refresh();
    }
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(ev,release);
    stage.addEventListener('pointerleave',()=>{relX=relY=0});
    stage.addEventListener('dblclick',()=>{if(page==='home')moveTo('origin')});
    // Wheel input should remain continuous across the transparent header
    // and footer. Leave the control panel's own scroll area untouched.
    window.addEventListener('wheel',e=>{
      if(page!=='home'||e.target.closest?.('#controls')||(!e.deltaX&&!e.deltaY))return;
      e.preventDefault();interrupt();
      const scale=e.deltaMode===1?18:e.deltaMode===2?h:1;
      zoom(clamp(-e.deltaY*scale*(e.ctrlKey?.006:.00118),-.39,.39));
      if(Math.abs(e.deltaX)>Math.abs(e.deltaY))orbit(-e.deltaX*scale/w,0);
      vx=vy=0;
    },{passive:false});
    document.addEventListener('visibilitychange',()=>{
      lastStamp=0;
      if(document.hidden){cancelAnimationFrame(frameId);frameId=null}
      else refresh();
    });
    window.addEventListener('resize',()=>{
      cancelAnimationFrame(resizeId);
      resizeId=requestAnimationFrame(resize);
    });
    reduceQuery.addEventListener?.('change',e=>{
      reduced=e.matches;
      if(reduced){if(flight)endFlight(true);if(transition){view={...goal};transition=null}}
      toggle(!reduced);
    });
    function save() {
      paint();
      const a=document.createElement('a');
      a.download='horizon-'+Date.now()+'.png';a.href=canvas.toDataURL('image/png');a.click();
    }
    view=shot(page==='home'?'origin':page,ar);goal={...view};
    if(!reduced && page==='home')beginFlight('intro');
    if(!covered()){switchRenderer('light');refresh()}else notify();
    return {
      setPage,moveTo,toggle,save,
      setMode:switchRenderer,
      isPaused:()=>paused,
      end:()=>endFlight(true),
      fly:()=>{if(page==='home')beginFlight('fly')},
      replay:()=>{if(page==='home')beginFlight('intro')},
      grade:(d,b)=>{pattern=d;exposure=b;refresh()},
      key(key) {
        if(page!=='home')return;
        if(['+','=','-','_','ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(key)){
          interrupt();vx=vy=0;
          if(key==='+'||key==='=')zoom(.125);
          else if(key==='-'||key==='_')zoom(-.125);
          else orbit(key==='ArrowLeft'?-.071:key==='ArrowRight'?.071:0,key==='ArrowUp'?-.062:key==='ArrowDown'?.062:0);
          if(reduced)view={...goal};
          return true;
        }
        if(key==='0'){moveTo('origin',0);return true}
      }
    };
  };
})();
