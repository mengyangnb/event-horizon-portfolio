// Optional, user-supplied soundtrack. Keep one player across route changes.
window.makeSiteSound=()=>{
  const source=JSON.parse(document.getElementById('score-data').textContent).theme;
  const button=document.getElementById('score');
  button.hidden=!source;
  const player=new Audio();
  if(source){
    player.src=source;
    player.loop=true;
    const sync=()=>{
      button.textContent=player.paused?'♫':'Ⅱ';
      button.setAttribute('aria-pressed',String(!player.paused));
      button.title=button.ariaLabel=document.documentElement.lang==='en'?'Music':'音乐';
    };
    player.onplay=player.onpause=sync;
    button.onclick=()=>player.paused?player.play().catch(sync):player.pause();
    sync();
  }
  return {isAvailable:()=>!!source,toggle:()=>button.click(),route(){},select(){},restart(){}};
};
