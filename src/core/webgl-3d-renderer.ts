import type { Camera3DStyle } from '../shared/edit-project';
import type { CameraState } from '../shared/types';
import type { Quad } from './perspective';

export interface CinematicPlaneResult {
  /** 画布像素坐标，顺序为 [topLeft, topRight, bottomRight, bottomLeft] */
  quad: Quad;
  /** 相机在页面纹理上的可见范围 */
  uvRect: { u0: number; v0: number; u1: number; v1: number };
}

export interface ResolvedCinematicPose {
  blend?: number;
  rx: number;
  ry: number;
  rz: number;
  fovY: number;
  dofStrength: number;
  vignette: number;
  focusNormX: number;
  focusNormY: number;
  focusRadius: number;
}

const CAMERA_DIST = 2.6;
const NEAR_PLANE = 0.1;
const FAR_PLANE = 20.0;

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform mat4 u_mvp;
uniform mat4 u_modelView;
out vec2 v_uv;
out float v_depth;
void main() {
  vec4 world = vec4(a_pos, 0.0, 1.0);
  v_depth = (u_modelView * world).z;
  v_uv = a_uv;
  gl_Position = u_mvp * world;
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
in float v_depth;
uniform sampler2D u_page;
uniform vec2 u_resolution;
uniform float u_focusDepth;
uniform float u_dofGain;
uniform float u_dofMaxPx;
uniform float u_vignette;
uniform vec2 u_focusUv;
uniform float u_focusRadius;
uniform float u_planeAspect;
uniform float u_dofStrength;
out vec4 outColor;

const vec2 POISSON[12] = vec2[](
  vec2(-0.326,-0.406), vec2(-0.840,-0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621),
  vec2( 0.962,-0.195), vec2( 0.473,-0.480), vec2( 0.519, 0.767), vec2( 0.185,-0.893),
  vec2( 0.507, 0.064), vec2( 0.896, 0.412), vec2(-0.322,-0.933), vec2(-0.792,-0.598)
);

void main() {
  float radialDist = length((v_uv - u_focusUv) * vec2(u_planeAspect, 1.0));
  float radialFactor = smoothstep(u_focusRadius, max(u_focusRadius + 0.05, u_focusRadius * 2.4), radialDist);
  float depthFactor = clamp(abs(v_depth - u_focusDepth) * u_dofGain, 0.0, u_dofMaxPx);
  float radialBlur = radialFactor * u_dofStrength * u_dofMaxPx * 0.65;
  float blurPx = clamp(max(depthFactor * (0.35 + 0.65 * radialFactor), radialBlur), 0.0, u_dofMaxPx);
  vec3 color;
  if (blurPx < 0.75) {
    color = texture(u_page, v_uv).rgb;
  } else {
    vec2 texel = blurPx / u_resolution;
    color = texture(u_page, v_uv).rgb * 0.16;
    for (int i = 0; i < 12; i++) {
      color += texture(u_page, v_uv + POISSON[i] * texel).rgb * 0.07;
    }
  }
  vec2 suv = gl_FragCoord.xy / u_resolution;
  float d = length(suv - 0.5) * 1.41421356;
  float vig = 1.0 - u_vignette * smoothstep(0.35, 1.0, d) * 0.55;
  outColor = vec4(color * vig, 1.0);
}
`;

interface WebGLState {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  texture: WebGLTexture;
  uMvp: WebGLUniformLocation | null;
  uModelView: WebGLUniformLocation | null;
  uPage: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uFocusDepth: WebGLUniformLocation | null;
  uDofGain: WebGLUniformLocation | null;
  uDofMaxPx: WebGLUniformLocation | null;
  uVignette: WebGLUniformLocation | null;
  uFocusUv: WebGLUniformLocation | null;
  uFocusRadius: WebGLUniformLocation | null;
  uPlaneAspect: WebGLUniformLocation | null;
  uDofStrength: WebGLUniformLocation | null;
  onContextLost: (e: Event) => void;
}

let cachedState: WebGLState | null = null;
let availabilityChecked = false;
let availabilityResult = false;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function deg2rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** 列主序 4x4 矩阵乘法：A * B */
function multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[row] * b0 +
        a[4 + row] * b1 +
        a[8 + row] * b2 +
        a[12 + row] * b3;
    }
  }
  return out;
}

function translate(tx: number, ty: number, tz: number): Float32Array {
  return new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1,
  ]);
}

function rotX(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, 0, 0, 1,
  ]);
}

function rotY(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, 0, -s, 0,
    0, 1, 0, 0,
    s, 0, c, 0,
    0, 0, 0, 1,
  ]);
}

function rotZ(rad: number): Float32Array {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new Float32Array([
    c, s, 0, 0,
    -s, c, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
}

function perspective(fovYDeg: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1.0 / Math.tan(deg2rad(fovYDeg) / 2);
  const nf = 1.0 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function transformVec4(
  m: Float32Array,
  x: number,
  y: number,
  z: number,
  w: number
): [number, number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function ensureState(): WebGLState | null {
  if (cachedState) {
    if (cachedState.gl.isContextLost()) {
      disposeCinematicRenderer();
    } else {
      return cachedState;
    }
  }

  if (typeof document === 'undefined') {
    return null;
  }

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) return null;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const texture = gl.createTexture();
    if (!vao || !vbo || !texture) {
      if (vao) gl.deleteVertexArray(vao);
      if (vbo) gl.deleteBuffer(vbo);
      if (texture) gl.deleteTexture(texture);
      gl.deleteProgram(program);
      return null;
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const aPos = gl.getAttribLocation(program, 'a_pos');
    const aUv = gl.getAttribLocation(program, 'a_uv');
    const stride = 4 * Float32Array.BYTES_PER_ELEMENT;
    if (aPos >= 0) {
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, stride, 0);
    }
    if (aUv >= 0) {
      gl.enableVertexAttribArray(aUv);
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    }
    gl.bindVertexArray(null);

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const anisoExt =
      gl.getExtension('EXT_texture_filter_anisotropic') ||
      gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    if (anisoExt) {
      const maxAniso = Math.min(8, gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4);
      gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxAniso);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      disposeCinematicRenderer();
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);

    cachedState = {
      canvas,
      gl,
      program,
      vao,
      vbo,
      texture,
      uMvp: gl.getUniformLocation(program, 'u_mvp'),
      uModelView: gl.getUniformLocation(program, 'u_modelView'),
      uPage: gl.getUniformLocation(program, 'u_page'),
      uResolution: gl.getUniformLocation(program, 'u_resolution'),
      uFocusDepth: gl.getUniformLocation(program, 'u_focusDepth'),
      uDofGain: gl.getUniformLocation(program, 'u_dofGain'),
      uDofMaxPx: gl.getUniformLocation(program, 'u_dofMaxPx'),
      uVignette: gl.getUniformLocation(program, 'u_vignette'),
      uFocusUv: gl.getUniformLocation(program, 'u_focusUv'),
      uFocusRadius: gl.getUniformLocation(program, 'u_focusRadius'),
      uPlaneAspect: gl.getUniformLocation(program, 'u_planeAspect'),
      uDofStrength: gl.getUniformLocation(program, 'u_dofStrength'),
      onContextLost,
    };
    return cachedState;
  } catch {
    return null;
  }
}

export function isCinematic3DAvailable(): boolean {
  if (cachedState && !cachedState.gl.isContextLost()) {
    return true;
  }
  if (availabilityChecked) {
    return availabilityResult;
  }
  try {
    const state = ensureState();
    availabilityChecked = true;
    availabilityResult = Boolean(state);
    return availabilityResult;
  } catch {
    availabilityChecked = true;
    availabilityResult = false;
    return false;
  }
}

export function renderCinematicPlane(
  targetCtx: CanvasRenderingContext2D,
  pageCanvas: HTMLCanvasElement,
  camera: Pick<CameraState, 'x' | 'y' | 'scale'>,
  style: Camera3DStyle,
  paddingPx?: number,
  resolvedPose?: ResolvedCinematicPose
): CinematicPlaneResult | null {
  try {
    if (!targetCtx || !targetCtx.canvas || !pageCanvas) return null;
    const outWidth = targetCtx.canvas.width;
    const outHeight = targetCtx.canvas.height;
    const pageW = pageCanvas.width;
    const pageH = pageCanvas.height;
    if (outWidth <= 0 || outHeight <= 0 || pageW <= 0 || pageH <= 0) {
      return null;
    }

    const state = ensureState();
    if (!state) return null;

    const { canvas: glCanvas, gl } = state;
    if (glCanvas.width !== outWidth || glCanvas.height !== outHeight) {
      glCanvas.width = outWidth;
      glCanvas.height = outHeight;
    }

    // 1. 计算相机在页面纹理上的可见 UV 范围
    const s = Math.max(1, camera.scale || 1);
    const halfSpan = 0.5 / s;
    const u0 = clamp01(camera.x - halfSpan);
    const v0 = clamp01(camera.y - halfSpan);
    const u1 = clamp01(camera.x + halfSpan);
    const v1 = clamp01(camera.y + halfSpan);
    const uvRect = { u0, v0, u1, v1 };

    // 2. 构建模型、视图、投影矩阵
    const planeAspect = pageW / pageH;
    const outAspect = outWidth / outHeight;

    const baseRx = clamp(style.rotateX, -20, 20);
    const baseRy = clamp(style.rotateY, -25, 25);
    const baseRz = clamp(style.rotateZ, -12, 12);
    const rx = resolvedPose
      ? clamp(resolvedPose.rx, -30, 30)
      : clamp(style.dynamicFollow ? baseRx + (camera.y - 0.5) * 8 : baseRx, -30, 30);
    const ry = resolvedPose
      ? clamp(resolvedPose.ry, -35, 35)
      : clamp(style.dynamicFollow ? baseRy + (camera.x - 0.5) * 12 : baseRy, -35, 35);
    const rz = resolvedPose ? clamp(resolvedPose.rz, -20, 20) : clamp(baseRz, -20, 20);
    const fovY = clamp(resolvedPose ? resolvedPose.fovY : style.perspective, 30, 65);

    const model = multiply(
      rotX(deg2rad(rx)),
      multiply(rotY(deg2rad(ry)), rotZ(deg2rad(rz)))
    );
    const modelView = multiply(translate(0, 0, -CAMERA_DIST), model);
    const projection = perspective(fovY, outAspect, NEAR_PLANE, FAR_PLANE);
    const mvp = multiply(projection, modelView);

    // 3. 4 个局部角点 [tl, tr, br, bl] 投到 NDC，求 bbox 并做统一缩放 + 居中
    const halfW = planeAspect / 2;
    const halfH = 0.5;
    const localCorners: Array<[number, number]> = [
      [-halfW, halfH],  // tl
      [halfW, halfH],   // tr
      [halfW, -halfH],  // br
      [-halfW, -halfH], // bl
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [lx, ly] of localCorners) {
      const [cx, cy, , cw] = transformVec4(mvp, lx, ly, 0, 1);
      if (!Number.isFinite(cw) || Math.abs(cw) < 1e-6) return null;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      if (ndcX < minX) minX = ndcX;
      if (ndcX > maxX) maxX = ndcX;
      if (ndcY < minY) minY = ndcY;
      if (ndcY > maxY) maxY = ndcY;
    }

    const bw = maxX - minX;
    const bh = maxY - minY;
    if (!Number.isFinite(bw) || !Number.isFinite(bh) || bw < 1e-4 || bh < 1e-4) {
      return null;
    }

    const cxNdc = (minX + maxX) / 2;
    const cyNdc = (minY + maxY) / 2;
    const minDim = Math.min(outWidth, outHeight);
    const safePad = paddingPx !== undefined && paddingPx >= 0
      ? Math.min(paddingPx, Math.floor(minDim * 0.14))
      : Math.round(minDim * 0.06);
    const padRatio =
      paddingPx !== undefined && paddingPx >= 0
        ? clamp((paddingPx * 2) / minDim, 0, 0.30)
        : 0.12;
    const fillRatio = clamp(0.92 - padRatio, 0.66, 0.92);
    const targetFit = style.fullBleed
      ? Math.max(2 / bw, 2 / bh)
      : Math.min((2 * fillRatio) / bw, (2 * fillRatio) / bh);
    // Smoothly bridge exact 2D padded framing -> target 3D framing via blend to eliminate any 1-frame size pop
    const flatFillW = Math.max(10, outWidth - safePad * 2) / outWidth;
    const flatFillH = Math.max(10, outHeight - safePad * 2) / outHeight;
    const flatFit = Math.min((2 * flatFillW) / bw, (2 * flatFillH) / bh);
    const poseBlend = resolvedPose?.blend !== undefined ? clamp01(resolvedPose.blend) : 1;
    const fit = flatFit + (targetFit - flatFit) * poseBlend;

    const post = new Float32Array([
      fit, 0, 0, 0,
      0, fit, 0, 0,
      0, 0, 1, 0,
      -cxNdc * fit, -cyNdc * fit, 0, 1,
    ]);
    const mvp2 = multiply(post, mvp);

    // 投影后画布像素四边形 [tl, tr, br, bl]
    const quadPoints = localCorners.map(([lx, ly]) => {
      const [px, py, , pw] = transformVec4(mvp2, lx, ly, 0, 1);
      const ndcX = px / pw;
      const ndcY = py / pw;
      return {
        x: (ndcX * 0.5 + 0.5) * outWidth,
        y: (0.5 - ndcY * 0.5) * outHeight,
      };
    });
    const quad: Quad = [quadPoints[0], quadPoints[1], quadPoints[2], quadPoints[3]];

    // 4. 计算焦点深度与径向焦点 UV（支持鼠标/聚焦点实时追焦）
    const focusTexU = resolvedPose ? clamp01(resolvedPose.focusNormX) : clamp01(camera.x);
    const focusTexV = resolvedPose ? clamp01(resolvedPose.focusNormY) : clamp01(camera.y);
    const focusU = u1 > u0 ? clamp01((focusTexU - u0) / (u1 - u0)) : 0.5;
    const focusV = v1 > v0 ? clamp01((focusTexV - v0) / (v1 - v0)) : 0.5;
    const focusLocalX = (focusU - 0.5) * planeAspect;
    const focusLocalY = 0.5 - focusV;
    const [, , focusZ] = transformVec4(model, focusLocalX, focusLocalY, 0, 1);
    const focusDepth = focusZ - CAMERA_DIST;

    const effectiveDof = clamp(resolvedPose ? resolvedPose.dofStrength : style.dofStrength, 0, 1);
    const effectiveVignette = clamp(resolvedPose ? resolvedPose.vignette : style.vignette, 0, 1);
    const visibleSpan = Math.max(0.12, u1 - u0);
    const uvFocusRadius = clamp(resolvedPose ? resolvedPose.focusRadius : 0.24, 0.1, 0.45) * visibleSpan;

    // 5. 更新顶点缓冲（TRIANGLE_STRIP: bl, br, tl, tr）
    const vertices = new Float32Array([
      -halfW, -halfH, u0, v1, // bl
      halfW, -halfH, u1, v1,  // br
      -halfW, halfH, u0, v0,  // tl
      halfW, halfH, u1, v0,   // tr
    ]);

    gl.viewport(0, 0, outWidth, outHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(state.program);
    gl.bindVertexArray(state.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pageCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    if (state.uMvp) gl.uniformMatrix4fv(state.uMvp, false, mvp2);
    if (state.uModelView) gl.uniformMatrix4fv(state.uModelView, false, modelView);
    if (state.uPage) gl.uniform1i(state.uPage, 0);
    if (state.uResolution) gl.uniform2f(state.uResolution, outWidth, outHeight);
    if (state.uFocusDepth) gl.uniform1f(state.uFocusDepth, focusDepth);
    if (state.uDofGain) {
      gl.uniform1f(state.uDofGain, effectiveDof * outHeight * 0.09);
    }
    if (state.uDofMaxPx) {
      gl.uniform1f(state.uDofMaxPx, (22 * outHeight) / 1080);
    }
    if (state.uVignette) {
      gl.uniform1f(state.uVignette, effectiveVignette);
    }
    if (state.uFocusUv) {
      gl.uniform2f(state.uFocusUv, focusTexU, focusTexV);
    }
    if (state.uFocusRadius) {
      gl.uniform1f(state.uFocusRadius, uvFocusRadius);
    }
    if (state.uPlaneAspect) {
      gl.uniform1f(state.uPlaneAspect, planeAspect);
    }
    if (state.uDofStrength) {
      gl.uniform1f(state.uDofStrength, effectiveDof);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);

    // 6. 3D 悬浮卡片模式绘制底层阴影
    if (!style.fullBleed) {
      targetCtx.save();
      targetCtx.shadowColor = 'rgba(2, 6, 23, 0.55)';
      targetCtx.shadowBlur = Math.min(outWidth, outHeight) * 0.06;
      targetCtx.shadowOffsetY = Math.min(outWidth, outHeight) * 0.02;
      targetCtx.fillStyle = '#090d16';
      targetCtx.beginPath();
      targetCtx.moveTo(quad[0].x, quad[0].y);
      targetCtx.lineTo(quad[1].x, quad[1].y);
      targetCtx.lineTo(quad[2].x, quad[2].y);
      targetCtx.lineTo(quad[3].x, quad[3].y);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.restore();
    }

    // 7. 同一 JS 任务内立即合成到目标 2D 画布
    targetCtx.drawImage(glCanvas, 0, 0);

    // 8. 3D 悬浮卡片模式绘制描边
    if (!style.fullBleed) {
      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.moveTo(quad[0].x, quad[0].y);
      targetCtx.lineTo(quad[1].x, quad[1].y);
      targetCtx.lineTo(quad[2].x, quad[2].y);
      targetCtx.lineTo(quad[3].x, quad[3].y);
      targetCtx.closePath();
      targetCtx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      targetCtx.lineWidth = 1.5;
      targetCtx.stroke();
      targetCtx.restore();
    }

    return { quad, uvRect };
  } catch {
    return null;
  }
}

/** 仅供测试/上下文丢失恢复使用 */
export function disposeCinematicRenderer(): void {
  if (cachedState) {
    try {
      const { canvas, gl, program, vao, vbo, texture, onContextLost } = cachedState;
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      if (!gl.isContextLost()) {
        gl.deleteTexture(texture);
        gl.deleteBuffer(vbo);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      }
    } catch {
      // ignore disposal errors
    }
    cachedState = null;
  }
  availabilityChecked = false;
  availabilityResult = false;
}
