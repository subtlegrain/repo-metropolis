/** three.js renderer for a CityLayout: two InstancedMeshes (districts + towers), no per-file meshes. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildInstanceBuffers, pickBuilding, pickDistrict, MODE_NORMAL } from './lib/buffers';
import type { Building, CityLayout, District } from './lib/treemap';

const BG = new THREE.Color('#04060c');
const RISE = 1.1; // seconds each instance takes to rise

export type HoverInfo =
  | { kind: 'building'; index: number; building: Building }
  | { kind: 'district'; index: number; district: District }
  | null;

interface Tween {
  t: number;
  dur: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function makeMaterial(kind: 'building' | 'district', uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: kind === 'building' ? 0.55 : 0.85,
    metalness: kind === 'building' ? 0.12 : 0.05,
    envMapIntensity: kind === 'building' ? 0.14 : 0.08,
  });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uKind = { value: kind === 'building' ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uHover; uniform float uSelected;
        attribute float aDelay; attribute float aMode;
        varying float vMode; varying float vHi; varying float vSeed;
        varying vec3 vLocal; varying vec3 vLocalN; varying vec3 vSize;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          if (aMode > 1.5 && aMode < 2.5) vColor.rgb *= 0.11;
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float rise = clamp((uTime - aDelay) / ${RISE.toFixed(2)}, 0.0, 1.0);
        rise = 1.0 - pow(1.0 - rise, 4.0);
        rise = max(rise, 0.0001);
        transformed.y *= rise;
        if (aMode > 2.5) transformed *= 0.0;
        float iid = float(gl_InstanceID);
        vMode = aMode;
        vSeed = iid;
        vHi = (abs(iid - uHover) < 0.5 ? 1.0 : 0.0) + (abs(iid - uSelected) < 0.5 ? 2.0 : 0.0);
        vLocal = position;
        vLocalN = normal;
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz) * rise, length(instanceMatrix[2].xyz));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime; uniform float uKind; uniform vec2 uWin;
        varying float vMode; varying float vHi; varying float vSeed;
        varying vec3 vLocal; varying vec3 vLocalN; varying vec3 vSize;
        float rmHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float dimF = (vMode > 1.5) ? 0.08 : 1.0;
        if (uKind > 0.5) {
          vec3 baseCol = diffuseColor.rgb;
          // darker façades so language-coloured roofs and windows pop
          if (abs(vLocalN.y) < 0.5) diffuseColor.rgb *= mix(0.18, 0.55, vLocal.y * vLocal.y);
          // lit office windows on the façades
          if (abs(vLocalN.y) < 0.5) {
            float u = abs(vLocalN.x) > 0.5 ? vLocal.z * vSize.z : vLocal.x * vSize.x;
            float v = vLocal.y * vSize.y;
            vec2 cell = vec2(u / uWin.x, v / uWin.y);
            vec2 f = fract(cell);
            float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.78);
            float lit = step(0.72, rmHash(floor(cell) + vec2(vSeed * 0.731, vLocalN.x * 7.0 + vLocalN.z * 13.0)));
            float warm = rmHash(floor(cell) + 3.1 + vSeed);
            vec3 wc = mix(vec3(1.0, 0.74, 0.42), vec3(0.62, 0.8, 1.0), step(0.75, warm));
            float aa = 1.0 - smoothstep(0.3, 0.7, max(fwidth(cell.x), fwidth(cell.y)));
            float small = smoothstep(0.8, 2.2, min(vSize.x, vSize.z) / uWin.x);
            float pattern = mix(0.05, win * lit, aa);
            totalEmissiveRadiance += wc * pattern * small * 1.3 * dimF;
            // subtle ground-up gradient
            totalEmissiveRadiance += baseCol * 0.05 * vLocal.y * dimF;
          } else if (vLocalN.y > 0.5) {
            totalEmissiveRadiance += baseCol * 0.9 * dimF;
          }
          if (vMode > 0.5 && vMode < 1.5) totalEmissiveRadiance += baseCol * (0.75 + 0.35 * sin(uTime * 4.0)) + vec3(0.06);
          if (mod(vHi, 2.0) > 0.5) totalEmissiveRadiance += vec3(0.45) + baseCol * 0.8;
          if (vHi > 1.5) totalEmissiveRadiance += vec3(0.3) + baseCol * (1.0 + 0.8 * sin(uTime * 6.0));
        } else if (vLocalN.y > 0.5) {
          // neon kerb lines along district edges
          vec2 p = vec2((0.5 - abs(vLocal.x)) * vSize.x, (0.5 - abs(vLocal.z)) * vSize.z);
          float e = min(p.x, p.y);
          float w = max(fwidth(e) * 1.2, 0.12);
          float line = 1.0 - smoothstep(0.0, w, e);
          totalEmissiveRadiance += vec3(0.16, 0.42, 0.85) * line * 0.75;
        }`,
      );
  };
  return m;
}

function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CityView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  layout: CityLayout | null = null;
  onHover: (info: HoverInfo, x: number, y: number) => void = () => {};
  onClick: (info: HoverInfo) => void = () => {};
  onFrame: () => void = () => {};

  private uniforms = {
    uTime: { value: 0 },
    uHover: { value: -1 },
    uSelected: { value: -1 },
    uWin: { value: new THREE.Vector2(1.4, 2) },
  };
  private buildingMat = makeMaterial('building', this.uniforms);
  private districtMat = makeMaterial('district', this.uniforms);
  private buildings: THREE.InstancedMesh | null = null;
  private districts: THREE.InstancedMesh | null = null;
  private modeAttr: THREE.InstancedBufferAttribute | null = null;
  private modes: Float32Array | null = null;
  private riseEnd = 0;
  private tween: Tween | null = null;
  private pointer = new THREE.Vector2();
  private pointerClient = { x: 0, y: 0 };
  private pointerDirty = false;
  private pointerInside = false;
  private downAt: { x: number; y: number } | null = null;
  private hovered: HoverInfo = null;
  private raycaster = new THREE.Raycaster();
  private idleTimer = 0;
  private clock = new THREE.Clock();
  private dust: THREE.Points;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(host.clientWidth, host.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.scene.background = BG;
    this.scene.fog = new THREE.FogExp2(BG, 0.00052);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.14; // reflections only: keep the night dark
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 1, 9000);
    this.camera.position.set(1500, 1300, 1700);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 15;
    this.controls.maxDistance = 3200;
    this.controls.screenSpacePanning = false;
    this.controls.addEventListener('start', () => this.userActive());

    // lights: cool sky / warm key / blue rim
    this.scene.add(new THREE.HemisphereLight('#7f9fff', '#0a0c12', 0.3));
    const key = new THREE.DirectionalLight('#ffd6a8', 1.1);
    key.position.set(900, 1400, 500);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#4f7dff', 0.9);
    rim.position.set(-1000, 500, -900);
    this.scene.add(rim);
    this.scene.add(new THREE.AmbientLight('#1a2238', 0.25));

    // ground + under-city glow + faint grid
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(7000, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#05070d', roughness: 1, metalness: 0 }),
    );
    ground.position.y = -0.6;
    this.scene.add(ground);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: radialTexture('rgba(60,110,255,0.35)', 'rgba(0,0,0,0)'),
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      }),
    );
    glow.position.y = -0.4;
    this.scene.add(glow);
    const grid = new THREE.GridHelper(6000, 120, '#16233d', '#0e1628');
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.55;
    grid.position.y = -0.5;
    this.scene.add(grid);

    // drifting dust motes for depth
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 3600;
      pos[i * 3 + 1] = Math.random() * 900;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 3600;
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ color: '#7fa6ff', size: 2.2, sizeAttenuation: true, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.scene.add(this.dust);

    const el = this.renderer.domElement;
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerleave', () => {
      this.pointerInside = false;
      this.setHovered(null);
    });
    el.addEventListener('pointerdown', (e) => {
      this.downAt = { x: e.clientX, y: e.clientY };
      this.userActive();
    });
    el.addEventListener('pointerup', (e) => {
      if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) < 5 && e.button === 0) {
        this.pickNow();
        this.onClick(this.hovered);
      }
      this.downAt = null;
    });
    el.addEventListener('wheel', () => this.userActive(), { passive: true });
    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private userActive() {
    this.controls.autoRotate = false;
    this.tween = null;
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => (this.controls.autoRotate = true), 30000);
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private onPointerMove(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pointerClient = { x: e.clientX, y: e.clientY };
    this.pointerDirty = true;
    this.pointerInside = true;
  }

  /** Replace the current city. Rise animation restarts. */
  build(layout: CityLayout) {
    this.disposeCity();
    this.layout = layout;
    const bufs = buildInstanceBuffers(layout);
    const avgFoot = Math.sqrt((layout.size * layout.size) / Math.max(1, layout.buildings.length));
    this.uniforms.uWin.value.set(Math.max(0.8, avgFoot * 0.2), Math.max(1.1, avgFoot * 0.26));

    const mk = (b: typeof bufs.buildings, mat: THREE.Material, withModes: boolean) => {
      const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      geo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(b.delays, 1));
      const modes = new Float32Array(Math.max(1, b.count)).fill(MODE_NORMAL);
      const modeAttr = new THREE.InstancedBufferAttribute(modes, 1);
      modeAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aMode', modeAttr);
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, b.count));
      mesh.count = b.count;
      mesh.instanceMatrix.array.set(b.matrices);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, b.count) * 3), 3);
      mesh.instanceColor.array.set(b.colors);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
      if (withModes) {
        this.modeAttr = modeAttr;
        this.modes = modes;
      }
      return mesh;
    };
    this.districts = mk(bufs.districts, this.districtMat, false);
    this.buildings = mk(bufs.buildings, this.buildingMat, true);

    let maxDelay = 0;
    for (const d of bufs.buildings.delays) maxDelay = Math.max(maxDelay, d);
    this.riseEnd = maxDelay + RISE;
    this.uniforms.uTime.value = 0;
    this.uniforms.uHover.value = -1;
    this.uniforms.uSelected.value = -1;
    this.hovered = null;
    this.introCamera();
  }

  get rising(): boolean {
    return this.uniforms.uTime.value < this.riseEnd;
  }

  private introCamera() {
    const target = new THREE.Vector3(0, (this.layout?.maxHeight ?? 60) * 0.12, 0);
    const az = Math.atan2(this.camera.position.x, this.camera.position.z) + 0.5;
    const r = 1320;
    const to = new THREE.Vector3(Math.sin(az) * r, r * 0.72, Math.cos(az) * r);
    const from = to.clone().multiplyScalar(1.45);
    from.y *= 1.25;
    this.camera.position.copy(from);
    this.tween = { t: 0, dur: 3.4, fromPos: from, toPos: to, fromTarget: this.controls.target.clone(), toTarget: target };
    this.controls.autoRotate = true;
  }

  private flyTo(target: THREE.Vector3, dist: number, dur = 1.6) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 1);
    dir.normalize();
    const toPos = target.clone().add(dir.multiplyScalar(dist * 0.78)).add(new THREE.Vector3(0, dist * 0.62, 0));
    this.tween = { t: 0, dur, fromPos: this.camera.position.clone(), toPos, fromTarget: this.controls.target.clone(), toTarget: target };
    this.controls.autoRotate = false;
    window.clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => (this.controls.autoRotate = true), 30000);
  }

  flyToBuilding(index: number) {
    const b = this.layout?.buildings[index];
    if (!b) return;
    this.uniforms.uSelected.value = index;
    const dist = Math.min(900, Math.max(80, b.h * 3 + Math.max(b.w, b.d) * 3.5));
    this.flyTo(new THREE.Vector3(b.x, b.y0 + b.h * 0.55, b.z), dist);
  }

  flyToDistrict(index: number) {
    const d = this.layout?.districts[index];
    if (!d) return;
    const dist = Math.min(1600, Math.max(80, Math.max(d.w, d.d) * 1.15));
    this.flyTo(new THREE.Vector3(d.x, d.y0, d.z), dist);
  }

  home() {
    this.uniforms.uSelected.value = -1;
    const az = Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z);
    const r = 1320;
    this.tween = {
      t: 0, dur: 1.8, fromPos: this.camera.position.clone(), toPos: new THREE.Vector3(Math.sin(az) * r, r * 0.72, Math.cos(az) * r),
      fromTarget: this.controls.target.clone(), toTarget: new THREE.Vector3(0, (this.layout?.maxHeight ?? 60) * 0.12, 0),
    };
    this.controls.autoRotate = true;
  }

  setModes(modes: Float32Array) {
    if (!this.modes || !this.modeAttr) return;
    this.modes.set(modes.subarray(0, this.modes.length));
    this.modeAttr.needsUpdate = true;
    this.pointerDirty = true;
  }

  /** Hover a building from outside (e.g. list hover). */
  setExternalHover(index: number) {
    this.uniforms.uHover.value = index;
  }

  /** World → screen (CSS px). Null when behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number; dist: number } | null {
    const v = new THREE.Vector3(x, y, z);
    const dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, dist };
  }

  private setHovered(h: HoverInfo) {
    const prev = this.hovered;
    const same = prev?.kind === h?.kind && prev?.index === h?.index;
    this.hovered = h;
    this.uniforms.uHover.value = h?.kind === 'building' ? h.index : -1;
    this.renderer.domElement.style.cursor = h?.kind === 'building' ? 'pointer' : h?.kind === 'district' ? 'zoom-in' : '';
    if (!same || h) this.onHover(h, this.pointerClient.x, this.pointerClient.y);
  }

  private pickNow() {
    if (!this.layout || !this.pointerInside) return this.setHovered(null);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const o = this.raycaster.ray.origin;
    const d = this.raycaster.ray.direction;
    const origin: [number, number, number] = [o.x, o.y, o.z];
    const dir: [number, number, number] = [d.x, d.y, d.z];
    const bi = pickBuilding(origin, dir, this.layout.buildings, this.modes ?? undefined);
    if (bi >= 0) return this.setHovered({ kind: 'building', index: bi, building: this.layout.buildings[bi] });
    const di = pickDistrict(origin, dir, this.layout.districts);
    if (di > 0) return this.setHovered({ kind: 'district', index: di, district: this.layout.districts[di] });
    this.setHovered(null);
  }

  private frame() {
    const dt = Math.min(this.clock.getDelta(), 0.25);
    this.uniforms.uTime.value += dt;

    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = easeInOut(tw.t);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (tw.t >= 1) this.tween = null;
    }
    this.controls.update(dt);
    this.dust.rotation.y += dt * 0.004;

    if (this.pointerDirty && !this.rising && !this.downAt) {
      this.pointerDirty = false;
      this.pickNow();
    }
    this.onFrame();
    this.renderer.render(this.scene, this.camera);
  }

  private disposeCity() {
    for (const m of [this.buildings, this.districts]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.buildings = this.districts = null;
    this.modeAttr = null;
    this.modes = null;
  }
}
