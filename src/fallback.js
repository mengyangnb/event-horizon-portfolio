/* CPU accretion disk. A directional transfer table is recomputed for the
 * current inclination. The sensor samples a moving source
 * and its compressed secondary image, then passes a screened tone curve. */
(function () {
  'use strict';
  const TAU = 2 * Math.PI;
  const SIDE = 8192, HALF = SIDE / 2, N = SIDE + 1;
  const RINGS = 896, PHASE = 256, SHADES = 512, HUES = 32;
  const clamp = x => x < 0 ? 0 : x > 1 ? 1 : x;
  function smooth(a,b,x) {
    const u = clamp((x-a)/(b-a));
    return u*u*(3-2*u);
  }
  function bell(x,w) {
    const v = x/w;
    return Math.exp(-.69314718*v*v);
  }
  function randEngine() {
    let seed = 0x5846190b;
    return () => {
      seed ^= seed<<13; seed ^= seed>>>17; seed ^= seed<<5;
      return (seed>>>0) / 4294967296;
    };
  }

  // Cylindrical gas field. The radial coordinate is concentrated near the
  // inner lip. Keplerian scaling modulates shear across the flow.
  function buildGas(random) {
    const field = new Float32Array(RINGS*PHASE);
    const speed = new Float32Array(RINGS);
    const lattice = new Float32Array(65536);
    for(let i=0;i<lattice.length;i++) lattice[i]=random()-.5;
    function noise(r,a,n) {
      let row=Math.floor(r), col=Math.floor(a);
      const f = a-col, w = r-row;
      const u = (row&255)<<8, v = ((row+1)&255)<<8;
      const x = col & (n-1), y=(col+1)&(n-1);
      return ((1-f)*lattice[u+x]+f*lattice[u+y])*(1-w)
           + ((1-f)*lattice[v+x]+f*lattice[v+y])*w;
    }
    // Separate emissive cores from scattered light. A perturbed spiral
    // samples the radial profile so that neighboring lanes fork and merge.
    const hot=new Float32Array(4096), ash=new Float32Array(4096);
    for(let i=0;i<4096;i++) {
      const s=i/1024-.25;
      const mass=.62*bell(s-.034,.04)+.86*bell(s-.092,.052)
                +.8*bell(s-.271,.059)+.68*bell(s-.61,.093)
                +.26*bell(s-1.21,.119);
      const veins=.18*bell(s+.028,.007)+.72*bell(s-.053,.011)
                 +.61*bell(s-.289,.009)+.35*bell(s-.392,.014)
                 +.52*bell(s-.594,.016)+.16*bell(s-.709,.031)+.28*bell(s-.93,.025);
      const thread=noise(s*41,13,256)+.56*noise(s*125,28,256)+.37*noise(s*357,69,256);
      hot[i]=(veins+mass)*Math.pow(2,1.61*thread);
      ash[i]=.24*smooth(-.064,.1,s)*Math.exp(-.874*Math.max(0,s))+
        .034*bell(s-.04,.142)+.019*bell(s-.26,.39);
    }
    for(let r=0;r<RINGS;r++) {
      const x=819.2/(1024-r)-1;
      speed[r]=1/Math.pow(Math.max(.76,1+x),1.5);
      if(x>3.65) continue;
      const u=smooth(-.06,.78,x);
      const fade=smooth(-.19,-.079,x)*Math.pow(Math.max(1,1+x),-2.12)*(1-smooth(1.35,3.54,x));
      const lip=bell(x+.073,.0027), pool=bell(x+.039,.0048);
      const trail=smooth(-.06,.031,x);
      for(let a=0;a<PHASE;a++) {
        const front=noise(x*3.6+136,a/16,16);
        const side=noise(x*4.7+133,a/16+5,16);
        const arm=Math.sin(a*TAU*2/PHASE+5.13*x+.91*front);
        const bend=x+(.012+.081*u)*arm+(.021+.052*u)*side;
        const cloud=noise(bend*12.7,a/16+.3*front,16);
        const stream=noise(bend*13.1+18,a/16+2,16);
        const warp=bend+(.024+.042*u)*cloud;
        const vapor=noise(warp*47,a/8+.43*side,32);
        const eddy=noise(warp*187,a/2+vapor,128);
        const grain=random()-.5;
        const s=warp+(.010+.018*u)*vapor+.003*eddy;
        const index=(s+.25)*1024;
        const j=Math.max(0,Math.min(4094,index|0));
        const peak=hot[j]+(hot[j+1]-hot[j])*(index-j);
        const tide=Math.pow(2,1.34*front+1.18*stream+.67*vapor+.57*eddy+.28*grain+.28*arm);
        const spark=smooth(.53,.86,.74*eddy+.74*grain+.37*vapor+.193*arm);
        const ember=smooth(.57,.88,grain+.66*noise(x*288,a,256)+.36*side);
        const streak=(.035+.06*stream+1.51*smooth(.24,.55,grain+.44*front))*lip;
        const energy=ash[j]*Math.sqrt(tide)+peak*tide*(1+3.59*spark)
                    +trail*ember*(.22+.93*peak)+streak+.19*pool;
        field[(r<<8)+a]=Math.max(0,fade*energy);
      }
    }
    // The compressed image under the disk has its own angular motion.
    // Map the atmosphere onto the same closed cylinder as the caustic.
    const halo=new Float32Array(256*512);
    const plume=new Float32Array(256*512);
    for(let r=0;r<256;r++) {
      const u=(r*3-256)/2048;
      for(let a=0;a<512;a++) {
        const storm=noise(u*19+163,a/32,16);
        const cloud=noise((u+.012*storm)*89+79,a/8,64);
        const grain=noise((u+.005*cloud)*283+52,a/2,256);
        const altitude=u-.066-.026*storm-.013*cloud;
        const depth=1.52*storm+1.21*cloud+.68*grain;
        const profile=.35*bell(altitude,.033)+.146*bell(altitude-.073,.047)
                     +.119*bell(altitude-.044,.014);
        halo[(r<<9)|a]=profile*Math.pow(2,depth)*(1-smooth(.18,.25,u));
        plume[(r<<9)|a]=1+.39*depth;
      }
    }
    return {field,speed,halo,plume};
  }

  // Palette and ordered halftone are separated from radiometry. Changes
  // to magnification or camera orientation only require direction tables.
  function buildTone() {
    const ink = new Uint16Array(SHADES*64);
    const color = new Uint32Array(SHADES*(1+HUES));
    const bayer = new Uint16Array(64);
    const levels = new Uint16Array(SHADES*64);
    const powers = new Float32Array(SHADES);
    const haze = new Float32Array(SHADES);
    for(let i=0;i<64;i++) {
      let x=i&7,y=i>>3,k=0;
      for(let j=0;j<3;j++) {
        k=4*k+2*((x^y)&1)+(x&1);x>>=1;y>>=1;
      }
      bayer[i] = k<<9;
    }
    for(let n=0;n<SHADES;n++) {
      const src=.79*n/(512-n);
      const value=Math.min(src,1.42)+Math.log2(1+.86*Math.max(0,src-1.42));
      const curve=1-Math.exp(-.9*Math.pow(value,.81));
      for(let rank=0;rank<64;rank++) {
        const band = Math.floor(curve*4+.5+((rank+.5)/64-.5)*.964)*.25;
        const q = Math.pow(-Math.log(Math.max(.005,1-band))/.9,1/.81);
        levels[(rank<<9)|n] = Math.min(511,(q*512/(q+.79))*smooth(.005,.042,value));
      }
      powers[n]=Math.log(value);
      haze[n]=smooth(.0001,.019,value)*Math.exp(-value*3);
    }
    let oldHeat=-1, oldLift=-1,oldBlue=-1;
    function set(heat,blue,dots) {
      const lift=.87*dots*(1-.53*heat);
      if(lift!==oldLift) {
        for(let j=0;j<ink.length;j++) {
          const n=j&511;
          ink[j]=n+(levels[j]-n)*lift+.5;
        }
        oldLift=lift;
      }
      if(heat===oldHeat && blue===oldBlue) return;
      const limit = blue ? HUES : 0;
      for(let hue=0;hue<=limit;hue++) {
        const cool=hue/HUES;
        const a=(1-cool)*(1-heat), b=(1-cool)*heat;
        const tr=1.96*a+1.97*b+.38*cool, pr=.929*a+.79*b+.92*cool;
        const tg=.681*a+1.25*b+.92*cool, pg=.942*a+.82*b+.89*cool;
        const tb=.187*a+.823*b+2.35*cool, pb=1.36*a+.91*b+.78*cool;
        for(let n=0;n<SHADES;n++) {
          const L=powers[n],fog=haze[n]*b;
          const r=7+248*(1-Math.exp(-tr*Math.exp(pr*L))+.008*fog);
          const g=7+242*(1-Math.exp(-tg*Math.exp(pg*L))+.058*fog);
          const v=7+223*(1-Math.exp(-tb*Math.exp(pb*L))+.091*fog);
          color[(hue<<9)|n]=0xff000000|(v<<16)|(g<<8)|r;
        }
      }
      oldBlue=blue;oldHeat=heat;
    }
    return {ink,color,bayer,set};
  }

  function createPrint(canvas) {
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    if(!ctx) throw new Error('Canvas 2D is unavailable');
    const random=randEngine();
    const {field,speed,halo,plume}=buildGas(random);
    const tone=buildTone();
    const {ink,color,bayer}=tone;
    const norm = new Float32Array(N);
    const slope = new Float32Array(N);
    const bias = new Float32Array(N);
    const bend = new Float32Array(N);
    const beam = new Float32Array(N*2);
    const arc = new Float32Array(N*2);
    const facing = new Float32Array(N*2);
    const blueShift = new Float32Array(N*2);
    const azimuth = new Int32Array(N*2);
    const blend = new Float32Array(N*2);
    const beamFlicker = new Float32Array(N*2);
    const cover = new Float32Array(RINGS);
    const flowMap = new Float32Array(RINGS*512);
    const fluctuations = new Float32Array(65536);
    for(let i=0;i<65536;i++) fluctuations[i]=random()-.5;
    const ring = new Float32Array(1024);
    const imagePhase = new Uint16Array(N*2);
    const imageBlend = new Float32Array(N*2);
    const rim = new Float32Array(3072);
    const shoulder = new Float32Array(3072);
    const glow = new Float32Array(3072);
    const fog = new Float32Array(3072);
    const sparks = Array.from({length:125},()=>({
      b:1.09+random()*3.31,theta:random()*TAU,s:random(),power:random()
    }));
    const particles=Array.from({length:3650},()=>{
      const distance=.028+1.55*random()**1.46;
      return {distance,angle:TAU*random(),speed:.086+.36/(1+distance)**1.42,
              size:random(),power:random(),phase:random()*TAU};
    });
    for(let i=0;i<N;i++) {
      const q=i/HALF-1,x=1-Math.abs(q);
      norm[i]=Math.sqrt(q*q+x*x);
    }
    for(let r=0;r<RINGS;r++) {
      const d=819.2/(1024-r)-1;
      cover[r]=1-.56*smooth(-.15,.04,d)*(1-smooth(.37,2.3,d));
    }
    for(let i=0;i<1024;i++) {
      const u=i/2048-.25;
      ring[i]=.78*bell(u,.011)+.24*bell(u-.018,.008)+.079*bell(u+.008,.044)
             +.11*bell(u-.109,.011)+1.14*bell(u+.01,.0033);
    }
    function angular(p,offset) {
      const i=Math.floor(p);
      return fluctuations[offset+(i&255)]*(1-(p-i))+fluctuations[offset+((i+1)&255)]*(p-i);
    }
    function direction(tilt,heat,t,yaw) {
      const el=Math.max(.012,Math.abs(Math.sin(tilt))),head=Math.cos(tilt);
      const observer=1-.145*el*el;
      for(let i=0;i<N;i++) {
        const q=i/HALF-1, x=1-Math.abs(q), xd=x*el;
        const inv=1/Math.sqrt(xd*xd+q*q);
        const c=-q*inv*head, b=norm[i];
        const d=1/Math.sqrt(Math.max(.00001,1-c*c+.067*Math.min(0,c)**2));
        slope[i]=b*d/observer;
        bias[i]=-.977*Math.sqrt(Math.max(0,(1-c)*(.83+.33*c)))*d;
        bend[i]=Math.pow(2,-.91*c)-1;
        const angle=(Math.atan2(q,xd)-.54*x/b*smooth(.25,.94,-c))/TAU;
        const velocity=xd*inv*head;
        const intensity=Math.pow(2,velocity*(1.40-.48*heat));
        const reflection=Math.pow(2,x/b*head*1.02);
        const transmit=smooth(-.11,.21,-q/b)*(1-.51*el);
        const weight=(1+.19*c)*(1-.10*smooth(.25,.77,-c));
        const light=Math.pow(2,x/b*(.82-.72*heat));
        const cool=(.135+.99*clamp(1-Math.abs(q/b)*1.25))*1.22;
        const a=i+N;
        beam[i]=weight/intensity; beam[a]=weight*intensity;
        const phi=Math.atan2(tilt<0?-q:q,x);
        const turn=yaw-.149*t;
        const right=(phi+turn)/TAU, left=(Math.PI-phi+turn)/TAU;
        const wave=angular(right*256,0)+.63*angular(right*1024,256)+.51*Math.cos(right*TAU*7);
        const other=angular(left*256,0)+.63*angular(left*1024,256)+.51*Math.cos(left*TAU*7);
        arc[i]=transmit/reflection*(1+.19*wave);
        arc[a]=transmit*reflection*(1+.19*other);
        const east=right*512,west=left*512;
        imagePhase[i]=Math.floor(east)&511; imagePhase[a]=Math.floor(west)&511;
        imageBlend[i]=east-Math.floor(east); imageBlend[a]=west-Math.floor(west);
        beamFlicker[i]=1+.14*wave; beamFlicker[a]=1+.14*other;
        facing[i]=1/light; facing[a]=light;
        const phase=angle*512;
        const base=Math.floor(phase);
        azimuth[i]=base&511; azimuth[a]=(255-base)&511;
        blend[i]=phase-base; blend[a]=1-blend[i];
        blueShift[i]=cool*smooth(-.26,.76,-x/b);
        blueShift[a]=cool*smooth(-.26,.76,x/b);
      }
    }
    function flow(t,yaw) {
      // Advect the annuli by a fractional phase to avoid stepping between
      // frames. Bound the shear so the filaments survive a long session.
      for(let i=0;i<RINGS;i++) {
        const turn=.031*t+.077*Math.sin(.21*t+.31*speed[i])*(speed[i]-.39);
        const pos=(yaw/TAU-turn)*256;
        const step=Math.floor(pos), part=pos-step;
        const src=i<<8, dst=i<<9;
        let a=field[src|(step&255)];
        let first=0,prev=0;
        for(let j=0;j<256;j++) {
          let b=field[src|((j+step+1)&255)];
          const next=a+part*(b-a);
          const u=dst+(j<<1);
          flowMap[u]=next;
          if(j===0) first=next;
          else flowMap[u-1]=(prev+next)*.5;
          prev=next;a=b;
        }
        flowMap[dst+511]=(prev+first)*.5;
      }
    }
    function horizon(heat,px,t) {
      for(let i=0;i<3072;i++) {
        let d=i/2048-.85;
        const u=d*3.15;
        const band=(.92*bell(u-.032,.047)+.57*bell(u+.006,.019)+.75*bell(u-.094,.055)
             +.66*bell(u-.29,.057)+.54*bell(u-.57,.083))*Math.pow(Math.max(1,1+u),-2.15);
        rim[i]=(.62+.63*heat)*band+(.052+.43*heat)*bell(d,.129)
              +.17*heat*bell(d,.205)+.027*heat*bell(d,.408);
        shoulder[i]=.32*bell(d+.052,.194);
        const waves=.95+.051*Math.sin(47*d-.81*t)+.032*Math.sin(118*d-1.17*t)+.028*Math.sin(346*d+1.5*t);
        rim[i]*=smooth(-.85,-.56,d)*(1-smooth(.46,.64,d))*waves;
        d=i/1536;
        glow[i]=heat*bell(d,.093);
        const vapor=.075*Math.sin(37*d-.63*t)+.056*Math.sin(94*d+.33*t)+.042*Math.sin(215*d-1.1*t);
        fog[i]=(1.27*bell(d,.0029+px+.0007*heat)+.33*bell(d,.011)+.039*bell(d,.043)
             +.06*Math.exp(-18*d)+heat*(.064*Math.exp(-6*d)+.043*Math.exp(-2.7*d)))*(1+vapor);
      }
    }
    // Project moving sparks through the inverse of the disk transfer,
    // including the same perspective as the gas on the front side. The
    // local tangent sets each spark's direction and its exposure length.
    function embers(s,radius,el,side,project,pivot,cs,sn,level) {
      if(level>=1) return;
      const head=Math.cos(s.tilt),observer=1-.145*el*el;
      const centerX=s.cx*width,centerY=s.cy*height;
      const scaleX=s.r*width*s.h/s.w;
      let px,py;
      function projectPoint(angle,r) {
        let x=Math.cos(angle), y=Math.sin(angle);
        const c=-y*head;
        const inner=.977*Math.sqrt((1-c)*(.83+.33*c));
        const slope=Math.sqrt(Math.max(.00001,1-c*c+.067*Math.min(c,0)**2));
        const bend=Math.pow(2,-.91*c)-1;
        let d=r/(1+bend*smooth(-1,2.08,r));
        d=r/(1+bend*smooth(-1,2.08,d));
        const b=observer*(inner+slope*d);
        y*=el;
        const len=b/Math.sqrt(x*x+y*y);
        x*=len; y*=len;
        if(project>0) {
          const a=1+2*project*y;
          if(a<.03) return false;
          const u=project*(-y+Math.sqrt(y*y+a*.0007))/a;
          x+=(x+pivot)*u; y*=1+u;
        }
        y*=side;
        px=centerX+scaleX*(cs*x-sn*y);
        py=centerY-radius*(sn*x+cs*y);
        return true;
      }
      const energy=clamp(s.exposure)*(1-level);
      const magnification=smooth(.35,1.52,s.r);
      const blue=s.blue,heat=s.heat;
      ctx.strokeStyle='rgb('+Math.round(255-12*blue)+','+Math.round(182+66*blue+12*heat)+','+Math.round(96+153*blue+28*heat)+')';
      for(let i=0;i<particles.length;i++) {
        const spark=particles[i], a=spark.angle+s.t*spark.speed-s.yaw;
        const amount=(i<545?1:magnification)*energy;
        if(amount<.005||!projectPoint(a,spark.distance)) continue;
        const x=px,y=py;
        if(x< -12||x>width+12||y< -12||y>height+12) continue;
        if(!projectPoint(a+.0025,spark.distance)) continue;
        const dx=px-x,dy=py-y,len=Math.sqrt(dx*dx+dy*dy)+1e-5;
        const size=spark.size**2;
        const w=Math.min(7.7,.37+len*(.32+.81*size))/len;
        const pulse=.74+.25*Math.cos(s.t*2.1+spark.phase);
        ctx.globalAlpha=amount*(.17+.83*Math.sqrt(spark.power))*pulse;
        ctx.lineWidth=.57+1.01*size;
        ctx.beginPath();
        ctx.moveTo(x-dx*w,y-dy*w);ctx.lineTo(x+dx*w,y+dy*w);ctx.stroke();
      }
    }
    let image=null,rgba=null,screen=null,width=0,height=0;
    function prepare(w,h,s) {
      width=w;height=h;
      image=ctx.createImageData(w,h);
      rgba=new Uint32Array(image.data.buffer);
      screen=new Uint16Array(w*h);
      const grain=randEngine();
      const pitch=Math.max(1,Math.floor(Math.min(1.48,Math.max(1.01,s.w/700))*h/s.h+.71));
      for(let i=0,y=0;y<h;y++) {
        const row=((y/pitch|0)&7)<<3;
        for(let x=0;x<w;x++) {
          screen[i++]=bayer[row|((x/pitch|0)&7)]|(grain()*512);
        }
      }
    }
    // The camera starts alongside a tangent. The far-side image and the
    // foreshortened sheet meet at a smooth fold, then open out into a fan.
    const crest=new Float32Array(2048), band=new Float32Array(2048);
    const fringe=new Float32Array(2048),fan=new Float32Array(2048);
    const pinpricks=Array.from({length:1440},()=>({
      x:3.5*(random()-.5),y:1.55*(random()-.5),strength:random()**3
    }));
    function fly(s,weight) {
      const w=canvas.width,h=canvas.height;
      const t=s.passage*5.65, r=s.r;
      const rise=smooth(.36,1.48,t),spread=smooth(.72,1.55,t);
      const swing=smooth(1.03,2.86,t),open=smooth(.68,1.16,t);
      const seal=smooth(1.38,2.29,t),gap=smooth(.69,1.26,t)*(1-smooth(1.92,2.6,t));
      const curve=1.94*(1-smooth(.01,.49,t));
      const skew=(.181-.104*rise)*(1-smooth(1.83,3.5,t));
      const offset=.019+.029*gap, slant=.008-.15*smooth(.57,1.46,t);
      const width=.014+.023*smooth(.47,1.73,t);
      const drive=-6.4+6.09*smooth(.55,1.36,t)+.86*seal;
      const q=.71+.144*swing;
      const mobile=1+.24*(1-smooth(.75,1.26,s.w/s.h));
      const cs=Math.cos(s.roll),sn=Math.sin(s.roll);
      const rate=w*h>740000?2:1;
      const du=cs*rate*s.w/s.h/w,dv=-sn*rate*s.w/s.h/w;
      for(let j=0;j<2048;j++) {
        const x=(j-1024)/6144,z=(j-1280)/384;
        crest[j]=1.81*bell(x,(.0065+.0068*rise)*q)+.43*bell(x,.016*q)
               +.23*bell(x-.008*q,.003*q)+.04*bell(x,.042*q);
        band[j]=.71*bell(x,(.0035+.004*swing)*q)+.21*bell(x-.009,.0031*q)
               +.44*bell(x-.032-.023*rise,.005*q)+.181*bell(x-.058-.042*rise,.005*q);
        fringe[j]=2.08*bell(x,.0052*q)+.69*bell(x-.006,.0048*q)+.072*bell(x,.016*q)
                 +(1-gap)*(1-.68*swing)*(1.38*bell(x-.018*q,.008*q)+.32*bell(x-.035*q,.005*q));
        fan[j]=(.73*bell(z,.49-.21*seal)+.64*bell(z-.42,.215)+.89*bell(z-.63,.081)
              +.57*bell(z+.196,.111)+.37*bell(z-.218,.047)+.14*bell(z-.75,.18)
              +.97*bell(z+.62,.088)+.83*bell(z+.787,.054)+.65*bell(z+1.12,.097)
              +.44*bell(z+1.43,.068)+.42*bell(z+1.77,.07)+.34*bell(z+2.53,.09))
              *smooth(-3.28,-1.91,z)*(1-smooth(1.08,1.39,z));
      }
      const opacity=Math.round(256*weight),inv=256-opacity;
      const baseX=(rate*.5/w-s.cx)*s.w/s.h;
      for(let row=0;row<h;row++) {
        const localY=s.cy-(row+.5)/h;
        let u=cs*baseX+sn*localY+r,v=-sn*baseX+cs*localY;
        for(let col=0,k=row*w;col<w;col+=rate,k+=rate,u+=du,v+=dv) {
          const x=(u-skew*v+curve*v*v)*mobile;
          const edge=Math.sqrt((x-r)*(x-r)+v*v)-r;
          const y=v+slant*x, d=edge-offset-y;
          const z=.5*(edge-offset+y-Math.sqrt(d*d+4*width*width));
          const j=(z*6144+1024)|0,l=((z-.021)*6144+1024)|0,m=(edge*6144+1024)|0;
          const rimLight=m>=0&&m<2048?fringe[m]*(1-.92*rise*(1-gap)*smooth(-.056,.021,v)):0;
          let light=(j>=0&&j<2048?crest[j]:0)+(l>=0&&l<2048?band[l]:0);
          light*=.71+.34*rise+.25*gap;
          let forward=0,amber=0;
          if(open>0&&y<.054) {
            const depth=.5*(.021-y+Math.sqrt((.021-y)*(.021-y)+.00091));
            const slope=(x+.073-.096*seal-drive*depth)/(.043+depth*(.33+spread));
            const index=(slope*384+1280)|0;
            if(index>=0&&index<2048) forward=fan[index]*open*smooth(-.054,.029,-y)*(2.29-1.55*swing);
            const bridge=1+y*y*145;
            forward+=.36*open*smooth(-.054,.019,-y)*smooth(-.011,.039,-x)/(bridge*(1+edge*edge*4.6));
            amber=smooth(.51,1.15,slope+.38*depth)*smooth(.016,.16,forward)*smooth(.03,.18,depth);
          }
          const film=screen[k], dust=(film&511)/512;
          light=(light+forward+rimLight*(1-.81*clamp(forward)))*s.exposure*(.95+.104*dust);
          const n=Math.min(511,light*512/(light+.79));
          const blue=s.blue*(1-.99*amber)*(1-.91*smooth(.069,.148,edge)*smooth(-.1,.17,v));
          const tint=((blue*HUES+dust)|0)<<9;
          for(let f=0;f<rate&&col+f<w;f++) {
            const index=k+f, cell=screen[index];
            const a=color[tint+ink[(cell&0xfe00)|((n+(cell&511)/512)|0)]];
            if(opacity===256) rgba[index]=a;
            else {
              const b=rgba[index];
              const rb=(((a&0xff00ff)*opacity+(b&0xff00ff)*inv)>>>8)&0xff00ff;
              const g=(((a&0xff00)*opacity+(b&0xff00)*inv)>>>8)&0xff00;
              rgba[index]=0xff000000|rb|g;
            }
          }
        }
      }
      for(const point of pinpricks) {
        const x=(w*.5+h*(point.x+.081*Math.sin(s.yaw)))|0;
        const y=(h*(.5+point.y-.019*t))|0;
        if(x<0||x>=w||y<0||y>=h) continue;
        const edge=Math.hypot((x/w-s.cx)*s.w/s.h,y/h-s.cy)-r;
        const v=(weight*(12+162*point.strength)*smooth(.016,.174,edge))|0;
        const index=y*w+x;
        if(v>10&&(rgba[index]&255)<35)
          rgba[index]=0xff000000|((9+v*.28)<<16)|((9+v*.54)<<8)|(9+v);
      }
    }
    function draw(s) {
      const w=canvas.width,h=canvas.height;
      if(!w||!h) return;
      if(w!==width || h!==height) prepare(w,h,s);
      const heat=s.heat<.0001?0:s.heat,blue=s.blue<.0001?0:s.blue,t=s.t;
      const radius=s.r*h, invR=1/radius;
      const el=Math.abs(Math.sin(s.tilt)), side=s.tilt<0?-1:1;
      const level=1-smooth(.014,.061,el);
      const magnify=smooth(.74,1.72,s.r)*(1-level)*(1-smooth(.14,.48,el));
      const cs=Math.cos(s.roll), sn=Math.sin(s.roll);
      const pivot=.93*Math.min(1,Math.max(-1,
                   ((s.cx-.5)*s.w/s.h*cs+(.5-s.cy)*sn)/s.r*1.34));
      const project=magnify>.0001?magnify*1.97:0;
      const scaleX=s.w/s.h/w/s.r;
      const dx=cs*scaleX, dy=-sn*scaleX*side;
      const ddx=-sn*invR,ddy=-cs*invR*side;
      const left=.5-w*s.cx,top=.5-h*s.cy;
      const originX=dx*left+ddx*top,originY=dy*left+ddy*top;
      const ringScale=2048/(1-.51*el);
      const source=.69+heat*.67;
      const gain=s.exposure*source;
      const shift=.982+.18*heat*Math.sqrt(level);
      const journey=s.passage??1;
      const approach=1-smooth(.317,.477,journey);
      const blueCurve=Math.max(level,1-smooth(.365,.615,journey));
      tone.set(heat,blue>0,s.dots);
      if(approach===1) {
        fly(s,approach);ctx.putImageData(image,0,0);return;
      }
      direction(s.tilt,heat,t,s.yaw);
      if(level<1) flow(t,s.yaw);
      if(level>0) horizon(heat,invR,t);
      const noisePhase=(s.yaw/TAU-.043*t)*1024;
      const drift=Math.floor(noisePhase);
      const backlight=Math.pow(1-.96*magnify,1.62);
      const mix=noisePhase-drift;

      // During heavy passes a two-pixel print cell shares the same ray.
      // Dithering and the particle trajectories stay at full resolution.
      const step=w*h>850000?(approach>0?4:(project>0||level>0||blue>.0001||s.ivory>0?2:1)):1;
      const advanceX=dx*step,advanceY=dy*step;
      const shiftX=originX+.5*dx*(step-1),shiftY=originY+.5*dy*(step-1);
      const blueGain=1.15/source;
      for(let row=0;row<h;row++) {
        let X=shiftX+row*ddx,Y=shiftY+row*ddy;
        for(let col=0,k=row*w;col<w;col+=step,X+=advanceX,Y+=advanceY,k+=step) {
          const u=project>0?(Math.sqrt(Y*Y+.0007)-Y)*project:0;
          const x=X-pivot*u;
          let sum=Math.abs(x)+Math.abs(Y)+1e-8;
          const directionIndex=HALF+HALF*Y/sum;
          const a=(directionIndex+.5)|0;
          if(project>0) sum/=1+u;
          const i=x<0?a+N:a;
          const b=Math.sqrt(X*X+Y*Y);
          let d=sum*slope[a]+bias[a];
          if(project>0&&a>0) d+=(directionIndex-a)*(d-(sum*slope[a-1]+bias[a-1]));
          let light=0,transmit=1;
          if(level<1) {
            if(d>-.19 && d<6.7) {
              const f=Math.min(1,(d+1)*.32467);
              d*=1+bend[a]*(f*f*(3-2*f));
              if(d>-.196&&d<3.61) {
                const radius=1024-819.2/(1+d);
                const r=radius|0, src=(r<<9)|azimuth[i];
                let emission=flowMap[src];
                if(project>0) {
                  // Magnified gas covers many screen pixels per orbit sample.
                  // Interpolate both coordinates for the opening flyby.
                  const next=(r<<9)|((azimuth[i]+1)&511);
                  emission+=(flowMap[src+512]-emission)*(radius-r);
                  const other=flowMap[next]+(flowMap[next+512]-flowMap[next])*(radius-r);
                  emission+=blend[i]*(other-emission);
                }
                light=beam[i]*emission;
                transmit=cover[r];
              }
            }
            const j=((b-1)*ringScale+512)|0;
            if(j>=258&&j<1024) {
              const phase=(j<<10)|((a+drift)&1023);
              const dust=fluctuations[phase&65535]*(1-mix)+fluctuations[(phase+1)&65535]*mix;
              const band=((j-256)/3|0)<<9, sector=imagePhase[i];
              const z=halo[band|sector];
              const caustic=ring[j]+z+(halo[band|((sector+1)&511)]-z)*imageBlend[i];
              light+=caustic*arc[i]*backlight*transmit*(1+.62*dust)/(1+1.21*light);
            }
          }
          if(level>0) {
            const line=Math.abs(Y+.73*el);
            const z=Math.sqrt(Y*Y+.000018+.48*el*el);
            const u=b-.00031/(z+.0001);
            const j=((u-shift+.85)*2048)|0;
            let sparks=(j>=0&&j<3072)?rim[j]:0;
            if(u>.87&&u<1.13) {
              let d=(u-1)/(.0041+invR);
              sparks+=(.81+2.03*(beamFlicker[i]-1))/(1+d*d);
            }
            if(sparks>0) {
              const band=Math.min(255,Math.max(0,(j-716)>>3))<<9,sector=imagePhase[i];
              const z=plume[band|sector];
              const cloud=z+(plume[band|((sector+1)&511)]-z)*imageBlend[i];
              sparks*=facing[i]*(.5+.5*cloud)*(1-heat*Math.min(1,Math.max(0,(.002-Y*side)*38.46)));
            }
            const mist=(line*1536)|0;
            if(mist<3072) {
              const veil=1-.93*heat*Math.min(1,Math.max(0,(-Y*side-.05)*1.51));
              let lightFog=fog[mist]*veil;
              if(mist<614&&heat>0) {
                const drift=angular(X*3.1+.31*t,2048)+.37*angular(X*11-.27*t,2304);
                if(j>0&&j<3072) lightFog+=glow[mist]*shoulder[j];
                lightFog*=1+.58*heat*drift;
              }
              sparks+=lightFog;
            }
            light+=level*(sparks-light);
          }
          const film=screen[k];
          let tint=0;
          if(blue>0) {
            const v=d+(Math.abs(b-1)*2-d)*blueCurve;
            const z=Math.min(1,Math.max(0,(1.53-v)*.926));
            const cold=Math.min(1,blue*blueShift[i]*z*z*(3-2*z));
            tint=((cold*HUES+(film&511)/512)|0)<<9;
            light*=1+blueGain*cold;
          }
          light*=gain;
          const q=Math.min(511,light*512/(light+.79));
          const n=(q+(film&511)/512)|0;
          rgba[k]=color[tint+ink[(film&0xfe00)|n]];
          for(let j=1;j<step&&col+j<w;j++) {
            const next=screen[k+j];
            rgba[k+j]=color[tint+ink[(next&0xfe00)|((q+(next&511)/512)|0)]];
          }
        }
      }
      if(approach>0) fly(s,approach);
      ctx.putImageData(image,0,0);
      if(level*heat>.95 || s.exposure<.02) return;
      ctx.lineCap='round';
      embers(s,radius,Math.max(.012,el),side,project,pivot,cs,sn,level);
      for(const dot of sparks) {
        const a=dot.theta-.042*t/dot.b-s.yaw+s.roll;
        const X=Math.cos(a),Y=Math.sin(a);
        const x=s.cx*w+dot.b*radius*X,y=s.cy*h-dot.b*radius*Y;
        if(x<-30||x>w+30||y<-30||y>h+30) continue;
        const length=(1+dot.s**2*16)/dot.b;
        const alpha=(.13+.75*dot.power**2)*(1-level*heat)*Math.min(1,s.exposure);
        const x1=x-length*Y,y1=y-length*X,x2=x+length*Y,y2=y+length*X;
        const tail=ctx.createLinearGradient(x1,y1,x2,y2);
        tail.addColorStop(0,'rgba(161,59,17,0)');
        tail.addColorStop(.59,blue>.35?'#ccecff':'#f98540');
        tail.addColorStop(1,'rgba(236,96,25,0)');
        ctx.strokeStyle=tail;
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);
        ctx.globalAlpha=.19*alpha;ctx.lineWidth=1.6+2.8*dot.s;ctx.stroke();
        ctx.globalAlpha=alpha;ctx.lineWidth=.69+1.2*dot.s;ctx.stroke();
      }
      ctx.globalAlpha=1;
    }
    function destroy() {
      image=rgba=screen=null; width=height=0;
    }
    return {draw,destroy};
  }
  // White-gold disk. Its two images share a closed, differentially rotating
  // source. The far image bends above the horizon. A compressed image,
  // interrupted by intervening gas, appears under the projected near side.
  function createIvory(canvas) {
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    if(!ctx) throw new Error('Canvas 2D is unavailable');
    const random=randEngine();
    const nr=768, pitch=144, origin=128;
    const source=new Float32Array(nr*256), map=new Float32Array(nr*512);
    const rotation=new Float32Array(nr);
    const field=new Float32Array(65536);
    for(let i=0;i<field.length;i++) field[i]=random()-.5;
    function cloud(x,y,n) {
      const col=Math.floor(x), row=Math.floor(y);
      const ax=x-col, ay=y-row;
      const a=(col&255)<<8, b=((col+1)&255)<<8;
      const l=row&(n-1), r=(row+1)&(n-1);
      return (field[a|l]*(1-ay)+field[a|r]*ay)*(1-ax)
            +(field[b|l]*(1-ay)+field[b|r]*ay)*ax;
    }
    // Correlated fluctuations in a slab of ejecta. The frequencies share
    // a common closed domain so the flow can travel without wrapping seams.
    const smoke=new Float32Array(512*512);
    function vapor(x,y,period) {
      const col=Math.floor(x),row=Math.floor(y);
      const u=x-col,v=y-row,mask=period-1;
      const i=(col&mask)<<8,j=((col+1)&mask)<<8;
      const a=row&mask,b=(row+1)&mask;
      return (field[i|a]*(1-v)+field[i|b]*v)*(1-u)
            +(field[j|a]*(1-v)+field[j|b]*v)*u;
    }
    for(let j=0;j<512;j++) for(let i=0;i<512;i++) {
      const coarse=vapor(i/32,j/32,16);
      const fine=vapor(i/8+2*coarse,j/8+1.7*coarse,64);
      smoke[(j<<9)|i]=.68*coarse+.43*fine+.34*vapor(i/4,j/4+2*fine,128)
                     +.23*vapor(i/2,j/2+fine,256);
    }
    const bands=new Float32Array(4096);
    for(let i=0;i<4096;i++) {
      const x=i/768-.92;
      const pressure=.22*bell(x-.23,.15)+.68*bell(x-.54,.17)
                +1.12*bell(x-1.07,.29)+.55*bell(x-1.56,.105)
                +.231*bell(x-2.31,.195)+.118*bell(x-2.88,.14);
      const trail=.22*smooth(-.11,.38,x)*(1-smooth(1.39,2.84,x))
                +.061*bell(x-.67,1.15)+.32*bell(x-.46,.039)
                +.33*bell(x-.974,.035)+.16*bell(x-1.69,.027)
                +.115*bell(x-2.63,.058);
      const fibers=cloud(x*14,12,256)+.49*cloud(x*47,22,256)+.28*cloud(x*105,53,256);
      const furrow=1-.49*bell(x-1.96,.13)-.14*bell(x-.69,.096);
      bands[i]=(pressure+trail)*Math.pow(2,.79*fibers)*furrow*smooth(-.31,.18,x)*(1-smooth(3.16,3.49,x));
    }
    for(let r=0;r<nr;r++) {
      const x=(r-origin)/pitch;
      const u=smooth(.08,2.83,x);
      rotation[r]=Math.pow(Math.max(.8,1.15+.57*x),-1.5);
      if(x<-.39||x>3.81) continue;
      for(let a=0;a<256;a++) {
        const phase=a*TAU/256;
        const eddy=cloud(x*1.7+5,a/16,16);
        const crest=cloud(x*3.9+21,a/16+eddy,16);
        const drift=Math.sin(phase*3.0+4.2*x+2*eddy);
        const s=x+(.038+.061*u)*drift+(.079+.131*u)*crest;
        const cloudlet=cloud(s*7.1+36,a/8+.5*eddy,32);
        const v=s+(.029+.072*u)*cloudlet;
        const dust=cloud(v*33.8+80,a/2+1.4*crest,128);
        const grain=cloud(v*91+39,a+1.2*cloudlet,256);
        const j=Math.max(0,Math.min(4095,((v+.92+.016*dust)*768)|0));
        const fleck=.65*grain+.51*cloudlet+.53*eddy+.4*dust;
        const body=bands[j]*Math.pow(2,.56*eddy+.46*crest+.76*cloudlet+.41*dust+.33*grain);
        source[(r<<8)|a]=body*(1+1.31*smooth(.34,.86,fleck));
      }
    }
    function advance(t,yaw) {
      for(let r=0;r<nr;r++) {
        const spin=.018*t+.143*Math.sin(.19*t+.42*rotation[r])*(rotation[r]-.41);
        const p=(yaw/TAU-spin)*256;
        const j=Math.floor(p), f=p-j, src=r<<8, dst=r<<9;
        let first=0,last=0,x=source[src|(j&255)];
        for(let i=0;i<256;i++) {
          const next=source[src|((i+j+1)&255)];
          const v=x+f*(next-x);
          const k=dst+(i<<1);
          map[k]=v;
          if(i===0) first=v;
          else map[k-1]=.5*(last+v);
          last=v;x=next;
        }
        map[dst+511]=.5*(first+last);
      }
    }

    const tone=new Uint32Array(64*1024);
    const space=new Float32Array(2048), air=new Float32Array(2048);
    for(let i=0;i<2048;i++) {
      const b=i/320;
      space[i]=1.035-1.02*smooth(1.47,5.97,b);
      air[i]=bell(b-1.84,.94)*smooth(.73,1.09,b);
    }
    let oldBlue=-1, oldHeat=-1;
    function palette(blue,heat) {
      if(blue===oldBlue&&heat===oldHeat) return;
      for(let j=0;j<1024;j++) {
        const p=.83*j/(1024-j);
        const r=Math.exp(-(2.75-1.94*blue)*Math.pow(p,.882));
        const g=Math.exp(-(1.66+.06*blue+.11*heat)*Math.pow(p,1.045));
        const b=Math.exp(-(1.146+1.56*blue+.07*heat)*Math.pow(p,1.16));
        for(let i=0;i<64;i++) {
          const bg=i/42;
          const R=255-(255-21*bg)*r;
          const G=254-(254-46.5*bg)*g;
          const B=247-(247-67*bg)*b;
          tone[(i<<10)|j]=0xff000000|(B<<16)|(G<<8)|R;
        }
      }
      oldHeat=heat;oldBlue=blue;
    }
    // Tabulate propagation by bearing. Use normalized L1 coordinates to
    // locate the ray without evaluating atan2 in the inner pixel loop.
    const arcSlope=new Float32Array(N), arcBias=new Float32Array(N);
    const nearSlope=new Float32Array(N);
    const phase=new Uint16Array(N*2), angle=new Uint16Array(N*2);
    const arcGain=new Float32Array(N*2), frontGain=new Float32Array(N*2);
    const sky=new Float32Array(N*2), haze=new Float32Array(N*2);
    const glint=new Float32Array(N*2), flare=new Float32Array(N);
    const cuts=new Float32Array(2048);
    const plane=new Float32Array(2048);
    const outer=new Float32Array(1536), wing=new Float32Array(1536);
    const vertical=new Float32Array(2048), windowY=new Float32Array(2048);
    for(let i=0;i<2048;i++) {
      const z=i/224-1.32,y=i/1024-1;
      plane[i]=.31*bell(z-2.21,z<2.21?.77:1.89)+.67*bell(z-1.37,.59)+.088*bell(z-4.53,.59);
      vertical[i]=bell(y-.091,.21);
      windowY[i]=1-smooth(.57,.99,Math.abs(y));
    }
    for(let i=0;i<1536;i++) {
      const x=i/256;
      outer[i]=1-smooth(2.33,3.95,x);
      wing[i]=bell(x-1.81,.75)*smooth(.97,1.41,x);
    }
    const ring=new Float32Array(1024), shoulder=new Float32Array(1024);
    function angular(z,mask=4095) {
      const i=Math.floor(z);
      return field[i&mask]*(1-(z-i))+field[(i+1)&mask]*(z-i);
    }
    function optics(s,el,side,flat,px) {
      const head=Math.cos(s.tilt), tail=1-smooth(.19,.89,el);
      const width=Math.sqrt(el*el+.019*.019);
      for(let i=0;i<N;i++) {
        const q=i/HALF-1, x=1-Math.abs(q);
        const norm=Math.sqrt(q*q+x*x);
        const Y=q/norm, X=x/norm, signedY=Y*side;
        const projected=Math.sqrt(X*X+Y*Y/(width*width));
        const far=Math.sqrt((.232*head)**2+1/(projected*projected));
        const under=.152+.008*X;
        const near=signedY<0;
        const spread=near?under+(far-under)*flat:far;
        const shift=near?1-.018*(1-flat):1;
        arcSlope[i]=pitch/spread;
        arcBias[i]=origin-pitch*(.39+shift/spread);
        nearSlope[i]=projected*pitch;
        const phi=Math.atan2(q,x), disk=Math.atan2(q,x*width);
        const upper=near?flat:1;
        const phiFar=phi+(.68*(disk-phi))*upper;
        const h=i+N;
        phase[i]=Math.round(phiFar*512/TAU)&511;
        phase[h]=Math.round((Math.PI-phiFar)*512/TAU)&511;
        angle[i]=Math.round(disk*512/TAU)&511;
        angle[h]=Math.round((Math.PI-disk)*512/TAU)&511;
        const k=(.95+.08*el)*(near?(1.12*tail+(1-1.12*tail)*flat):1);
        const beam=.13*X*head;
        arcGain[i]=k*(1-beam);
        arcGain[h]=k*(1+beam);
        const front=near?1.02*(1-flat):0;
        frontGain[i]=front*(1-beam);
        frontGain[h]=front*(1+beam);
        sky[i]=320*(1+.73*Y-.082*X);
        sky[h]=320*(1+.73*Y+.082*X);
        const sheen=bell(Y+.22,.42);
        haze[i]=(.284-.074*X)*sheen;
        haze[h]=(.284+.074*X)*sheen;
        const w=(s.yaw-.059*s.t)/TAU;
        const right=phi/TAU+w,left=(Math.PI-phi)/TAU+w;
        const lower=smooth(-.35,.15,signedY*(1-flat));
        const threshold=.325-.14*lower;
        glint[i]=(.02+.068*lower)+1.78*smooth(threshold,.53,angular(right*4096)+.44*angular(right*1024,1023));
        glint[h]=(.02+.068*lower)+1.78*smooth(threshold,.53,angular(left*4096)+.44*angular(left*1024,1023));
        flare[i]=bell(Y,.095)*(1+.43*bell(Y,.044))*head*(1-smooth(.114,.43,el))
                *(1-smooth(.014,.083,-signedY*(1-flat)));
      }
      for(let j=0;j<1024;j++) {
        const u=(j-512)/3072;
        ring[j]=bell(u,.00125+.54*px)+.136*bell(u,.0056)+.015*bell(u,.015);
        shoulder[j]=.61*bell(u,.035)+.23*bell(u,.074)+1.4*bell(u,.008);
      }
      for(let j=0;j<1024;j++) {
        const h=j/1024;
        for(let a=0;a<2;a++) {
          const t=s.t*.76+s.yaw*2+a*3.1;
          const ripple=.042*Math.sin(t)+.011*Math.sin(t*2);
          const fold=.864*bell(h-.521+ripple,.029)+.57*bell(h-.639-.027*Math.cos(t),.026)
                    +.35*bell(h-.811-.021*Math.sin(1.5*t),.021);
          const m=smooth(.319,.396,h)*Math.max(.004,1-fold);
          cuts[(a<<10)|j]=m+(1-m)*flat;
        }
      }
    }
    // Faint background stars drift with the observer. They remain behind
    // the far stream, outside the region swept out by the foreground.
    const specks=Array.from({length:1600},()=>({
      radius:2.08+random()*3.54,phase:random()*TAU,
      strength:.012+.38*random()**5,size:.46+.84*random()
    }));
    let image,buffer,grain,w=0,h=0;
    function allocate(width,height) {
      w=width;h=height;
      image=ctx.createImageData(w,h);
      buffer=new Uint32Array(image.data.buffer);
      grain=new Uint16Array(w*h);
      const seed=randEngine();
      for(let i=0;i<grain.length;i++) grain[i]=seed()*65536;
    }
    function draw(s,mix) {
      if(!canvas.width||!canvas.height) return;
      if(w!==canvas.width || h!==canvas.height) allocate(canvas.width,canvas.height);
      const radius=h*s.r,inv=1/radius;
      const el=Math.abs(Math.sin(s.tilt)), side=s.tilt<0?-1:1;
      const flat=1-smooth(.001,.045,el);
      const cs=Math.cos(s.roll),sn=Math.sin(s.roll);
      const step=w*h>700000?2:1;
      const rows=mix<1&&w*h>770000?2:1;
      const advanceX=cs*s.w/s.h/w/s.r*step,advanceY=-sn*s.w/s.h/w/s.r*step;
      const dx=-sn*inv,dy=-cs*inv;
      const originX=(.5-s.cx*w)/step*advanceX+(.5-s.cy*h)*dx;
      const originY=(.5-s.cx*w)/step*advanceY+(.5-s.cy*h)*dy;
      const cutoff=1024/Math.max(.65,1+3.7*(el-.071));
      const energy=s.exposure*(1+.48*s.heat+.21*s.blue);
      const pitchGain=.047+.132*s.dots;
      const nearOffset=origin-1.39*pitch;
      const slab=(1-smooth(.086,.294,el))*(1-flat);
      const thickness=224/Math.sqrt(el*el+.0004);
      const breeze=s.t*22.6+512*s.yaw/TAU;
      advance(s.t,s.yaw);
      palette(s.blue,s.heat);
      optics(s,el,side,flat,inv);
      for(let row=0;row<h;row+=rows) {
        let X=originX+row*dx,Y=originY+row*dy,previous=0;
        for(let col=0,k=row*w;col<w;col+=step,k+=step,X+=advanceX,Y+=advanceY) {
          const b=Math.sqrt(X*X+Y*Y);
          const dust=grain[k], fine=(dust&255)/255-.5;
          const absX=Math.abs(X), absY=Math.abs(Y);
          let jitter=0,gas=0,scatter=0;
          if(slab>0&&absY<1&&absX<4.7) {
            const u=X*132-breeze+9*Y*Y+4608,v=Y*276+1.91*X*X+1024;
            const m=Math.floor(u), n=Math.floor(v);
            const a=(n&511)<<9, b=((n+1)&511)<<9, l=m&511, r=(m+1)&511;
            const v0=smoke[a|l]+(u-m)*(smoke[a|r]-smoke[a|l]);
            const v1=smoke[b|l]+(u-m)*(smoke[b|r]-smoke[b|l]);
            const verticalIndex=(1024+Y*side*1024)|0;
            const volume=slab*windowY[verticalIndex]*Math.min(1,(4.7-absX)*3.3);
            scatter=volume*(v0+(v-n)*(v1-v0));
            const column=(absX*256)|0;
            const weight=Math.min(1,Math.max(0,(absX-.84)*1.37));
            jitter=(.012+.066*weight)*(1-absY)*(scatter+.027*fine*volume);
            const z=(295.68+(.0081*X*X-side*(Y+jitter))*thickness)|0;
            const sheath=wing[column]*vertical[verticalIndex];
            gas=volume*((z>=0&&z<2048?plane[z]*outer[column]:0)+sheath*(X<0?.33:.19));
            gas*=Math.max(.04,1+.93*scatter+fine*.12);
          }
          const y=Y+jitter;
          const signed=y*side;
          const a=(HALF+.5+HALF*y/(absX+Math.abs(y)+1e-9))|0;
          const i=X<0?a+N:a;
          const far=(arcSlope[a]*b+arcBias[a])|0;
          let e=0;
          if(far>=0&&far<nr) {
            e=map[(far<<9)|phase[i]]*arcGain[i];
            if(signed<0&&a!==HALF) {
              const cut=(-signed*cutoff+fine*39+scatter*74)|0;
              if(cut<1024) e*=cuts[(X<0?1024:0)+Math.max(0,cut)];
            }
          }
          if(signed<0&&a!==HALF) {
            const d=(nearSlope[a]*b+nearOffset)|0;
            if(d>=0&&d<nr) e+=map[(d<<9)|angle[i]]*frontGain[i];
          }
          e=e*Math.max(.05,1+scatter*.65)+gas;
          if(b>.8334&&b<1.1666) {
            const j=((b-1)*3072+512)|0;
            e+=glint[i]*ring[j]+flare[a]*shoulder[j];
          }
          if(flat>0) {
            const z=Y+2.26*side*el;
            e+=flat*1.94/(1+z*z*1960)/(1+.014*b*b*b*b);
          }
          const bg=space[Math.min(2047,(b*sky[i])|0)]+haze[i]*air[Math.min(2047,(b*320)|0)];
          const level=Math.min(63,(42*bg+(dust>>8)/256)|0);
          e*=energy*(1+fine*pitchGain);
          const v=(1023*e/(e+.83)+(dust&255)/256)|0;
          const c=tone[(level<<10)|v];
          buffer[k]=c;
          if(step===2) {
            if(col>0) buffer[k-1]=0xff000000|(((previous&0xfefefe)+(c&0xfefefe))>>>1);
            previous=c;
          }
        }
        if(step===2&&!(w&1)) buffer[(row+1)*w-1]=previous;
        if(rows===2&&row>0) {
          for(let k=(row-1)*w,end=k+w;k<end;k++) {
            buffer[k]=0xff000000|(((buffer[k-w]&0xfefefe)+(buffer[k+w]&0xfefefe))>>>1);
          }
        }
      }
      if(rows===2&&!(h&1)) buffer.copyWithin(w*(h-1),w*(h-2),w*(h-1));
      if(mix<1) {
        const old=new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
        const u=Math.round(256*mix),v=256-u;
        for(let i=0;i<buffer.length;i++) {
          const x=buffer[i],y=old[i];
          const rb=(((x&0xff00ff)*u+(y&0xff00ff)*v)>>>8)&0xff00ff;
          const g=(((x&0xff00)*u+(y&0xff00)*v)>>>8)&0xff00;
          buffer[i]=0xff000000|rb|g;
        }
      }
      ctx.putImageData(image,0,0);
      ctx.fillStyle='#c6e4ff';
      for(const star of specks) {
        const a=star.phase+s.yaw+.001*s.t;
        const z=star.radius*Math.sin(a);
        if(Math.abs(z)<.42) continue;
        const x=w*s.cx+radius*star.radius*Math.cos(a+s.roll);
        const y=h*s.cy-radius*star.radius*Math.sin(a+s.roll);
        if(x<0||x>=w||y<0||y>=h) continue;
        ctx.globalAlpha=mix*star.strength*smooth(.42,.98,Math.abs(z))*clamp(s.exposure);
        ctx.fillRect(x,y,star.size,star.size);
      }
      ctx.globalAlpha=1;
    }
    function destroy() {
      image=buffer=grain=null; w=h=0;
    }
    return {draw,destroy};
  }

  window.createFallback=function createFallback(canvas) {
    const print=createPrint(canvas);
    const ivory=createIvory(canvas);
    return {
      draw(s) {
        const mix=clamp(s.ivory??1);
        if(mix<1) {
          // Register the broad, rear arc and foreground plane before
          // introducing the much wider white-gold exposure.
          const k=s.passage<1?smooth(.47,.803,s.passage)*(1-smooth(.89,1,s.passage))
                    *(1-smooth(.18,.35,Math.abs(s.tilt))):0;
          const registration=k>0?{
            ...s,r:s.r*(1+.264*k),cy:s.cy-.039*k*s.r,
            tilt:s.tilt*(1+1.16*k)+.014*k
          }:s;
          print.draw(registration);
        }
        if(mix>0) ivory.draw(s,mix);
      },
      destroy() { print.destroy();ivory.destroy(); }
    };
  };
})();
