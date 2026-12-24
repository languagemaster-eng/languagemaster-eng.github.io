// The sky of the main page: a camera flies through clouds as the page scrolls.
// Plain WebGL. Without it the page keeps the gradient from style.css.
(() => {
  const canvas = document.getElementById('sky');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  const live = document.documentElement.classList;
  if (!gl) return;
  const files = document.currentScript.src.replace(/[^/]*$/, 'img/');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const FAR = -200; // the last scene repeats the first one this far away

  // ---------- small matrix kit (column-major, as WebGL wants) ----------
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const size = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
  const turn = (axis, a) => {
    const c = Math.cos(a), s = Math.sin(a);
    return new Float32Array(axis === 'x' ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : axis === 'y' ? [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1] : [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  };
  const lens = (fov, aspect, near, far) => { const f = 1 / Math.tan(fov / 2); return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]); };
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // ---------- three times of day: sky top, middle, horizon, cloud light, cloud shade ----------
  const DUSK = ['#16308f', '#5a59b5', '#ffab7d', '#fff0d6', '#4d4a9c'].map(rgb);
  const NIGHT = ['#071440', '#0b1e63', '#142f86', '#465ba8', '#111f58'].map(rgb);
  const DAWN = ['#7fa4ee', '#c4d4f8', '#ffe6d2', '#ffffff', '#a5b4e6'].map(rgb);

  // ---------- programs ----------
  function program(vertex, fragment) {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, 'precision mediump float;' + fragment]]) {
      const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const at = {}, u = {};
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i--;) { const { name } = gl.getActiveAttrib(p, i); at[name] = gl.getAttribLocation(p, name); }
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, at, u };
  }
  const sky = program('attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,.999,1.);}', `
    varying vec2 v;uniform vec3 top,mid,low;uniform float time,aspect,stars;
    float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    float fbm(vec2 p){return n(p)*.5+n(p*2.1+7.)*.27+n(p*4.4+3.)*.15+n(p*9.)*.08;}
    void main(){
      vec2 p=vec2(v.x*aspect,v.y);
      float paint=fbm(p*1.3+vec2(time*.01,0.))-.5,stroke=fbm(vec2(p.x*2.+p.y*3.,p.y*9.-p.x*4.))-.5;
      float y=v.y*.5+.5+paint*.55+stroke*.12;
      vec3 c=mix(low,mid,smoothstep(.12,.52,y));c=mix(c,top,smoothstep(.5,.95,y));
      vec2 g=floor(p*70.);float s=step(.996,h(g))*smoothstep(.5,.1,length(fract(p*70.)-.5));
      c+=s*stars*(.3+.25*sin(time*1.5+h(g+3.)*40.));
      gl_FragColor=vec4(c+(h(gl_FragCoord.xy)-.5)*.012,1.);}`);
  const cloud = program(`attribute vec2 a;uniform mat4 view;uniform vec4 spot;uniform float flip;varying vec2 v;varying float d;
    void main(){v=vec2(a.x*flip*.5+.5,.5-a.y*.5);vec4 p=view*vec4(spot.xyz+vec3(a.x*spot.w,a.y*spot.w*.625,0.),1.);d=p.w;gl_Position=p;}`, `
    varying vec2 v;varying float d;uniform sampler2D pic;uniform vec3 lit,shade,haze,warm;uniform float power;
    void main(){vec4 t=texture2D(pic,v);if(t.a<.01)discard;
      vec3 c=mix(shade,warm,smoothstep(.02,.52,t.r));c=mix(c,lit,smoothstep(.4,.95,t.r));c=mix(c,haze,smoothstep(14.,62.,d)*.6);
      float a=t.a*smoothstep(1.2,6.,d)*power;gl_FragColor=vec4(c*a,a);}`);
  const solid = program(`attribute vec3 a,normal,color;uniform mat4 view,model;varying vec3 n,c;varying float d;
    void main(){n=mat3(model)*normal;c=color;vec4 p=view*model*vec4(a,1.);d=p.w;gl_Position=p;}`, `
    varying vec3 n,c;varying float d;uniform vec3 lit,shade,haze;
    void main(){float glow=step(1.5,c.r);vec3 m=normalize(n);float l=clamp(dot(m,normalize(vec3(-.6,.45,.65)))*.6+.4,0.,1.);
      vec3 k=c*mix(mix(shade,vec3(1.),.25),mix(lit,vec3(1.),.4),l);k=mix(k,haze,smoothstep(14.,62.,d)*.35);gl_FragColor=vec4(mix(k,c-1.,glow),1.);}`);
  const paper = program(`attribute vec2 a;uniform mat4 view,model;uniform float side;varying vec2 v;varying vec3 n;varying float d;
    void main(){v=vec2(side>0.?a.x*.5+.5:.5-a.x*.5,1.-a.y);n=mat3(model)*vec3(0.,0.,1.);vec4 p=view*model*vec4(a.x*side,a.y-.5,-.12*a.x*a.x,1.);d=p.w;gl_Position=p;}`, `
    varying vec2 v;varying vec3 n;varying float d;uniform sampler2D pic;uniform vec3 lit,shade;uniform float power;
    void main(){vec4 t=texture2D(pic,v);if(t.a<.5)discard;
      vec3 m=normalize(n);float l=clamp(abs(dot(m,normalize(vec3(-.35,.75,.55)))),0.,1.);
      vec3 c=t.rgb*mix(mix(shade,vec3(1.),.45),mix(lit,vec3(1.),.65),smoothstep(.1,.85,l));
      float a=power*smoothstep(1.,3.,d);gl_FragColor=vec4(c*a,a);}`);
  const beam = program(`attribute vec2 a;uniform mat4 view,model;varying vec2 v;void main(){v=a;gl_Position=view*model*vec4(a.x,a.y*(.012+a.x*.13),0.,1.);}`, `
    varying vec2 v;uniform float power;void main(){float e=1.-abs(v.y);float a=pow(1.-v.x,1.6)*e*e*power;gl_FragColor=vec4(vec3(1.,.886,.5)*a,0.);}`);

  // ---------- shapes ----------
  const buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
  const quad = buffer([-1, -1, 1, -1, -1, 1, 1, 1]);
  const wedge = buffer([0, -1, 1, -1, 0, 1, 1, 1]);
  const wing = []; // a bent half of a card
  for (let i = 0; i < 8; i++) { const x = i / 8, z = x + 1 / 8; wing.push(x, 0, z, 0, x, 1, x, 1, z, 0, z, 1); }
  const half = buffer(wing);

  // the lighthouse of the app icon: a tower on an open book
  const mesh = [];
  const WHITE = [1, 1, 1], CORAL = rgb('#ff5c7a'), RAIL = rgb('#c9d6fa'), LAMP = [2, 1.92, 1.6];
  function ring(y0, r0, y1, r1, color) {
    const N = 40, slope = (r0 - r1) / (y1 - y0 || 1e-3);
    for (let i = 0; i < N; i++) {
      const p = [i, i + 1].map(k => [Math.cos(k / N * 2 * Math.PI), Math.sin(k / N * 2 * Math.PI)]);
      const at = (k, r, y) => mesh.push(p[k][0] * r, y, p[k][1] * r, p[k][0], slope, p[k][1], ...color);
      at(0, r0, y0); at(1, r0, y0); at(0, r1, y1); at(0, r1, y1); at(1, r0, y0); at(1, r1, y1);
    }
  }
  ring(0, .8, 1.15, .7, WHITE); ring(1.15, .7, 2.1, .62, CORAL); ring(2.1, .62, 3.3, .52, WHITE);
  ring(3.3, .52, 3.301, .86, RAIL); ring(3.3, .86, 3.5, .86, RAIL); ring(3.5, .86, 3.501, .4, RAIL);
  ring(3.5, .5, 4.4, .5, LAMP); ring(4.4, .78, 4.401, .5, CORAL); ring(4.4, .78, 5.3, 0, CORAL);
  for (const s of [-1, 1]) for (let i = 0; i < 14; i++) {
    const at = t => [s * t * 3.1, Math.sin(Math.min(1, t * 1.25) * Math.PI) * .42 - t * .12], [a, b] = [at(i / 14), at((i + 1) / 14)];
    const up = [(a[1] - b[1]) * s, Math.abs(b[0] - a[0]), 0], put = (p, z, y = 0, n = up) => mesh.push(p[0], p[1] + y, z, ...n, ...WHITE);
    for (const [p, z] of [[a, 1.9], [b, 1.9], [a, -1.9], [a, -1.9], [b, 1.9], [b, -1.9]]) put(p, z);
    const front = [0, -.3, 1];
    for (const [p, y] of [[a, 0], [b, 0], [a, -.38], [a, -.38], [b, 0], [b, -.38]]) put(p, 1.9, y, front);
  }
  const tower = buffer(mesh);

  // ---------- pictures ----------
  function texture(source) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  const WORDS = [['the sea', 'море'], ['to learn', 'учить'], ['light', 'свет'], ['island', 'остров'], ['a story', 'история'], ['to see', 'видеть'], ['wind', 'ветер'], ['star', 'звезда']];
  function card(words) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const x = c.getContext('2d');
    x.beginPath(); x.moveTo(60, 8); x.lineTo(964, 8); x.arcTo(1016, 8, 1016, 60, 52); x.lineTo(1016, 452); x.arcTo(1016, 504, 964, 504, 52); x.lineTo(60, 504); x.arcTo(8, 504, 8, 452, 52); x.lineTo(8, 60); x.arcTo(8, 8, 60, 8, 52);
    x.fillStyle = '#fff'; x.fill();
    x.fillStyle = '#dfe6f8'; x.fillRect(510, 8, 4, 496);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#09318d';
    x.font = '700 104px Manrope,sans-serif'; x.fillText(words[0], 258, 252, 440);
    x.font = '400 92px Manrope,sans-serif'; x.fillText(words[1], 766, 252, 440);
    return texture(c);
  }

  // ---------- where everything stands ----------
  let seed = 7;
  const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const clouds = [];
  const put = (x, y, z, w, wall) => clouds.push({ wall, x, y, z, w, pic: r() * 4 | 0, flip: r() < .5 ? 1 : -1, drift: r() * 6.3 });
  for (const at of [0, FAR]) {
    for (let i = 0; i < 46; i++) { const z = -13 - i * 1.05, w = 5 + r() * 5; put((r() * 2 - 1) * (7 - z * .62), -5.4 + z * .035 - r() * 1.6 + w * .1, at + z, w); } // the sea of clouds
    for (const [x, y, z, w] of [[-13, -.6, -24, 8], [14, .2, -27, 9], [-20, 5, -40, 9], [21, 7.5, -44, 9]]) put(x, y, at + z, w); // towers at the sides
    for (let i = 0; i < 12; i++) put((r() * 2 - 1) * 7, (r() * 2 - 1) * 4 - 1, at ? FAR + 12 + r() * 10 : -31 - r() * 8, 7 + r() * 4, true); // the wall the camera breaks through
  }
  for (let z = -50; z > -186; z -= 3.1) { // the night: clouds only at the edges, the middle is for the text
    const side = r() < .5 ? -1 : 1;
    if (r() < .55) put(side * (8.5 + r() * 5), (r() * 2 - 1) * 5, z, 4.5 + r() * 3.5); else put((r() * 2 - 1) * 10, (r() < .8 ? -1 : 1) * (6.6 + r() * 2), z, 5 + r() * 3);
  }
  clouds.sort((a, b) => a.z - b.z);
  const birds = [[-5.6, 3.2, -13, 1.35], [6.7, 2.7, -14, 1.5], [-6.6, -.7, -16, 1.4], [9.2, -.9, -18, 1.4], [-14.4, 2.9, -23, 1.3], [16.6, 8.6, -27, 1.25], [-15, -1.2, -25, 1.3], [17.4, .4, -27, 1.3]];

  const phone = [[-2.3, -.9, -14, 1.05], [2.7, -1.2, -15, 1.05], [-3.6, -2.7, -19, 1], [.2, -1.7, -22, 1]]; // the same on a narrow screen, around the text

  // ---------- scroll ----------
  const hero = document.getElementById('hero'), end = document.getElementById('end');
  let width = 0, height = 0, now = null, pointer = [0, 0], look = [0, 0], cards = [], pics = [];
  function target() { // 0…1 the first dive, 1…2 the night, 2…3 the way out
    const y = scrollY, h = innerHeight, a = hero.offsetHeight - h * .35, b = end.offsetTop - h, c = document.documentElement.scrollHeight - h;
    return y < a ? y / a : y < b ? 1 + (y - a) / (b - a) : 2 + clamp((y - b) / Math.max(1, Math.min(c - b, h * 1.5)));
  }
  let detail = 1, slow = 0; // a weak device gets a smaller picture, not a jerky one
  function fit() {
    const dpr = Math.min(devicePixelRatio || 1, innerWidth < 700 ? 1.75 : 1.5, 2400 / innerWidth) * detail;
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== width || h !== height) { canvas.width = width = w; canvas.height = height = h; gl.viewport(0, 0, w, h); }
  }

  const bind = (p, name, count, stride = 0, offset = 0) => { gl.enableVertexAttribArray(p.at[name]); gl.vertexAttribPointer(p.at[name], count, gl.FLOAT, false, stride, offset); };
  const palette = (p, day) => { gl.uniform3fv(p.u.lit, day[3]); gl.uniform3fv(p.u.shade, day[4]); if (p.u.warm) gl.uniform3fv(p.u.warm, mix(mix(day[4], day[3], .5), day[2], .45)); if (p.u.haze) gl.uniform3fv(p.u.haze, mix(day[1], day[2], .45)); };

  function draw(ms) {
    fit();
    const time = calm.matches ? 4 : ms / 1000, narrow = width / height < .8;
    const night = smooth(.5, .86, now), dawn = smooth(2.22, 2.6, now);
    const day = DUSK.map((c, i) => mix(mix(c, NIGHT[i], night), DAWN[i], dawn));
    const z = now < 1 ? -44 * now ** 1.5 : now < 2 ? -44 - 118 * (now - 1) : -162 - 38 * (1 - (3 - now) ** 2);
    const dive = Math.sin(clamp(now < 1 ? now : now > 2 ? now - 2 : 0) * Math.PI) * -1.6;
    const view = mul(lens(narrow ? 1.12 : .82, width / height, .5, 120), mul(turn('x', look[1] * .03 - .02), mul(turn('y', look[0] * .05), move(-look[0] * .5, -dive, -z))));

    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false);
    gl.useProgram(sky.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad); bind(sky, 'a', 2);
    gl.uniform3fv(sky.u.top, day[0]); gl.uniform3fv(sky.u.mid, day[1]); gl.uniform3fv(sky.u.low, day[2]);
    gl.uniform1f(sky.u.time, time); gl.uniform1f(sky.u.aspect, width / height); gl.uniform1f(sky.u.stars, night * (1 - dawn));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // the first lighthouse is behind the camera at night, the second one waits at the end
    const home = now < 1.5 ? 0 : FAR, seen = now < .8 || now > 2.1;
    const base = move(narrow ? 1.6 : 6.4, narrow ? -8.4 : -5.9, home - 24), large = size(1.12, 1.12, 1.12);
    gl.depthMask(true);
    if (seen) {
      gl.useProgram(solid.p); gl.bindBuffer(gl.ARRAY_BUFFER, tower);
      bind(solid, 'a', 3, 36); bind(solid, 'normal', 3, 36, 12); bind(solid, 'color', 3, 36, 24);
      gl.uniformMatrix4fv(solid.u.view, false, view); gl.uniformMatrix4fv(solid.u.model, false, mul(base, mul(turn('x', .16), large))); palette(solid, day);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 9);
    }

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (seen && cards.length) { // open cards that fly like birds
      gl.useProgram(paper.p); gl.bindBuffer(gl.ARRAY_BUFFER, half); bind(paper, 'a', 2);
      gl.uniformMatrix4fv(paper.u.view, false, view); palette(paper, day); gl.uniform1f(paper.u.power, 1);
      (narrow ? phone : canvas.clientHeight < 520 ? birds.map(b => [b[0] * 1.5, ...b.slice(1)]) : birds).forEach(([x, y, d, s], i) => {
        const t = time * .5 + i * 1.7, flap = .5 + Math.sin(time * (2.1 + i % 3 * .35) + i * 2) * .42;
        const px = x + Math.sin(t * .6) * (narrow ? .25 : .7), py = y + Math.sin(t) * .35 - Math.cos(time * 2.1 + i * 2) * .08;
        const body = mul(move(px, py, home + d), mul(turn('z', Math.sin(t * .6) * .16 - Math.sign(x) * .1), mul(turn('y', -Math.sign(x) * .3), mul(turn('x', -.5), size(s, s, s)))));
        gl.bindTexture(gl.TEXTURE_2D, cards[i % cards.length]);
        for (const side of [-1, 1]) { gl.uniform1f(paper.u.side, side); gl.uniformMatrix4fv(paper.u.model, false, mul(body, turn('y', -side * flap))); gl.drawArrays(gl.TRIANGLES, 0, 48); }
      });
    }
    gl.depthMask(false);

    if (seen) { // the light, under the clouds that are nearer
      gl.useProgram(beam.p); gl.bindBuffer(gl.ARRAY_BUFFER, wedge); bind(beam, 'a', 2); gl.uniformMatrix4fv(beam.u.view, false, view);
      const lamp = mul(base, move(0, 4.42, .55));
      const a = calm.matches ? .3 : Math.sin(time * .4) * .85; // never at the camera, the light would fill the screen
      for (const k of [0, Math.PI]) {
        const facing = Math.abs(Math.cos(a + k));
        gl.uniform1f(beam.u.power, (.75 + facing * .6) * (1 - dawn * .35)); gl.uniformMatrix4fv(beam.u.model, false, mul(lamp, mul(turn('y', a + k), mul(turn('z', .1), size(34, 34, 1))))); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    if (pics.length) {
      gl.useProgram(cloud.p); gl.bindBuffer(gl.ARRAY_BUFFER, quad); bind(cloud, 'a', 2); gl.uniformMatrix4fv(cloud.u.view, false, view); palette(cloud, day);
      let last = -1;
      for (const c of clouds) {
        const d = z - c.z;
        if (d < 1.2 || d > 66) continue;
        if (c.pic !== last) gl.bindTexture(gl.TEXTURE_2D, pics[(last = c.pic) % pics.length]);
        const squeeze = narrow && c.z < -48 && c.z > -188 && Math.abs(c.x) > 8 ? .62 : 1;
        gl.uniform4f(cloud.u.spot, c.x * squeeze + Math.sin(time * .06 + c.drift) * 1.1, c.y, c.z, c.w); gl.uniform1f(cloud.u.flip, c.flip);
        gl.uniform1f(cloud.u.power, (1 - smooth(50, 66, d)) * (c.wall && now < 1 ? smooth(.12, .5, now) : 1)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
  }

  // ---------- run ----------
  let asked = false, before = 0;
  const ask = () => { if (!asked && !document.hidden) { asked = true; requestAnimationFrame(frame); } };
  function frame(ms) {
    asked = false;
    const took = ms - before, step = clamp(took / 1000, 0, .05); before = ms;
    if (took < 200) slow = Math.max(0, slow + (took > 36 ? 1 : -1));
    if (slow > 45 && detail > .45) { detail *= .75; slow = 0; }
    const goal = target();
    now = now === null || calm.matches ? goal : now + (goal - now) * (1 - Math.exp(-step * 7));
    for (const i of [0, 1]) look[i] += (pointer[i] - look[i]) * (1 - Math.exp(-step * 3));
    draw(ms);
    if (!calm.matches) ask();
  }
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask);
  document.addEventListener('visibilitychange', ask); calm.addEventListener('change', ask);
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !calm.matches) pointer = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; });
  canvas.addEventListener('webglcontextlost', () => live.remove('live'));

  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  Promise.all([Promise.all([1, 2, 3, 4].map(n => load(`${files}cloud${n}.webp`).catch(() => null))), document.fonts.load('700 40px Manrope', 'Aя'), document.fonts.load('400 40px Manrope', 'Aя')])
    .then(([images]) => { pics = images.filter(Boolean).map(texture); cards = WORDS.map(card); live.add('live'); ask(); })
    .catch(console.error);
})();
