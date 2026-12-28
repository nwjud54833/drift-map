import { FrameBudget } from "@/lib/motion/frame-budget";
import { gsap } from "@/lib/motion/gsap-config";

// Sparse three-dimensional lattice. Geometry is uploaded once; both passes use
// the same vertex buffer and camera. No texture downloads or per-frame arrays.
export function mountNet(host: HTMLElement, onFailure: () => void) {
  const hero = host.closest("section");
  if (!hero || typeof ResizeObserver === "undefined") throw new Error("Static sky");
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", {
    alpha: true, antialias: true, depth: false, powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) throw new Error("Use the static sky");
  const lose = gl.getExtension("WEBGL_lose_context");
  const program = gl.createProgram();
  const points = gl.createBuffer(), segments = gl.createBuffer();
  if (!program || !points || !segments) {
    gl.deleteBuffer(points); gl.deleteBuffer(segments); gl.deleteProgram(program);
    lose?.loseContext();
    throw new Error("No buffers");
  }
  const release = () => {
    gl.useProgram(null);
    gl.deleteBuffer(points); gl.deleteBuffer(segments);
    gl.deleteProgram(program);
    lose?.loseContext();
  };
  try {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) throw new Error("No shader");
      gl.shaderSource(s, src); gl.compileShader(s);
      gl.attachShader(program, s); gl.deleteShader(s);
    };
    shader(gl.VERTEX_SHADER, `
      attribute vec3 pos;
      uniform vec2 camera;
      uniform float time;
      varying float light;
      void main(){
        float z = pos.z + .08*sin(time + pos.x*3.);
        vec2 xy = pos.xy + vec2(.026*sin(time + pos.y*8.),.045*cos(time + pos.x*5.));
        xy += camera * (z+.2) * vec2(.05,.1);
        gl_Position=vec4(xy,0.,1.+z*.18);
        light=.76 - z*.44;
        gl_PointSize=5.*light;
      }`);
    shader(gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying float light;
      uniform bool dots;
      void main(){
        float alpha=.17*light;
        if(dots) alpha=light*(1.-smoothstep(.15,.5,length(gl_PointCoord-.5)));
        gl_FragColor=vec4(1.,1.,1.,alpha);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Unsupported shaders");
  } catch (error) { release(); throw error; }
  const vertices: number[] = [], edges: number[] = [];
  for (let i = 0; i < 54; i++) {
    const col = i % 9, row = Math.floor(i/9);
    vertices.push(-1.08 + col*.27 + .09*Math.sin(i*72), 1.08 - row*.45 + .19*Math.cos(i*19.7), .78*Math.sin(i*37.2));
    if (col) edges.push(i-1,i);
    if (row && i%4 !== 1) edges.push(i-9,i);
    if (row && col && i%3 === 1) edges.push(i-10,i);
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER,points);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,segments);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(edges),gl.STATIC_DRAW);
  const pos=gl.getAttribLocation(program,"pos");
  gl.vertexAttribPointer(pos,3,gl.FLOAT,false,0,0); gl.enableVertexAttribArray(pos);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const camera=gl.getUniformLocation(program,"camera"), time=gl.getUniformLocation(program,"time"), dots=gl.getUniformLocation(program,"dots");
  let tx=0,ty=0,x=0,y=0,clock=0,last=0,previous=0,running=false,disposed=false;
  const budget = new FrameBudget();
  const move = (e: PointerEvent) => {
    const r=hero.getBoundingClientRect();
    tx=2*(e.clientX-r.left)/r.width-1; ty=1-2*(e.clientY-r.top)/r.height;
  }
  function reset(){tx=ty=0;}
  const resizeCanvas = () => {
    const economy = budget.quality === "economy";
    const scale = economy ? .8 : 1.25;
    const width = Math.min(economy ? 880 : 1320, Math.round(host.clientWidth * scale));
    const height = Math.min(economy ? 420 : 620, Math.round(host.clientHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
  };
  const draw = (now: number) => {
    if (!running || disposed) return;
    const quality = budget.quality;
    const stamp = performance.now();
    if (previous) budget.sample(stamp - previous);
    previous = stamp;
    if (budget.quality === "static") { onFailure(); return; }
    if (quality !== budget.quality) resizeCanvas();
    if (now - last < 1 / (budget.quality === "economy" ? 18 : 32)) return;
    const dt = now-last;
    last=now;
    clock+=Math.min(dt,.06);
    x+=(tx-x)*.12; y+=(ty-y)*.12;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(camera,x,y); gl.uniform1f(time,clock*.32);
    gl.uniform1i(dots,0); gl.drawElements(gl.LINES,edges.length,gl.UNSIGNED_SHORT,0);
    gl.uniform1i(dots,1); gl.drawArrays(gl.POINTS,0,vertices.length/3);
  };
  const resize = new ResizeObserver(resizeCanvas);
  resize.observe(host);
  canvas.addEventListener("webglcontextlost",onFailure);
  host.appendChild(canvas);
  const pause=()=>{
    gsap.ticker.remove(draw); running=false;
    hero.removeEventListener("pointermove",move);
    hero.removeEventListener("pointerleave",reset);
  };
  return {
    play() {
      if (running || disposed) return;
      running=true; last=previous=0; budget.resetWindow(); gsap.ticker.add(draw);
      hero.addEventListener("pointermove",move,{passive:true});
      hero.addEventListener("pointerleave",reset);
    },
    pause,
    dispose() {
      if (disposed) return;
      disposed=true; pause(); resize.disconnect();
      canvas.removeEventListener("webglcontextlost",onFailure);
      canvas.remove(); release();
    },
  };
}
