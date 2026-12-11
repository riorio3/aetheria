import type { AudioFrame } from '../audio/analyzer';
import type { PointerUniforms } from '../core/pointerField';
import type { RenderParams } from '../core/state';
import {
  COMPOSITE_FRAG_SHADER,
  FULLSCREEN_VERT_SHADER,
  PRESENT_FRAG_SHADER,
  WORLD_FRAG_SHADER,
} from './shaders';

export class WebGLUnsupportedError extends Error {
  constructor(message = 'WebGL2 is not supported in this browser.') {
    super(message);
    this.name = 'WebGLUnsupportedError';
  }
}

interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${log}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create WebGL program');
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`Program link failed: ${log}`);
  }
  return program;
}

const LISS_STEPS = 80;
const LISS_CHUNKS = 16;
const LISS_CHUNK_SIZE = 5;
const LISS_AABB_PAD = 0.19;
const DPR_TIERS = [0.85, 1.0, 1.25, 1.5, 2.0] as const;

export class AetheriaRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private vao!: WebGLVertexArrayObject;

  private worldProgram!: WebGLProgram;
  private compositeProgram!: WebGLProgram;
  private presentProgram!: WebGLProgram;

  private currentTarget: RenderTarget | null = null;
  private trailTargets: [RenderTarget | null, RenderTarget | null] = [null, null];
  private trailIndex = 0;

  // Cached uniform locations
  private uWorld: Record<string, WebGLUniformLocation | null> = {};
  private uComp: Record<string, WebGLUniformLocation | null> = {};
  private uPresentTex: WebGLUniformLocation | null = null;
  private uPresentPrism: WebGLUniformLocation | null = null;

  // Dynamic DPR (bidirectional with hysteresis) & smooth monotonic time / audio-phase accumulation
  private supportsHalfFloat = false;
  private contextLost = false;
  private dprTierIndex = DPR_TIERS.length - 1;
  private width = 1;
  private height = 1;
  private visualTime = 0;
  private audioPhase = 0;
  private lastPrismAmount = 0;
  private fpsAvg = 60;
  private lowFpsAccumSec = 0;
  private highFpsAccumSec = 0;
  private upscaleCooldownSec = 0;

  // Reusable flat typed arrays for uniform uploads (zero GC churn per frame)
  private paletteBuf = new Float32Array(15);
  private rippleBuf = new Float32Array(16);
  private lissPtsBuf = new Float32Array(LISS_STEPS * 4);
  private lissBounds1Buf = new Float32Array(LISS_CHUNKS * 4);
  private lissBounds2Buf = new Float32Array(LISS_CHUNKS * 4);

  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new WebGLUnsupportedError();
    }
    this.gl = gl;

    this.initPipeline();

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.currentTarget = null;
      this.trailTargets = [null, null];
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.initPipeline();
      this.resize(true);
    };
    this.canvas.addEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.resize(true);
  }

  private initPipeline(): void {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Unable to create VAO');
    this.vao = vao;
    // Enable HDR half-float FBOs when supported so bright highlights never clip before ACES
    this.supportsHalfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );

    this.worldProgram = createProgram(gl, FULLSCREEN_VERT_SHADER, WORLD_FRAG_SHADER);
    this.compositeProgram = createProgram(gl, FULLSCREEN_VERT_SHADER, COMPOSITE_FRAG_SHADER);
    this.presentProgram = createProgram(gl, FULLSCREEN_VERT_SHADER, PRESENT_FRAG_SHADER);

    const worldNames = [
      'uResolution',
      'uTime',
      'uWorldA',
      'uWorldB',
      'uBlend',
      'uFeel',
      'uLensWeights',
      'uAudio',
      'uAudioPhase',
      'uPalette',
      'uPointerPos',
      'uPointerVel',
      'uPointerEnergy',
      'uVortexPos',
      'uVortexCharge',
      'uRipples',
      'uLissPts',
      'uLissBounds1',
      'uLissBounds2',
    ];
    for (const name of worldNames) {
      this.uWorld[name] = gl.getUniformLocation(this.worldProgram, name);
    }

    const compNames = ['uCurrent', 'uPrev', 'uTrail', 'uPulse'];
    for (const name of compNames) {
      this.uComp[name] = gl.getUniformLocation(this.compositeProgram, name);
    }

    this.uPresentTex = gl.getUniformLocation(this.presentProgram, 'uTexture');
    this.uPresentPrism = gl.getUniformLocation(this.presentProgram, 'uPrism');
  }

  private createRenderTarget(w: number, h: number): RenderTarget {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) throw new Error('Unable to allocate framebuffer texture');

    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.supportsHalfFloat) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    // Verify FBO completeness; gracefully downgrade to RGBA8 if GPU lacks full RGBA16F FBO support
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && this.supportsHalfFloat) {
      this.supportsHalfFloat = false;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    }

    gl.clearColor(0.02, 0.025, 0.05, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return { fbo, tex };
  }

  private destroyTarget(target: RenderTarget | null): void {
    if (!target) return;
    this.gl.deleteFramebuffer(target.fbo);
    this.gl.deleteTexture(target.tex);
  }

  resize(force = false): void {
    if (this.contextLost) return;
    const dprCap = DPR_TIERS[this.dprTierIndex];
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const cssW = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const cssH = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const w = Math.max(2, Math.floor(cssW * dpr));
    const h = Math.max(2, Math.floor(cssH * dpr));

    if (!force && w === this.width && h === this.height && this.currentTarget) return;

    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;

    this.destroyTarget(this.currentTarget);
    this.destroyTarget(this.trailTargets[0]);
    this.destroyTarget(this.trailTargets[1]);

    this.currentTarget = this.createRenderTarget(w, h);
    this.trailTargets = [this.createRenderTarget(w, h), this.createRenderTarget(w, h)];
    this.trailIndex = 0;
  }

  resetFrameTiming(): void {
    this.lowFpsAccumSec = 0;
    this.highFpsAccumSec = 0;
  }

  getFps(): number {
    return Math.round(this.fpsAvg);
  }

  private presentTargetToScreen(target: RenderTarget, prismAmount: number): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.width, this.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.presentProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.uniform1i(this.uPresentTex, 0);
    gl.uniform1f(this.uPresentPrism, prismAmount);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  capturePng(): string {
    // Re-present the latest frame synchronously right before reading back so preserveDrawingBuffer can stay false
    const latest = this.trailTargets[this.trailIndex];
    if (!this.contextLost && latest) {
      this.presentTargetToScreen(latest, this.lastPrismAmount);
    }
    return this.canvas.toDataURL('image/png');
  }

  private updateLissajousBuffers(t: number, detail: number, sub: number, mid: number): void {
    const tau = Math.PI * 2;
    const freqX = 2 + Math.floor(detail * 3);
    const freqY = freqX + 1 + Math.floor(0.5 + 0.5 * Math.sin(t * 0.19));
    const r1 = 0.78 + 0.09 * sub;
    const r2 = 0.64 + 0.08 * mid;
    const wobbleAmp = 0.12 * (0.4 + mid * 0.8);
    const pts = this.lissPtsBuf;

    for (let i = 0; i < LISS_STEPS; i++) {
      const s = (i / LISS_STEPS) * tau;
      const wobble = wobbleAmp * Math.sin(s * 3 + t * 0.85);
      const o = i * 4;
      pts[o] = Math.sin(freqX * s + t * 0.72 + wobble) * r1;
      pts[o + 1] = Math.sin(freqY * s - t * 0.48) * r1;
      pts[o + 2] = Math.cos((freqX + 1) * s - t * 0.55) * r2;
      pts[o + 3] = Math.sin((freqY + 1) * s + t * 0.62 - wobble) * r2;
    }

    const b1 = this.lissBounds1Buf;
    const b2 = this.lissBounds2Buf;
    for (let c = 0; c < LISS_CHUNKS; c++) {
      const base = c * LISS_CHUNK_SIZE;
      let minX1 = 1e9;
      let minY1 = 1e9;
      let maxX1 = -1e9;
      let maxY1 = -1e9;
      let minX2 = 1e9;
      let minY2 = 1e9;
      let maxX2 = -1e9;
      let maxY2 = -1e9;

      // Include both endpoints of all LISS_CHUNK_SIZE segments in this chunk
      for (let j = 0; j <= LISS_CHUNK_SIZE; j++) {
        const idx = (base + j) % LISS_STEPS;
        const o = idx * 4;
        const x1 = pts[o];
        const y1 = pts[o + 1];
        const x2 = pts[o + 2];
        const y2 = pts[o + 3];
        if (x1 < minX1) minX1 = x1;
        if (y1 < minY1) minY1 = y1;
        if (x1 > maxX1) maxX1 = x1;
        if (y1 > maxY1) maxY1 = y1;
        if (x2 < minX2) minX2 = x2;
        if (y2 < minY2) minY2 = y2;
        if (x2 > maxX2) maxX2 = x2;
        if (y2 > maxY2) maxY2 = y2;
      }

      const bo = c * 4;
      b1[bo] = minX1 - LISS_AABB_PAD;
      b1[bo + 1] = minY1 - LISS_AABB_PAD;
      b1[bo + 2] = maxX1 + LISS_AABB_PAD;
      b1[bo + 3] = maxY1 + LISS_AABB_PAD;

      b2[bo] = minX2 - LISS_AABB_PAD;
      b2[bo + 1] = minY2 - LISS_AABB_PAD;
      b2[bo + 2] = maxX2 + LISS_AABB_PAD;
      b2[bo + 3] = maxY2 + LISS_AABB_PAD;
    }
  }

  render(
    params: RenderParams,
    audio: AudioFrame,
    pointer: PointerUniforms,
    dtSeconds: number
  ): void {
    if (this.contextLost) return;

    const dt = Math.min(Math.max(dtSeconds, 0.001), 0.1);
    const instFps = 1 / dt;
    this.fpsAvg += (instFps - this.fpsAvg) * 0.08;

    // Bidirectional adaptive DPR with hysteresis: drops smoothly under heavy GPU load,
    // and gently restores Retina crispness once FPS stays locked above 56!
    if (this.upscaleCooldownSec > 0) {
      this.upscaleCooldownSec = Math.max(0, this.upscaleCooldownSec - dt);
    }

    if (this.fpsAvg < 42 && this.dprTierIndex > 0) {
      this.lowFpsAccumSec += dt;
      this.highFpsAccumSec = 0;
      if (this.lowFpsAccumSec > 1.8) {
        this.dprTierIndex--;
        this.lowFpsAccumSec = 0;
        this.upscaleCooldownSec = 12.0;
        this.resize();
      }
    } else if (
      this.fpsAvg > 56 &&
      this.dprTierIndex < DPR_TIERS.length - 1 &&
      this.upscaleCooldownSec <= 0 &&
      (window.devicePixelRatio || 1) > DPR_TIERS[this.dprTierIndex]
    ) {
      this.highFpsAccumSec += dt;
      this.lowFpsAccumSec = 0;
      if (this.highFpsAccumSec > 5.0) {
        this.dprTierIndex++;
        this.highFpsAccumSec = 0;
        this.resize();
      }
    } else {
      this.lowFpsAccumSec = Math.max(0, this.lowFpsAccumSec - dt * 0.5);
      this.highFpsAccumSec = Math.max(0, this.highFpsAccumSec - dt * 0.5);
    }

    if (!this.currentTarget || !this.trailTargets[0] || !this.trailTargets[1]) {
      this.resize(true);
      if (!this.currentTarget || !this.trailTargets[0] || !this.trailTargets[1]) return;
    }

    // Smooth monotonic velocity integration: music fluidly glides flow & color forward with zero jitter!
    const speed =
      0.24 +
      params.feelY * 0.92 +
      audio.sub * 0.72 +
      audio.mid * 0.42 +
      audio.surge * 0.85;
    this.visualTime += dt * speed;
    this.audioPhase = (this.audioPhase + dt * (0.02 + audio.mid * 0.14 + audio.surge * 0.22)) % 1000;

    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.viewport(0, 0, this.width, this.height);

    // Pack palette stops & pointer ripples
    for (let i = 0; i < 5; i++) {
      this.paletteBuf[i * 3] = params.palette[i][0];
      this.paletteBuf[i * 3 + 1] = params.palette[i][1];
      this.paletteBuf[i * 3 + 2] = params.palette[i][2];
    }
    for (let i = 0; i < 4; i++) {
      const r = pointer.ripples[i];
      this.rippleBuf[i * 4] = r.x;
      this.rippleBuf[i * 4 + 1] = 1.0 - r.y; // Flip Y to GL texture space
      this.rippleBuf[i * 4 + 2] = r.age;
      this.rippleBuf[i * 4 + 3] = r.strength;
    }

    // PASS 1: Render live dual-world optical fusion into currentTarget
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.currentTarget.fbo);
    gl.useProgram(this.worldProgram);

    // Only precompute & upload Laser Lissajous polylines when World 8 is actively rendered
    const usesLissajousA = params.worldAIndex === 8;
    const usesLissajousB = params.blend > 0.004 && params.worldAIndex !== params.worldBIndex && params.worldBIndex === 8;
    if (usesLissajousA || usesLissajousB) {
      const detail = Math.min(1, Math.max(0, params.feelX + audio.mid * 0.14));
      const lissTime = usesLissajousA ? this.visualTime : this.visualTime * 1.02 + 5.3;
      this.updateLissajousBuffers(lissTime, detail, audio.sub, audio.mid);
      gl.uniform4fv(this.uWorld.uLissPts, this.lissPtsBuf);
      gl.uniform4fv(this.uWorld.uLissBounds1, this.lissBounds1Buf);
      gl.uniform4fv(this.uWorld.uLissBounds2, this.lissBounds2Buf);
    }

    gl.uniform2f(this.uWorld.uResolution, this.width, this.height);
    gl.uniform1f(this.uWorld.uTime, this.visualTime);
    gl.uniform1i(this.uWorld.uWorldA, params.worldAIndex);
    gl.uniform1i(this.uWorld.uWorldB, params.worldBIndex);
    gl.uniform1f(this.uWorld.uBlend, params.blend);
    gl.uniform2f(this.uWorld.uFeel, params.feelX, params.feelY);
    gl.uniform3f(
      this.uWorld.uLensWeights,
      params.lensWeights[0],
      params.lensWeights[1],
      params.lensWeights[2]
    );
    gl.uniform4f(this.uWorld.uAudio, audio.sub, audio.mid, audio.high, audio.surge);
    gl.uniform1f(this.uWorld.uAudioPhase, this.audioPhase);
    gl.uniform3fv(this.uWorld.uPalette, this.paletteBuf);

    gl.uniform2f(this.uWorld.uPointerPos, pointer.pos[0], 1.0 - pointer.pos[1]);
    gl.uniform2f(this.uWorld.uPointerVel, pointer.vel[0], -pointer.vel[1]);
    gl.uniform1f(this.uWorld.uPointerEnergy, pointer.energy);
    gl.uniform2f(this.uWorld.uVortexPos, pointer.vortexPos[0], 1.0 - pointer.vortexPos[1]);
    gl.uniform1f(this.uWorld.uVortexCharge, pointer.vortexCharge);
    gl.uniform4fv(this.uWorld.uRipples, this.rippleBuf);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 2: Liquid feedback trails -> nextTrail
    const prevTrail = this.trailTargets[this.trailIndex]!;
    const nextTrail = this.trailTargets[1 - this.trailIndex]!;

    gl.bindFramebuffer(gl.FRAMEBUFFER, nextTrail.fbo);
    gl.useProgram(this.compositeProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.currentTarget.tex);
    gl.uniform1i(this.uComp.uCurrent, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, prevTrail.tex);
    gl.uniform1i(this.uComp.uPrev, 1);

    const trailAmount = 0.08 + params.feelY * 0.20;
    const prismAmount =
      audio.surge * 0.95 +
      pointer.vortexCharge * 0.45 +
      audio.sub * 0.28 +
      params.lensWeights[2] * 0.55;
    this.lastPrismAmount = prismAmount;
    gl.uniform1f(this.uComp.uTrail, trailAmount);
    gl.uniform1f(this.uComp.uPulse, audio.pulse * (0.45 + params.feelX * 0.45) + audio.surge * 0.35);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 3: Single-pass ACES filmic tone map + chromatic prism + vignette -> screen
    this.presentTargetToScreen(nextTrail, prismAmount);

    this.trailIndex = 1 - this.trailIndex;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.destroyTarget(this.currentTarget);
    this.destroyTarget(this.trailTargets[0]);
    this.destroyTarget(this.trailTargets[1]);
    this.currentTarget = null;
    this.trailTargets = [null, null];
    if (!this.contextLost) {
      this.gl.deleteProgram(this.worldProgram);
      this.gl.deleteProgram(this.compositeProgram);
      this.gl.deleteProgram(this.presentProgram);
      this.gl.deleteVertexArray(this.vao);
    }
  }
}
