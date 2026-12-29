import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { evaluate } from '../core/expr';
import { drawDisplay, norm, nudge, show, snap } from '../core/control';
import type { P2, Pose } from '../core/film';
import type { Control, Part, Pkg, Scalar, SimResult, State, Variable, Vec3, Wire } from '../core/types';

export interface SceneEvents {
  control(variable: string, value: Scalar): void;
  wires(w: Wire[]): void;
  place(p: Record<string, string>): void;
  hint(text: string): void;
  fail(e: Error): void;
}
type Hit = { kind: 'control' | 'terminal' | 'slot' | 'component' | 'wire'; id: string; index?: number };
const RAD = Math.PI / 180;
const WIRES = ['#d23b33', '#2c2f36', '#2a6fd6', '#e0a21b', '#2c9a5b', '#8a4bd0', '#e06a1b', '#5d6673'];
const MAT: Record<string, Partial<THREE.MeshPhysicalMaterialParameters>> = {
  plastic: { roughness: 0.48, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.6 }, metal: { roughness: 0.28, metalness: 0.95 },
  rubber: { roughness: 0.92, metalness: 0 }, glass: { roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1 },
  wood: { roughness: 0.72, metalness: 0 }, paint: { roughness: 0.6, metalness: 0 }, copper: { roughness: 0.32, metalness: 0.9 }, ceramic: { roughness: 0.38, metalness: 0, clearcoat: 0.3 },
};

export class LabScene {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam: THREE.PerspectiveCamera; private orbit: OrbitControls;
  private byId = new Map<string, THREE.Object3D>(); private pickables: THREE.Object3D[] = [];
  private controls = new Map<string, Control>(); private vars: Map<string, Variable>;
  private screens: { source: string; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number; last?: unknown }[] = [];
  private movers: { o: THREE.Object3D; base: THREE.Vector3; rot: THREE.Euler; m: { target: string; value: string }[] }[] = [];
  private comps = new Map<string, THREE.Object3D>(); private homes = new Map<string, THREE.Vector3>();
  private wireGroup = new THREE.Group(); private mats = new Map<string, THREE.Material>();
  private hoverHit: Hit | null = null;
  private state: State = {}; private wires: Wire[] = []; private placements: Record<string, string> = {};
  private picked: Hit | null = null; private hover: THREE.Object3D | null = null;
  private drag: { c: Control; v: Variable; x: number; y: number; start: Scalar; moved: boolean; dir?: THREE.Vector2 } | null = null;
  /** 당겼다 놓기: 당긴 반대쪽으로 출발한다. rest는 당기기 전 자리다. */
  private launchers = new Map<string, { c: Control; o: THREE.Object3D; rest: THREE.Vector3; arrow: THREE.Group }>();
  private pull: { id: string; from: THREE.Vector3; plane: THREE.Plane; moved: boolean; x: number; y: number; off: THREE.Vector3; back?: number; full?: THREE.Vector3; speed: number } | null = null;
  private outputs: SimResult['outputs'] = {};
  private raf = 0; private dirty = true; private tween: { t: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null; /** 누르느라 멈춘 시점 이동. 놓으면 이어 가고, 끌어서 시점을 돌렸으면 그만둔다. */ private rest: LabScene['tween'] = null;
  private ro: ResizeObserver; private wireKey = ''; private last = 0; private urls: string[] = []; private closed = false;
  private down: { x: number; y: number; hit: Hit | null } | null = null;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';

  constructor(private el: HTMLElement, private pkg: Pkg, private ev: SceneEvents) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.02;
    const cv = this.r.domElement; cv.setAttribute('aria-hidden', 'true'); cv.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none'; el.appendChild(cv);
    const pm = new THREE.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.55; pm.dispose();
    this.scene.background = new THREE.Color(pkg.scene.background ?? '#cfd9e6'); this.scene.fog = new THREE.Fog(this.scene.background as THREE.Color, 150, 420);
    this.cam = new THREE.PerspectiveCamera(36, 1, 0.5, 900);
    this.orbit = new OrbitControls(this.cam, cv); Object.assign(this.orbit, { enableDamping: !this.reduced, dampingFactor: 0.12, maxPolarAngle: Math.PI * 0.495, minDistance: 8, maxDistance: 260 });
    this.orbit.addEventListener('change', () => { this.dirty = true; }); this.orbit.addEventListener('start', () => { this.chose = performance.now(); });
    const sun = new THREE.DirectionalLight('#fff6e8', 2.3); sun.position.set(-34, 78, 52); sun.castShadow = true;
    const b = pkg.scene.bench?.size ?? [120, 70], S = Math.max(...b) * 0.6; Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 5, far: 260 });
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; sun.shadow.radius = 4;
    const fill = new THREE.DirectionalLight('#bcd6ff', 0.5); fill.position.set(60, 40, 10); this.scene.add(sun, fill, this.wireGroup);
    this.vars = new Map(pkg.experiment.variables.map(v => [v.id, v])); pkg.interaction.controls.forEach(c => this.controls.set(c.part, c));
    this.bench(b, pkg.scene.bench?.color ?? '#8d7257');
    pkg.scene.parts.forEach(p => this.scene.add(this.build(p)));
    for (const c of pkg.scene.components ?? []) {
      const g = new THREE.Group(); c.parts.forEach(p => g.add(this.build(p))); g.position.set(...c.home); this.homes.set(c.id, g.position.clone());
      const box = new THREE.Box3().setFromObject(g).expandByScalar(0.35), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()).sub(g.position);
      const pick = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), this.ghost()); pick.position.copy(mid); this.tag(pick, { kind: 'component', id: c.id }); g.add(pick);
      this.comps.set(c.id, g); this.scene.add(g);
    }
    for (const c of pkg.interaction.controls) if (c.gesture === 'slide') this.byId.get(c.part)?.traverse(q => { if ((q as THREE.Mesh).geometry && !q.userData.hit) this.tag(q, { kind: 'control', id: c.part }); });
    for (const c of pkg.interaction.controls) if (c.gesture === 'launch') {
      const o = this.byId.get(c.part); if (!o) continue; const arrow = new THREE.Group(), m = this.cached('arrow', () => new THREE.MeshBasicMaterial({ color: '#ffb020' }));
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 0.5), m), tip = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.8, 20), m); tip.rotation.z = -Math.PI / 2; shaft.name = 'shaft'; tip.name = 'tip'; arrow.add(shaft, tip); arrow.visible = false; this.scene.add(arrow);
      this.launchers.set(c.part, { c, o, rest: o.position.clone(), arrow });
    }
    const v0 = pkg.scene.views[0]; this.cam.position.set(...v0.position); this.orbit.target.set(...v0.target);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    cv.addEventListener('pointerdown', this.onDown, true); cv.addEventListener('pointermove', this.onMove); cv.addEventListener('pointerleave', this.onLeave); cv.addEventListener('pointerup', this.onUp); cv.addEventListener('pointercancel', this.onUp);
    cv.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!this.closed) ev.fail(new Error('그래픽 장치 연결이 끊겼습니다.')); });
    document.fonts?.ready.then(() => { this.screens.forEach(s => (s.last = undefined)); this.dirty = true; });
    this.loop(0);
  }

  private ghost() { return this.cached('ghost', () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); }
  private cached<T extends THREE.Material>(k: string, f: () => T): T { let m = this.mats.get(k); if (!m) this.mats.set(k, (m = f())); return m as T; }
  private mat(color = '#8b95a3', kind = 'plastic') { return this.cached(`${kind}${color}`, () => new THREE.MeshPhysicalMaterial({ color, ...MAT[kind] })); }
  private tag(o: THREE.Object3D, hit: Hit) { o.userData.hit = hit; this.pickables.push(o); }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material) { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; }

  private bench([w, d]: number[], color: string) {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const x = c.getContext('2d')!; x.fillStyle = color; x.fillRect(0, 0, 2048, 1024);
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) { const y = rnd() * 1024, a = rnd(); x.strokeStyle = a > 0.5 ? `rgba(40,24,10,${0.03 + rnd() * 0.07})` : `rgba(255,235,205,${0.02 + rnd() * 0.06})`; x.lineWidth = 0.6 + rnd() * 2; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(700, y + (rnd() - 0.5) * 26, 1400, y + (rnd() - 0.5) * 26, 2048, y + (rnd() - 0.5) * 12); x.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const top = this.mesh(new RoundedBoxGeometry(w, 3, d, 3, 0.7), this.cached('bench', () => new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.5 }))); top.position.y = -1.5;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(500, 48), new THREE.MeshStandardMaterial({ color: '#b6c2d1', roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -72; this.scene.add(top, floor);
  }
  private label(text: string, size: number, color: string) {
    const px = 96, c = document.createElement('canvas'), x = c.getContext('2d')!, font = `600 ${px}px "Pretendard Variable", Pretendard, sans-serif`;
    x.font = font; const w = Math.ceil(x.measureText(text).width) + 16; c.width = w; c.height = px * 1.35;
    const paint = () => { x.clearRect(0, 0, c.width, c.height); x.font = font; x.fillStyle = color; x.textBaseline = 'middle'; x.textAlign = 'center'; x.fillText(text, w / 2, c.height / 2, w); };
    paint(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; document.fonts?.ready.then(() => { paint(); t.needsUpdate = true; this.dirty = true; });
    return new THREE.Mesh(new THREE.PlaneGeometry((size * w) / px, size * 1.35), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  }
  private build(p: Part): THREE.Object3D {
    const g = new THREE.Group(), add = (...o: THREE.Object3D[]) => g.add(...o), m = this.mat(p.color, p.material);
    const s = p.size ?? [];
    switch (p.type) {
      case 'box': add(this.mesh(p.radius ? new RoundedBoxGeometry(s[0], s[1], s[2], 4, Math.min(p.radius, Math.min(...s) / 2 - 0.001)) : new THREE.BoxGeometry(s[0], s[1], s[2]), m)); break;
      case 'cylinder': add(this.mesh(new THREE.CylinderGeometry(p.radiusTop ?? p.radius, p.radius, p.height, 48), m)); break;
      case 'pipe': { const h = p.height! / 2, a = p.inner!, b = p.radius!; add(this.mesh(new THREE.LatheGeometry([[a, -h], [b, -h], [b, -h], [b, h], [b, h], [a, h], [a, h], [a, -h]].map(q => new THREE.Vector2(q[0], q[1])), 64), this.cached(`two${p.material}${p.color}`, () => { const q = m.clone(); q.side = THREE.DoubleSide; return q; }))); break; }
      case 'coil': { const n = p.turns!, R = p.radius!, H = p.height!; class Helix extends THREE.Curve<THREE.Vector3> { getPoint(t: number, o = new THREE.Vector3()) { const a = t * n * Math.PI * 2; return o.set(Math.cos(a) * R, (t - 0.5) * H, Math.sin(a) * R); } } add(this.mesh(new THREE.TubeGeometry(new Helix(), Math.min(3600, Math.ceil(n * 30)), p.tube, 7), m)); break; }
      case 'sphere': add(this.mesh(new THREE.SphereGeometry(p.radius, 40, 24), m)); break;
      case 'torus': add(this.mesh(new THREE.TorusGeometry(p.radius, p.tube, 14, 64), m)); break;
      case 'tube': add(this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.path!.map(v => new THREE.Vector3(...v)), false, 'catmullrom', 0.15), Math.min(200, p.path!.length * 12), p.radius, 10), m)); break;
      case 'text': add(this.label(p.text!.slice(0, 60), p.textSize ?? 0.6, p.color ?? '#1b2430')); break;
      case 'knob': {
        const R = p.radius!, H = p.height!, spin = new THREE.Group(); spin.name = 'spin';
        const shape = new THREE.Shape(); const N = 36; for (let i = 0; i <= N * 2; i++) { const a = (i / (N * 2)) * Math.PI * 2, r = R * (i % 2 ? 1 : 0.955); i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
        const body = this.mesh(new THREE.ExtrudeGeometry(shape, { depth: H * 0.86, bevelEnabled: true, bevelSize: R * 0.05, bevelThickness: H * 0.12, bevelSegments: 3, curveSegments: 1 }), this.mat(p.color ?? '#23272e', 'rubber'));
        const cap = this.mesh(new THREE.CylinderGeometry(R * 0.74, R * 0.78, H * 0.1, 48), this.mat('#aab2bd', 'metal')); cap.rotation.x = Math.PI / 2; cap.position.z = H * 1.02;
        const mark = new THREE.Mesh(new THREE.BoxGeometry(R * 0.12, R * 0.5, H * 0.06), this.mat('#f4f7fb', 'paint')); mark.position.set(0, R * 0.46, H * 1.08);
        const ring = new THREE.Mesh(new THREE.RingGeometry(R * 1.08, R * 1.2, 48), this.mat('#59657a', 'paint')); ring.position.z = 0.17;
        spin.add(body, cap, mark); add(spin, ring);
        for (let i = 0; i <= 10; i++) { const a = (-150 + i * 30) * RAD, t = new THREE.Mesh(new THREE.PlaneGeometry(R * 0.05, R * 0.16), this.mat('#c5cede', 'paint')); t.position.set(Math.sin(a) * R * 1.36, Math.cos(a) * R * 1.36, 0.18); t.rotation.z = -a; add(t); }
        const pick = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.35, R * 1.35, H * 1.3, 20), this.ghost()); pick.rotation.x = Math.PI / 2; pick.position.z = H * 0.6; this.tag(pick, { kind: 'control', id: p.id! }); add(pick); break;
      }
      case 'button': case 'toggle': {
        const [w, h, d] = s.length === 3 ? s : [1.2, 0.8, 0.4], cap = this.mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(w, h, d) * 0.3), new THREE.MeshPhysicalMaterial({ color: p.color ?? '#c9d2de', roughness: 0.4, clearcoat: 0.3, emissive: p.color ?? '#c9d2de', emissiveIntensity: 0 }));
        cap.name = 'cap'; cap.position.z = d / 2; const well = this.mesh(new RoundedBoxGeometry(w * 1.18, h * 1.28, d * 0.4, 3, d * 0.12), this.mat('#171b23')); well.position.z = d * 0.05; add(well, cap); g.userData.depth = d; this.tag(cap, { kind: 'control', id: p.id! }); break;
      }
      case 'display': {
        const w = 1024, h = Math.max(64, Math.round((1024 * s[1]) / s[0])), c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d')!; drawDisplay(ctx, w, h);
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; this.screens.push({ source: p.source!, ctx, tex, w, h });
        add(new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), this.cached('screen', () => new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.07, roughness: 0.08, clearcoat: 1, color: '#ffffff' }))); glass.position.z = 0.03; add(glass); break;
      }
      case 'terminal': {
        const hole = p.kind === 'hole', o = new THREE.Group(), c = p.color ?? '#c9ced6';
        if (hole) { const a = this.mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.24, 24), this.mat(c, 'metal')), b = this.mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 20), this.mat('#20242b')); a.position.y = 0.1; b.position.y = 0.11; o.add(a, b); }
        else {
          const put = (r: number, h: number, z: number, m: THREE.Material) => { const q = this.mesh(new THREE.CylinderGeometry(r, r, h, 32), m); q.rotation.x = Math.PI / 2; q.position.z = z; o.add(q); };
          if (p.kind === 'banana') { put(0.72, 0.5, 0.25, this.mat(c)); put(0.52, 0.7, 0.45, this.mat(c)); put(0.24, 0.72, 0.46, this.mat('#d8dde4', 'metal')); }
          else { put(0.85, 0.22, 0.11, this.mat(c, 'paint')); put(0.62, 0.95, 0.5, this.mat('#c9ced6', 'metal')); put(0.44, 0.97, 0.51, this.mat('#1a1e25')); put(0.1, 1, 0.52, this.mat('#d9b24c', 'metal')); }
        }
        const halo = new THREE.Mesh(new THREE.TorusGeometry(hole ? 0.75 : 1.1, 0.09, 10, 40), new THREE.MeshBasicMaterial({ color: '#1f7bff', toneMapped: false })); halo.name = 'halo'; halo.visible = false; if (hole) { halo.rotation.x = Math.PI / 2; halo.position.y = 0.3; } else halo.position.z = 0.6;
        const pick = new THREE.Mesh(new THREE.SphereGeometry(hole ? 0.85 : 1.2, 14, 10), this.ghost()); hole ? (pick.position.y = 0.3) : (pick.position.z = 0.6); this.tag(pick, { kind: 'terminal', id: p.id! }); add(o, halo, pick);
        g.userData.dir = hole ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1); break;
      }
      case 'slot': {
        const [w, d] = s.length === 2 ? s : [5, 3]; const f = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d)), new THREE.LineBasicMaterial({ color: '#8b8674' })); f.rotation.x = -Math.PI / 2; f.position.y = 0.03; f.name = 'frame';
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: '#1f7bff', transparent: true, opacity: 0, depthWrite: false })); pad.rotation.x = -Math.PI / 2; pad.position.y = 0.04; pad.name = 'pad'; this.tag(pad, { kind: 'slot', id: p.id! }); add(f, pad); break;
      }
      case 'model': this.loadModel(p, g); break;
    }
    p.parts?.forEach(q => add(this.build(q)));
    if (p.pos) g.position.set(...p.pos); if (p.rot) g.rotation.set(...(p.rot.map(a => a * RAD) as Vec3));
    if (p.id) { this.byId.set(p.id, g); g.userData.part = p; }
    if (p.motion) this.movers.push({ o: g, base: g.position.clone(), rot: g.rotation.clone(), m: p.motion });
    return g;
  }
  private loadModel(p: Part, g: THREE.Group) {
    const mgr = new THREE.LoadingManager(), dir = p.file!.replace(/[^/]+$/, '');
    // 모델이 참조하는 파일은 ZIP 안에 있는 것만 허용한다.
    mgr.setURLModifier(u => {
      if (/^(blob|data):/.test(u)) return u;
      const f = this.pkg.files[dir + decodeURIComponent(u.replace(/^\.\//, ''))]; if (!f) return 'data:,';
      const url = URL.createObjectURL(new Blob([f as BlobPart])); this.urls.push(url); return url;
    });
    const b = this.pkg.files[p.file!], data = /\.glb$/i.test(p.file!) ? (b.slice().buffer as ArrayBuffer) : new TextDecoder().decode(b);
    new GLTFLoader(mgr).parse(data, '', q => { if (this.closed) return; q.scene.scale.setScalar(p.scale ?? 1); q.scene.traverse(o => { o.castShadow = o.receiveShadow = true; }); g.add(q.scene); this.dirty = true; }, e => this.ev.hint(`3D 모델을 읽지 못했습니다: ${p.file} (${(e as any)?.message ?? '형식 오류'})`));
  }

  update(state: State, sim: SimResult | null, wires: Wire[], placements: Record<string, string>) {
    if (sim) this.outputs = sim.outputs;
    const over = this.hoverHit?.kind === 'control' ? this.controls.get(this.hoverHit.id)?.variable : undefined, stale = over !== undefined && state[over] !== this.state[over];
    this.state = state; if (stale) this.ev.hint(this.name(this.hoverHit!));
    for (const [id, c] of this.controls) {
      const o = this.byId.get(id), v = this.vars.get(c.variable); if (!o || !v) continue;
      const spin = o.getObjectByName('spin'), cap = o.getObjectByName('cap') as THREE.Mesh | undefined;
      if (spin) spin.rotation.z = c.step && v.type === 'number' ? -((Number(state[v.id]) / c.step) * 12 * RAD) % (Math.PI * 2) : (150 - norm(v, state[v.id]) * 300) * RAD;
      if (cap) { const on = c.gesture === 'set' ? state[v.id] === c.value : v.type === 'toggle' && !!state[v.id]; cap.position.z = o.userData.depth * (on ? 0.28 : 0.5); (cap.material as THREE.MeshPhysicalMaterial).emissiveIntensity = on ? 0.55 : 0; }
    }
    for (const s of this.screens) { const d = sim?.displays?.[s.source]; if (s.last === d && s.last !== undefined) continue; s.last = d; drawDisplay(s.ctx, s.w, s.h, d); s.tex.needsUpdate = true; }
    let moved = false;
    for (const q of this.movers) {
      q.o.position.copy(q.base); q.o.rotation.copy(q.rot);
      for (const m of q.m) { const v = sim?.motion?.[m.value]; if (v === undefined) continue; const ax = m.target.slice(3).toLowerCase() as 'x' | 'y' | 'z'; m.target.startsWith('rot') ? (q.o.rotation[ax] += v * RAD) : (q.o.position[ax] += v); moved = true; }
    }
    for (const l of this.launchers.values()) if (this.movers.some(q => q.o === l.o)) l.rest.copy(l.o.position);
    this.aim();
    if (placements !== this.placements || !this.wireKey) {
      this.placements = placements;
      if (!this.carry?.moved) this.seat(placements);
    }
    const key = JSON.stringify([wires, placements]) + (moved ? JSON.stringify(sim?.motion) : '');
    if (key !== this.wireKey) { this.wireKey = key; this.wires = wires; this.drawWires(); }
    this.dirty = true;
  }
  private drawWires() {
    this.scene.updateMatrixWorld(true);
    this.wireGroup.children.slice().forEach(o => { o.traverse(q => (q as THREE.Mesh).geometry?.dispose()); this.wireGroup.remove(o); });
    this.pickables = this.pickables.filter(p => p.userData.hit.kind !== 'wire');
    const uses = new Map<string, number>();
    this.wires.forEach(([a, b], i) => {
      const A = this.byId.get(a), B = this.byId.get(b); if (!A || !B) return;
      const mat = this.mat(WIRES[i % WIRES.length], 'rubber'), g = new THREE.Group();
      const end = (o: THREE.Object3D, id: string) => {
        const n = uses.get(id) ?? 0; uses.set(id, n + 1);
        const d = (o.userData.dir as THREE.Vector3).clone().transformDirection(o.matrixWorld), p = o.getWorldPosition(new THREE.Vector3()).addScaledVector(d, 0.35 + n * 1.15);
        const plug = this.mesh(new THREE.CylinderGeometry(0.34, 0.42, 1.5, 20), mat); plug.position.copy(p).addScaledVector(d, 0.65); plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d); g.add(plug);
        return { p: p.clone().addScaledVector(d, 1.3), d };
      };
      const s = end(A, a), e = end(B, b), dist = s.p.distanceTo(e.p), k = Math.min(9, 1.6 + dist * 0.22);
      const s2 = s.p.clone().addScaledVector(s.d, k), e2 = e.p.clone().addScaledVector(e.d, k); if (s.d.y < 0.5) s2.y -= k * 0.35; if (e.d.y < 0.5) e2.y -= k * 0.35;
      const mid = s2.clone().lerp(e2, 0.5); mid.y -= dist * 0.03; mid.z += (i % 3 - 1) * 0.8;
      for (const q of [s2, mid, e2]) q.y = Math.max(0.5, q.y);
      const curve = new THREE.CatmullRomCurve3([s.p, s2, mid, e2, e.p], false, 'centripetal'), tube = this.mesh(new THREE.TubeGeometry(curve, 72, 0.2, 10), mat);
      const pick = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.42, 6), this.ghost()); this.tag(pick, { kind: 'wire', id: `${a}|${b}`, index: i }); g.add(tube, pick); this.wireGroup.add(g);
    });
  }

  private hitAt(e: { clientX: number; clientY: number }): { hit: Hit; o: THREE.Object3D } | null {
    const b = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.cam);
    const all = ray.intersectObjects(this.pickables, false); if (!all.length) return null;
    // 부품을 들고 있으면 앞을 가린 다른 부품보다 놓을 수 있는 빈 자리를 먼저 고른다. 뚜껑을 덮은 뒤 탐침을 꽂는 때처럼 자리가 다른 부품에 덮여 있을 수 있다.
    const held = this.carry?.moved ? this.carry.id : this.picked?.kind === 'component' ? this.picked.id : null, free = held && all.find(q => { const h = q.object.userData.hit as Hit; return h.kind === 'slot' && this.fits(h.id, held); });
    if (free && (this.carry?.moved || all[0].object.userData.hit.id !== held)) return { hit: free.object.userData.hit, o: free.object };
    const near = all[0].distance, rank = { terminal: 0, control: 0, component: 1, slot: 2, wire: 3 };
    const best = all.filter(q => q.distance < near + 3).sort((p, q) => rank[p.object.userData.hit.kind as Hit['kind']] - rank[q.object.userData.hit.kind as Hit['kind']] || p.distance - q.distance)[0];
    return { hit: best.object.userData.hit, o: best.object };
  }
  private fits(slot: string, comp: string) { const acc = (this.byId.get(slot)?.userData.part as Part)?.accepts; return (!acc || acc.includes(comp)) && (!this.placements[slot] || this.placements[slot] === comp); }
  /** 끌고 있는 부품. 누르기만 하면 예전처럼 고르기가 된다. */
  private carry: { id: string; x: number; y: number; moved: boolean; plane: THREE.Plane; grab: THREE.Vector3; at: THREE.Vector3 } | null = null;
  private carryTo(e: PointerEvent) {
    const q = this.carry!, g = this.comps.get(q.id)!; if (!q.moved) { if (Math.hypot(e.clientX - q.x, e.clientY - q.y) < 6) return; q.moved = true; this.picked = { kind: 'component', id: q.id }; this.scene.attach(g); this.mark(); }
    const p = this.floorPoint(e, q.plane); if (p) g.position.copy(q.at).add(p).sub(q.grab);
    const h = this.hitAt(e)?.hit; this.ev.hint(h?.kind === 'slot' && this.fits(h.id, q.id) ? `${this.name(h)}: 놓으면 들어갑니다` : `${this.name(this.picked!)}: 놓을 자리로 끌어다 놓으세요`); this.dirty = true;
  }
  private drop(e: PointerEvent) {
    const q = this.carry!, h = e.type === 'pointercancel' ? undefined : this.hitAt(e)?.hit, rest = Object.fromEntries(Object.entries(this.placements).filter(([, v]) => v !== q.id)), was = Object.values(this.placements).includes(q.id); this.carry = null; this.picked = null;
    const next = h?.kind === 'slot' && this.fits(h.id, q.id) ? { ...rest, [h.id]: q.id } : e.type === 'pointercancel' ? this.placements : rest; this.placements = next; this.seat(next); this.ev.hint(''); this.mark(); // 화면이 늦게 갱신돼도 바로 다음 부품이 앞의 자리를 덮어쓰지 않게 한다.
    if (was || next !== rest) this.ev.place(next);
  }
  private seat(placements: Record<string, string>) { for (const [id, g] of this.comps) { const slot = Object.keys(placements).find(k => placements[k] === id), at = slot && this.byId.get(slot); g.rotation.set(0, 0, 0); if (at) { at.add(g); g.position.set(0, 0, 0); } else { this.scene.add(g); g.position.copy(this.homes.get(id)!); } } this.dirty = true; }
  private launchAt(e: { clientX: number; clientY: number }) {
    if (!this.launchers.size || this.picked) return null;
    const b = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.cam);
    let best: { id: string; p: THREE.Vector3; d: number } | null = null;
    for (const [id, l] of this.launchers) { if (!this.canLaunch(l.c)) continue; const q = ray.intersectObject(l.o, true)[0]; if (q && (!best || q.distance < best.d)) best = { id, p: q.point, d: q.distance }; }
    return best;
  }
  private canLaunch(c: Control) { if (!c.when) return true; try { return !!evaluate(c.when, { ...this.outputs, ...this.state }); } catch { return false; } }
  private floorPoint(e: PointerEvent, plane: THREE.Plane) {
    const b = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.cam);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }
  /** 당긴 만큼 물체를 옮기고, 출발 전이면 나아갈 방향과 속력을 화살표로 보여 준다. */
  private aim() {
    for (const [id, l] of this.launchers) {
      const speed = Number(this.state[l.c.variable]), a = Number(this.state[l.c.angle!]) * RAD, len = speed / l.c.perCm!, off = this.pull?.id === id ? this.pull.off : null;
      l.o.position.copy(l.rest); if (off) l.o.position.add(off);
      l.arrow.visible = !this.state[l.c.start!] && this.canLaunch(l.c) && len > 0.3; if (!l.arrow.visible) continue;
      this.scene.updateMatrixWorld(); const top = new THREE.Box3().setFromObject(l.o).max.y, p = l.o.parent!.localToWorld(l.rest.clone()), body = Math.max(0.1, len);
      l.arrow.position.set(p.x, top + 0.5, p.z); l.arrow.rotation.y = a; const shaft = l.arrow.getObjectByName('shaft')!, tip = l.arrow.getObjectByName('tip')!; shaft.scale.x = body; shaft.position.x = body / 2; tip.position.x = body + 0.9;
    }
    this.dirty = true;
  }
  private pullTo(e: PointerEvent) {
    const q = this.pull!, l = this.launchers.get(q.id)!, v = this.vars.get(l.c.variable)!, w = this.vars.get(l.c.angle!)!, at = this.floorPoint(e, q.plane); if (!at) return;
    if (!q.moved) { if (Math.hypot(e.clientX - q.x, e.clientY - q.y) < 5) return; q.moved = true; if (this.state[l.c.start!]) this.ev.control(l.c.start!, false); }
    const d = q.from.clone().sub(at), cm = Math.hypot(d.x, d.z); q.speed = cm < 0.5 ? 0 : Number(snap(v, cm * l.c.perCm!, l.c.step ?? v.step));
    const deg = cm < 0.5 ? Number(this.state[w.id]) : Number(snap(w, Math.atan2(-d.z, d.x) / RAD)), len = q.speed / l.c.perCm!; q.off.set(-Math.cos(deg * RAD) * len, 0, Math.sin(deg * RAD) * len);
    if (q.speed !== this.state[v.id]) this.ev.control(v.id, q.speed); if (deg !== this.state[w.id]) this.ev.control(w.id, deg);
    const name = (l.o.userData.part as Part).label ?? v.label; this.ev.hint(q.speed > 0 ? `${name}: ${len.toFixed(1)} cm 당김, 방향 ${show(w, deg)}. 놓으면 ${l.c.arm ? '출발 준비가 됩니다' : '출발합니다'}` : `${name}: 더 당기세요`);
    this.state = { ...this.state, [v.id]: q.speed, [w.id]: deg, [l.c.start!]: false }; this.aim();
  }
  private letGo() {
    const q = this.pull; if (!q) return; const l = this.launchers.get(q.id)!; this.pull = null; this.aim();
    if (q.speed > 0 && !l.c.arm) this.ev.control(l.c.start!, true); this.ev.hint('');
  }
  private onLeave = () => { if (!this.hover) return; this.hover = null; this.hoverHit = null; if (!this.picked) this.ev.hint(''); this.mark(); };
  private name(h: Hit) {
    const p = this.byId.get(h.id)?.userData.part as Part | undefined;
    if (h.kind === 'control') { const v = this.vars.get(this.controls.get(h.id)?.variable ?? ''); return v ? `${p?.label ?? v.label}: ${show(v, this.state[v.id])}` : `${p?.label ?? h.id} (작동하지 않음)`; }
    if (h.kind === 'component') return this.pkg.scene.components!.find(c => c.id === h.id)!.label;
    if (h.kind === 'wire') return '전선: 누르면 뽑힙니다';
    return p?.label ?? this.pkg.interaction.terminals?.find(t => t.id === h.id)?.label ?? h.id;
  }
  /** 화면 높이를 1로, 가운데를 원점으로 본 좌표. 창 크기가 바뀌어도 같은 점을 가리킨다. */
  private screenAt(e: { clientX: number; clientY: number }): P2 { const b = this.r.domElement.getBoundingClientRect(); return [(e.clientX - b.left - b.width / 2) / b.height, (b.height / 2 - (e.clientY - b.top)) / b.height]; }
  /** 삼각대에 올린 것처럼 카메라를 고정한다. */
  /** 시점이 옮겨 가는 중이면 도착할 자리로 바로 보낸다. 중간에서 멈추면 비스듬한 화면을 찍게 된다. */
  hold(on: boolean) {
    const q = this.tween ?? this.rest; this.tween = this.rest = null; if (q) { this.cam.position.copy(q.p1); this.orbit.target.copy(q.q1); this.orbit.update(); this.dirty = true; }
    this.held = on; this.orbit.enabled = !on && !this.tap;
  }
  pose(): Pose { return { p: this.cam.position.toArray() as Pose['p'], q: this.orbit.target.toArray() as Pose['q'] }; }
  /** 키보드로 옮긴 십자선 자리를 마우스로 누른 것과 똑같이 다룬다. */
  tapAt(clientX: number, clientY: number) { const e = { clientX, clientY }; this.tap?.(this.screenAt(e), e); }
  /** 촬영한 자리에서 영상을 본다. tap은 화면을 누른 자리를 받는다. */
  film(pose: Pose | null, tap?: (p: P2, e: { clientX: number; clientY: number }) => void) {
    if (pose) { this.before ??= this.pose(); this.cam.position.set(...pose.p); this.orbit.target.set(...pose.q); } else if (this.before) { this.cam.position.set(...this.before.p); this.orbit.target.set(...this.before.q); this.before = null; }
    this.tap = pose ? tap ?? (() => {}) : null; this.tween = this.rest = null; this.orbit.enabled = !pose && !this.held; this.orbit.update(); this.r.domElement.style.cursor = pose ? 'crosshair' : ''; this.ev.hint(''); this.dirty = true;
  }
  private chose = -1e9; private before: Pose | null = null; private held = false; private tap: ((p: P2, e: { clientX: number; clientY: number }) => void) | null = null;
  /** 누른 자리에 있는 움직이는 물체의 표면 점을 잡아 모든 프레임에서 따라간다. 화면을 벗어나면 끊긴다. */
  follow(e: { clientX: number; clientY: number }, from: number, frames: SimResult[], show: (i: number) => void): (P2 | null)[] | null {
    const b = this.r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.cam); this.scene.updateMatrixWorld(true);
    let best: { o: THREE.Object3D; p: THREE.Vector3; d: number } | null = null; for (const m of this.movers) { const q = ray.intersectObject(m.o, true).find(k => (k.object as THREE.Mesh).isMesh); if (q && (!best || q.distance < best.d)) best = { o: m.o, p: q.point, d: q.distance }; }
    if (!best) return null; const local = best.o.worldToLocal(best.p.clone()), aspect = b.width / b.height, out: (P2 | null)[] = [];
    for (let i = 0; i < frames.length; i++) { show(i); this.scene.updateMatrixWorld(true); const q = best.o.localToWorld(local.clone()).project(this.cam); out.push(Math.abs(q.x) < 1 && Math.abs(q.y) < 1 ? [(q.x * aspect) / 2, q.y / 2] : null); }
    show(from); return out;
  }
  /** 움직임이 카메라 앞뒤 방향으로 얼마나 기울었는지(도). 0이면 화면과 나란하다. */
  depthTilt(frames: SimResult[]) {
    const d = new THREE.Vector3().subVectors(this.orbit.target, this.cam.position).normalize(); let most = 0, len = 0;
    for (const m of this.movers) for (const f of [frames[0]]) { const at = (s: SimResult) => { const v = new THREE.Vector3(); for (const k of m.m) if (k.target.startsWith('pos')) v[k.target.slice(3).toLowerCase() as 'x' | 'y' | 'z'] = s.motion?.[k.value] ?? 0; return v; }, a = at(f); for (const g of frames) { const s = at(g).sub(a), n = s.length(); if (n > 1) { len = Math.max(len, n); most = Math.max(most, Math.abs(s.dot(d)) / n); } } }
    return len ? Math.asin(Math.min(1, most)) / RAD : 0;
  }
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.pull || this.carry) return;
    if (this.tap) { e.stopImmediatePropagation(); this.tap(this.screenAt(e), e); return; }
    const h = this.hitAt(e), g = h?.hit.kind === 'control' ? null : this.launchAt(e); this.down = { x: e.clientX, y: e.clientY, hit: h?.hit ?? null }; this.rest = this.tween; this.tween = null;
    if (g) { // 누르기만 하면 평소처럼 고리를 놓거나 빼고, 끌면 당기기가 된다.
      e.stopImmediatePropagation(); this.r.domElement.setPointerCapture(e.pointerId);
      this.pull = { id: g.id, from: g.p, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -g.p.y), moved: false, x: e.clientX, y: e.clientY, off: new THREE.Vector3(), speed: 0 }; return;
    }
    if (h?.hit.kind === 'component') { // 끌면 부품을 옮기고, 누르기만 하면 고른다.
      e.stopImmediatePropagation(); this.r.domElement.setPointerCapture(e.pointerId); const g = this.comps.get(h.hit.id)!, at = g.getWorldPosition(new THREE.Vector3()), n = this.cam.getWorldDirection(new THREE.Vector3()), plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, at);
      this.carry = { id: h.hit.id, x: e.clientX, y: e.clientY, moved: false, plane, grab: this.floorPoint(e, plane) ?? at.clone(), at }; return;
    }
    if (h?.hit.kind === 'control') {
      const c = this.controls.get(h.hit.id), v = c && this.vars.get(c.variable);
      e.stopImmediatePropagation(); // 조작부를 잡으면 장면이 돌지 않는다.
      if (c && v && (c.gesture === 'knob' || c.gesture === 'slide')) { this.drag = { c, v, x: e.clientX, y: e.clientY, start: this.state[v.id], moved: false, dir: c.gesture === 'slide' ? this.screenDir(c) : undefined }; this.r.domElement.setPointerCapture(e.pointerId); }
    }
  };
  private onMove = (e: PointerEvent) => {
    if (this.tap) return;
    if (this.pull) { if (this.pull.back === undefined) this.pullTo(e); return; }
    if (this.carry) { this.carryTo(e); return; }
    if (this.drag) {
      const { c, v, x, y, start } = this.drag, d = e.clientX - x - (e.clientY - y); if (Math.abs(d) > 2) this.drag.moved = true;
      let val: Scalar;
      if (this.drag.dir) { const s = this.drag.dir, cm = ((e.clientX - x) * s.x + (e.clientY - y) * s.y) / Math.max(4, s.lengthSq()); val = snap(v, Number(start) + cm * (c.perCm ?? 1), c.step ?? v.step); }
      else if (v.type !== 'number') val = nudge(v, start, Math.round(d / 26));
      else if (c.step) val = nudge(v, start, Math.round(d / 7), c.step);
      else { const n = Math.min(1, Math.max(0, norm(v, start) + d / 260)); val = snap(v, v.scale === 'log' ? v.min! * (v.max! / v.min!) ** n : v.min! + (v.max! - v.min!) * n); }
      if (val !== this.state[v.id]) this.ev.control(v.id, val);
      this.ev.hint(`${v.label}: ${show(v, val)}`); return;
    }
    if (e.buttons) return;
    const h = this.hitAt(e), cv = this.r.domElement, g = h?.hit.kind === 'control' ? null : this.launchAt(e);
    if (g) { const l = this.launchers.get(g.id)!; this.hover = l.o; this.hoverHit = null; cv.style.cursor = 'grab'; this.ev.hint(`${(l.o.userData.part as Part).label ?? '물체'}: 당겼다 놓으면 반대쪽으로 ${l.c.arm ? '나아갈 준비를 합니다' : '출발합니다'}`); return; }
    if (h?.o === this.hover) return; this.hover = h?.o ?? null; this.hoverHit = h?.hit ?? null;
    cv.style.cursor = h ? (h.hit.kind === 'control' && ['knob', 'slide'].includes(this.controls.get(h.hit.id)?.gesture ?? '') ? 'grab' : 'pointer') : ''; this.ev.hint(h ? this.name(h.hit) : ''); this.mark();
  };
  /** 부품이 축 방향으로 1 cm 움직일 때 화면에서 움직이는 픽셀. */
  private screenDir(c: Control) {
    const o = this.byId.get(c.part)!, b = this.r.domElement.getBoundingClientRect(), a = new THREE.Vector3(); a[c.axis ?? 'x'] = 1; a.transformDirection(o.parent!.matrixWorld);
    const p = o.getWorldPosition(new THREE.Vector3()), q = p.clone().add(a); p.project(this.cam); q.project(this.cam); return new THREE.Vector2(((q.x - p.x) * b.width) / 2, ((p.y - q.y) * b.height) / 2);
  }
  private onUp = (e: PointerEvent) => {
    const d = this.down; this.down = null; if (this.rest) { if (this.pull || this.carry || this.drag || (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 5)) this.tween = { ...this.rest, t: 0, p0: this.cam.position.clone(), q0: this.orbit.target.clone() }; this.rest = null; }
    if (this.pull) {
      const q = this.pull; if (q.back !== undefined) return; if (this.r.domElement.hasPointerCapture(e.pointerId)) this.r.domElement.releasePointerCapture(e.pointerId);
      if (!q.moved) this.pull = null; else { if (e.type === 'pointercancel') q.speed = 0; if (this.reduced) this.letGo(); else { q.back = performance.now(); q.full = q.off.clone(); } return; }
    }
    if (this.carry) { if (this.r.domElement.hasPointerCapture(e.pointerId)) this.r.domElement.releasePointerCapture(e.pointerId); if (this.carry.moved) { this.drop(e); return; } this.carry = null; }
    if (this.drag) { const q = this.drag; this.drag = null; if (this.r.domElement.hasPointerCapture(e.pointerId)) this.r.domElement.releasePointerCapture(e.pointerId); if (q.moved) return; }
    if (!d || e.type === 'pointercancel' || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
    this.click(d.hit);
  };
  private click(h: Hit | null) {
    const p = this.picked; if (!h) { this.picked = null; this.mark(); return; }
    if (h.kind === 'control') {
      const c = this.controls.get(h.id), v = c && this.vars.get(c.variable);
      if (c && v && c.gesture !== 'knob' && c.gesture !== 'slide') this.ev.control(v.id, c.gesture === 'set' ? c.value! : v.type === 'toggle' ? !this.state[v.id] : this.state[v.id] === (v.type === 'choice' ? v.values!.at(-1)!.value : v.max) ? (v.type === 'choice' ? v.values![0].value : v.min!) : nudge(v, this.state[v.id], 1));
      else if (v) this.ev.hint(`${v.label}: 끌거나 휠을 돌려 조절하세요`);
    } else if (h.kind === 'terminal') {
      if (p?.kind === 'terminal' && p.id !== h.id) {
        const same = (w: Wire) => (w[0] === p.id && w[1] === h.id) || (w[1] === p.id && w[0] === h.id); this.picked = null;
        if (!this.wires.some(same)) this.ev.wires([...this.wires, [p.id, h.id]]);
      } else { this.picked = p?.id === h.id ? null : h; this.ev.hint(this.picked ? `${this.name(h)} 선택됨. 이을 단자를 누르세요` : ''); }
    } else if (h.kind === 'wire') this.ev.wires(this.wires.filter((_, i) => i !== h.index));
    else if (h.kind === 'component') {
      const at = Object.keys(this.placements).find(k => this.placements[k] === h.id);
      if (at) { const q = { ...this.placements }; delete q[at]; this.ev.place(q); this.picked = h; } else this.picked = p?.id === h.id ? null : h;
      this.ev.hint(this.picked ? `${this.name(h)} 선택됨. 놓을 자리를 누르세요` : '');
    } else if (h.kind === 'slot') {
      const acc = (this.byId.get(h.id)?.userData.part as Part).accepts;
      if (p?.kind === 'component') { if (acc && !acc.includes(p.id)) this.ev.hint('이 자리에는 맞지 않는 부품입니다'); else { this.picked = null; const q = Object.fromEntries(Object.entries(this.placements).filter(([k, v]) => v !== p.id && k !== h.id)); this.ev.place({ ...q, [h.id]: p.id }); } }
      else this.ev.hint('먼저 놓을 부품을 누르세요');
    }
    this.mark();
  }
  private mark() {
    for (const [id, o] of this.byId) {
      const halo = o.getObjectByName('halo'), pad = o.getObjectByName('pad') as THREE.Mesh | undefined, part = o.userData.part as Part;
      if (part.type === 'terminal' && halo) halo.visible = (this.picked?.kind === 'terminal' && this.picked.id === id) || this.hover?.userData.hit?.id === id;
      if (part.type === 'slot' && pad) (pad.material as THREE.MeshBasicMaterial).opacity = this.picked?.kind === 'component' && !this.placements[id] && (!part.accepts || part.accepts.includes(this.picked.id)) ? 0.28 : 0;
    }
    for (const [id, g] of this.comps) { const s = this.picked?.kind === 'component' && this.picked.id === id; g.scale.setScalar(s ? 1.12 : 1); }
    this.dirty = true;
  }
  private onWheel = (e: WheelEvent) => {
    if (this.tap) return;
    const h = this.hitAt(e); if (h?.hit.kind !== 'control') return; const c = this.controls.get(h.hit.id), v = c && this.vars.get(c.variable); if (!c || !v || (c.gesture !== 'knob' && c.gesture !== 'slide')) return;
    e.preventDefault(); e.stopImmediatePropagation(); const val = nudge(v, this.state[v.id], e.deltaY < 0 ? 1 : -1, c.step ?? v.step); this.ev.control(v.id, val); this.ev.hint(`${v.label}: ${show(v, val)}`);
  };
  /** 화면 좌표. 자동 시험에서 실제 포인터로 조작할 때 쓴다. */
  locate(id: string | Vec3) {
    if (typeof id !== 'string') { const b = this.r.domElement.getBoundingClientRect(), p = new THREE.Vector3(...id).project(this.cam); return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height }; }
    this.scene.updateMatrixWorld(true); const o = this.pickables.find(p => p.userData.hit.id === id) ?? this.launchers.get(id)?.o; if (!o) return null; const b = this.r.domElement.getBoundingClientRect(), p = o.getWorldPosition(new THREE.Vector3()).project(this.cam);
    return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height };
  }
  /** auto는 안내가 시점을 옮길 때다. 사용자가 방금 시점을 골랐으면 빼앗지 않는다. */
  setView(id: string, auto = false) {
    if (this.held || this.tap || (auto && performance.now() - this.chose < 6000)) return; if (!auto) this.chose = performance.now();
    const v = this.pkg.scene.views.find(q => q.id === id); if (!v) return; const target = new THREE.Vector3(...v.target), pos = new THREE.Vector3(...v.position).sub(target);
    this.rest = null; const k = Math.max(1, 1.9 / this.cam.aspect); pos.multiplyScalar(k); pos.multiplyScalar(this.roomFor(pos, target)).add(target); // 좁은 화면에서는 뒤로 물러난다.
    if (this.reduced) { this.cam.position.copy(pos); this.orbit.target.copy(target); this.orbit.update(); this.dirty = true; } else this.tween = { t: 0, p0: this.cam.position.clone(), p1: pos, q0: this.orbit.target.clone(), q1: target };
  }
  /** 시점의 가장자리에서 잘린 조작부나 부품이 있으면 다 보일 만큼(최대 1.3배) 물러난다. 멀리 벗어난 것은 그 시점에서 쓰지 않는 것으로 본다. */
  private roomFor(off: THREE.Vector3, target: THREE.Vector3): number {
    this.scene.updateMatrixWorld(true); const cam = this.cam.clone(), at = [...this.pickables, ...this.comps.values()].map(o => o.getWorldPosition(new THREE.Vector3()));
    const edge = (k: number) => { cam.position.copy(off).multiplyScalar(k).add(target); cam.lookAt(target); cam.updateMatrixWorld(true); return at.map(p => { const q = p.clone().project(cam); return q.z < 1 ? Math.max(Math.abs(q.x), Math.abs(q.y)) : Infinity; }); };
    const cut = edge(1).flatMap((e, i) => (e > 0.92 && e < 1.3 ? [i] : [])); let best = 1, most = 0;
    for (let k = 1.05; cut.length && k < 1.31; k += 0.05) { const e = edge(k), n = cut.filter(i => e[i] <= 0.92).length; if (n > most) { most = n; best = k; } }
    return best;
  }
  private resize() { const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true; }
  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    if (this.tween) { const q = this.tween; q.t = Math.min(1, q.t + dt / 0.7); const k = q.t < 0.5 ? 4 * q.t ** 3 : 1 - (-2 * q.t + 2) ** 3 / 2; this.cam.position.lerpVectors(q.p0, q.p1, k); this.orbit.target.lerpVectors(q.q0, q.q1, k); if (q.t >= 1) this.tween = null; this.dirty = true; }
    if (this.pull?.back !== undefined) { const q = this.pull, k = 1 - (now - q.back!) / 120; if (k <= 0) this.letGo(); else { q.off.copy(q.full!).multiplyScalar(k); this.aim(); } }
    this.orbit.update(); if (!this.dirty) return; this.dirty = false; this.r.render(this.scene, this.cam);
  };
  dispose() {
    this.closed = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.orbit.dispose(); this.urls.forEach(u => URL.revokeObjectURL(u));
    this.scene.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); [m.material].flat().forEach(q => { if (q) { (q as any).map?.dispose(); q.dispose(); } }); });
    this.scene.environment?.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.r.domElement.remove();
  }
}
