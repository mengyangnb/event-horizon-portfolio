/* Horizon. Real-time thin-disk renderer in geometric units (G = c = M = 1).
   Generates both its geodesics and turbulent medium at startup. */
(() => {
  'use strict';

  // Every ray through a Schwarzschild field lies in a plane through the origin.
  // Integrate u = 1 / r along that plane: u'' = 3 u² - u, u'(0) = 1 / b.
  // The quadratic remap concentrates trajectories at the photon sphere.
  function geodesics(angles, impacts) {
    const buf = new Uint8Array(angles * impacts * 2);
    const h = 2 * Math.PI / (angles - 1);
    for (let i = 0, k = 0; i < impacts; ++i) {
      const m = 2 * i / (impacts - 1) - 1;
      const q = m * Math.abs(m);
      let u = 0, v = (1 - q) / Math.max(1e-6, (1 + q) * 3 * Math.sqrt(3));
      for (let j = 0; j < angles; ++j) {
        const value = Math.round(131070 * u);
        buf[k++] = value >>> 8;
        buf[k++] = value;
        if (u >= .5 || (u <= 0 && j > 0)) continue;
        const a = u * (3 * u - 1);
        const u1 = u + h * .5 * v;
        const v1 = v + h * .5 * a;
        const a1 = u1 * (3 * u1 - 1);
        const u2 = u + h * .5 * v1;
        const v2 = v + h * .5 * a1;
        const a2 = u2 * (3 * u2 - 1);
        const u3 = u + h * v2;
        const v3 = v + h * a2;
        u = Math.min(.5, Math.max(0, u + (v + 2 * v1 + 2 * v2 + v3) * h / 6));
        v += (a + 2 * a1 + 2 * a2 + u3 * (3 * u3 - 1)) * h / 6;
      }
    }
    return buf;
  }

  // Four seamless scales of correlated noise, periodic in azimuth.
  function medium(size) {
    const data = new Uint8Array(size * size * 4);
    let r = 0x98ac83d1;
    const smooth = x => x * x * (3 - 2 * x);
    [[6, 13], [17, 49], [69, 154], [244, 444]].forEach(([w,h], c) => {
      const f = new Uint8Array(w * h);
      for (let n = 0; n < f.length; ++n) {
        r ^= r << 13; r ^= r >>> 17; r ^= r << 5;
        f[n] = r >>> 24;
      }
      for (let y = 0, k = c; y < size; ++y) {
        const v = y * h / size, j = Math.floor(v), b = smooth(v - j);
        const row = j * w, next = (j + 1) % h * w;
        for (let x = 0; x < size; ++x, k += 4) {
          const u = x * w / size, i = Math.floor(u), m = (i + 1) % w, a = smooth(u - i);
          data[k] = (1 - b) * ((1 - a) * f[row + i] + a * f[row + m]) +
                           b * ((1 - a) * f[next + i] + a * f[next + m]);
        }
      }
    });
    return data;
  }

  const vertex = `#version 300 es
  out vec2 uv;
  void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(2. * uv - 1., 0., 1.);
  }`;

  const header = `#version 300 es
  precision highp float;
  precision highp sampler2D;
  in vec2 uv;
  out vec4 frag;
  const float PI = 3.141592654, TAU = 6.283185307;
  float sat(float x) { return clamp(x, 0., 1.); }
  float sq(float x) { return x*x; }
  // atan(y,0) is undefined in GLSL ES. A rolled camera can hit the
  // singularity exactly at the center row or column of odd-size buffers.
  float bearing(float y, float x) { return atan(y,x==0. ? 1e-18 : x); }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1099,.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 decode(sampler2D tex, vec2 p) {
    vec3 c = texture(tex,p).rgb;
    return (32. * c) * c;
  }
  vec4 encode(vec3 c) {
    return vec4(sqrt(max(vec3(0.), c * .03125)), 1.);
  }
  `;

  const diskBase = header + `
  uniform sampler2D rays, gas;
  uniform vec4 camera;    // center, aspect, apparent radius
  uniform vec4 orbit;     // sine and cosine of roll, elevation
  uniform vec4 state;     // time, azimuth, white light, blueshift
  uniform float px;

  float inverseRadius(float q, float angle) {
    vec2 size = vec2(textureSize(rays,0));
    vec2 loc = (vec2(angle/TAU,q)*(size-1.)+.5)/size;
    return dot(textureLod(rays,loc,0.).rg, vec2(256.,1.))*(.5/257.);
  }

  // Gaussian radial emission integrated over a pixel footprint.
  float ridge(float d, float width, float footprint) {
    float inv = inversesqrt(sq(width)+.17*sq(footprint));
    return width*inv * exp2(-1.44*sq(d*inv));
  }

  // Periodically replace the fluid chart before Keplerian shear can wind it
  // into a singularity. Every chart follows the same angular velocity.
  vec4 turbulence(vec2 p, float omega, float lod) {
    float u = state.x / 13.;
    float t0 = fract(u), t1 = fract(u+.5);
    vec2 a = p - vec2((t0-.5)*13.*omega, 0.);
    vec2 b = p - vec2((t1-.5)*13.*omega+.314, .528);
    float weight = smoothstep(0.,.5,abs(t0-.5));
    return mix(textureLod(gas,a,lod),textureLod(gas,b,lod),weight)-.5;
  }

  float skySamples(vec2 point, float scale, float limit, float seed) {
    vec2 position=point*scale;
    vec2 cell=floor(position);
    float choice=hash(cell+seed);
    vec2 center=vec2(hash(cell-seed+4.),hash(cell.yx+seed*2.6))*.56+.22;
    vec2 d=fract(position)-center;
    float dist2=dot(d,d);
    float size=.0075+.012*sq(sat((choice-limit)/(1.-limit)));
    float pixel=max(length(dFdx(position)),length(dFdy(position)));
    float sigma=size*size+.31*pixel*pixel;
    float aa=size*size/sigma;
    float direct=exp(-dist2/sigma);
    float aureole=exp(-.05*dist2/sigma);
    return aa*smoothstep(limit,1.,choice)*(direct+.023*aureole);
  }
  float starfield(vec2 dir, float radius){
    vec2 screen=(uv-.5)*vec2(camera.z,1.);
    vec2 sky=mat2(orbit.y,-orbit.x,orbit.x,orbit.y)*screen;
    vec2 yaw=vec2(sin(state.y),1.-cos(state.y))*.156;
    float d=max(.018,radius-1.);
    float bend=camera.w*.73*log(1.+.73/d);
    vec2 field=sky-dir*bend+yaw+vec2(0.,orbit.z*.24);
    float small=skySamples(field,26.,.637,11.2);
    float large=skySamples(field,13.,.843,28.5);
    return (.90*small+1.04*large)*smoothstep(1.024,1.19,radius);
  }

  `;
  const trace = diskBase + `
  // The near and far images sample the same rotating plasma.
  float profile(float x,float width){return exp2(-1.442695*sq(x/width));}
  // Fine luminous grains travel down individual circular streamlines.
  // Convolve each grain with an approximate projected pixel footprint.
  float dustGrain(float theta,float x,float da,float dr){
    float footprint=max(da*1561.,dr*51.);
    if(footprint>1.52)return 0.;
    float row=floor(x*51.);
    float omega=.0127*exp(-.62*(row+.5)/51.);
    float u=(theta-state.x*omega)*1561.+hash(vec2(row,79.));
    vec2 id=vec2(mod(floor(u),1561.),row);
    float seed=hash(id+8.41);
    vec2 d=fract(vec2(u,x*51.))-.5;
    d+=.33*(vec2(hash(id+36.7),hash(id+20.8))-.5);
    float point=ridge(d.x,.21,da*1561.)*ridge(d.y,.193,dr*51.);
    return point*smoothstep(.69,.97,seed)*(1.-smoothstep(.39,1.52,footprint));
  }
  float material(float invR,float az,vec2 p,float fp,float aa,float reflected) {
    if(invR>.316 || invR<.0245) return 0.;
    float r=1./invR;
    float e=abs(orbit.z);
    float grazing=1.-smoothstep(.18,.96,e);
    float facing=1.+cos(TAU*az);
    float exposed=sqrt(1.-exp(-7.7*facing));
    float projected=exposed*grazing;
    float expansion=.371*projected+facing*.081;
    float rim=1.-smoothstep(.01,.19,facing);
    float rear=1.-smoothstep(.058,.53,facing);
    float wing=grazing*smoothstep(.045,.29,facing)*(1.-smoothstep(1.13,1.95,facing));
    float underside=mix(.5,reflected,smoothstep(0.,.036,e));
    float q=log((r-2.04)/4.98)-expansion+.232*underside+.016*rim;
    float x=q/(1.+.056*projected+.112*rear+(.114+.18*projected+.072*underside)*(1.-smoothstep(-1.,0.,q)));
    float omega=.01004*exp(-.62*x)*(1.+.387*rear*grazing);
    float lod=clamp(log2(max(.0001,max(fp*.64,aa))*423.),0.,7.);
    // A smooth angular chart spreads the rear pole where the lens magnifies
    // the far surface. It is periodic at both azimuthal seams.
    float angle=az-.388*grazing*bearing(sin(TAU*az),1.07+cos(TAU*az))/TAU+state.y/TAU;
    vec2 coord=vec2(angle,x*.52);
    vec4 broad=turbulence(coord,omega,lod);
    vec4 eddy=turbulence(coord*vec2(3.,1.29)+vec2(.24+.067*broad.r,.13+.017*broad.g),omega*3.,lod+.25);
    float billow=.49*broad.r+.29*broad.g+.33*eddy.r+.15*eddy.g;
    float wiggle=(broad.r*.028+.018*broad.g+.008*broad.b+.012*eddy.g);
    float knot=.028*sin(TAU*angle*3.+x*5.-.13*state.x)+.019*sin(TAU*angle*7.+x*3.-.26*state.x);
    float shred=smoothstep(.1,.81,x);
    float dust=wing+.43*shred;
    vec4 flow=turbulence(vec2(5.*angle+.43,.306*x+.231),5.*omega,lod+.05);
    float rolling=.088*flow.r+.057*flow.g+.012*flow.b;
    float y=x+rolling+wiggle*(.78+1.51*projected+1.89*dust)+knot;
    y+=.112*billow*shred;
    vec4 small=turbulence(vec2(angle*4.+.086*eddy.r,y*.569+.13),4.*omega,lod+.45);
    float fleck=.30*small.g+.43*small.b+.5*small.a+.29*eddy.g+.22*eddy.b+.36*broad.b;
    float threads=.43*broad.b+.29*broad.a+.54*small.g+.21*small.b+.48*broad.g+.48*eddy.r;
    float sheath=profile(y+.118,.412);
    float core=.862*sheath+1.49*profile(y,.158)+.739*profile(y+.263,.107);
    core+=.51*profile(y-.254-.061*broad.r,.098)+.256*profile(y-.383,.066);
    core+=.438*profile(y-.583-.068*eddy.r,.117)+.092*profile(y-.687,.111);
    core+=.61*profile(y+.386,.53)*projected;
    core+=.371*profile(y-.804,.19)*max(0.,.25*projected+.46*facing);
    core*=smoothstep(-1.65,-.51,y+.04*facing)*(1.-smoothstep(.76,1.08,y));
    float caustic=1.+.152*cos(39.*y+broad.g*1.32)+.106*cos(95.*y+2.8*broad.r+1.67*eddy.r);
    float falloff=1.-smoothstep(.006,.035,fp);
    float cells=.66*flow.r+.48*flow.g+.17*flow.b;
    float depth=exp2(1.72*threads+.81*billow+.79*fleck*projected+1.21*cells);
    float magnify=1.-.388*grazing*(1.07*facing-.07)/(.0049+2.14*facing);
    float grainLod=clamp(log2(max(1.,max(aa*magnify*2700.,fp*142.))),0.,6.);
    vec4 grains=turbulence(vec2(angle*21.+.043*eddy.r,.57*y+.017*broad.g),omega*21.,grainLod);
    float grit=.97*grains.b+.78*grains.a+.55*grains.g;
    // Compact density peaks travel between the long filaments.
    float studs=smoothstep(.47,.929,grit);
    core+=.571*studs*(.47*profile(y+.1,.64)+profile(y-.564,.214));
    float channel=profile(y-.427+.062*eddy.r+.013*flow.g,.066)+.39*profile(y-.691,.052);
    float grainsHot=dustGrain(angle,x,aa*magnify,fp)*smoothstep(.01,.049,e);
    core*=1.+(.32+1.12*shred)*grainsHot;
    core+=.103*grainsHot*profile(y-.549,.247);
    core*=1.-.81*channel*rear;
    float plume=exp2(1.84*billow+1.99*fleck+.65*grit);
    float body=core*mix(.89,depth,.91)*(1.+(caustic-1.)*falloff);
    float outer=smoothstep(.2,.72,y);
    body*=mix(.993,.291+.74*plume,sat(.62*wing+.63*outer));
    body*=exp2((.19+.54*shred+.28*wing)*grit);
    body*=1.-.31*profile(y-.483,.069)*rear;
    body*=1.+.19*profile(y-.639,.092)*rear;
    body*=smoothstep(-1.19,-.53,x+facing*.83+.34*underside);
    float gain=1.203+.441*projected+.087*wing;
    gain*=1.-.067*orbit.w*p.x/(1.+.34*abs(p.x));
    gain*=1.-.81*smoothstep(2.04,4.14,abs(p.x));
    gain*=1.-.48*wing*smoothstep(.07,.56,abs(p.y));
    float plunge=smoothstep(3.69,4.87,r+.073*flow.r);
    float taper=smoothstep(.002,.066,facing)*(1.-smoothstep(.79,1.21,facing));
    gain*=mix(1.,plunge,taper*(1.-underside)*grazing);
    gain*=1.-.44*smoothstep(.08,.56,e)-.062*smoothstep(.56,.98,e);
    gain*=1.-.372*smoothstep(.105,.38,e)*(1.-smoothstep(.38,.89,e))*smoothstep(.156,.66,x);
    // Visibility through cooler debris in front of the second image.
    if(reflected>.5){
      float drop=-p.y*(orbit.z<0.?-1.:1.);
      float occ=1.-smoothstep(.221,.986,drop);
      vec4 dust=turbulence(vec2(.173*p.x-.31,.28*drop+.003*state.x),.024,.17);
      float lane=drop+.138*dust.r+.042*dust.g+.025*dust.b-.022*p.x+.055*billow;
      float asymmetry=smoothstep(-.55,.54,p.x);
      float depthOffset=.048*sin(.57*state.x-5.*p.x)+.039*dust.b;
      float gap=profile(lane-.444-.18*asymmetry-depthOffset,.049);
      gap+=.63*profile(lane-.739+.056*dust.g,.038);
      gap+=.67*profile(lane-.573-.033*flow.r,.032)*(1.-.62*asymmetry);
      gap*=1.-.176*asymmetry;
      float silt=.71*dust.a+.51*dust.b+.114*dust.g+.516*fleck+.667*grit;
      float block=.082+.918*(1.-smoothstep(.14,1.087,.692*occ+.721*gap+1.37*silt));
      float glint=exp2(2.52*silt);
      body*=mix(1.,block*(.665+.51*glint),sat(occ*2.89)*smoothstep(0.,.057,e));
      body*=1.-smoothstep(1.16,1.62,abs(p.x))*smoothstep(.03,.06,e);
      gain*=1.-.083*smoothstep(.0,.057,e);
    }
    return gain*body;
  }
  // Emission through the two turbulent, lifted skins of the disk. Samples
  // are taken on the same ray, at its intersections with the +/- H/R cones.
  float mist(float invR,float az,float fp,float signZ) {
    if(invR>.33 || invR<.026)return 0.;
    float r=1./invR;
    float nearSide=1.+cos(TAU*az);
    float wing=smoothstep(.006,.41,nearSide)*(1.-smoothstep(1.24,1.87,nearSide));
    float expanded=sqrt(1.-exp(-7.7*nearSide));
    float q=log((r-2.04)/4.98)-.378*expanded-.071*nearSide;
    float angle=az-.39*bearing(sin(TAU*az),1.07+cos(TAU*az))/TAU+state.y/TAU;
    float omega=.01034*exp(-.62*q)*(1.+.357*(1.-smoothstep(.058,.53,nearSide)));
    float lod=clamp(log2(max(.001,fp)*93.),0.,6.);
    vec2 coordinate=vec2(angle+.041*signZ,q*.168+.109*signZ);
    vec4 cloud=turbulence(coordinate,omega,lod);
    vec2 curling=vec2(.036*cloud.r+.012*cloud.g,.037*cloud.g+.009*cloud.b);
    vec4 knot=turbulence(coordinate*vec2(4.,1.26)+curling,omega*4.,lod+.36);
    vec4 wisp=turbulence(coordinate*vec2(11.,2.2)+curling+.011*knot.rg,omega*11.,lod+.74);
    float column=.67*cloud.g+.48*cloud.b+.22*cloud.a+.59*knot.g+.35*knot.b+.42*wisp.g+.23*wisp.b;
    float mass=exp2(3.63*column+.83*knot.r+.667*wisp.r);
    float y=q+.24*cloud.r+.113*knot.g+.047*knot.b;
    float profileA=profile(y-.062,.482)+.38*profile(y+.445,.338)+.34*profile(y-.678,.331);
    profileA*=smoothstep(-1.38,-.55,y)*(1.-smoothstep(.74,1.11,y));
    float offaxis=.216+.39*expanded+.63*wing+.41*smoothstep(1.26,1.99,nearSide);
    return profileA*offaxis*mass;
  }
  // Project nearby knots over the entire incident cone. Layers on the far
  // limb flow in the opposite direction to those crossing in front of it.
  vec3 winds(vec2 p,float orientation) {
    float lane = p.y*(1.+.95*(1.-abs(orientation)));
    float face = smoothstep(-.10,.096,p.y*orientation)*smoothstep(.0,.82,abs(orientation));
    float speed = .0187-.0305*face;
    float lod = clamp(log2(max(.001,px)*117.),0.,5.);
    vec2 drift = vec2(.132*p.x-.23*sin(state.y),.24*lane+.36);
    vec4 cloud=turbulence(drift,speed,lod);
    vec2 curl=vec2(.043*cloud.r+.012*cloud.b,.021*cloud.g+.009*cloud.b);
    vec4 knots=turbulence(drift*vec2(2.71,1.58)+curl,speed*2.71,lod+.38);
    vec4 vapor=turbulence(drift*vec2(5.48,2.94)+curl+.017*knots.rg,speed*5.48,lod+1.13);
    float d=.77*cloud.g+.39*cloud.b+.36*cloud.a+.54*knots.r+.69*knots.g+.44*knots.b+.31*vapor.g+.32*vapor.b;
    float billow=.39*cloud.g+.63*knots.r+.43*knots.g+.28*vapor.g+.17*vapor.b;
    float w=cloud.r*.012+cloud.g*.016+knots.r*.009+knots.g*.005+vapor.g*.002;
    return vec3(d,billow,w);
  }

  // Distant pinpoints give the rotating gas a stationary scale reference.
  void main() {
    vec2 delta=(uv-camera.xy)*vec2(camera.z,1.)/camera.w;
    vec2 p=mat2(orbit.y,-orbit.x,orbit.x,orbit.y)*delta;
    float b=max(.00001,length(p));
    vec2 dir=p/b;
    float h=orbit.z,c=orbit.w;
    float side=h<0.?-1.:1.;
    float edge=1.-smoothstep(.0,.034,abs(h));
    float facing=smoothstep(.0,.049,abs(h))*(1.-smoothstep(.185,.54,abs(h)));
    float overPlane=profile(p.y+.009,.325)*(1.-smoothstep(.81,1.54,abs(p.x)));
    vec3 vapor=winds(p,clamp(h/.029,-1.,1.));
    float span=sqrt(h*h+sq(c*dir.y));
    float stepAngle=asin(clamp(vapor.z*overPlane*facing/max(span,.001),-.5,.5));
    float phi=clamp(bearing(max(abs(h),.0000001),-side*dir.y*c)+stepAngle,.0000001,PI);
    float t=(b-1.)/(b+1.);
    float q=.5+.5*sign(t)*sqrt(abs(t));
    float direct=inverseRadius(q,phi), reflected=inverseRadius(q,phi+PI);
    float az=(bearing(max(abs(h),.0000001)*dir.x,-side*dir.y)+c*dir.x*stepAngle)/TAU-.0036*edge*dir.x;
    float w0=min(.85,fwidth(direct)/max(.008,direct));
    float w1=min(.85,fwidth(reflected)/max(.008,reflected));
    vec2 axial=vec2(cos(TAU*az),sin(TAU*az));
    float aa=min(.4,max(length(dFdx(axial)),length(dFdy(axial)))/TAU);
    float front=material(direct,az,p,w0,aa,0.);
    float back=material(reflected,az+.5,p,w1,aa,1.);
    back*=1.-smoothstep(2.37,3.089,phi);

    float filmHeight=smoothstep(0.,.041,abs(h))*(1.-smoothstep(.15,.81,abs(h)));
    float separation=asin(min(.69,.0188/max(span,.001)))*filmHeight;
    float high=inverseRadius(q,max(0.,phi-separation));
    float low=inverseRadius(q,phi+separation);
    float wa=min(.85,fwidth(high)/max(.008,high)),wb=min(.85,fwidth(low)/max(.008,low));
    float spread=c*dir.x*separation/TAU;
    float above=mist(high,az-spread,wa,1.);
    float below=mist(low,az+spread,wb,-1.);
    float off=smoothstep(1.05,1.48,abs(p.x));
    float radius=max(.0,abs(p.x)-2.24);
    float visible=filmHeight*profile(radius,1.22);
    float trough=smoothstep(-.01,.062,p.y*side)*(1.-smoothstep(1.14,1.34,b));
    float column=visible*.5*(above+below)*(1.-.82*trough);
    front*=1.-visible*(.18+.36*off);
    front+=column*(.43+.90*off);
    float frontSide=1.-smoothstep(-.05,.14,p.y*side);
    float zone=profile(p.y+.037*side,.284);
    float bulk=smoothstep(.92,1.75,abs(p.x));
    float dust=zone*(.12+.39*bulk)+.49*bulk*profile(p.y,.514);
    front*=exp2(facing*clamp(1.51*vapor.x*dust+.69*vapor.y*zone,-1.55,1.76));
    float cusp=off*profile(p.y*side-.352,.287);
    front*=exp2(facing*cusp*(.682*vapor.x+.34*vapor.y-.217));
    front*=1.-.37*facing*smoothstep(2.31,3.65,abs(p.x));
    front*=1.+.171*zone*frontSide*(1.-.83*bulk)*facing;
    float touch=profile(p.y*side+.139+vapor.z*1.89,.077+.05*bulk);
    float nearPlane=1.-smoothstep(.091,.17,abs(h));
    front+=nearPlane*facing*(.16+.168*bulk)*touch*exp2(vapor.x*1.99)*profile(p.x,3.28);
    float mid=p.y+h*1.21+.68*vapor.z*(1.+.58*bulk);
    float skin=profile(mid,.057+.0081*abs(p.x));
    float horizon=skin+1.15*profile(mid,.016)+.18*profile(mid,.13+.013*abs(p.x));
    float glimmer=textureLod(gas,vec2(.026*p.x+.009*state.x,p.y*.45),.9).g;
    float grazing=edge*horizon*(1.47+.43*glimmer)*profile(p.x,3.21)*exp2(1.6*vapor.x+.38*vapor.y);
    float mask=1.-exp(-3.08*front-.22*grazing);
    float light=(front+back*(1.-mask))*(1.-edge*.21)+grazing;

    // A string of imagelets resolves along the critical curve. The longer
    // optical path near the tangent creates two luminous, tapered caustics.
    float lat=dir.y*clamp(h/.033,-1.,1.);
    float upper=smoothstep(-.026,.054,lat);
    float rise=profile(lat-.178,.443)*(.14+.86*abs(clamp(h/.029,-1.,1.)));
    float phase=bearing(dir.y,dir.x)/TAU+state.y/TAU-.0029*state.x;
    vec4 sparks=textureLod(gas,vec2(phase*3.,.15),clamp(log2(px*150.),0.,3.));
    float arc=(phase+.0035*sin(9.*TAU*phase)+.0019*sin(23.*TAU*phase))*449.;
    float id=mod(floor(arc),449.);
    float seed=hash(vec2(id,32.));
    float taper=pow(.16+.84*seed,2.72);
    float tangent=(fract(arc)-.5+.4*(hash(vec2(id,7.))-.5))*TAU/449.;
    float offset=(hash(vec2(id,24.))-.5)*.0095;
    float blink=.65+.35*cos(state.x*1.53+seed*57.);
    float prickle=ridge(tangent,.00175,px)*blink*taper;
    float d=b-1.;
    float point=ridge(d-offset,.00219,px)*prickle;
    float spike=exp(-abs(d-offset)/(.011+.011*seed))*prickle;
    float irregular=.19+.48*sparks.r+.72*sparks.b+.77*sparks.a;
    float film=ridge(d,.00133,px);
    float ring=(.002+.156*upper+.71*rise)*irregular*film;
    ring+=(10.7+7.5*upper)*point+spike*(.034+1.32*rise);
    float plumePhase=phase*273.;
    float plumeID=mod(floor(plumePhase),273.);
    float key=hash(vec2(plumeID,69.));
    float stray=(fract(plumePhase)-.5)*TAU/273.;
    float plume=ridge(stray,.00141,px)*ridge(d+.027*(key-.5),.0022,px);
    float flash=(.58+.42*sin(1.4*state.x+32.*key))*smoothstep(.48,.96,key);
    ring+=plume*flash*6.1;
    float lightLeak=rise*ridge(d,.023,px);
    ring+=.043*lightLeak*irregular;
    float path=profile(lat-.011,.155)*smoothstep(-.12,.003,lat)*c*(1.-edge)*(1.-smoothstep(.125,.55,abs(h)));
    ring+=path*(8.7*film+1.12*ridge(d,.019,px)+.56*ridge(d,.072,px));
    ring*=(1.-mask)*(.68+.32*upper+.29*rise);
    float sky=starfield(dir,b);
    // Local unresolved particles are numerous at the lower crossing.
    float region=smoothstep(.24,.39,-p.y*side)*(1.-smoothstep(.51,.92,-p.y*side));
    float scatter=region*smoothstep(.022,.067,abs(h))*smoothstep(.12,.91,back)*(1.-mask);
    frag=encode(vec3(light,ring,sky+scatter*3.));
  }`;


  const blur = header + `
  uniform sampler2D src;
  void main(){
    vec2 o=1.30/vec2(textureSize(src,0));
    vec2 k=vec2(o.x,-o.y);
    vec3 c=4.*decode(src,uv)+decode(src,uv+o)+decode(src,uv-o)
          +decode(src,uv+k)+decode(src,uv-k);
    c+=2.*(decode(src,uv+vec2(o.x,0.))+decode(src,uv-vec2(o.x,0.))
        +decode(src,uv+vec2(0.,o.y))+decode(src,uv-vec2(0.,o.y)));
    frag=encode(c*.0625);
  }`;

  const finish = header + `
  uniform sampler2D src,b1,b2,b3,b4,b5,b6,b7;
  uniform vec4 grade;
  uniform vec4 camera;
  uniform vec2 displayPx;
  float bayer(vec2 p) {
    vec2 v=floor(mod(p,2.));
    return mod(v.x+v.y,2.)*.5+v.y*.25;
  }
  uniform vec4 orbit;
  // Projected gas film used for the passage above the near edge. Work in
  // units of screen height, preserving a one-pixel footprint at grazing angles.
  uniform vec4 fly; // travel, scattered daylight, age, azimuth
  uniform float printMix;
  uniform vec2 res;
  uniform sampler2D flow;
  float ga(float d,float w) {
    float px=.48/res.y;
    float inv=inversesqrt(w*w+px*px);
    return w*inv*exp2(-1.442695*sq(d*inv));
  }
  float softMin(float a,float b,float d){
    return .5*(a+b-sqrt(sq(a-b)+4.*sq(d)));
  }
  float easePlus(float x, float d){
    return .5*(x+sqrt(x*x+d));
  }
  float order(vec2 p){
    vec2 bit=floor(mod(p,2.));
    return .50*abs(bit.x-bit.y)+.25*bit.y;
  }
  float stipple(vec2 x){
    return order(x)+.25*order(x*.5)+.0625*order(x*.25)+.015625*order(x*.125)+.001953125;
  }
  vec3 departure() {
    float ph=fly.x*5.65;
    float t=fly.z,cool=grade.w;
    float r=camera.w;
    float small=1.-smoothstep(.75,1.26,camera.z);
    float lensScale=1.+.83*small;
    float climb=smoothstep(.36,1.48,ph);
    float fan=smoothstep(.72,1.55,ph);
    float swing=smoothstep(1.03,2.86,ph);
    float dusk=smoothstep(1.83,4.40,ph);
    float shut=smoothstep(2.53,4.82,ph);
    float orbitLock=smoothstep(3.03,4.62,ph);
    float focusIn=smoothstep(2.68,4.43,ph);
    float boil=smoothstep(3.39,4.84,ph);
    vec2 g=(uv-camera.xy)*vec2(camera.z,1.);
    vec2 nearRay=mat2(orbit.y,-orbit.x,orbit.x,orbit.y)*g;
    vec2 ray=nearRay+vec2(r,0.);
    ray*=lensScale;
    r*=lensScale;
    float skew=(.181-.104*climb)*(1.-dusk);
    ray.x-=skew*ray.y;
    float bend=1.-smoothstep(.01,.49,ph);
    ray.x+=2.02*bend*ray.y*ray.y;

    vec2 p=ray-vec2(r,0.);
    float b=max(.001,length(p)),edge=b-r;
    // The near edge opens in perspective, accelerating the unrolling of
    // outer streamlines in the foreground. The upper sheets stay lensed.
    float x=ray.x,y=ray.y;
    float d=easePlus(-y,.000023);
    float launch=smoothstep(.68,1.16,ph);
    float gap=smoothstep(.69,1.26,ph)*(1.-smoothstep(1.92,2.6,ph));
    float x0=.019+.029*gap+.276*r*orbitLock;
    float skewPlane=mix(.008,-.142,smoothstep(.57,1.46,ph))+focusIn*.131;
    float horizon=y+skewPlane*x-.042*r*orbitLock;
    // No gas is visible inside the shadow, or behind the near plane.
    // Skip rays in these empty regions before evaluating the turbulence.
    if((edge<-.158 && y>.145) ||
       (ph>3.52 && y<-.355 && edge<-.121 && x>.026))
      return vec3(.061+.007*(hash(gl_FragCoord.xy+7.)-.5));
    float k=.014+.024*smoothstep(.47,1.73,ph)+.022*dusk+.026*orbitLock;
    float orbitPhase=bearing(p.y,p.x)/TAU+fly.w/TAU;
    float beam=smoothstep(.0,.38,-x);
    vec4 n=textureLod(flow,vec2(orbitPhase-.013*t+edge*.32,.53*edge+.052*t),0.)-.5;
    vec4 w=textureLod(flow,vec2(.27*x-.024*t,.22*y+.021*t),0.)-.5;
    float warp=(.00083+.0036*swing+.011*boil)*(n.g+.41*w.b+.49*n.a);
    float u0=softMin(edge-x0+warp,horizon,k);
    float z=.86+.013*swing-.21*shut;
    float back=0.;
    if(ph<4.24 && horizon>-.076 && edge>-.07){
      float u1=softMin(edge-.043-gap*.018-.286*r*orbitLock+warp,horizon-.014,.96*k);
      float u2=softMin(edge-.064-.017*climb-.255*r*orbitLock+warp,horizon-.027,1.09*k);
      float u3=softMin(edge-.081-.047*climb-.237*r*orbitLock+warp,horizon-.046,1.32*k);
      float brightSide=1.-smoothstep(.02,.89,beam)*(.19+.79*swing);
      float bloom=(.72+.28*climb)*brightSide;
      float arm=(1.835*ga(u0,(.0069+.007*climb)*z)+.39*ga(u0,.017*z)+.33*ga(u0-.008*z,.0027*z))
                *smoothstep(-.064,-.002,horizon+.045);
      arm+=.68*ga(u1,(.0041+.0043*swing)*z)+.19*ga(u1-.010,.0032*z);
      arm+=.439*ga(u2,(.0035+.0045*swing)*z)+.07*ga(u2-.013,.0034*z);
      arm+=.196*ga(u3,.0073*z)+.049*ga(u3+.017,.0039*z);
      arm+=.025*ga(u0-.016,.053*z);
      float backGate=smoothstep(-.071,-.012,horizon)*smoothstep(-.065,-.009,edge);
      back=arm*bloom*backGate*(1.-.62*smoothstep(.26,.89,y)*swing)*(1.82-.74*climb);
      back*=.91+.42*gap+.19*n.g+.12*n.b;
      back+=ga(u0,.034+.012*boil)*.17*climb*backGate*exp2(-2.*abs(y)-5.*abs(x));
    }
    // A second winding of the lensed disk is compressed against the shadow.
    float line=ga(edge,.0059*z)*2.3+.71*ga(edge-.006,.0051*z)+.067*ga(edge,.013*z);
    float lower=1.-smoothstep(-.062,.005,y);
    float rim=line*(1.48-.64*climb+.26*n.r+.11*n.a);
    float gloss=1.89*ga(edge-.018*z,.0082*z)+.37*ga(edge-.035*z,.0042*z)+.17*ga(edge-.054*z,.0052*z);
    rim+=gloss*lower*(1.-.75*gap)*(.91+.26*w.r)*(1.-.68*swing);
    rim*=1.-.48*lower*swing;
    // The diverging cone on the approaching face is sampled by ray slope.
    // At the inner turnaround each sheet rolls over a quadratic caustic.
    float nearDepth=easePlus(-horizon+.021,.00091);
    float drive=mix(-6.4,-.33,smoothstep(.55,1.378,ph))+.73*smoothstep(1.43,2.38,ph);
    float spread=(.33+1.07*fan);
    float along=x+.071-.052*smoothstep(1.40,2.20,ph)-drive*nearDepth-1.14*sq(nearDepth)*smoothstep(1.58,2.37,ph);
    float denom=.028+nearDepth*spread;
    float angle=along/denom;
    vec4 cloud=textureLod(flow,vec2(nearDepth*.41+t*.061,angle*.124+t*.003),.80)-.5;
    float streak=angle+.035*cloud.r+.019*cloud.g+.008*cloud.a;
    float flood=0.,open=0.,amber=0.;
    if(ph<2.97 && ph>.68){
      float unzip=smoothstep(1.29,1.84,ph);
      float incision=.88*ga(streak+.23+.034*cloud.g,.125)+.74*ga(streak+.49,.097);
      float fanDust=1.50*ga(streak,.72-.34*unzip)+.105*ga(streak+.65,.68)+.694*ga(streak-.42,.215);
      fanDust+=.64*ga(streak-.63,.089)+.79*ga(streak+.62,.11)+.81*ga(streak+.787,.077);
      fanDust*=1.-.88*incision*(.12+.88*unzip);
      fanDust*=1.-unzip*.57*ga(streak-.29,.125);
      fanDust+=.29*unzip*ga(streak+.974,.187);
      fanDust+=.72*ga(streak+1.12,.097)+.47*ga(streak+1.43,.068);
      fanDust+=.42*ga(streak+1.77,.07)+.36*ga(streak+2.53,.092);
      float beamCut=(1.-smoothstep(1.08,1.39,streak))*smoothstep(-3.28,-1.91,streak);
      float stain=streak+.28*nearDepth;
      amber=smoothstep(.47,.82,stain)*smoothstep(1.16,1.77,ph);
      amber=max(amber, (1.-smoothstep(-1.52,-.861,streak))*smoothstep(1.44,1.99,ph));
      open=launch*smoothstep(-.052,.014,-horizon)*smoothstep(-.051,.030,nearDepth-.012*gap);
      flood=fanDust*open*beamCut*mix(2.26,1.49,unzip)*(.98+.32*cloud.b+.24*cloud.g);
      flood+=open*beamCut*ga(streak,.72)*.462*ga(ph-1.94,.32);
      float fog=ga(x+.23,.23+.53*nearDepth)*ga(horizon+.093,.067+.084*launch)*.59*smoothstep(-.012,.114,edge);
      float merger=ga(horizon+.017,.059)*ga(edge-.097,.048)*1.61;
      flood+=launch*(fog+merger)*(.98-.39*unzip);
    }
    float flare=smoothstep(1.96,2.51,ph);
    float sheet=flood,lane=0.;
    if(flare>0.){
      float extent=mix(1.12,.61,shut);
      float offX=clamp(x/r-.98,-1.45,1.45);
      float flowHeight=r*(.029+1.17*abs(orbit.z))*sqrt(max(.55,1.-.17*offX*offX));
      float compressed=smoothstep(2.96,4.49,ph);
      float depth0=d/extent;
      float tube=d/max(.031,flowHeight);
      float h=mix(depth0,tube*.191*sqrt(max(.055,.82+min(1.5,x/r)*.41)),compressed);
      float shift=1.62*smoothstep(2.10,4.27,ph);
      float projected=easePlus(h-.118-.036*shut,.00033);
      float fold=5.07*projected*projected/(1.+1.47*projected);
      float xr=x/extent;
      float e0=xr-.035+.165*orbitLock-3.15*sq(h-.022)-shift*fold*1.48;
      float e1=xr+.032+.173*orbitLock-4.54*sq(h-.064)-shift*fold*1.18;
      float e2=xr+.186+.092*shut-3.94*sq(h-.109)-shift*fold*.96;
      float e3=xr+.465+.049*shut-3.79*sq(h-.193)-shift*fold*.59;
      vec4 fine=textureLod(flow,vec2(.47*h-.043*t,x*.31+.27*h),.41)-.5;
      float fil=.008*(fine.r+.36*fine.g+.22*fine.a);
      float gauge=.64+h*1.59;
      // Adjoin each far-side ray to its projected, near-side streamline in
      // radius space. This keeps the turning points and fine lanes continuous.
      float bendY=y/(1.-.28*orbitLock);
      float margin=mix(.017,.355*r,orbitLock);
      vec4 scroll=vec4(.0,.041,.088,.162);
      vec4 plane=vec4(e0,e1,e2,e3)/gauge;
      vec4 arc=vec4(-edge-.044+margin)-warp+scroll;
      arc.w+=.03*orbitLock;
      vec4 heights=vec4(.107,.159,.203,.235);
      vec4 knots=vec4(-.102,-.131,-.172,-.226);
      vec4 weight=smoothstep(knots,heights,vec4(bendY));
      float backside=1.-smoothstep(.07,.30,x)*(1.-smoothstep(-.042,.105,y));
      vec4 ribbon=mix(plane,arc,weight*backside);
      lane=ribbon.x+fil;

      float unit=mix(1.,.405,weight.x);
      float gold=1.17*ga(lane,.033*unit)+.57*ga(lane,.064*unit)+.35*ga(lane+.044*unit,.019*unit);
      gold+=1.15*ga(lane+.007*unit,.0067*unit)+.59*ga(lane+.066*unit,.0057*unit);
      float stripe=ribbon.y+fil+.004*n.r;
      gold+=.80*ga(stripe,.022*(1.-.66*weight.y))+.22*ga(stripe+.029,.018*(1.-.57*weight.y))+.16*ga(stripe-.056,.006);
      float base=ribbon.z+.004*cloud.r+fil;
      gold+=.52*ga(base,.034*(1.-.73*weight.z))+.29*ga(base-.031,.013*(1.-.62*weight.z))+.095*ga(base-.061,.011);
      float skirt=ribbon.w+.013*fine.g+fil;
      gold+=.22*ga(skirt,.071*(1.-.61*weight.w))+.21*ga(skirt-.021,.033*(1.-.76*weight.w))+.096*ga(skirt+.079,.016);
      gold+=.064*ga(lane+.037,.087+.29*h)+.041*ga(skirt,.17);
      gold+=.12*ga(base+.068,.062)+.037*ga(skirt-.125,.046);
      float join=ga(u0-.025,.053)*ga(horizon+.044,.068)*ga(edge-.123,.138);
      gold+=.32*join;
      float rollIn=ga(horizon,.068)*ga(edge-.021,.089);
      gold+=.14*rollIn;
      gold*=1.-.42*smoothstep(.07,.76,x);
      gold*=1.-.63*smoothstep(.13,.60,x)*smoothstep(.025,.21,y);
      gold*=1.-.59*smoothstep(.03,.42,y);
      gold*=1.-.61*smoothstep(.43,1.16,x);
      float laminar=1.+.41*fine.g+.34*fine.b+.32*fine.r;
      gold*=laminar*(1.-.62*smoothstep(.57,1.,shut));
      float attenuate=mix(1.,1.-smoothstep(.17,.8,x),smoothstep(2.09,2.49,ph));
      sheet=mix(flood*attenuate,gold,flare);
      sheet+=flare*(1.-smoothstep(2.34,2.96,ph))*ga(lane,.194)*smoothstep(.023,.21,d)*1.08;
      sheet+=ga(ph-2.227,.21)*.49*ga(streak,.406)*open*(1.-smoothstep(.16,.56,x));
      sheet+=.102*flare*ga(stripe+.036,.153)*smoothstep(-.04,.26,d);
      sheet+=flare*.038*ga(skirt+.112,.246)*(1.-smoothstep(.014,.31,y));
      back*=1.-.98*flare*smoothstep(-.19,.086,y);
      back*=1.-.86*flare*smoothstep(-.23,.018,x);
      back+=flare*.086*ga(horizon-.012,.009)*smoothstep(.28,.61,-x);
    }
    back*=1.-smoothstep(3.45,4.24,ph);
    float luminance=back+sheet*(.973+.159*w.r+.052*w.b+.041*w.a);
    rim*=1.-.91*smoothstep(.063,.72,sheet)*climb;
    rim*=1.-.982*climb*(1.-lower)*(1.-gap);
    rim*=1.-.90*boil;
    rim+=.29*ga(edge+.009,.0018)*smoothstep(.019,.119,d)*(1.-.88*boil);
    rim+=.22*ga(edge,.005)*smoothstep(.041,.116,d)*gap;
    float dust=hash(gl_FragCoord.xy+vec2(7.))-.5;
    float intensity=max(.0,luminance*(.971+.097*n.b+.073*dust)+rim);
    float blue=0.;
    if(cool>.0){
      blue=cool*(1.-.99*amber*smoothstep(.023,.17,nearDepth)*smoothstep(.02,.22,flood))*
                 (1.-.88*smoothstep(.069,.148,edge)*smoothstep(-.10,.17,y));
      blue*=1.-.70*smoothstep(.21,.66,abs(y))*smoothstep(.042,.12,edge)*(1.-smoothstep(.0,.89,flood));
      blue*=1.-.79*flare*ga(lane,.118);
      blue*=1.-.79*smoothstep(2.01,2.34,ph)*smoothstep(.086,.52,abs(x));
      blue*=1.-.69*climb*smoothstep(.065,.39,y)*ga(edge,.012);
    }
    intensity*=grade.z*mix(.66,1.,smoothstep(.0,.31,ph));
    float hot=max(.0,intensity);
    vec3 copper=1.-exp(-vec3(1.91,.631,.201)*pow(vec3(hot),vec3(.902,.942,1.1)));
    vec3 ice=vec3(.776,.891,.997)*(1.-exp(-vec3(1.12,1.64,2.63)*pow(hot,.935)));
    vec3 c=mix(copper,ice,blue);
    vec2 cell=gl_FragCoord.xy/max(1.,floor(res.y/542.4+.50));
    float threshold=stipple(floor(cell));
    float peak=max(c.r,max(c.g,c.b));
    float density=1.-exp(-1.47*pow(hot,.93));
    float screen=floor(density*3.+threshold);
    vec3 cold=mix(vec3(.006),vec3(.058,.11,.301),step(.5,screen));
    cold=mix(cold,vec3(.139,.302,.669),step(1.5,screen));
    cold=mix(cold,vec3(.723,.867,.97),step(2.5,screen));
    vec3 flame=mix(vec3(.005),vec3(.333,.108,.046),step(.5,screen));
    flame=mix(flame,vec3(.845,.352,.129),step(1.5,screen));
    flame=mix(flame,vec3(1.,.844,.611),step(2.5,screen));
    float amount=min(1.,grade.y*1.14);
    float zone=hash(floor(cell)+vec2(-1.17,5.77));
    float spectrum=mix(blue,smoothstep(zone-.131,zone+.131,blue),.74);
    c=mix(c,mix(flame,cold,spectrum),amount*.951);
    c+=amount*(threshold-.5)*.038*smoothstep(.0,.029,peak);
    vec2 skyPos=(uv-.5)*vec2(camera.z,1.)+vec2(.108*fly.w,.034*t);
    skyPos*=38.;
    vec2 id=floor(skyPos);
    vec2 point=fract(skyPos)-.13-.74*vec2(hash(id),hash(id+7.12));
    float star=ga(length(point),.029)*smoothstep(.64,1.,hash(id+39.));
    c+=star*vec3(.79,.49,.32)*smoothstep(.015,.16,edge)*(1.-peak);
    c*=1.+.41*boil;
    return clamp(vec3(.056)+.944*c+.007*dust,0.,1.);
  }
  void main(){
    if(fly.y<=.0001) {frag=vec4(departure(),1.);return;}
    vec3 core=decode(src,uv);
    vec3 halo=.57*decode(b1,uv)+.28*decode(b2,uv)+.17*decode(b3,uv)+.105*decode(b4,uv);
    vec3 wide=.50*decode(b5,uv)+.32*decode(b6,uv)+.18*decode(b7,uv);
    float radiance=.52*core.r+.456*halo.r+.014*wide.r;
    radiance+=core.g+.87*halo.g+.66*wide.g;
    float energy=max(.0,radiance*grade.z);
    vec2 p=(uv-camera.xy)*vec2(camera.z,1.)*clamp(pow(.3392/camera.w,.67),.397,1.26);
    float air=sat(.972+.469*p.x-.591*p.y);
    float gradient=exp(-sq((p.x+.6)/.394)-sq((p.y-.11)/.342));
    float surround=exp(-sq((p.x+.61)/.422)-sq((p.y+.236)/.311));
    air*=1.-.57*smoothstep(.29,.83,p.y-.31*p.x);
    float fade=exp(-.35*dot(p,p));
    vec3 sky=vec3(.065,.158,.233)*air*(.837+.235*fade);
    sky+=vec3(.034,.084,.127)*gradient+vec3(.041,.072,.097)*surround;
    sky+=vec3(.039,.086,.121)*sqrt(wide.r)*(.32+.68*air);
    sky+=vec3(.227,.271,.31)*min(core.b,1.)*(1.-smoothstep(.01,.28,energy))+.0006;
    vec3 warmth=vec3(1.69,1.113,.862)*pow(vec3(energy),vec3(.857,.895,.86));
    vec3 c=1.-(1.-sky*exp(-3.1*energy))*exp(-warmth);
    float grain=hash(gl_FragCoord.xy)-.5;
    float dust=smoothstep(.12,.6,energy)*(1.-smoothstep(.54,2.3,energy));
    c+=grain*dust*.039;
    c+=.108*grain*smoothstep(.86,3.,core.b);
    c+=grain*(.006+grade.y*.048)*sqrt(max(vec3(.1),c*(1.-c)));
    if(printMix>.0) {
      float value=max(.046,max(max(c.r,c.g),c.b));
      float signal=stipple(floor(gl_FragCoord.xy/max(1.,floor(res.y/542.4+.5))));
      float level=floor(signal+value*4.)*.25;
      c=mix(c,c*(level/value),.83*printMix);
    }
    if(fly.y<.99999){
      vec3 onset=vec3(0.);
      if(fly.y<.757)onset=departure();
      float sun=1.-pow(1.-fly.y,2.21);
      vec3 copper=vec3(1.0,.504,.226);
      float crest=smoothstep(.18,.98,c.g);
      vec3 mantle=c*mix(copper,vec3(1.),smoothstep(.07,.891,fly.y));
      mantle*=1.+(1.-sun)*1.18*crest;
      vec3 persistent=onset*mix(vec3(1.),vec3(1.,1.34,1.72),sun);
      c=1.-(1.-min(vec3(1.),mantle*sun))*(1.-persistent*(1.-smoothstep(.033,.757,fly.y)));
    }
    frag=vec4(c,1.);
  }`;


  const lowTrace = diskBase + `
  // The intersections sample a shearing, porous medium. Samples from the
  // upper and lower surfaces have their own advection and optical depth.
  // RGB here stores amber radiance, blue radiance, and opacity respectively.
  vec3 over(vec3 front, vec3 back) { return front + (1.-front.z)*back; }
  float innerEdge() {
    return mix(4.34-.16*smoothstep(.11,.83,state.w),5.49,state.z)-.65*smoothstep(.42,.9,abs(orbit.z));
  }
  float velocity(float u, vec2 p){
    return clamp(-5.1961524*p.x*orbit.w*u*sqrt(u),-.65,.65);
  }
  vec3 transfer(float body, float alpha, float x, float u, vec2 p, float phi) {
    float heat=state.z,blue=state.w;
    float v=velocity(u,p);
    float boost=pow(1.-v*(.79-.52*heat),-3.);
    float fore=(1.-smoothstep(.72,1.58,phi))*orbit.w;
    float farSide=smoothstep(1.56,2.6,phi);
    float image=1.-.42*smoothstep(PI-.12,PI+.52,phi);
    float limb=.92+.35*sat(-p.x*.83)*orbit.w;
    float bright=(.626+.18*heat+.16*abs(orbit.z))*boost*image*limb;
    bright *= 1.+fore*(.32+.79*smoothstep(-.67,.37,p.x));
    bright *= 1.-.58*farSide*smoothstep(.26,.88,x)*(1.-.26*heat);
    // Grazing rays collect a broader column of light in the foreground.
    float column=fore*exp(-sq((p.x+.12)/.68))*(1.-blue);
    bright*=1.+.49*column;
    float shift=smoothstep(.067,.81,blue-.095*x+.022*cos(23.*x))*smoothstep(.023,.34,v)*(1.-smoothstep(.26,.79,x));
    return vec3(body*bright*vec2(1.-shift,1.75*shift),alpha);
  }
  // Resolve the hot midplane and its corrugated inner rim. All radial
  // lengths below are logarithmic so detail expands on the near side.
  vec3 disk(float u, float angle, float phi, vec2 p, float footprint) {
    float inner=innerEdge();
    if(u>1.21/inner||u<.009) return vec3(0.);
    float x=-log(u*inner);
    float lod=clamp(log2(max(.001,footprint)*306.),0.,6.);
    float omega=.037*exp(-1.5*x);
    vec2 st=vec2(angle,x*.64);
    vec4 longWave=textureLod(gas,st-vec2(state.x*.018,.22),lod)-.5;
    float curl=.5*sin(2.*TAU*angle-.23*state.x+7.*x)+.37*sin(TAU*angle-.14*state.x+17.*x+longWave.r);
    float warp=(.025+.072*sat(x))*(longWave.r+.41*longWave.g+.53*curl);
    st.y+=warp;
    vec4 n=turbulence(st,omega,lod);
    vec4 fine=turbulence(st*vec2(3.,2.87)+vec2(.28*warp,.005*n.b+.019*n.r),omega*3.,lod+1.);
    float ripple=.018*n.g+.007*n.b+.003*n.a+.004*fine.g;
    float y=x+warp+ripple*(.8+sat(x));
    float gasFolds=.67*n.r+.53*n.g+.42*n.b+.43*n.a+.32*fine.b+.26*fine.a;
    float strand=.71*longWave.b+.7*n.g+.38*n.r+.44*fine.g+.19*fine.b;
    float filament=exp2(-46.*sq(strand))*(1.-smoothstep(.004,.03,footprint));
    float clumps=exp2(1.78*gasFolds);
    // Concentrated streams near the photosphere and turbulent lanes.
    float dive=smoothstep(.04,.872,state.w);
    float wall=y-mix(.018,.011,dive)-.004*n.r;
    float ridge0=ridge(wall,mix(.0165,.0105,dive)+.005*longWave.r,footprint);
    float ridge1=ridge(wall-.022+.006*n.g,.0032,footprint);
    float jet=y-mix(.142,.122,dive)+.033*longWave.r+.017*curl+.003*sin(y*60.+curl);
    float caustic=ridge(jet,mix(.067,.043,dive)+.033*n.r,footprint);
    float split=ridge(jet+.018+.004*fine.g,.006+.003*n.r,footprint);
    float braid=ridge(jet-.053+.008*n.b,.0041,footprint);
    float foam=y-.319+.073*curl+.069*n.r;
    float shoulder=ridge(foam,.065+.036*longWave.g,footprint);
    float plume=ridge(x-.609-.066*curl+.013*fine.r+.042*longWave.g,.035+.013*longWave.r,footprint);
    float wisps=ridge(foam+.022+.009*longWave.a,.0057,footprint)*(.44+.79*n.r);
    wisps+=ridge(y-.412+.034*curl,.0076,footprint)*(.51+.9*n.b);
    float veil=smoothstep(-.058,.095,y)*exp(-2.70*max(0.,y-.095));
    float strata=mix(1.53,1.97,dive)*ridge0+1.86*ridge1+1.83*caustic+.59*shoulder+.19*plume;
    strata+=(1.65*split+.99*braid+.76*wisps)*mix(.60,1.,dive);
    // Crests form where the shearing chart is compressed.
    float narrow=1.-smoothstep(.001,.022,footprint);
    float capillary=cos(486.*y+6.*n.r+2.*n.g);
    float swell=cos(135.*y+.91*longWave.g+1.87*curl);
    float structure=.992+.111*swell+.153*capillary*narrow;
    float body=(strata+.085*veil)*clumps*(.85+.80*filament+.48*longWave.a)*structure;
    body+=veil*(.080*exp2(2.91*(n.g+fine.g))+.061*exp2(2.57*strand));
    float gap=ridge(jet-.107+.031*curl+.027*longWave.g,.043+.011*n.g,footprint);
    float slot=ridge(jet+mix(.063,.074,dive)+.007*longWave.r,.016+.005*dive,footprint);
    body*=(1.-.873*gap)*(1.-.891*slot);
    body*=1.-.936*smoothstep(.39,1.44,x);
    // Part of each strand passes behind the more opaque eddies.
    float occlusion=exp2(-4.2*sq(n.r+.61*longWave.g+.77*fine.r-.57));
    body*=1.-.32*occlusion*smoothstep(.14,.54,x);
    body*=smoothstep(-.09,-.014,y);
    // Small concentrations of hot dust travel on separate orbits.
    float lane=floor(x*184.);
    float drift=exp(-1.5*(lane+.5)/184.);
    float a=(angle-state.x*.037*drift)*314.+hash(vec2(lane,4.));
    vec2 id=vec2(mod(floor(a),314.),lane);
    vec2 local=fract(vec2(a,x*184.))-.5;
    local.y+=.36*(hash(id+6.7)-.5);
    float dust=smoothstep(.88,1.,hash(id));
    dust*=exp2(-19.*sq(local.x)-53.*sq(local.y))*(1.-smoothstep(.002,.010,footprint));
    body+=dust*(body*.91+veil*.27);
    // Tiny crests travel with the orbital medium. Their near-side image
    // opens into short, radially stretched highlights on a low pass.
    float clouds=state.w*smoothstep(.13,.92,state.w);
    if(clouds>.001) {
      float strataID=floor(x*105.);
      float angularSpeed=.028*exp(-1.5*(strataID+.5)/105.);
      float phase=(angle-state.x*angularSpeed)*161.+hash(vec2(22.,strataID));
      vec2 pocket=vec2(mod(floor(phase),161.),strataID);
      vec2 offset=fract(vec2(phase,x*105.))-.5;
      offset.y+=.33*(hash(pocket+76.)-.5);
      float flashes=exp2(-19.*sq(offset.x)-83.*sq(offset.y));
      flashes*=smoothstep(.928,1.,hash(pocket))*(1.-smoothstep(.003,.017,footprint));
      body+=clouds*flashes*(body*1.97+.69*veil);
    }
    float alpha=smoothstep(-.059,.064,y)*min(.86,(.40+body*.20)*exp(-.94*max(0.,x)));
    return transfer(body,alpha,x,u,p,phi);
  }

  // Thin flocculent layers float on either side of the disk. Their coarse
  // eddies occlude and reveal hotter folds as the viewpoint changes.
  vec3 cloud(float u,float angle,float phi,vec2 p,float footprint,float z){
    float inner=innerEdge();
    if(u>1.27/inner||u<.012)return vec3(0.);
    float x=-log(u*inner);
    float lod=clamp(log2(max(.001,footprint)*298.),0.,6.);
    float omega=.032*exp(-1.45*x);
    vec2 st=vec2(angle+.137*z,.78*x+.21*z);
    vec4 a=turbulence(st,omega,lod);
    vec2 warp=vec2(a.r*.085+a.b*.017,a.g*.036+a.a*.008);
    vec4 b=turbulence(st*vec2(2.,1.62)+warp,omega*2.,lod+.55);
    float y=x+.081*a.r+.046*a.g+.015*b.g;
    float field=.8*a.g+.6*a.b+.41*a.a+.51*b.g+.36*b.b+.20*b.a;
    float partial=smoothstep(-.088,.076,y)*exp(-1.75*max(0.,y-.21));
    partial*=1.-smoothstep(.37,1.45,x);
    float wisp=exp2(-29.*sq(.9*b.r+a.g+.21*b.b));
    float fog=partial*exp2(2.87*field);
    float fogLamp=.17+.94*wisp+1.27*sq(.47+b.g);
    fogLamp*=.72+.56*(1.-smoothstep(.38,.9,abs(y)));
    float opacity=(1.-exp(-.25*fog))*(.42+.53*smoothstep(-.31,.32,a.r+b.b));
    float source=mix(.083,.051,smoothstep(.05,.93,state.w))*fog*fogLamp;
    return transfer(source*sq(1.+.34*a.g-.27*b.r),opacity,x,u,p,phi);
  }

  float ember(vec2 p, float b) {
    float a = bearing(p.y,p.x)/TAU + state.y/TAU;
    vec2 g = vec2(a*54.,log(b)*181.);
    float v = hash(vec2(floor(g.y),2.));
    g.x += state.x*(.25+1.03*v)+v*30.;
    vec2 id = floor(g);
    id.x = mod(id.x,54.);
    float n = hash(id);
    vec2 d = fract(g)-.5;
    d.y -= .33*(v-.5)+.11*d.x;
    float lamp = smoothstep(.977,1.,n) * (.36+.64*sq(sin(state.x*.62+v*359.)));
    return lamp*exp(-sq(d.x/(.12+.1*v))-sq(d.y/(.09+px*82./b)));
  }

  void main() {
    vec2 delta = (uv-camera.xy)*vec2(camera.z,1.)/camera.w;
    vec2 p = mat2(orbit.y,-orbit.x,orbit.x,orbit.y)*delta;
    // A near pass tilts the sensor toward the foreground. The far-side
    // photon ring retains its angular diameter throughout the dolly.
    vec2 critical = p;
    float photonRadius = max(.00001,length(p));
    float altitude = p.y * clamp(orbit.z/.035,-1.,1.);
    float perspective = 11.65 * smoothstep(.135,.986,state.w) * smoothstep(.01,.055,abs(orbit.z))
                      * (.5*sqrt(sq(altitude)+.00052)-.5*altitude);
    p = vec2((p.x - perspective*.993)/(1.+perspective),
             p.y/(1.+perspective*1.98));
    float b = max(.00001,length(p));
    vec2 dir = p/b;
    float h = orbit.z, c = orbit.w;
    float side = h<0. ? -1. : 1.;
    float phi = bearing(max(abs(h),.0000001),-side*dir.y*c);
    float t = (b-1.)/(b+1.);
    float q = .5+.5*sign(t)*sqrt(abs(t));
    float direct=inverseRadius(q,phi), reflected=inverseRadius(q,phi+PI);
    float azimuth=(bearing(max(abs(h),.0000001)*dir.x,-side*dir.y)+state.y)/TAU;
    float w0=min(.85,fwidth(direct)/max(.008,direct));
    float w1=min(.85,fwidth(reflected)/max(.008,reflected));
    vec3 front=disk(direct,azimuth,phi,p,w0);
    vec3 back=disk(reflected,azimuth+.5,phi+PI,p,w1);
    // Step off the midplane along the same null ray. For a conical slab the
    // angular separation depends on incidence, growing towards the tangent.
    float span=sqrt(h*h+sq(c*dir.y));
    float filamentTilt=smoothstep(0.,.055,abs(h));
    float deltaPhi=asin(min(.68,.035/max(span,.001)))*filamentTilt;
    float angularStep=c*dir.x*deltaPhi/TAU;
    float early=max(.0,phi-deltaPhi), late=phi+deltaPhi;
    float highU=inverseRadius(q,early),lowU=inverseRadius(q,late);
    float highW=min(.85,fwidth(highU)/max(.008,highU));
    float lowW=min(.85,fwidth(lowU)/max(.008,lowU));
    vec3 upper=cloud(highU,azimuth-angularStep,early,p,highW,1.);
    vec3 lower=cloud(lowU,azimuth+angularStep,late,p,lowW,-1.);
    float visible=filamentTilt*(1.-smoothstep(2.85,PI,phi)*.25);
    front=over(upper*visible,over(front,lower*visible));
    back*=1.-smoothstep(2.43,3.135,phi);
    back.xy*=1.-.94*smoothstep(.42,.97,state.w)*smoothstep(0.,.08,-altitude);
    vec2 light=front.xy+back.xy*(1.-front.z);
    // Only the approaching face is blue. Keep the receding side warm.
    float amber = smoothstep(-1.02,-.66,critical.x)*smoothstep(.035,.289,-altitude)*state.w;
    light.x += .32*amber*light.y;
    light.y *= max(.0,1.-1.09*amber);
    light *= 1./(1.+3.14*smoothstep(.06,.95,state.w));
    // At grazing incidence the nearer, cooler part of the disk is opaque
    // in patches. The second image is visible through the gaps in the haze.
    float heat=state.z;
    float edge=exp(-sq(h/.048));
    float cover=1.-smoothstep(-.022,.014,p.y);
    float veil=heat*smoothstep(.17,.98,heat);
    float air=veil*edge;
    float smoke=0.;
    float transmitted=1.;
    if(veil>.0001){
      // Perspective sampling makes foreground ripples expand toward us.
      float z=max(.026,.042-p.y);
      vec2 phase=vec2(p.x*.046/z-.035*state.x, .291*log(z)-.047*state.x);
      float lod=clamp(log2(135.*px/z),0.,5.5);
      vec4 cloudA=textureLod(gas,phase,lod)-.5;
      vec4 cloudB=textureLod(gas,phase*vec2(2.2,1.57)+vec2(.12*cloudA.r,.065*cloudA.g)-vec2(state.x*.022,.043),lod+.6)-.5;
      float eddy=.8*cloudA.r+.49*cloudA.g+.28*cloudA.b+.44*cloudB.r+.26*cloudB.g;
      float brush=exp2(1.32*eddy);
      float trough=sin(18.*z+.71*state.x+1.3*cloudA.g+.4*cloudB.r);
      vec2 uvFog=vec2(phase.x*2.74+.37*state.x*.052,phase.y*1.76)+.012*cloudB.gb;
      vec4 striation=textureLod(gas,uvFog,lod)-.5;
      float turbulence=.33*cloudB.r+.41*striation.r+.24*striation.b+.13*striation.g;
      float depth=z+.28*eddy+.11*trough;
      float opening=smoothstep(.255,.76,depth)*smoothstep(-.36,.38,turbulence+.18*eddy+.09*trough);
      float outcrop=smoothstep(.58,1.16,z);
      float gaps=opening*opening*(.45+.35*outcrop)+.062*outcrop;
      float escape=mix(.82,gaps+.0001,exp(-sq(h/.11)));
      transmitted=1.-pow(veil,.38)*cover*(1.-escape);
      light*=transmitted;
      // Cool dust in the foreground catches light from the hot wall.
      vec2 stratum=vec2(.091*p.x+.036*state.x,.59*p.y-.013*state.x);
      vec4 sky=textureLod(gas,stratum,1.)-.5;
      float sheath=exp(-sq((b-1.4)/.298));
      float backlight=.021+.195*sheath+.012*sky.r+.007*sky.g;
      float ground=exp(-6.1*z)*brush*(.19+.075*trough)*exp2(1.2*turbulence)+.008*exp(-1.6*z)*brush;
      smoke=air*mix(backlight,ground,cover);
      float under=(.055+.17*sheath)*exp(-5.3*z)*brush;
      float above=1.42*sheath*sq(1.+.59*sky.r+.29*sky.g);
      light.x+=air*(mix(above,under,cover)+.057*exp(-11.2*abs(p.y)));
    }
    light*=1.-exp(-sq(p.y/max(.0014,px))-sq(h/.0026));
    // The horizon picks up thin, moving, low-contrast lanes on its near side.
    vec4 track=textureLod(gas,vec2(p.x*.129-state.x*.016, .71),.6)-.5;
    float w=.0036+.0029*heat;
    float level=mix(p.y,p.y+h*.9,smoothstep(.012,.074,abs(h)));
    float sides=smoothstep(.48,1.31,abs(p.x));
    float hot=exp(-.24*sq(p.x))*(.38+.50*track.r+.28*track.b+.27*sides);
    float horizon=ridge(level,w*(1.+.29*track.g),px)*(1.+1.15*sides);
    horizon+=.061*ridge(level,w*4.7,px);
    horizon+=.058*ridge(level+.024+.003*track.g,w*1.32,px);
    light.x+=edge*hot*horizon*(2.49+4.21*heat);
    b = photonRadius;
    dir = critical/b;
    p = critical;
    // Higher windings gather into a narrow lensed rim. The filament's
    // visibility depends on velocity, angle, and foreground extinction.
    float ringPhase=bearing(dir.y,dir.x)/TAU+state.y/TAU-state.x*.015;
    vec4 sparks=textureLod(gas,vec2(ringPhase*3.,.15),clamp(log2(px*250.),0.,3.));
    float speed=.52-.47*dir.x*orbit.w;
    float source=.21+.47*sparks.r+.54*sparks.g+.49*sparks.b+1.28*pow(sparks.a,4.);
    float rimLight=.029+6.3*pow(speed,2.15)+.34*sq(h);
    float inner=sq(1.-.84*front.z)*(1.-.45*back.z);
    float beam=mix(rimLight*source,7.2+.41*source,heat)*inner*transmitted;
    // The luminous edge passes behind the foreground during a close pass.
    float columnDepth=-log(max(.00001,direct*innerEdge()));
    float contact=smoothstep(-.018,.026,columnDepth)*smoothstep(-.024,.025,-altitude);
    float overlap=smoothstep(.24,.80,state.w)*max(contact,smoothstep(.12,.25,-altitude));
    beam*=1.-.99998*overlap;
    float width=max(.00109,.21*px);
    float ring=ridge(b-1.,width,px)+.071*ridge(b-1.,width*3.8,px)
                 +.013*ridge(b-1.,width*11.,px);
    float flare=exp(-sq((dir.x+.95)/.22))*(1.-.56*abs(h));
    beam*=.83+.29*flare+.16*source;
    beam*=1.-.78*smoothstep(.30,.93,dir.x)*(1.-heat);
    float cool=.827*smoothstep(.13,.974,state.w);
    // Vary individual hotspots slowly along the orbit. Resolve their
    // tangential width analytically to avoid subpixel sparkling.
    float phase=bearing(dir.y,dir.x)/TAU+state.y/TAU-state.x*.0036;
    float arc=(phase+.0046*sin(TAU*phase*9.)+.0015*cos(TAU*phase*23.))*229.;
    float number=mod(floor(arc),229.);
    float seed=hash(vec2(number,3.));
    float tangent=(fract(arc)-.5+.44*(hash(vec2(number,5.))-.5))*TAU/229.;
    float offset=(seed-.5)*.0039+.0019*(hash(vec2(number,6.))-.5);
    float pulse=.65+.35*cos(.97*state.x+45.*seed);
    float point=ridge(tangent,.00079,px)*pulse*pow(seed,2.35);
    float spike=point*exp(-abs(b-1.-offset)/(.005+.019*seed));
    float tip=point*ridge(b-1.-offset,.0026,px);
    ring+= (.09*spike+2.8*tip)*(1.-.67*heat);
    light+=ring*beam*vec2(1.-cool,1.75*cool);
    if (b>1.04) light.x += .63*ember(p,b)*(1.-front.z)*(1.-back.z)*(1.-heat);
    float visibility=(1.-front.z)*(1.-back.z)*(1.-.92*heat)*(1.-.45*state.w);
    float stars=starfield(dir,b)*visibility;
    light.x+=.21*stars;
    smoke+=.87*stars;
    frag = encode(vec3(light,smoke));
  }`;

  const lowFinish = header + `
  uniform sampler2D src,b1,b2,b3,b4,b5,b6,b7;
  uniform vec4 grade;
  uniform vec2 displayPx;
  float bayer(vec2 p) {
    vec2 v=floor(mod(p,2.));
    return mod(v.x+v.y,2.)*.5+v.y*.25;
  }
  void main(){
    float heat=grade.x,dots=grade.y;
    vec3 core=decode(src,uv);
    vec3 halo=.06*decode(b1,uv)+.069*decode(b2,uv)+.083*decode(b3,uv)+.105*decode(b4,uv);
    vec3 broad=.122*decode(b5,uv)+.115*decode(b6,uv)+.080*decode(b7,uv);
    vec3 light=(core+halo*(.35+heat*.86))*grade.z;
    vec3 scatter=broad*(.19+1.03*heat)*grade.z;
    float energy=light.x+light.y/1.75;
    float tint=light.y/max(.00001,1.75*energy);
    vec3 fire=vec3(1.22,.343,.12)*pow(energy,.9)+vec3(0.,.008,.013)*sq(energy);
    vec3 ivory=vec3(1.21,.814,.534)*pow(energy,.84);
    vec3 neutral=vec3(.854,.823,.73)*pow(energy,.92);
    vec3 ice=vec3(.289,.786,1.87)*pow(energy,.925)+vec3(.046,.012,0.)*sq(energy);
    vec3 haze=mix(vec3(1.16,.398,.19),vec3(1.21,.886,.613),heat)*pow(scatter.x,.91);
    haze+=vec3(.20,.47,.91)*pow(scatter.y,.919);
    vec3 ash=vec3(.625,.683,.815)*pow(light.z+scatter.z,.87);
    vec3 surface=mix(mix(fire,ivory,heat),neutral,smoothstep(.035,.48,tint));
    surface=mix(surface,ice,smoothstep(.48,.98,tint));
    vec3 c=1.-exp(-surface-ash-haze);
    c*=mix(vec3(1.,.992,.964),vec3(1.,.958,.898),heat);
    float grain=hash(gl_FragCoord.xy)-.5;
    vec2 p=floor(vec2(uv.x,1.-uv.y)*displayPx);
    float threshold=bayer(p)+.25*bayer(p*.5)+.0625*bayer(p*.25)+.0078125;
    float peak=max(max(c.r,c.g),c.b);
    threshold=clamp(threshold+.036*(hash(p)-.5),.002,.998);
    float level=peak*3.+1.5-threshold;
    float dotsLuma=(floor(level)-1.+smoothstep(.417,.583,fract(level)))/3.;
    vec3 stipple=c*dotsLuma/max(.019,peak);
    c=mix(c,stipple,.56*pow(dots,1.65)*smoothstep(.0,.095,peak));
    float pattern=(.5-threshold)*(.23*dots)+grain*(.082+.026*dots);
    c=clamp(c+pattern*sqrt(max(vec3(0.),c*(1.-c))),0.,1.);
    vec3 base=vec3(.035,.034,.037);
    c=base+(1.-base)*c;
    frag=vec4(c+grain*.006,1.);
  }`;

  function createScene(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: false, powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('WebGL 2 unavailable');
    const programs = [], textures = [], targets = [];
    function shader(type, source) {
      const s = gl.createShader(type);
      gl.shaderSource(s,source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        gl.deleteShader(s);
        throw new Error(log);
      }
      return s;
    }
    function pass(source, uniforms, samplers) {
      const program = gl.createProgram();
      programs.push(program);
      for (const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,source]]) {
        const s = shader(type,code);
        gl.attachShader(program,s);
        gl.deleteShader(s);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      const result = {program};
      for (const name of uniforms) result[name] = gl.getUniformLocation(program,name);
      samplers.forEach((name,i)=>gl.uniform1i(gl.getUniformLocation(program,name),i));
      return result;
    }
    function bind(slot, texture) {
      gl.activeTexture(gl.TEXTURE0+slot);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    }
    function texture(repeat) {
      const tex = gl.createTexture();
      textures.push(tex);
      bind(0,tex);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,wrap);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,wrap);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,repeat ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      return tex;
    }
    function destroy() {
      for (const t of targets) gl.deleteFramebuffer(t.fb);
      for (const t of textures) gl.deleteTexture(t);
      for (const p of programs) gl.deleteProgram(p);
      targets.length = textures.length = programs.length = 0;
    }
    let wideRays, lowRays, blurPass, wideFilm, lowFilm, lookup, gas;
    try {
      lowRays = pass(lowTrace,['camera','orbit','state','px'],['rays','gas']);
      lowFilm = pass(lowFinish,['grade','displayPx'],['src','b1','b2','b3','b4','b5','b6','b7']);
      wideRays = pass(trace,['camera','orbit','state','px'],['rays','gas']);
      blurPass = pass(blur,[],['src']);
      wideFilm = pass(finish,['grade','displayPx','camera','fly','res','orbit','printMix'],['src','b1','b2','b3','b4','b5','b6','b7','flow']);
      lookup = texture(false);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,512,1536,0,gl.RG,gl.UNSIGNED_BYTE,geodesics(512,1536));
      gas = texture(true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,512,512,0,gl.RGBA,gl.UNSIGNED_BYTE,medium(512));
      gl.generateMipmap(gl.TEXTURE_2D);
      for (let i=0; i<8; ++i) {
        targets.push({fb:gl.createFramebuffer(),tex:texture(false),w:0,h:0});
      }
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.DITHER);
    } catch (e) { destroy(); throw e; }

    function target(t) {
      gl.bindFramebuffer(gl.FRAMEBUFFER,t.fb);
      gl.viewport(0,0,t.w,t.h);
    }
    function resize(w,h) {
      for (const t of targets) {
        t.w=w; t.h=h;
        bind(0,t.tex);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,t.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.tex,0);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer unavailable');
        w=Math.max(1,w>>1);
        h=Math.max(1,h>>1);
      }
    }
    function render(s, w, h, low, weight) {
      const rayPass=low ? lowRays : wideRays;
      const outPass=low ? lowFilm : wideFilm;
      const daylight=low ? 1 : Math.min(1,s.ivory/Math.max(.0001,1-s.special));
      if(daylight>.0001) {
        target(targets[0]);
        gl.useProgram(rayPass.program);
        bind(0,lookup);
        bind(1,gas);
        gl.uniform4f(rayPass.camera,s.cx,1-s.cy,s.w/s.h,s.r);
        gl.uniform4f(rayPass.orbit,Math.sin(s.roll),Math.cos(s.roll),Math.sin(s.tilt),Math.cos(s.tilt));
        gl.uniform4f(rayPass.state,s.t,s.yaw,s.heat,s.blue);
        gl.uniform1f(rayPass.px,1/(h*s.r));
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.useProgram(blurPass.program);
        for(let i=1;i<targets.length;++i){
          target(targets[i]);
          bind(0,targets[i-1].tex);
          gl.drawArrays(gl.TRIANGLES,0,3);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,w,h);
      gl.useProgram(outPass.program);
      for(let i=0;i<targets.length;++i) bind(i,targets[i].tex);
      if(!low) {
        bind(8,gas);
        gl.uniform2f(outPass.res,w,h);
        gl.uniform1f(outPass.printMix,s.printMix||0);
        gl.uniform4f(outPass.fly,s.passage,daylight,s.t,s.yaw);
        gl.uniform4f(outPass.orbit,Math.sin(s.roll),Math.cos(s.roll),Math.sin(s.tilt),Math.cos(s.tilt));
        gl.uniform4f(outPass.camera,s.cx,1-s.cy,s.w/s.h,s.r);
      }
      gl.uniform4f(outPass.grade,s.heat,s.dots,s.exposure,s.blue);
      const pixelSize = Math.max(1,Math.round(1.6*Math.min(w/s.w,h/s.h)));
      gl.uniform2f(outPass.displayPx,w/pixelSize,h/pixelSize);
      if(weight<1) {
        gl.enable(gl.BLEND);
        gl.blendColor(0,0,0,weight);
        gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA);
      }
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(weight<1)gl.disable(gl.BLEND);
    }

    function draw(s) {
      const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      if(!w || !h || gl.isContextLost() || !targets.length) return;
      if(targets[0].w!==w || targets[0].h!==h) resize(w,h);
      // A grazing view exposes the thinner, Doppler-shifted inner gas.
      // Reuse the existing targets during the short exposure transition.
      const x=Math.max(0,Math.min(1,(s.special-.228)/.57));
      const k=x*x*(3-2*x);
      if(k<1)render(s,w,h,false,1);
      if(k>0)render(s,w,h,true,k);
    }
    return {draw,destroy};
  }
  window.createScene=createScene;
})();
