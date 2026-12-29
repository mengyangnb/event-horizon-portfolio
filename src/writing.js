/* Edit the article list in posts.json. Content is inserted as text,
   and each field can be either a string or [Chinese, English]. */
(() => {
  'use strict';
  const PAGE = 16;
  const sections = new Map(Object.entries({
    annual:['年度总结','Year in review'], essay:['随笔','Essays'], research:['研究','Research'],
    projects:['项目','Projects'],photo:['摄影','Photography'],about:['自述','Personal essay']
  }));
  const local=(v,l)=>Array.isArray(v)?String(v[l]||v[0]||v[1]||''):String(v??'');
  const pairs=v=>[local(v,0),local(v,1)];
  const plain=s=>s.replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/(?:^|\n)(?:#{1,4}|>|-)\s+/g,' ').replace(/\*\*/g,'').trim();
  const norm=s=>String(s).normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
  const pad=n=>String(n).padStart(2,'0');
  const multiple=(n,cn,en,l)=>l?n+' '+en+(n===1?'':'s'):n+' '+cn;
  const unique=a=>[...new Set(a)];
  const path=slug=>'#writing/'+encodeURIComponent(slug);
  function el(tag,cls,txt){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(txt!==undefined)node.textContent=txt;
    if(tag==='button')node.type='button';
    return node;
  }
  function icon(id,extra=''){
    const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
    node.setAttribute('class','ico '+extra);node.setAttribute('aria-hidden','true');
    const use=document.createElementNS(node.namespaceURI,'use');
    use.setAttribute('href','#'+id);node.append(use);
    return node;
  }
  function makeLink(label,href,cls,action){
    const a=el('a',cls,label);a.href=href;
    if(action)a.onclick=e=>{
      if(e.button||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.defaultPrevented)return;
      e.preventDefault();e.stopPropagation();action();
    };
    return a;
  }
  function getPosts(){
    const extra=Array.isArray(window.extraPosts)?window.extraPosts:[];
    const records=Array.isArray(window.sitePosts)?window.sitePosts:[window.essay,...extra];
    const seen=new Set(),storage=[];
    for(const raw of records){
      if(!raw||raw.draft===true||raw.published===false)continue;
      const title=pairs(raw.title),slug=String(raw.slug||'').trim();
      if(!slug||!title[0].trim()||seen.has(slug))continue;
      seen.add(slug);
      const stamp=/^(\d{4})(?:-(1[0-2]|0?[1-9])(?:-(3[01]|[12]\d|0?[1-9]))?)?(?=$|T|\s)/.exec(String(raw.date||raw.year||''));
      const year=stamp?.[1]||'',month=stamp?.[2]?pad(stamp[2]):'',day=stamp?.[3]?pad(stamp[3]):'';
      const date=[year,month,day].filter(Boolean).join('-');
      const input=raw.paragraphs??raw.body??raw.text;
      const block=(s)=>s.trim().replace(/\r\n?/g,'\n').split(/\n\s*\n+/).filter(Boolean);
      const parts=Array.isArray(raw.paragraphs)?[0,1].map(lang=>raw.paragraphs.flatMap(t=>block(local(t,lang)))):pairs(input).map(block);
      let category=local(raw.category??raw.section,0).trim()||'essay';
      for(const [key,names] of sections)if(names.includes(category)){category=key;break}
      const labels=sections.get(category)||pairs(raw.category??raw.section);
      const author=pairs(raw.author||'Orbit');
      const summary=pairs(raw.summary).map((s,l)=>plain(s||parts[l].find(p=>!p.startsWith('#'))||''));
      const searchable=[slug,date,category,...title,...labels,...author,...summary,...pairs(raw.caption)];
      storage.push({raw,slug,title,author,category,labels,year,month,day,date,parts,summary,searchable});
    }
    return storage.sort((a,b)=>b.date.localeCompare(a.date));
  }
  const indexOfPost=post=>{
    if(!post.search)post.search=norm([...post.searchable,...post.parts[0].map(plain),...post.parts[1].map(plain)].join(' '));
    return post.search;
  };
  let lastList;
  function mountIndex(root,{lang,photos,state,onOpen},posts){
    const t=(cn,en)=>lang?en:cn;
    const memo=state?.slug===undefined&&state?.query!==undefined?state:(lastList||{});
    let query=String(memo.query||''),year=String(memo.year||''),category=memo.category||'',page=Math.max(1,parseInt(memo.page,10)||1);
    const getState=()=>({query,year,category,page});
    const years=unique(posts.map(p=>p.year).filter(Boolean));
    const topics=new Map([['',t('全部','All')],['annual',sections.get('annual')[lang]]]);
    // Keep the topic bar compact.
    // These essays remain in the full archive and are searchable by topic.
    const sectionPages=new Set(['research','projects','photo','about']);
    for(const p of posts)if(!sectionPages.has(p.category)&&!topics.has(p.category))topics.set(p.category,p.labels[lang]);
    if(!topics.has(category))category='';
    if(!years.includes(year))year='';
    const archive=el('div','journal');
    const intro=el('header','journal-head');
    const title=el('h2','journal-title',t('文章','Writing'));
    const count=el('span','journal-count');
    count.setAttribute('role','status');
    count.setAttribute('aria-live','polite');
    const searchBox=el('div','journal-search');
    searchBox.setAttribute('role','search');
    const input=el('input','journal-query');
    input.type='search';input.enterKeyHint='search';input.autocomplete='off';
    input.spellcheck=false;input.value=query;
    input.placeholder=t('搜索文章','Search');
    input.setAttribute('aria-label',t('搜索标题和正文','Search titles and text'));
    input.setAttribute('aria-keyshortcuts','/');
    const clear=el('button','journal-clear');clear.append(icon('close'));
    clear.setAttribute('aria-label',t('清空搜索','Clear search'));
    const lens=el('span','journal-lens');lens.setAttribute('aria-hidden','true');
    searchBox.append(lens,input,clear);
    intro.append(title,count,searchBox);

    const controls=el('div','journal-tools');
    const topicsNav=el('div','journal-topics');
    topicsNav.setAttribute('aria-label',t('按分类筛选','Filter by category'));
    topicsNav.setAttribute('role','group');
    const primary=[];
    const moreCategories=topics.size>6||[...topics.values()].some(v=>v.length>16)||
      [...topics.values()].reduce((n,v)=>n+v.replace(/[^\x00-\x7f]/g,'00').length,0)>64;
    for(const [key,name] of topics){
      if(moreCategories&&key&&key!=='annual')continue;
      const btn=el('button','journal-tab',name);
      btn.dataset.category=key;
      btn.onclick=()=>{category=key;refresh()};
      topicsNav.append(btn);primary.push(btn);
    }
    function selection(cls,label,choices,update){
      const box=el('label','journal-picker '+cls),txt=el('span','journal-chosen');
      const select=el('select');select.setAttribute('aria-label',label);
      for(const [value,name] of choices){
        const opt=el('option','',name);opt.value=value;select.append(opt);
      }
      select.onchange=()=>{update(select.value);refresh()};
      box.append(txt,select);
      return {box,set(v){select.value=v;txt.textContent=select.selectedOptions[0]?.textContent||''}};
    }
    const choices=[...topics].filter(([k])=>k!=='annual'&&k!=='');
    const others=selection('journal-other',t('更多分类','More categories'),[['',t('分类','Topics')],...choices],v=>category=v);
    const yearPicker=selection('journal-year-filter',t('按年份筛选','Filter by year'),[['',t('全部年份','All years')],...years.map(y=>[y,y])],v=>year=v);
    others.box.hidden=!choices.length;
    if(moreCategories)others.box.dataset.expand='';
    controls.append(topicsNav,others.box,yearPicker.box);

    const feed=el('div','journal-entries');
    feed.id='writing-list';
    const pager=el('nav','journal-paging');
    pager.setAttribute('aria-label',t('文章分页','Archive pages'));
    archive.append(intro,controls,feed,pager);root.append(archive);
    const jump=target=>{root.scrollTop=0;if(target)target.focus({preventScroll:true})};
    function reset(){
      year=category=query=input.value='';page=1;
      draw();jump(input);
    }
    function refresh(){
      page=1;draw();root.scrollTop=0;
    }
    const clearQuery=()=>{query=input.value='';refresh();input.focus({preventScroll:true})};
    clear.onclick=clearQuery;
    const updateQuery=()=>{if(input.value!==query){query=input.value;refresh()}};
    input.oninput=e=>{if(!e.isComposing)updateQuery()};
    input.oncompositionend=updateQuery;
    input.onkeydown=e=>{
      if(e.isComposing){e.stopPropagation();return}
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        if(input.value)clearQuery();else input.blur();
      }else if(e.key==='Enter'){
        e.preventDefault();updateQuery();
        const first=feed.querySelector('.journal-entry');
        if(first)first.focus();else input.blur();
      }
    };
    const shortcut=e=>{
      if(root.inert||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.key!=='/'||e.target.closest?.('input,select,textarea,[contenteditable]'))return;
      e.preventDefault();jump(input);input.select();
    };
    window.addEventListener('keydown',shortcut);
    function teaser(node,p,terms){
      let text=p.summary[lang];
      if(terms.length){
        const candidates=[p.summary[lang],...p.parts[lang].map(plain)];
        let term='';
        const hit=candidates.find(v=>(term=terms.find(q=>norm(v).includes(q))));
        if(hit){
          const index=norm(hit).indexOf(term);
          const start=Math.max(0,index-(lang?35:13));
          text=(start?'…':'')+hit.slice(start);
        }
      }
      node.textContent=text.length>196?text.slice(0,195)+'…':text;
    }
    function row(p,terms){
      const li=el('li');
      const a=makeLink('',path(p.slug),'journal-entry',onOpen?()=>onOpen(p.slug):null);
      a.dataset.slug=p.slug;
      const meta=el('span','journal-meta');
      if(p.month){
        const label=p.day?p.month+'.'+p.day:t(Number(p.month)+' 月',['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(p.month)-1]);
        const stamp=el('time','journal-date',label);
        stamp.dateTime=p.date;
        meta.append(stamp);
      }
      const txt=el('span','journal-copy'),name=el('span','journal-name',p.title[lang]),excerpt=el('span','journal-summary');
      teaser(excerpt,p,terms);
      txt.append(name);
      if(excerpt.textContent)txt.append(excerpt);
      a.append(meta,txt);
      if(!p.month)meta.hidden=true;
      const picture=photos[Number(p.raw.photo??0)-1];
      if(picture){
        const box=el('span','journal-picture'),img=el('img');
        img.alt='';img.loading='lazy';img.decoding='async';img.src=picture.thumb||picture.src;
        img.style.objectPosition=(picture.x??50)+'% '+(picture.y??50)+'%';
        box.append(img);a.append(box);
      }
      a.append(icon('back','journal-go'));
      li.append(a);return li;
    }
    function pagination(total){
      pager.replaceChildren();pager.hidden=total<=PAGE;if(pager.hidden)return;
      const pages=Math.ceil(total/PAGE);
      const move=n=>{
        page=n;draw();
        const first=feed.querySelector('.journal-entry');
        jump(first);
      };
      const btn=(n,label,cls,aria)=>{
        const b=el('button',cls,label);
        b.setAttribute('aria-label',aria);
        if(n===page)b.setAttribute('aria-current','page');
        b.disabled=n<1||n>pages;
        b.onclick=()=>move(n);return b;
      };
      const prev=btn(page-1,'','journal-prev',t('上一页','Previous page'));
      const next=btn(page+1,'','journal-next',t('下一页','Next page'));
      prev.append(icon('back'));next.append(icon('back'));
      const nums=el('div','journal-numbers');
      let last=0;
      for(const n of unique([1,page-1,page,page+1,pages]).filter(n=>n>=1&&n<=pages)){
        if(last+1<n)nums.append(el('span','journal-gap','…'));
        nums.append(btn(n,String(n),'journal-page',t('第 '+n+' 页','Page '+n)));
        last=n;
      }
      const mobile=el('span','journal-position',page+' / '+pages);
      pager.append(prev,nums,mobile,next);
    }
    function draw(){
      const terms=norm(query).split(/\s+/).filter(Boolean);
      const matches=posts.filter(p=>(!year||p.year===year)&&(!category||p.category===category)&&terms.every(q=>indexOfPost(p).includes(q)));
      const total=matches.length;
      page=Math.min(page,Math.max(1,Math.ceil(total/PAGE)));
      clear.hidden=!query;
      for(const button of primary)button.setAttribute('aria-pressed',String(button.dataset.category===category));
      others.set(category==='annual'?'':category);
      others.box.classList.toggle('chosen',!!category&&category!=='annual');
      yearPicker.set(year);yearPicker.box.classList.toggle('chosen',!!year);
      archive.classList.toggle('journal-brief',posts.length<=5);
      archive.classList.toggle('journal-single',posts.length===1);
      count.textContent=multiple(total,'篇','article',lang);count.dataset.total=String(total);
      const nodes=document.createDocumentFragment();
      let current,list;
      for(const p of matches.slice((page-1)*PAGE,page*PAGE)){
        if(p.year!==current){
          current=p.year;
          const section=el('section','journal-group');
          const heading=el('h3','journal-year',p.year||t('未标年','Undated'));
          list=el('ol','journal-list');
          section.append(heading,list);nodes.append(section);
        }
        list.append(row(p,terms));
      }
      if(!total){
        const empty=el('div','journal-empty');
        const msg=!posts.length?t('还没有发布文章','No articles published yet'):terms.length?t('没有找到匹配的文章','No matching articles'):
          category==='annual'?t(year?'这一年还没有年度总结':'还没有发布年度总结','No year in review for this selection'):
          t('这组条件下还没有文章','No articles for this selection');
        const again=el('button','journal-reset',t('查看全部文章','Show all articles'));
        again.onclick=reset;empty.append(el('p','',msg));if(posts.length)empty.append(again);nodes.append(empty);
      }
      feed.replaceChildren(nodes);pagination(total);
      lastList=getState();
    }
    draw();
    return {getState,destroy(){window.removeEventListener('keydown',shortcut)}};
  }
  function mountPost(root,{lang,photos,profile,state,slug,onOpen,onIndex},posts){
    const t=(cn,en)=>lang?en:cn;
    const index=posts.findIndex(p=>p.slug===slug),p=posts[index];
    function back(){
      const a=makeLink('','#writing','essay-index',onIndex);
      a.append(icon('back'),t('文章目录','All writing'));return a;
    }
    if(!p){
      const empty=el('section','journal-empty');
      empty.append(el('h2','',t('这篇文章暂时无法打开','This article is unavailable')),back());
      root.append(empty);
      return {getState:()=>({slug}),destroy(){}};
    }
    const a=p.raw,original=a.compareCrops===true;
    const imageIndex=Number(a.photo??0),picture=photos[imageIndex-1];
    let tall=false,refreshContents,cleanup;
    let contentsOpen=state?.slug===slug?state.contentsOpen:undefined;
    const page=el('article','essay'),head=el('header','essay-header');
    const title=el('h2','essay-title',p.title[lang]);
    const by=el('p','essay-byline'),author=p.author[lang]==='Orbit'?makeLink('Orbit','#about',''):el('span','',p.author[lang]);
    by.append(author);
    if(!['research','projects','photo'].includes(p.category))by.append(el('span','essay-rule'),el('span','',p.labels[lang]));
    if(p.date){
      const date=el('time','essay-date',p.date.replace(/-/g,'.'));
      date.dateTime=p.date;by.append(date);
    }
    head.append(back(),title,by);page.append(head);

    const text=el('div','essay-text'),sectionsList=[];
    function inline(node,line){
      let offset=0;
      for(const m of line.matchAll(/\[([^\]\n]+)\]\(([^\s()]+)\)|(?<!\*)\*\*([^*\n]+)\*\*(?!\*)/g)){
        node.append(line.slice(offset,m.index));offset=m.index+m[0].length;
        if(m[3]){node.append(el('strong','',m[3]));continue}
        const label=m[1],raw=m[2],to=raw.replace(/^#/,'');
        let target;
        if(to==='studio')target=profile.github+'/'+profile.aboutRepo;
        else if(/^(?:projects|gallery|about|home|writing|contact)$|^(?:writing|gallery|photo)\/[^#?]+$/.test(to))target='#'+to;
        else if(/^https?:\/\//i.test(raw))target=raw;
        if(!target){node.append(label);continue}
        let callback;
        if(to==='writing')callback=onIndex;
        if(to.startsWith('writing/')&&onOpen){
          let key=to.slice(8);
          try{key=decodeURIComponent(key)}catch{}
          callback=()=>onOpen(key);
        }
        const link=makeLink(label,target,'essay-mention',callback);
        if(!target.startsWith('#')){link.target='_blank';link.rel='noopener noreferrer'}
        node.append(link);
      }
      node.append(line.slice(offset));
    }
    function line(textValue){
      const value=textValue.trim();
      if(!value)return;
      const heading=/^(#{1,3})\s+(.+)$/.exec(value);
      let node;
      if(/^\*[^*]+\*$/.test(value)){
        node=el('p','essay-note');node.append(el('em','',value.slice(1,-1)));
      }else if(heading){
        node=el(heading[1].length===3?'h4':'h3','essay-section',plain(heading[2]));
        node.tabIndex=-1;
        if(heading[1].length<3)sectionsList.push(node);
      }else if(/^[-*]\s+/.test(value)){
        let list=text.lastElementChild;
        if(list?.tagName!=='UL'){list=el('ul','essay-list');text.append(list)}
        node=el('li');inline(node,value.slice(2));list.append(node);return;
      }else if(/^>\s?/.test(value)){
        node=el('blockquote');inline(node,value.replace(/^>\s?/,''));
      }else{
        node=el('p');inline(node,value);
      }
      text.append(node);
    }
    for(const paragraph of p.parts[lang])for(const value of paragraph.split('\n'))line(value);

    if(a.author && text.lastElementChild?.textContent===p.author[lang])
      text.lastElementChild.classList.add('essay-signature');
    const end=el('div','essay-end');
    if(original){
      const gallery=makeLink(t('翻看八张照片','See all eight photographs'),'#gallery','text-link');
      gallery.append(icon('arrow','outbound'));end.append(gallery);
    }
    end.append(back());
    const next=posts.length>1&&posts[(index+1)%posts.length];
    if(next&&!original){
      const another=makeLink('',path(next.slug),'text-link essay-next',onOpen?()=>onOpen(next.slug):null);
      another.append(el('span','',next.title[lang]),icon('back','journal-go'));
      end.append(another);
    }
    text.append(end);

    if(picture){
      const plate=el('figure','essay-plate'),crop=el(original?'button':'a','essay-frame');
      const image=el('img');image.src=picture.src;image.width=picture.width;image.height=picture.height;
      image.alt=lang?picture.enAlt:picture.alt;image.draggable=false;
      crop.append(image);
      const fig=el('figcaption','essay-caption');
      const href='#photo/'+imageIndex;
      const caption=local(a.caption||a.print,lang)||t(picture.zh,picture.title);
      const link=makeLink(caption,href,'essay-ref');link.append(icon('arrow','outbound'));fig.append(link);
      if(original){
        const fld=el('div','essay-options');
        fld.setAttribute('role','group');fld.setAttribute('aria-label',t('切换构图','Choose a crop'));
        const portrait=el('button','format-tall',t('竖幅','Portrait'));
        const wide=el('button','format-wide',t('横幅','Landscape'));
        function frame(useTall){
          tall=useTall;plate.classList.toggle('upright',tall);
          portrait.setAttribute('aria-pressed',String(tall));wide.setAttribute('aria-pressed',String(!tall));
          crop.setAttribute('aria-label',tall?t('切换到横幅','Show landscape'):t('切换到竖幅','Show portrait'));
        }
        portrait.onclick=()=>frame(true);wide.onclick=()=>frame(false);crop.onclick=()=>frame(!tall);
        fld.append(wide,portrait);fig.append(fld);
        frame(state?.tall??false);
      }else{
        plate.classList.add('essay-print');
        crop.href=href;
        crop.style.setProperty('--photo-ratio',picture.width+'/'+picture.height);
      }
      plate.append(crop,fig);page.append(plate);
    }else{
      page.classList.add('essay-type');
      if(sectionsList.length>=2){
        const contents=el('nav','essay-contents');
        contents.setAttribute('aria-label',t('本篇目录','In this article'));
        const label=el('span','essay-contents-label',t('本篇目录','Contents'));
        const toggle=el('button','essay-contents-toggle',t('本篇目录','Contents'));
        const compact=matchMedia('(max-width:810px),(max-aspect-ratio:4/5)');
        const short=matchMedia('(max-height:650px)');
        const sync=()=>{
          const expanded=contentsOpen??(sectionsList.length<=4&&!short.matches);
          toggle.setAttribute('aria-expanded',String(expanded));
          contents.classList.toggle('is-collapsed',compact.matches&&!expanded);
        };
        toggle.onclick=()=>{contentsOpen=toggle.getAttribute('aria-expanded')!=='true';sync()};
        compact.addEventListener('change',sync);short.addEventListener('change',sync);
        sync();
        contents.append(label,toggle);
        const links=[];
        sectionsList.forEach((target,i)=>{
          const item=el('button','essay-jump');
          item.append(el('span','essay-jump-num',pad(i+1)),el('span','',target.textContent));
          item.onclick=()=>{
            target.focus({preventScroll:true});
            const y=target.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop;
            root.scrollTo({top:y-42,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
          };
          links.push(item);contents.append(item);
        });
        page.append(contents);page.classList.add('with-contents');
        let current=-1;
        const update=()=>{
          const limit=root.getBoundingClientRect().top+Math.min(root.clientHeight*.28,128);
          let now=0;
          for(let i=1;i<sectionsList.length;i++)if(sectionsList[i].getBoundingClientRect().top<limit)now=i;
          if(root.scrollHeight>root.clientHeight&&root.scrollTop+root.clientHeight>=root.scrollHeight-2)now=links.length-1;
          if(now!==current){
            links[current]?.removeAttribute('aria-current');links[now].setAttribute('aria-current','location');current=now;
          }
        };
        root.addEventListener('scroll',update,{passive:true});
        refreshContents=update;
        cleanup=()=>{
          root.removeEventListener('scroll',update);
          compact.removeEventListener('change',sync);short.removeEventListener('change',sync);
        };
      }
    }
    page.append(text);root.append(page);
    refreshContents?.();
    document.title=p.title[lang]+' — '+p.author[lang];
    return {getState:()=>({slug,tall,contentsOpen}),destroy(){cleanup?.()}};
  }

  window.mountWriting = function(root,options){
    const posts=getPosts();
    return options.slug?mountPost(root,options,posts):mountIndex(root,options,posts);
  };
})();
