import type { Point } from "../activity";

type Segment = (a: Point, b: Point, strength: number) => void;
type Renderer = {
  begin: (w: number, h: number) => void;
  line: Segment;
  dispose: () => void;
};

// Shade only a narrow strip around each segment, even on a large display.
const vertex = `#version 300 es
uniform vec2 size;
uniform vec4 endpoints;
out vec2 local;
flat out float lengthPx;
void main(){
  vec2 delta=endpoints.zw-endpoints.xy;
  lengthPx=length(delta);
  vec2 along=delta/max(lengthPx,0.001);
  vec2 across=vec2(-along.y,along.x);
  local=vec2((gl_VertexID&1)==0 ? -10. : lengthPx+10., gl_VertexID<2 ? -10. : 10.);
  vec2 p=endpoints.xy+along*local.x+across*local.y;
  gl_Position=vec4(p/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in float lengthPx;
uniform float strength;
out vec4 color;
void main(){
  float d=length(vec2(local.x-clamp(local.x,0.,lengthPx),local.y));
  float core=1.-smoothstep(0.4*strength,2.4*strength+.3,d);
  float glow=.42*exp(-.065*d*d);
  float alpha=strength*max(core,glow);
  color=vec4(vec3(1.,.06+.13*core,.29)*alpha,alpha);
}`;

function gpu(canvas: HTMLCanvasElement): Renderer | undefined {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const size = gl.getUniformLocation(program, "size"),
    ends = gl.getUniformLocation(program, "endpoints"),
    fade = gl.getUniformLocation(program, "strength");
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  return {
    begin(w, h) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(size, w, h);
    },
    line(a, b, k) {
      gl.uniform4f(ends, a.x, a.y, b.x, b.y);
      gl.uniform1f(fade, k);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose: () => gl.deleteProgram(program),
  };
}
function basic(canvas: HTMLCanvasElement): Renderer | undefined {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  return {
    begin(w, h) {
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "#ff174b";
      ctx.lineCap = "round";
    },
    line(a, b, k) {
      ctx.globalAlpha = k;
      ctx.lineWidth = 3.6 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    },
    dispose: () => {},
  };
}

export function createTrail(host: HTMLElement) {
  let canvas = document.createElement("canvas");
  let renderer = gpu(canvas);
  function fallback() {
    renderer?.dispose();
    canvas = document.createElement("canvas");
    renderer = basic(canvas);
    canvas.dataset.renderer = "2d";
    host.replaceChildren(canvas);
  }
  if (!renderer) fallback();
  else {
    canvas.dataset.renderer = "webgl2";
    canvas.addEventListener("webglcontextlost", fallback, { once: true });
    host.append(canvas);
  }
  return {
    begin(w: number, h: number) {
      const ratio = Math.min(devicePixelRatio, 1.5);
      const width = Math.round(w * ratio),
        height = Math.round(h * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      renderer?.begin(w, h);
    },
    line: ((a, b, k) => renderer?.line(a, b, k)) as Segment,
    dispose() {
      canvas.removeEventListener("webglcontextlost", fallback);
      renderer?.dispose();
      canvas.remove();
    },
  };
}
