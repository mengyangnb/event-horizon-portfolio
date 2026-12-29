window.portfolioPhotos = ['Dawn','Amber','Noon','Azure','Dusk','Flame','Indigo','Night'].map((title,i)=>{
  const hue=[17,34,175,203,263,355,230,210][i];
  const shapes=Array.from({length:8},(_,k)=>{
    const points=Array.from({length:61},(_,j)=>{
      const y=495+k*81+105*Math.sin(j*.09+i+k*.66)+27*Math.sin(j*.25+i-k)+9*Math.sin(j+3*k);
      return (j*15)+','+Math.round(y);
    });
    return '<polygon points="0,1200 '+points.join(' ')+' 900,1200" fill="hsl('+((hue+360-k*4)%360)+',36%,'+(53-k*6)+'%)"/>';
  });
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200">
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="hsl(${hue},50%,32%)"/><stop offset=".6" stop-color="#ffdfbc"/></linearGradient>
    <rect width="900" height="1200" fill="url(#sky)"/><circle cx="450" cy="${280+i*26}" r="105" fill="#fff1d6"/>${shapes.join('')}</svg>`;
  return {title,zh:['拂晓','琥珀','正午','天青','暮色','流火','靛蓝','入夜'][i],
    src:'data:image/svg+xml,'+encodeURIComponent(svg),width:900,height:1200};
});
