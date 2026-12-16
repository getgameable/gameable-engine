/**
 * The particles drawn: the studio's shader (src/wait/shader.ts) on a canvas of its own over the page's picture, with
 * plain WebGL. The studio draws the same shader with three.js on a second canvas over the engine's; this page may not
 * import bare `three` (AGENTS.md hard rule 1), and the wait must be on screen before the engine's code has come, so it
 * is drawn by hand: one program, two buffers, one draw of points with the blending three.js gives a material with
 * premultiplied alpha. The shader is the stage's whole text; of what it can do this page uses the waiting cloud
 * alone, so everything else it asks for is told "nothing" (no shape to land on, no band, no looseness).
 */
import type { Cloud } from './cloud';
import { MATERIALISE } from './numbers';
import { FRAGMENT, VERTEX } from './shader';
import type { Frame } from './state';

const M = MATERIALISE;

/** What a draw needs beside the wait's own frame. */
export interface View {
  /** The camera: the world as it sees it, and its lens (4 x 4, column-major). */
  view: ArrayLike<number>;
  projection: ArrayLike<number>;
  /** The picture's height in CSS pixels, and the pixel ratio it is drawn at. */
  height: number;
  dpr: number;
  /** The page's clock, seconds. */
  time: number;
  /** What is behind the cloud is dark. */
  dark: boolean;
}

/** The particles' drawer. */
export interface Drawer {
  /** The state of its program, which may still be linking on the driver's thread. */
  status(): 'pending' | 'ready' | 'failed';
  /** Size the picture: CSS pixels and the pixel ratio. */
  resize(width: number, height: number, dpr: number): void;
  /** Draw one frame after the program is ready (clears first). */
  draw(frame: Frame, at: View): void;
  /** Let everything go. */
  dispose(): void;
}

const UNIFORMS = [
  'modelViewMatrix',
  'projectionMatrix',
  'uTime',
  'uEnergy',
  'uProgress',
  'uCloud',
  'uAlpha',
  'uGather',
  'uHasTargets',
  'uWhole',
  'uCentre',
  'uHalf',
  'uRadius',
  'uObject',
  'uBox',
  'uInvHalf',
  'uSize',
  'uPx',
  'uDpr',
  'uPxPerMetre',
  'uBase',
  'uAccent',
  'uAccent2',
  'uDark',
  'uClearR',
  'uOval',
  'uOvalLens',
  'uOvalInner',
  'uStream',
  'uStreamK',
  'uLoose',
] as const;

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * A drawer on a canvas.
 *
 * @param canvas The canvas (see-through, over the page's picture).
 * @param cloud The cloud: every particle's home and seeds.
 * @returns The drawer, or null where the browser gives no WebGL.
 */
export function createDrawer(canvas: HTMLCanvasElement, cloud: Cloud): Drawer | null {
  const attributes: WebGLContextAttributes = {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  };
  const gl: WebGL2RenderingContext | WebGLRenderingContext | null =
    canvas.getContext('webgl2', attributes) ?? canvas.getContext('webgl', attributes);
  if (!gl) return null;
  const shader = (type: number, source: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, VERTEX);
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  // the attributes at fixed places, so the program need not be asked for them
  gl.bindAttribLocation(program, 0, 'position');
  gl.bindAttribLocation(program, 1, 'aSeed');
  gl.bindAttribLocation(program, 2, 'aTarget');
  gl.bindAttribLocation(program, 3, 'aColor');
  gl.linkProgram(program);
  // made on the driver's own thread where the browser can (the studio waits for its program the same way: linked on
  // first use it held the page 0.7 s as the first cloud came up)
  const parallel = gl.getExtension('KHR_parallel_shader_compile') as {
    COMPLETION_STATUS_KHR: number;
  } | null;
  let linked: boolean | null = null;
  const at = new Map<string, WebGLUniformLocation | null>();
  const buffer = (data: Float32Array): WebGLBuffer | null => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  };
  const homes = buffer(cloud.homes);
  const seeds = buffer(cloud.seeds);
  let gone = false;

  const status = (): ReturnType<Drawer['status']> => {
    if (gone || gl.isContextLost()) return 'failed';
    if (linked !== null) return linked ? 'ready' : 'failed';
    if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR))
      return 'pending';
    linked = gl.getProgramParameter(program, gl.LINK_STATUS) as boolean;
    if (!linked) {
      console.warn(
        'the wait: its particles could not be made:',
        gl.getProgramInfoLog(program) ?? gl.getShaderInfoLog(vs) ?? gl.getShaderInfoLog(fs),
      );
      return 'failed';
    }
    for (const name of UNIFORMS) at.set(name, gl.getUniformLocation(program, name));
    return 'ready';
  };
  const u = (name: (typeof UNIFORMS)[number]): WebGLUniformLocation | null => at.get(name) ?? null;

  return {
    status,
    resize(width, height, dpr) {
      const w = Math.max(1, Math.round(width * dpr));
      const h = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    },
    draw(frame, view) {
      if (gone) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!frame.on) return;
      gl.useProgram(program);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, homes);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
      // no shape to land on: one value for every particle (never read: uHasTargets is 0)
      gl.disableVertexAttribArray(2);
      gl.vertexAttrib3f(2, 0, 0, 0);
      gl.disableVertexAttribArray(3);
      gl.vertexAttrib3f(3, 0, 0, 0);
      const b = frame.bounds;
      const c = view.dark ? M.colours.dark : M.colours.light;
      gl.uniformMatrix4fv(u('modelViewMatrix'), false, view.view as Float32Array);
      gl.uniformMatrix4fv(u('projectionMatrix'), false, view.projection as Float32Array);
      gl.uniform1f(u('uTime'), view.time % 3600);
      gl.uniform1f(u('uEnergy'), frame.energy);
      gl.uniform1f(u('uProgress'), 0);
      gl.uniform1f(u('uCloud'), frame.cloud);
      gl.uniform1f(u('uAlpha'), frame.alpha);
      gl.uniform1f(u('uGather'), 0);
      gl.uniform1f(u('uHasTargets'), 0);
      gl.uniform1f(u('uWhole'), 0);
      gl.uniform3f(u('uCentre'), b.centre[0], b.centre[1], b.centre[2]);
      gl.uniform3f(u('uHalf'), b.half[0], b.half[1], b.half[2]);
      gl.uniform1f(u('uRadius'), b.radius);
      gl.uniformMatrix4fv(u('uObject'), false, IDENTITY);
      gl.uniform4f(u('uBox'), 0, 0, 0, 1);
      gl.uniform3f(u('uInvHalf'), 1, 1, 1);
      gl.uniform1f(u('uSize'), frame.size);
      gl.uniform2f(u('uPx'), M.size.subjectPx[0], M.size.subjectPx[1]);
      gl.uniform1f(u('uDpr'), view.dpr);
      // pixels a metre covers at one metre's depth
      gl.uniform1f(u('uPxPerMetre'), 0.5 * view.height * view.projection[5]);
      gl.uniform3f(u('uBase'), c.base[0], c.base[1], c.base[2]);
      gl.uniform3f(u('uAccent'), c.accent[0], c.accent[1], c.accent[2]);
      gl.uniform3f(u('uAccent2'), c.accent2[0], c.accent2[1], c.accent2[2]);
      gl.uniform1f(u('uDark'), view.dark ? 1 : 0);
      // a place's rules: never on for a character
      gl.uniform1f(u('uClearR'), 0);
      gl.uniform4f(u('uOval'), 0, 1, 1, 0);
      gl.uniform4f(u('uOvalLens'), 1, 1, 0, 0);
      gl.uniform1f(u('uOvalInner'), 0.2);
      // the band and the looseness of a shape that stands: never on
      gl.uniform4f(u('uStream'), 0, 0, 1, -1);
      gl.uniform4f(u('uStreamK'), 0.3, 0.45, 1.3, 0);
      gl.uniform4f(u('uLoose'), 0, 0, 0, 0);
      gl.drawArrays(gl.POINTS, 0, Math.min(frame.count, cloud.max));
    },
    dispose() {
      if (gone) return;
      gone = true;
      for (const b of [homes, seeds]) if (b) gl.deleteBuffer(b);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
