window.mountAbout=(root,{lang})=>{
  root.innerHTML=`<section class="v3-about" tabindex="0">${lang?
    'Welcome to Orbit. This portfolio explores <mark>light</mark> and motion in the browser. Browse the <a href="#projects">projects</a>, read the <a href="#writing">journal</a> or wander through the <a href="#gallery">gallery</a>.':
    '欢迎来到 Orbit。这是一个关于<mark>光与运动</mark>的网页实验。你可以看看<a href="#projects">项目</a>，读一篇<a href="#writing">随笔</a>，或走进<a href="#gallery">摄影集</a>。'}
  </section>`;
  return {destroy(){}};
};

window.mountGallery=(root,opts)=>{
  const {photos,lang,onCovered,onSelect,onDetail,onBack}=opts;
  let current=opts.index,open=opts.detail;
  const panel=document.createElement('section');
  panel.className='album';
  panel.innerHTML='<button class="return"></button><div class="frames"></div><footer><strong></strong><button>←</button><button>→</button></footer>';
  root.append(panel);
  const back=panel.querySelector('.return'),title=panel.querySelector('strong');
  const frames=panel.querySelector('.frames');
  const label=i=>lang?photos[i].title:photos[i].zh;
  function paint(){
    panel.classList.toggle('single',open);
    title.textContent=label(current);
    back.textContent=lang?'← Back':'← 返回';
    buttons.forEach((button,i)=>{
      button.setAttribute('aria-pressed',String(i===current));
      button.hidden=open&&i!==current;
    });
  }
  function choose(i){
    current=(i+photos.length)%photos.length;
    paint();
    onSelect(current);
  }
  function toggle(){
    open=!open;
    paint();
    onDetail(open,current);
  }
  const buttons=photos.map((p,i)=>{
    const b=document.createElement('button'),img=new Image();
    img.src=p.src;img.alt=label(i);
    b.append(img);frames.append(b);
    b.onpointerenter=e=>{if(!open&&e.pointerType==='mouse')choose(i)};
    b.onclick=()=>{choose(i);toggle()};
    return b;
  });
  back.onclick=()=>open?toggle():onBack();
  const [prev,next]=panel.querySelectorAll('footer button');
  prev.ariaLabel=lang?'Previous':'上一张';next.ariaLabel=lang?'Next':'下一张';
  prev.onclick=()=>choose(current-1);next.onclick=()=>choose(current+1);
  const keys=e=>{
    if(e.key==='ArrowLeft')prev.click();
    if(e.key==='ArrowRight')next.click();
    if(open&&e.key==='Escape'){e.preventDefault();toggle()}
  };
  window.addEventListener('keydown',keys,true);
  paint();
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:650;
  const timer=setTimeout(()=>onCovered?.(),duration);
  return {
    select(i){current=i;paint()},setDetail(v){open=v;paint()},
    destroy(){clearTimeout(timer);window.removeEventListener('keydown',keys,true);panel.remove()}
  };
};
