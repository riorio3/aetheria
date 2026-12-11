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

export class AetheriaRenderer {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private vao: WebGLVertexArrayObject;

  private worldProgram: WebGLProgram;
  private compositeProgram: WebGLProgram;
  private presentProgram: WebGLProgram;

  private currentTarget: RenderTarget | null = null;
  private trailTargets: [RenderTarget | null, RenderTarget | null] = [null, null];
  private trailIndex = 0;

  // Cached uniform locations
  private uWorld: Record<string, WebGLUniformLocation | null> = {};
  private uComp: Record<string, WebGLUniformLocation | null> = {};
  private uPresentTex: WebGLUniformLocation | null = null;
  private uPresentPrism: WebGLUniformLocation | null = null;

  // Dynamic DPR & smooth monotonic time / audio-phase accumulation
  private supportsHalfFloat = false;
  private dprCap = 2.0;
  private width = 1;
  private height = 1;
  private visualTime = 0;
  private audioPhase = 0;
  private fpsAvg = 60;
  private lowFpsAccumSec = 0;

  // Reusable flat typed arrays for uniform uploads (zero GC churn per frame)
  private paletteBuf = new Float32Array(15);
  private rippleBuf = new Float32Array(16);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new WebGLUnsupportedError();
    }
    this.gl = gl;

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Unable to create VAO');
    this.vao = vao;
    // Enable HDR half-float FBOs when supported so bright highlights never clip before ACES
    this.supportsHalfFloat = Boolean(gl.getExtension('EXT_color_buffer_float'));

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
    this.resize();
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

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    const cssW = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const cssH = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const w = Math.max(2, Math.floor(cssW * dpr));
    const h = Math.max(2, Math.floor(cssH * dpr));

    if (w === this.width && h === this.height && this.currentTarget) return;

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

  getFps(): number {
    return Math.round(this.fpsAvg);
  }

  capturePng(): string {
    return this.canvas.toDataURL('image/png');
  }

  render(
    params: RenderParams,
    audio: AudioFrame,
    pointer: PointerUniforms,
    dtSeconds: number
  ): void {
    const dt = Math.min(Math.max(dtSeconds, 0.001), 0.1);
    const instFps = 1 / dt;
    this.fpsAvg += (instFps - this.fpsAvg) * 0.08;

    // Gentle automatic DPR scaling if sustained FPS < 45
    if (this.fpsAvg < 44 && this.dprCap > 1.0) {
      this.lowFpsAccumSec += dt;
      if (this.lowFpsAccumSec > 2.5) {
        this.dprCap = this.dprCap > 1.35 ? 1.25 : 1.0;
        this.lowFpsAccumSec = 0;
        this.resize();
      }
    } else {
      this.lowFpsAccumSec = Math.max(0, this.lowFpsAccumSec - dt * 0.5);
    }

    if (!this.currentTarget || !this.trailTargets[0] || !this.trailTargets[1]) {
      this.resize();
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.currentTarget!.fbo);
    gl.useProgram(this.worldProgram);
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

    // PASS 2: Liquid feedback trails + chromatic prism bloom + ACES tone map -> nextTrail
    const prevTrail = this.trailTargets[this.trailIndex]!;
    const nextTrail = this.trailTargets[1 - this.trailIndex]!;

    gl.bindFramebuffer(gl.FRAMEBUFFER, nextTrail.fbo);
    gl.useProgram(this.compositeProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.currentTarget!.tex);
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
    gl.uniform1f(this.uComp.uTrail, trailAmount);
    gl.uniform1f(this.uComp.uPulse, audio.pulse * (0.45 + params.feelX * 0.45) + audio.surge * 0.35);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 3: Single-pass ACES filmic tone map + chromatic prism + vignette -> screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.presentProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, nextTrail.tex);
    gl.uniform1i(this.uPresentTex, 0);
    gl.uniform1f(this.uPresentPrism, prismAmount);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.trailIndex = 1 - this.trailIndex;
  }

  dispose(): void {
    this.destroyTarget(this.currentTarget);
    this.destroyTarget(this.trailTargets[0]);
    this.destroyTarget(this.trailTargets[1]);
    this.gl.deleteProgram(this.worldProgram);
    this.gl.deleteProgram(this.compositeProgram);
    this.gl.deleteProgram(this.presentProgram);
    this.gl.deleteVertexArray(this.vao);
  }
}
