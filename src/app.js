(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const doc=document.documentElement,body=document.body;
  const photos=window.portfolioPhotos;
  const valid=['home','about','projects','writing','gallery'];
  const panelKey=p=>p==='about'?'about-sheet':p==='gallery'||p==='writing'?p:'reading';
  const full=p=>p==='about'||p==='gallery';
  const overlay=p=>full(p)||p==='writing';
  const galleryIndex=n=>Math.max(0,Math.min(photos.length-1,Math.floor(Number(n)||0)));
  const position=(name,value)=>({
    key:name==='photo'?'gallery':valid.includes(name)?name:'home',
    index:name==='photo'||name==='gallery'?galleryIndex(value):0,
    detail:name==='photo',slug:name==='writing'&&typeof value==='string'?value:''
  });
  function readURL(url=location.hash){
    const [name,part='']=url.slice(1).split('/');
    if(name==='research')return position('writing');
    if(name==='writing'){
      try{return position(name,decodeURIComponent(part))}catch(_){return position(name)}
    }
    return position(name,Number(part)-1);
  }
  function hash(pos){
    if(pos.key==='writing'&&pos.slug)return '#writing/'+encodeURIComponent(pos.slug);
    if(pos.key==='gallery'&&pos.detail)return '#photo/'+(pos.index+1);
    return '#'+pos.key+(pos.key==='gallery'&&pos.index>0?'/'+(pos.index+1):'');
  }
  function normalizeBookmark(){
    if(location.hash==='#research'){
      try{history.replaceState(history.state,'','#writing')}catch(_){}
    }
  }
  normalizeBookmark();
  const initial=readURL();
  let page=initial.key,photo=initial.index,detail=initial.detail,slug=initial.slug;
  let lang=0,selected=true,zen=false,flying=false,cam,scene={};
  let idleTimer,statusTimer,lastFocus=null,activePanel=null,urlTimer=0;
  const visits=new Map();
  const sound=window.makeSiteSound();
  let nextId=0,entry=0,parentId=null;
  const sessionID=String(Date.now())+Math.random().toString(36).slice(2,9);
  const slot=()=>({owner:sessionID,id:entry,parent:parentId});
  const current=()=>({key:page,index:photo,detail,slug});
  const record=(replace=false)=>{
    try{history[replace?'replaceState':'pushState'](slot(),'',hash(current()))}
    catch(_){if(!replace)location.hash=hash(current())}
  };
  function noteVisit() {
    const host=currentTarget();
    const target=document.activeElement;
    const focus=Array.from(host.querySelectorAll('a,button,select,input')).indexOf(target);
    const extra=activePanel?.getState?.()||{};
    if(page==='gallery')extra.detail=detail;
    visits.set(entry,{...current(),parentId,scroll:host.scrollTop,focus,extra});
  }
  function savePhoto(){
    clearTimeout(urlTimer);
    if(page==='gallery'&&location.hash!==hash(current()))record(true);
  }
  function photoTitle(){
    if(page!=='gallery')return;
    const key='Orbit';
    const label=lang?photos[photo].title:photos[photo].zh;
    document.title=(detail?label:text('gallery'))+' — '+key;
  }
  function updateIndex(i) {
    if(page!=='gallery')return;
    const prior=photo;photo=galleryIndex(i);
    photoTitle();
    if(prior!==photo)sound.select(photo,detail);
    clearTimeout(urlTimer);urlTimer=setTimeout(savePhoto,145);
  }
  // The overview and open photograph have different URLs, but share one
  // renderer. Changing photographs never leaves dozens of history entries.
  function updateDetail(open,i) {
    if(page!=='gallery'||open===detail)return;
    photo=galleryIndex(i);savePhoto();noteVisit();
    const parent=visits.get(parentId);
    if(!open&&parent?.key==='gallery'&&!parent.detail){
      parent.index=photo;
      history.back();
      return;
    }
    if(open){parentId=entry;entry=++nextId}
    detail=open;photoTitle();
    record(!open);
    sound.route(page,photo,detail);
  }
  if('scrollRestoration' in history)history.scrollRestoration='manual';
  try{history.replaceState(slot(),'',location.href)}catch(_){}
  const text=k=>window.strings[k][lang];
  const db=window.profile;
  const featuredCount=()=>Math.min(3,db.projects.length);
  const icon=name=>'<svg class="ico '+(name==='arrow'?'outbound':'')+'" aria-hidden="true"><use href="#'+name+'"/></svg>';
  const interactive='button, input, a, select, textarea, summary, [contenteditable]';
  try {lang=+(localStorage.getItem('orbit-lang')==='en')}catch(e){}
  function label(el,k) {
    el.setAttribute('aria-label',text(k));
    if(el.tagName==='BUTTON'||el.id==='name')el.title=text(k);
  }
  function showStatus(key) {
    clearTimeout(statusTimer);
    $('status').textContent=text(key);
    $('status').classList.add('visible');
    statusTimer=setTimeout(()=>$('status').classList.remove('visible'),2000);
  }
  function mark() {
    const l=$('language');
    l.textContent=lang?'中':'EN';l.lang=lang?'zh-CN':'en';label(l,'lang');
    label($('motion'),scene.paused?'play':'pause');
    $('motion').querySelector('use').setAttribute('href',scene.paused?'#play':'#pause');
    $('exit').querySelector('span').textContent=text(flying?'end':'leave');
    $('exit').querySelector('use').setAttribute('href',flying?'#close':'#contract');
    for(const button of document.querySelectorAll('#controls button[data-preset]')){
      button.setAttribute('aria-pressed',String(scene.preset===button.dataset.preset));
    }
    for(const button of document.querySelectorAll('#controls button[data-mode]')){
      button.setAttribute('aria-pressed',String(scene.mode===button.dataset.mode));
      button.hidden=scene.mode==='cpu';
    }
    $('cpu').hidden=scene.mode!=='cpu';
  }
  function translate(){
    doc.lang=lang?'en':'zh-CN';
    for(const el of document.querySelectorAll('[data-text]'))if(window.strings[el.dataset.text])el.textContent=text(el.dataset.text);
    for(const el of document.querySelectorAll('[data-a11y]'))if(window.strings[el.dataset.a11y])label(el,el.dataset.a11y);
    mark();
  }
  function headings(){
    doc.dataset.page=page;
    const title='Orbit';
    document.title=(page==='home'?'':text(page)+' — ')+title;
    document.querySelectorAll('#nav a[data-dest]').forEach(a=>{
      if(a.dataset.dest===page)a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    $('stage').tabIndex=page==='home'?0:-1;
    $('stage').setAttribute('aria-hidden',String(page!=='home'));
    $('tools').inert=page!=='home';
    // About keeps the same identity and navigation node as Projects.
    $('head').hidden=page==='gallery';
    $('head').inert=$('head').hidden||zen||flying;
    $('dock').hidden=page==='gallery';
    $('dock').inert=$('dock').hidden||zen||flying;
    $('motion').hidden=page==='writing';
    $('writing').setAttribute('aria-label',text('writing'));
    $('gallery').setAttribute('aria-label',text('gallery'));
    $('about-sheet').setAttribute('aria-label',text('about'));
  }
  function projects(){
    const buttons=['selected','all'].map((key,i)=>'<button data-filter="'+key+'" class="filter" aria-pressed="'+(i===0?selected:!selected)+'"><span>'+text(key)+'</span><sup>'+(i===0?featuredCount():db.projects.length)+'</sup></button>').join('');
    const rows=db.projects.map((item,i)=>'<li '+(selected&&i>=featuredCount()?'hidden':'')+'><a href="'+db.github+'/'+item.repo+'" target="_blank" rel="noopener noreferrer" title="'+text('ext')+'"><time class="project-date'+((i&&db.projects[i-1].year===item.year)?' repeat':'')+'">'+item.year+'</time><div><h3>'+item.title[lang]+'</h3><p>'+item.copy[lang]+'</p></div>'+icon('arrow')+'</a></li>').join('');
    return '<section aria-label="'+text('projects')+'"><div class="tabs" role="group" aria-label="'+text('filter')+'">'+buttons+'</div><ul class="project-list">'+rows+'</ul></section>';
  }
  function appear(el,duration=345,dy=8,delay=0){
    if(scene.reduced||!el.animate)return;
    el.animate([{opacity:0,transform:'translateY('+dy+'px)'},{opacity:1,transform:'none'}],
      {easing:'cubic-bezier(.23,1,.32,1)',duration,delay,fill:'backwards'});
  }
  function currentTarget() {
    return page==='home'?$('name'):$(panelKey(page));
  }
  function focusPage(memory){
    const host=currentTarget();
    const previous=memory&&memory.focus>=0&&host.querySelectorAll('a,button,select,input')[memory.focus];
    (previous||host).focus({preventScroll:true});
  }
  // Keep the live page, including the sky and any scroll position, underneath
  // the incoming strips. One cleanup path handles completion and fast Back.
  let finishCover=null;
  function render(animate=false,memory,cover=false) {
    finishCover?.();
    if(cover){
      const previous=activePanel;
      const underneath=['stage','head','dock','reading','about-sheet','writing'].map($);
      const inert=underneath.map(node=>node.inert);
      underneath.forEach(node=>node.inert=true);
      finishCover=()=>{
        finishCover=null;
        previous?.destroy();
        underneath.forEach((node,i)=>node.inert=inert[i]);
        for(const id of ['about-sheet','writing','reading'])$(id).hidden=true;
        $('writing').replaceChildren();$('column').replaceChildren();
        if(page==='gallery'){headings();photoTitle()}
      };
    }else{
      headings();
      activePanel?.destroy();
    }
    activePanel=null;
    const host=currentTarget(),key=page;
    for(const id of cover?['gallery']:['about-sheet','gallery','writing']){
      const node=$(id);
      node.hidden=node!==host;
      node.replaceChildren();
      node.scrollTop=0;
    }
    if(!cover)$('reading').hidden=host!==$('reading');
    const column=$('column');
    if(!cover)column.replaceChildren();
    if(key==='home'){sound.route(page,photo,detail);return}
    if(overlay(page)){
      const mount=page==='about'?window.mountAbout:page==='gallery'?window.mountGallery:window.mountWriting;
      const options={
        lang,photos,index:photo,profile:db,state:memory?.extra,slug,detail,
        onCovered:cover?finishCover:null,
        onGo:(key,i)=>route(key,false,i),onLang:switchLanguage,
        onBack:returnFromPage,onSelect:updateIndex,onDetail:updateDetail,
        onHome:()=>route('home'),onAbout:()=>route('about'),onSound:()=>sound.toggle(),
        onOpen:key=>route('writing',false,key),onIndex:indexOfWriting
      };
      activePanel=mount(host,options);
      if(animate&&!cover&&!scene.reduced&&host.animate){
        host.animate([{opacity:.08},{opacity:1}],{duration:235,easing:'cubic-bezier(.22,.75,.22,1)'});
      }
    }else{
      column.innerHTML=projects();
      if(animate)appear(host,335,8,35);
    }
    sound.route(page,photo,detail);
    photoTitle();
    const scroll=memory?.scroll||0;
    host.scrollTo({top:scroll,behavior:'instant'});
    if(scroll>0)requestAnimationFrame(()=>{
      if(page===key&&host.scrollTop<scroll)host.scrollTo({top:scroll,behavior:'instant'});
    });
  }
  function switchLanguage(){
    noteVisit();
    const m=visits.get(entry);
    lang=1-lang;
    try{localStorage.setItem('orbit-lang',lang?'en':'zh')}catch(e){}
    translate();render(false,m);
    if(full(page))focusPage(m);
  }
  function controls(open,focus=false) {
    const el=$('controls');
    if(el.hidden===!open)return;
    el.hidden=!open;
    body.classList.toggle('settings-open',open);
    $('settings').setAttribute('aria-expanded',String(open));
    if(open){
      appear(el,205,6);
      if(focus)el.querySelector('.preset').focus({preventScroll:true});
    }else if(focus)$('settings').focus({preventScroll:true});
  }
  function wake() {
    clearTimeout(idleTimer);body.classList.remove('idle');$('exit').classList.remove('silent');
    if(zen||flying)idleTimer=setTimeout(()=>{
      if(zen||flying){
        body.classList.add('idle');
        if(!$('exit').matches(':focus-visible'))$('exit').classList.add('silent');
      }
    },2300);
  }
  function theater(){
    const on=zen||flying;
    if(on){controls(false);lastFocus=document.activeElement}
    body.classList.toggle('zen',zen);body.classList.toggle('flying',flying);
    $('exit').hidden=!on;$('head').inert=on;$('dock').inert=on;
    if(!on && lastFocus && lastFocus.matches('button') && document.activeElement===$('exit'))lastFocus.focus({preventScroll:true});
    wake();mark();
  }
  function closeTheater(){
    if(flying){cam.end();return}
    if(zen){zen=false;theater()}
  }
  function navigate(pos,keyboard=false,memory) {
    if(zen||flying)closeTheater();
    controls(false);
    const prior=page,priorDetail=detail;
    page=pos.key;photo=pos.index;slug=pos.slug;detail=pos.detail;
    if(page==='gallery'&&prior===page&&activePanel){
      activePanel.select(photo);activePanel.setDetail(detail);photoTitle();
      sound.route(page,photo,detail);
      if(priorDetail!==detail&&keyboard)activePanel.focus?.();
      savePhoto();
      return;
    }
    if(page!==prior)cam.setPage(page,keyboard);
    render(!keyboard,memory,page==='gallery'&&!detail&&!scene.reduced);
    if(keyboard||full(page)||full(prior)||memory?.focus>=0||page==='writing')focusPage(memory);
  }
  function route(dest,keyboard=false,value) {
    if(!valid.includes(dest)&&dest!=='photo')return;
    const pos=position(dest,value);
    if(hash(pos)===hash(current())){
      if(page==='home')cam.moveTo('origin',keyboard?0:.9);
      else {
        const scroller=page==='about'?$('about-sheet').querySelector('.v3-about'):currentTarget();
        scroller.scrollTo({top:0,behavior:scene.reduced||keyboard?'instant':'smooth'});
      }
      return;
    }
    savePhoto();noteVisit();
    parentId=entry;entry=++nextId;
    try{history.pushState(slot(),'',hash(pos))}catch(_){parentId=null;location.hash=hash(pos)}
    navigate(pos,keyboard);
  }
  function returnFromPage(){
    if(parentId!==null&&history.state?.owner===sessionID){history.back();return}
    if(page==='writing'&&slug){route('writing',true);return}
    route('home',true);
  }
  function indexOfWriting(){
    let id=parentId,hops=1;
    while(id!==null&&visits.get(id)?.key==='writing'){
      const old=visits.get(id);
      if(!old.slug&&history.state?.owner===sessionID){history.go(-hops);return}
      id=old.parentId;hops++;
    }
    route('writing',true);
  }
  function readNavigation(){
    normalizeBookmark();
    clearTimeout(urlTimer);
    const pos=readURL();
    const stored=history.state?.owner===sessionID?history.state:null;
    if(stored&&stored.id===entry&&page===pos.key)return;
    if(!stored&&hash(pos)===hash(current()))return;
    const leaving=entry;
    noteVisit();
    entry=stored?stored.id:++nextId;
    parentId=stored?stored.parent:leaving;
    if(!stored){try{history.replaceState(slot(),'',location.href)}catch(_){}}
    const m=visits.get(entry);
    if(m?.key===pos.key&&pos.key==='gallery'&&m.detail===pos.detail){
      pos.index=page==='gallery'&&detail&&!pos.detail?photo:m.index;
    }
    navigate(pos,true,m);
  }
  function state(next) {
    const changed=next.flying!==flying;
    scene=next;flying=next.flying;
    if(changed)theater();else mark();
  }
  translate();
  // Decode the first track in parallel with scene setup.
  render();
  cam=window.makeCamera($('stage'),page,state);
  window.addEventListener('popstate',readNavigation);
  window.addEventListener('hashchange',readNavigation);
  document.addEventListener('click',e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.defaultPrevented)return;
    const a=e.target.closest('a[href^="#"]');
    if(a){
      const raw=a.getAttribute('href'), target=raw.slice(1).split('/')[0];
      if(valid.includes(target)||target==='photo'){
        e.preventDefault();
        const pos=readURL(raw);
        route(target,e.detail===0,target==='writing'?pos.slug:pos.index);
      }
    }
    if(full(page))return;
    const f=e.target.closest('[data-filter]');
    if(f){
      selected=f.dataset.filter==='selected';
      document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(f===b)));
      document.querySelectorAll('.project-list li').forEach((li,i)=>{
        const show=!selected||i<featuredCount();
        const enter=li.hidden && show;li.hidden=!show;
        if(enter&&e.detail!==0)appear(li,290,5,(i-featuredCount())*45);
      });
    }
  });
  $('settings').onclick=e=>controls($('controls').hidden,e.detail===0);
  $('close-controls').onclick=e=>controls(false,e.detail===0);
  document.addEventListener('pointerdown',e=>{
    if(!$('controls').hidden && !e.target.closest('#controls,#settings'))controls(false);
    if(zen||flying)wake();
  },true);
  document.addEventListener('focusin',e=>{
    if(!$('controls').hidden&&!e.target.closest('#controls,#settings'))controls(false);
  });
  window.addEventListener('pointermove',()=>{if(zen||flying)wake()},{passive:true});
  $('fly').onclick=()=>{controls(false);cam.fly()};
  $('replay').onclick=e=>{
    controls(false);
    if(e.detail===0)$('stage').focus({preventScroll:true});
    cam.replay();sound.restart();
  };
  $('exit').onclick=closeTheater;
  $('expand-view').onclick=()=>{zen=true;theater()};
  $('motion').onclick=()=>cam.toggle();
  $('language').onclick=switchLanguage;
  for(const b of document.querySelectorAll('#controls button[data-preset]'))b.onclick=e=>{cam.moveTo(b.dataset.preset,e.detail===0?0:1.02);if(innerWidth<811||innerWidth/innerHeight<.82||innerHeight<656||matchMedia('(pointer:coarse)').matches)controls(false,e.detail===0)};
  for(const b of document.querySelectorAll('#controls button[data-mode]'))b.onclick=e=>{cam.setMode(b.dataset.mode);if(innerWidth<811||innerWidth/innerHeight<.82||innerHeight<656||matchMedia('(pointer:coarse)').matches)controls(false,e.detail===0)};
  function adjust(){cam.grade(+$('print').value*.01,+$('light').value*.01)}
  $('print').oninput=adjust;$('light').oninput=adjust;
  $('reset').onclick=e=>{
    $('print').value=65;$('light').value=100;adjust();
    if(scene.mode==='ink')cam.setMode('light');
    cam.moveTo('origin',e.detail===0?0:.9);
  };
  $('save').onclick=()=>{try{cam.save();showStatus('saved')}catch(e){showStatus('unsaved')}};
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey)return;
    if(page==='writing'&&e.target.closest('input,textarea,select,[contenteditable]'))return;
    if(e.key.toLowerCase()==='m'&&!e.repeat&&sound.isAvailable()&&!e.target.closest('input,textarea,select,[contenteditable]')){
      e.preventDefault();sound.toggle();return;
    }
    if(e.key==='Escape'){
      if(zen||flying)closeTheater();
      else if(!$('controls').hidden)controls(false,true);
      else if(overlay(page))returnFromPage();
      else if(page!=='home')route('home',true);
      else if(scene.intro)cam.end();
      return;
    }
    if(full(page))return;
    if(e.key==='Tab'&&(zen||flying)){wake();return}
    if(e.target.matches('input,textarea,select,[contenteditable]'))return;
    if(e.key===' '&&!e.target.closest(interactive)){
      if(page==='home'){e.preventDefault();if(!e.repeat)cam.toggle()}
      return;
    }
    if(page!=='home') {
      if(['PageDown','PageUp','Home','End','ArrowDown','ArrowUp',' '].includes(e.key) && e.target!==currentTarget() && !e.target.closest(interactive)){
        const p=currentTarget();const offsets={Home:-p.scrollHeight,End:p.scrollHeight,PageDown:p.clientHeight*.84,PageUp:-p.clientHeight*.84,ArrowUp:-50,ArrowDown:50,' ':p.clientHeight*.84};
        e.preventDefault();p.scrollBy({top:offsets[e.key],behavior:'instant'});
      }
      return;
    }
    if(e.key.toLowerCase()==='f'&&!e.repeat){if(zen||flying)closeTheater();else{zen=true;theater()}}
    if(e.key.toLowerCase()==='r'&&!e.repeat&&!zen)cam.fly();
    if(cam.key(e.key))e.preventDefault();
  });
  window.addEventListener('wheel',e=>{
    if(page!=='home' && !full(page) && !e.ctrlKey && !e.target.closest('#reading,#writing')){
      currentTarget().scrollBy({top:e.deltaY*(e.deltaMode===1?16:1),behavior:'instant'});
    }
  },{passive:true});
})();
