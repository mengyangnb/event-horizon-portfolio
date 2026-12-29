/* Analytic accretion-disk renderer. No captured images: all gas, light and
 * intervening material are evaluated in camera/disk coordinates on the GPU. */
(function () {
  'use strict';
  const vertex = `#version 300 es
    out highp vec2 uv;
    void main() {
      uv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
      gl_Position = vec4(2. * uv - 1., 0., 1.);
    }`;
  const base = `#version 300 es
    precision highp float;
    precision highp sampler2D;
    in vec2 uv;
    out vec4 frag;
    uniform vec2 size;
    uniform vec4 frame;
    uniform vec4 view;
    uniform vec4 grade;
    #define t view.x
    #define yaw view.y
    #define tilt view.z
    #define roll view.w
    #define heat grade.x
    #define blue grade.y
    #define dots grade.z
    #define exposure grade.w
    uniform float cellSize;
    const float TAU = 6.28318530718;
    float saturate(float x) { return clamp(x,0.,1.); }
    float sq(float x) { return x*x; }
    float bell(float d, float width) { return exp2(-sq(d/width)); }
    float hash(vec2 p) {
      vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
      q += dot(q, q.yzx + 19.19);
      return fract((q.x + q.y) * q.z);
    }
    vec2 toCamera() {
      vec2 p = (uv - frame.xy) * vec2(frame.z,1.) / frame.w;
      float c = cos(roll), s = sin(roll);
      return mat2(c,-s,s,c)*p;
    }
  `;
  const light = base + `
    uniform sampler2D field;
    // Random unit lattice. Periodic angular coordinates keep the seam closed.
    vec4 noise(vec2 p) { return textureLod(field,p/vec2(256.,384.),0.)-.5; }

    // Each parcel moves at its own angular rate. Crossfading two shear
    // cycles bounds the radial strain without a reset or a visible seam.
    vec4 filaments(float radius, vec2 angles, float blend, float freq, float root, float period) {
      vec2 cells = fract(angles)*period+root;
      return mix(noise(vec2(radius*freq,cells.y)), noise(vec2(radius*freq,cells.x)),blend);
    }

    float gas(float x, float a, float width) {
      float w = inversesqrt(max(.65,(1.+x)*(1.+x)*(1.+x)));
      vec2 phase = fract(.067*t + vec2(0.,.5))-.5;
      float f = .5+.5*cos(TAU*phase.x);
      float orbit = a/TAU-.014*t;
      vec2 spin = orbit-phase*.55*w;
      float thin = 1.-smoothstep(.001,.017,width);
      float u = smoothstep(-.06,.8,x);

      // Large-scale flow bends and splits in the compressive layer. Use
      // the coarse eddies as the coordinates of the finer ones.
      vec4 front = filaments(x,spin,f,3.6,.5,16.);
      float arm = sin(2.*a-.49*t+5.5*x+.78*front.g);
      float curl = sin(5.*a-1.09*t+14.*x+arm*1.27);
      float bend = x + (.013+.084*u)*arm + (.023+.05*u)*front.b;
      vec4 cloud = filaments(bend,spin+front.r*.016,f,12.7,.5,16.);
      float s = bend + (.021+.048*u)*cloud.r+.005*curl;
      vec4 vapor = filaments(s,spin+.018*cloud.b,f,47.,17.5,32.);
      s += (.010+.022*u)*vapor.y;
      vec4 eddy = filaments(s,spin+.014*cloud.b+.003*vapor.z,f,181.,50.5,64.);
      s += .003*eddy.z;
      vec4 dust = filaments(s,spin+.008*cloud.b+.002*eddy.x,f,531.,115.5,256.);

      float drift = front.a*.89 + .47*arm + .69*cloud.y + .46*vapor.z;
      float tide = exp2(1.57*front.y+1.36*cloud.z+.91*vapor.z+.51*eddy.r+thin*.65*dust.b);
      float strands = noise(vec2(s*41.+.77*drift,13.)).r
                    + .51*noise(vec2(s*125.+.43*cloud.g,28.)).r
                    + thin*.37*noise(vec2(s*357.+vapor.g,69.)).r;
      float density = exp2(1.46*strands + .32*curl + .56*eddy.g + thin*.45*dust.x);
      float seam = .23*bell(s+.029,.008+.005*max(0.,front.r));
      float braid = bell(s-.046-.011*drift,.008)
                   +.69*bell(s-.289+.021*curl,.009);
      float head = .61*bell(s-.03,.037)+.87*bell(s-.093,.052);
      float tail = .98*bell(s-.271+.034*front.x,.057)
                  +.66*bell(s-.61+.036*curl,.082)
                  +.28*bell(s-1.21+.086*drift,.12);
      float densityFall = pow(max(1.,1.+x),-2.06);
      float diffuse = .23*smoothstep(-.064,.1,s)*exp2(-1.26*max(s,0.));
      float lanes = .69*bell(s-.392-.033*arm,.012)
                   + .8*bell(s-.593+.045*drift,.016)
                   + .59*bell(s-.93+.084*arm,.027);
      float narrow = (.33+thin*.51)*(braid + lanes*smoothstep(-.7,.38,drift));
      float sparks = smoothstep(.47,.82,.82*eddy.a+.78*dust.g+.55*vapor.r+.25*arm);
      float flares = (1.+4.7*thin*sparks)*density;
      float veil = max(.0,(.32+.38*drift));
      float flow = head + tail*(.53+veil) + narrow;
      // Small incandescent clumps move with the local parcel, visible
      // out to the thin, cooler and otherwise almost opaque outer lanes.
      vec4 flecks = filaments(s,spin*4.+cloud.g*.04,f,269.,115.5,256.);
      float fleck = smoothstep(.465,.741,flecks.y+flecks.a*.65+dust.b*.68);
      float ember = fleck*smoothstep(-.059,.011,s)*(.35+thin)*(.53+2.53*flow);
      ember *= .15+smoothstep(.00015,.0011,width);
      return max(.0,densityFall*(seam+diffuse*sqrt(tide)+flow*tide*flares+ember));
    }

    // Sparse lensed pinpricks in the sky. Tangents grow close to the disk.
    float stars(vec2 p, float b, float px) {
      if (b<1.03) return 0.;
      float q = b - 1.03;
      float theta = atan(p.y,p.x)/TAU;
      vec2 v = vec2(q*5.6, (theta + .007*t/(1.+q)+yaw/TAU)*64.);
      vec2 cell = floor(v);
      cell.y = mod(cell.y,64.);
      float test = hash(cell+129.);
      vec2 diff = (fract(v)-.5) - .68*(vec2(hash(cell+17.), hash(cell-25.))-.5);
      float w = (px*3.26+.00125);
      float extent = (.062+.33*sq(hash(cell+59.)))/(1.+1.7*q);
      float spark = bell(diff.x,w)*bell(diff.y,extent) * (1.-smoothstep(.31,.50,abs(diff.y)));
      float dust = 0.;
      if (b>1.025) {
        vec2 sky = (b-.86/b)*p/b*13. + vec2(.065*t+.88*sin(yaw),.034*t+.88*cos(yaw));
        vec2 id = floor(sky);
        vec2 center = .2+.6*vec2(hash(id+34.),hash(id+228.));
        float hit = hash(id-111.);
        dust = smoothstep(.919,1.,hit)*bell(length(fract(sky)-center),px*12.5+.001);
      }
      return spark*smoothstep(.903,1.,test)*(.39+.83*blue) + (.19+.31*blue)*dust;
    }

    void main() {
      vec2 p = toCamera();
      float px = 1./(size.y*frame.w);
      float b = max(.00001,length(p));
      vec2 dir = b>.00001 ? p/b : vec2(1.,0.);
      float side = tilt < 0. ? -1. : 1.;
      float inc = abs(sin(tilt));
      float el = max(.012,inc);
      float horizon = 1.-smoothstep(.014,.061,inc);
      float closeUp = smoothstep(.74,1.72,frame.w)*(1.-horizon)
                    * (1.-smoothstep(.14,.48,inc));
      // Perspective on the near side opens as the camera flies over the
      // approaching limb. Retain the original impact radius for the image
      // formed by rays passing behind the hole.
      float foreground = (sqrt(sq(p.y)+.0007)-p.y*side)*.5;
      float proj = foreground*closeUp*3.94;
      vec2 offsetView = (frame.xy-.5)*vec2(frame.z,1.);
      float aim = dot(offsetView,vec2(cos(roll),sin(roll)))/frame.w;
      float pivot = .93*clamp(aim*1.34,-1.,1.);
      vec2 nearP = (p - vec2(pivot*proj,0.)) / (1.+proj);
      float nearB = max(.00001,length(nearP));
      float head = cos(tilt);
      vec2 disk = vec2(nearP.x * el,nearP.y*side)/nearB;
      disk *= inversesqrt(max(.000001,dot(disk,disk)));
      float c = -disk.y * head;
      // Angle at the hole between observer and source. The front image
      // approaches orthographic projection, while the far one asymptotes
      // to a caustic just above the critical impact parameter.
      float inner = sqrt(max(0.,(1.-c)*(.83+.33*c)));
      float slope = sqrt(max(.00001,1.-c*c+.067*sq(max(-c,0.))));
      float observer = 1.-.145*inc*inc;
      float d = (nearB / observer - .977*inner) / slope;
      // Projective compression of the far gas. The soft cap lets the
      // foreground fade before it reaches the imaging plane.
      float dr = d * exp2(-.91*c*smoothstep(-1.,2.08,d));
      float angle = (nearB>.00001 ? atan(disk.y,disk.x) : 0.)+yaw;
      angle -= .54*dir.x*smoothstep(.25,.94,-c);
      float edge = min(.037,fwidth(dr));
      float doppler = -disk.x * head;
      float beam = exp2(doppler*(1.40-.48*heat))
                 * mix(1.,.77,smoothstep(.20,2.2,dr));
      beam *= (1.+.18*c) * (1.-.10*smoothstep(.25,.77,-c)*smoothstep(.0,.24,dr));
      float material = 0.;
      if(dr>-.17 && dr<3.57) {
        material = gas(dr,angle,edge)*beam * (1.-smoothstep(1.17,3.55,dr));
      }
      // An attached sliver sits just inside the thick gas, becoming a
      // narrow rim as the sightline departs the equatorial plane.
      float radialEdge = dr/max(.1,1.+.16*c);
      float hot = .76+.24*cos(17.*angle-1.7*t+sin(3.*angle-.41*t));
      float flash = bell(radialEdge+.034,.0037+edge*.42)*hot;
      float anglePhase = (atan(dir.y,dir.x)+yaw)/TAU;
      float k = anglePhase-.024*t;
      vec4 glint = noise(vec2(.43*t,fract(k*3.)*256.+115.5));
      vec4 spikes = noise(vec2(2.8*t,fract(k*12.)*256.+115.5));
      float dust = smoothstep(.19,.66,glint.x+spikes.g*.82+glint.a*.49);
      float illumination = smoothstep(-.23,.34,.57*glint.b+.61*hot+spikes.r*.15-.35);
      float current = .01+illumination*(.20*hot+3.78*dust);
      float fire = bell(radialEdge+.073+.004*(1.-hot),.00128+edge*.57);
      material += (flash*(.28+.39*heat)+fire*current)*beam;
      float light = material;

      // The compressed image below the foreground and its fine photon rim.
      float arc = smoothstep(-.11,.21,-dir.y*side);
      float compression = 1.-.51*inc;
      float sub = (b-1.) / compression;
      vec4 storm = noise(vec2(sub*19.,fract(k)*16.+.5));
      vec4 wisp = noise(vec2((sub+.012*storm.r)*89.,fract(k-.017*t)*64.+50.5));
      vec4 grains = noise(vec2((sub+.005*wisp.z)*283.,fract(k-.029*t)*256.+115.5));
      float foot = sub-.066-.026*storm.z-.013*wisp.g;
      float dissipation = exp2(1.78*storm.g+1.58*wisp.r+.73*grains.b);
      float glow = (.37*bell(foot,.033)+.152*bell(foot-.073,.049)) * dissipation;
      float rim = .73*bell(sub,.009+px)+.21*bell(sub-.018,.006+px)
                + .17*bell(foot-.044,.012)+.083*bell(sub+.008,.044);
      float lip = bell(sub+.010,.0021+px*.62);
      float thinEdge = (.34+1.85*smoothstep(-.13,.54,wisp.r+grains.z)+.64*current)*lip;
      float reflection = (glow+rim*(1.+.93*wisp.b+.81*grains.r)+thinEdge)
                 * arc * exp2(-dir.x*head*1.02) * compression;
      float crossing = smoothstep(-.15,.04,dr)*(1.-smoothstep(.37,2.3,dr));
      reflection *= (1.-.90*closeUp)*(1.-.56*crossing)/(1.+1.21*material);
      light += reflection;

      // Grazing incidence: collapse of the foreground into a sheet,
      // bright reverse image of the far gas, scattering on the horizon.
      if (horizon>0.) {
        float line = p.y+.73*sin(tilt);
        // Light grazes the inner edge in a shallow, uneven sheet. Keep
        // the distant silhouette stationary while brighter pockets move.
        float slant = noise(vec2(3.2*p.x+.18*t,.34*t)).x;
        line += heat*.0021*slant;
        float fold = sqrt(sq(p.y)+.000018+.48*sq(inc));
        float lensed = b - .00031/(fold+.0001);
        float u = lensed-.982-.18*heat*sqrt(horizon);
        float a = atan(abs(dir.y),dir.x)+yaw;
        float g = 0.;
        if(u>-.09 && u<1.03) g=gas(u*3.15,a,px*3.)*(1.-smoothstep(.65,1.03,u));
        float diskLight = (.62+.64*heat)*g + (.064+.32*heat)*bell(u,.127)
                    + (.67+.33*current)*bell(lensed-1.,.0031+px)
                    + .059*bell(b-1.,.029);
        float lineWidth = .0029+px+inc*.038+heat*(.00073+.00142*slant);
        float skim = 1.12*bell(line,lineWidth)+.31*bell(line,.010)+.021*bell(line,.043);
        float stretch = noise(vec2(2.4*p.x+t*.4,line*76.)).g;
        float drift = noise(vec2(2.*p.x+t*.24,line*25.+t*.16)).r;
        float haze = .034*exp2(-5.*abs(line))*max(.05,.48+drift*.5+stretch*.31);
        float clouds = noise(vec2(p.x*7.+t*.71,line*231.+.57*drift)).a;
        float stria = exp2(2.1*clouds+1.17*stretch);
        float salt = .091*stria*bell(line+.023+.005*drift,.018);
        salt += .035*stria*bell(line+.058+.015*drift,.024);
        skim += salt;
        skim *= 1.+.53*stretch+.47*drift;
        float fog = (.062+.061*stretch)*exp2(-25.*abs(line));
        diskLight *= mix(1.,0.,heat*smoothstep(-.002,.024,-p.y));
        float facing = exp2(-dir.x*(.82-.72*heat));
        float spill = bell(b-1.11,.202)*bell(line,.109);
        float scatter = (.24+.23*drift+.13*clouds)*spill;
        float fogBank = noise(vec2(p.x*1.42-.29*t,p.y*8.5+.18*t)).r;
        float glimmer = max(0.,.17+.85*fogBank+.31*drift);
        float gleam = glimmer*(.09+.63*spill)*bell(line-.008-.018*drift,.014);
        float flare = diskLight*facing + skim + fog + (haze+scatter+gleam)*heat;
        light = mix(light,flare,horizon);
      }

      // Compress dynamic range before constructing the scattering pyramid.
      float streaks = saturate(1.-abs(dir.y)*1.25);
      float drift = mix(max(dr,0.),abs(b-1.)*2.,horizon);
      float blueWeight = blue*smoothstep(-.26,.76,-dir.x) *
                         (1.-smoothstep(.45,1.53,drift)) * (.135+.99*streaks);
      blueWeight = min(blueWeight*1.22,1.);
      float star = stars(p,b,px)*(1.-horizon*heat*.78);
      light = exposure * (light*(.684+heat*.63+blueWeight*1.15) + star);
      frag = vec4(sqrt(clamp(light*.067,0.,1.)),blueWeight,0.,1.);
    }
  `;
  const tone = base + `
    uniform sampler2D emission;
    float bayer(vec2 point) {
      vec2 p=floor(point);
      float k=0.;
      for(int i=0;i<3;++i) {
        vec2 bit=mod(p,2.);
        k = 4.*k+2.*abs(bit.x-bit.y)+bit.x;
        p=floor(p*.5);
      }
      return (k+.5)/64.;
    }
    float sampleLayer(float lod) {
      return textureLod(emission,uv,max(lod,0.)).r;
    }

    void main(){
      vec2 mainLight = textureLod(emission,uv,0.).rg;
      float scale = log2(size.y/900.);
      float small = sampleLayer(2.4+scale);
      float med = sampleLayer(4.43+scale);
      float large = sampleLayer(6.46+scale);
      float wide = sampleLayer(7.94+scale);
      float bloom = .86*sq(small) + .64*sq(med) + .68*sq(large) + .47*sq(wide);
      float src = sq(mainLight.r)/.067;
      float I = src + (.51+heat*.89)*bloom;
      vec2 p=toCamera();
      float b=length(p);
      float horizon=heat*(1.-smoothstep(.014,.061,abs(sin(tilt))))*saturate(exposure);
      I += horizon*(.082*exp2(-11.*abs(p.y)) + .013*bell(b-1.,.42));
      I = min(I,1.42)+log2(1.+.86*max(I-1.42,0.));
      float grain=hash(gl_FragCoord.xy)-.5;
      float pattern=(bayer(gl_FragCoord.xy/cellSize)-.5)*.965;
      float halation = smoothstep(.005,.042,I);
      I *= 1.+grain*.21*(1.-.67*heat);

      vec3 tint = mix(vec3(1.96,.681,.187),vec3(1.97,1.25,.823),heat);
      vec3 curve = mix(vec3(.929,.942,1.36),vec3(.79,.82,.91),heat);
      tint += vec3(-.029,.012,.089)*horizon;
      tint = mix(tint,vec3(.38,.92,2.35),mainLight.g);
      curve = mix(curve,vec3(.92,.89,.78),mainLight.g);
      vec3 color = 1.-exp(-tint * pow(vec3(I),curve));
      // Quantize radiance, preserving chroma even in the dark halftones.
      float screenTone = 1.-exp(-.90*pow(I,.81));
      float band = floor(screenTone*4.+.5+pattern)*.25;
      float q = pow(-log(max(.005,1.-band))/.9,1./.81);
      vec3 ink = 1.-exp(-tint * pow(vec3(q),curve));
      color=mix(color,ink*halation,.87*dots*(1.-.53*heat));
      // Far-scattered light is cooler than the emitting gas.
      color += (vec3(.028,.047,.073)*smoothstep(.009,.37,wide*2.)
                  + horizon * vec3(.08,.139,.18)*exp2(-1.66*abs(p.y))) * (1.-color);
      color *= 1.-.94*horizon*smoothstep(.11,.79,-p.y);
      vec3 floorColor=vec3(.028,.026,.029);
      color=mix(floorColor,vec3(1.,.978,.904),color);
      color+=grain*(.004+.011*heat);
      frag=vec4(color,1.);
    }
  `;

  window.createInk = function createScene(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha:false, antialias:false, depth:false, stencil:false, preserveDrawingBuffer:false
    });
    if (!gl) throw new Error('WebGL 2 is unavailable');
    const programs = [];
    function compile(type, source) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) {
        const log=gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(log);
      }
      return shader;
    }
    function pipeline(source, sampler) {
      const p=gl.createProgram();
      const vs=compile(gl.VERTEX_SHADER,vertex);
      const fs=compile(gl.FRAGMENT_SHADER,source);
      gl.attachShader(p,vs);
      gl.attachShader(p,fs);
      gl.linkProgram(p);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      programs.push(p);
      const uniforms={};
      for (const key of ['size','frame','view','grade','cellSize',sampler]) {
        uniforms[key]=gl.getUniformLocation(p,key);
      }
      gl.useProgram(p);
      gl.uniform1i(uniforms[sampler],0);
      return function paint(s) {
        gl.useProgram(p);
        gl.uniform2f(uniforms.size,width,height);
        if (uniforms.cellSize) {
          const pitch = Math.min(1.48,Math.max(1.01,s.w/700));
          gl.uniform1f(uniforms.cellSize,Math.max(1,Math.floor(pitch*height/s.h+.71)));
        }
        gl.uniform4f(uniforms.frame,s.cx,1-s.cy,s.w/s.h,s.r);
        gl.uniform4f(uniforms.view,s.t,s.yaw,s.tilt,s.roll);
        gl.uniform4f(uniforms.grade,s.heat,s.blue,s.dots,s.exposure);
        gl.drawArrays(gl.TRIANGLES,0,3);
      };
    }
    const pass1=pipeline(light,'field');
    const pass2=pipeline(tone,'emission');
    const lattice=gl.createTexture();
    const glow=gl.createTexture();
    const buffer=gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,lattice);
    const cells=new Uint8Array(256*384*4);
    let h=0x7245a8c1;
    for (let i=0;i<cells.length;i++) {
      h^=h<<13; h^=h>>>17; h^=h<<5;
      cells[i]=h>>>24;
    }
    // Four cylindrical layers with shared boundary rows. Each orbital
    // period has a closed seam even under bilinear filtering.
    for(const [base,period] of [[0,16],[17,32],[50,64],[115,256]]) {
      cells.copyWithin((base+period)*1024,base*1024,(base+1)*1024);
    }
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,256,384,0,gl.RGBA,gl.UNSIGNED_BYTE,cells);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D,glow);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    let width=0, height=0;
    return {
      draw(s) {
        const w=gl.drawingBufferWidth, h=gl.drawingBufferHeight;
        if(!w||!h || gl.isContextLost()) return;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
        if(w!==width||h!==height) {
          gl.bindTexture(gl.TEXTURE_2D,glow);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,w,h,0,gl.RG,gl.UNSIGNED_BYTE,null);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,glow,0);
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
            throw new Error('Unable to prepare emission buffer');
          gl.viewport(0,0,w,h);
          width=w; height=h;
        }
        gl.bindTexture(gl.TEXTURE_2D,lattice);
        pass1(s);
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        gl.bindTexture(gl.TEXTURE_2D,glow);
        gl.generateMipmap(gl.TEXTURE_2D);
        pass2(s);
      },
      destroy() {
        gl.useProgram(null);
        gl.deleteFramebuffer(buffer);
        gl.deleteTexture(lattice);
        gl.deleteTexture(glow);
        for (const p of programs) gl.deleteProgram(p);
      }
    };
  };
})();
