"use client";

import { lineColors, palette } from "@iko/ui";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";
import { LAND_H, LAND_MASK, LAND_W } from "@/lib/landmask";

export interface GlobeTraveler {
  name: string;
  from: string;
  lat: number;
  lon: number;
  /** What they told Iko, shown when you follow their line. */
  said: string;
  /** Which side of the dot the name sits on. */
  side?: "l" | "r" | "a" | "b";
}

interface Props {
  travelers: GlobeTraveler[];
  destination: { name: string; code: string; lat: number; lon: number };
  /** Where Iko's meeting point floats, above the globe. */
  meet: { lat: number; lon: number };
  notes: string[];
  ticket: ReactNode;
  fallback: ReactNode;
}

const DOTS = 15000;
const STRANDS = 3;
const BEADS = 128;
const DUST = 70;
const PER_TRAVELER = STRANDS * BEADS + DUST;
const SPEED = 0.11;
const SAMPLES = 220;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function toVec(lat: number, lon: number, r = 1) {
  const p = THREE.MathUtils.degToRad(lat);
  const l = THREE.MathUtils.degToRad(lon);
  return new THREE.Vector3(Math.cos(p) * Math.sin(l) * r, Math.sin(p) * r, Math.cos(p) * Math.cos(l) * r);
}

function landAt(lat: number, lon: number, bits: Uint8Array) {
  const c = Math.min(LAND_W - 1, Math.max(0, Math.floor(lon + 180)));
  const r = Math.min(LAND_H - 1, Math.max(0, Math.floor(90 - lat)));
  const i = r * LAND_W + c;
  return (bits[i >> 3]! >> (i & 7)) & 1;
}

/**
 * The hero globe. Dots sit on a Fibonacci (golden-angle) lattice; land comes
 * from Natural Earth. Each friend's line lifts off from their home airport,
 * meets at Iko floating over the Atlantic, and Iko's line lands in the
 * destination, as strands of small dots winding around each line. Drag to
 * spin it; hover a name to follow that person's line;
 * hover Iko to watch it work faster.
 */
export function GlobeHero({ travelers, destination, meet, notes, ticket, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState(-1);
  const [boost, setBoost] = useState(false);
  const focusRef = useRef(-1);
  const boostRef = useRef(false);
  const invalidate = useRef<() => void>(() => {});

  useEffect(() => {
    focusRef.current = focus;
    invalidate.current();
  }, [focus]);
  useEffect(() => {
    boostRef.current = boost;
    invalidate.current();
  }, [boost]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const canvasHost = el.querySelector<HTMLDivElement>(".gl-canvas")!;
    const reduce = () =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.classList.contains("reduce");

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    canvasHost.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0, 4.05);
    camera.lookAt(0, 0, 0);
    const globe = new THREE.Group();
    scene.add(globe);

    const disposables: { dispose: () => void }[] = [];
    const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
    const ao = new THREE.Color(palette.ao);
    const ink = new THREE.Color(palette.ink);
    const colors = travelers.map((_, i) => new THREE.Color(lineColors[i % lineColors.length]));

    // The body hides dots on the far side.
    // It is lit from the rim: flat surface colour face-on, Fibonacci Blue toward the limb.
    const sphere = keep(new THREE.SphereGeometry(0.992, 96, 96));
    globe.add(
      new THREE.Mesh(
        sphere,
        keep(
          new THREE.ShaderMaterial({
            uniforms: { uBase: { value: new THREE.Color(palette.surface) }, uRim: { value: new THREE.Color(palette.fib) } },
            vertexShader: `varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
            fragmentShader: `uniform vec3 uBase; uniform vec3 uRim; varying vec3 vN;
              void main() { float f = pow(1.0 - clamp(vN.z, 0.0, 1.0), 2.6); gl_FragColor = vec4(mix(uBase, uRim, f * 0.9), 1.0);
                #include <colorspace_fragment>
              }`,
          }),
        ),
      ),
    );
    // A thin atmosphere hugging the limb, in Iko's colour.
    const air = new THREE.Mesh(
      sphere,
      keep(
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: { uColor: { value: new THREE.Color(palette.edge).lerp(new THREE.Color(palette.ao), 0.35) } },
          vertexShader: `varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `uniform vec3 uColor; varying vec3 vN;
            void main() { float f = pow(clamp(0.62 + vN.z, 0.0, 1.0), 5.0); gl_FragColor = vec4(uColor, f * 0.5);
              #include <colorspace_fragment>
            }`,
        }),
      ),
    );
    air.scale.setScalar(1.045);
    scene.add(air);

    // Dots on a Fibonacci lattice: land bright, every sixth ocean point faint.
    const bits = Uint8Array.from(atob(LAND_MASK), (ch) => ch.charCodeAt(0));
    const dotPos: number[] = [];
    const dotCol: number[] = [];
    const dotSize: number[] = [];
    const sea = new THREE.Color(palette.fib).lerp(ink, 0.18);
    const landC = new THREE.Color(palette.ink);
    for (let i = 0; i < DOTS; i++) {
      const y = 1 - ((i + 0.5) * 2) / DOTS;
      const r = Math.sqrt(1 - y * y);
      const th = i * GOLDEN;
      const x = Math.cos(th) * r;
      const z = Math.sin(th) * r;
      const lat = THREE.MathUtils.radToDeg(Math.asin(y));
      const lon = THREE.MathUtils.radToDeg(Math.atan2(x, z));
      const land = landAt(lat, lon, bits);
      if (!land && i % 7) continue;
      dotPos.push(x * 1.001, y * 1.001, z * 1.001);
      (land ? landC : sea).toArray(dotCol, dotCol.length);
      dotSize.push(land ? 1.15 : 0.75);
    }
    const dotGeom = keep(new THREE.BufferGeometry());
    dotGeom.setAttribute("position", new THREE.Float32BufferAttribute(dotPos, 3));
    dotGeom.setAttribute("color", new THREE.Float32BufferAttribute(dotCol, 3));
    dotGeom.setAttribute("aSize", new THREE.Float32BufferAttribute(dotSize, 1));
    const dotMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        vertexColors: true,
        uniforms: { uScale: { value: 1 } },
        vertexShader: `
          attribute float aSize; varying vec3 vColor; varying float vFacing; uniform float uScale;
          void main() {
            vColor = color;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec3 n = normalize(normalMatrix * position);
            vFacing = clamp(n.z * 1.6, 0.0, 1.0);
            gl_PointSize = aSize * uScale / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec3 vColor; varying float vFacing;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            gl_FragColor = vec4(vColor, (0.35 + 0.65 * vFacing) * smoothstep(0.5, 0.3, d));
          }`,
      }),
    );
    globe.add(new THREE.Points(dotGeom, dotMat));

    // Routes: each home airport lifts off to Iko's meeting point; Iko's line lands in the destination.
    const meetPos = toVec(meet.lat, meet.lon, 1.12);
    const destPos = toVec(destination.lat, destination.lon, 1.002);
    const routes = travelers.map((t) => {
      const a = toVec(t.lat, t.lon, 1.002);
      return new THREE.CubicBezierCurve3(a, a.clone().multiplyScalar(1.1), meetPos.clone().lerp(a, 0.4).setLength(1.16), meetPos);
    });
    const trunk = new THREE.CubicBezierCurve3(
      meetPos,
      meetPos.clone().lerp(destPos, 0.4).setLength(1.14),
      destPos.clone().multiplyScalar(1.08),
      destPos,
    );
    const curves = [...routes, trunk];
    const lut = curves.map((c) => {
      const arr = new Float32Array((SAMPLES + 1) * 3);
      c.getSpacedPoints(SAMPLES).forEach((p, i) => p.toArray(arr, i * 3));
      return arr;
    });
    const v = new THREE.Vector3();
    const at = (curve: number, t: number, out: THREE.Vector3) => {
      const a = lut[curve]!;
      const f = Math.min(Math.max(t, 0), 1) * SAMPLES;
      const i = Math.min(Math.floor(f), SAMPLES - 1);
      const k = f - i;
      return out.set(
        a[i * 3]! + (a[i * 3 + 3]! - a[i * 3]!) * k,
        a[i * 3 + 1]! + (a[i * 3 + 4]! - a[i * 3 + 1]!) * k,
        a[i * 3 + 2]! + (a[i * 3 + 5]! - a[i * 3 + 2]!) * k,
      );
    };
    // Each line is a hairline with a comet of light running along it, at the same pace as its dots.
    const lineMaterial = (color: THREE.Color, comets: number, offset: number) =>
      keep(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          uniforms: { uColor: { value: color }, uTime: { value: 0 }, uOpacity: { value: 1 }, uComets: { value: comets }, uOffset: { value: offset } },
          vertexShader: `varying float vU; void main() { vU = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uComets; uniform float uOffset; varying float vU;
            void main() {
              float comet = pow(fract((vU - uTime) * uComets + uOffset), 11.0);
              gl_FragColor = vec4(mix(uColor, vec3(1.0), comet * 0.55), (0.26 + 0.74 * comet) * uOpacity);
              #include <colorspace_fragment>
            }`,
        }),
      );
    const tubes: THREE.TubeGeometry[] = [];
    const tubeMats = routes.map((c, i) => {
      const m = lineMaterial(colors[i]!, 2, i * 0.37);
      const g = keep(new THREE.TubeGeometry(c, 120, 0.0021, 6));
      tubes.push(g);
      globe.add(new THREE.Mesh(g, m));
      return m;
    });
    const trunkTube = keep(new THREE.TubeGeometry(trunk, 120, 0.0034, 8));
    const trunkMat = lineMaterial(ao, 3, 0);
    globe.add(new THREE.Mesh(trunkTube, trunkMat));
    // The lines are drawn in: homes to Iko first, then Iko's line on to the destination.
    const drawTo = (g: THREE.TubeGeometry, part: number) => {
      const total = g.index!.count;
      g.setDrawRange(0, Math.floor((total * Math.min(1, Math.max(0, part))) / 3) * 3);
    };

    // Markers: rings lying on the surface at each airport; Iko's ring faces the camera.
    const addRing = (r: number, tube: number, color: THREE.Color, where: THREE.Vector3, face?: THREE.Vector3) => {
      const m = new THREE.Mesh(keep(new THREE.TorusGeometry(r, tube, 10, 40)), keep(new THREE.MeshBasicMaterial({ color, transparent: true })));
      m.position.copy(where);
      if (face) m.lookAt(face);
      globe.add(m);
      return m;
    };
    travelers.forEach((t, i) => {
      const p = toVec(t.lat, t.lon, 1.004);
      addRing(0.016, 0.0045, colors[i]!, p, p.clone().multiplyScalar(2));
    });
    const destRing = addRing(0.026, 0.006, ink, destPos, destPos.clone().multiplyScalar(2));
    const ping = addRing(0.026, 0.003, ao, destPos, destPos.clone().multiplyScalar(2));
    const meetRing = addRing(0.03, 0.0065, ink, meetPos);
    const meetCore = new THREE.Mesh(keep(new THREE.SphereGeometry(0.014, 16, 16)), keep(new THREE.MeshBasicMaterial({ color: ao })));
    meetCore.position.copy(meetPos);
    globe.add(meetCore);
    void destRing;

    // What rides the lines: small hard-edged dots, the same kind the globe is made of. Each friend's answers
    // are three strands of beads that wind around their line, swell, and pinch together at Iko. All fifteen
    // strands then braid into Iko's line. A little loose dust around them keeps it from looking mechanical.
    const n = travelers.length;
    const count = n * PER_TRAVELER;
    const frames = curves.map((c) => c.computeFrenetFrames(SAMPLES, false));
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const alpha = new Float32Array(count);
    const size = new Float32Array(count);
    const seed = Array.from({ length: count }, (_, k) => {
      const g = Math.floor(k / PER_TRAVELER);
      const j = k % PER_TRAVELER;
      const bead = j < STRANDS * BEADS;
      const strand = bead ? Math.floor(j / BEADS) : 0;
      return {
        g,
        bead,
        phase: bead ? ((j % BEADS) / BEADS) * 2 + strand * 0.007 : Math.random() * 2,
        speed: SPEED * (bead ? 1 : 0.75 + Math.random() * 0.6),
        angle: bead ? ((strand / STRANDS + g / (n * STRANDS)) * Math.PI * 2) : Math.random() * Math.PI * 2,
        reach: bead ? 1 : 0.35 + Math.random() * 1.5,
        s: bead ? 1 : 0.42 + Math.random() * 0.33,
        tw: Math.random() * Math.PI * 2,
      };
    });
    const pGeom = keep(new THREE.BufferGeometry());
    pGeom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    pGeom.setAttribute("color", new THREE.BufferAttribute(col, 3));
    pGeom.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
    pGeom.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const pMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        uniforms: { uScale: { value: 1 }, uMin: { value: 1 } },
        vertexShader: `
          attribute float aAlpha; attribute float aSize; varying vec3 vColor; varying float vAlpha; varying float vPx;
          uniform float uScale; uniform float uMin;
          void main() {
            vColor = color; vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vPx = max(aSize * uScale / -mv.z, uMin);
            gl_PointSize = vPx;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec3 vColor; varying float vAlpha; varying float vPx;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float disc = 1.0 - smoothstep(0.5 - 1.1 / vPx, 0.5, d);
            if (disc <= 0.0) discard;
            gl_FragColor = vec4(vColor, disc * vAlpha);
            #include <colorspace_fragment>
          }`,
      }),
    );
    globe.add(new THREE.Points(pGeom, pMat));

    // Orientation: the North Atlantic faces you, tilted so the routes ride the visible cap.
    const centerLon = (Math.min(...travelers.map((t) => t.lon), destination.lon) + destination.lon) / 2;
    const home = { x: -0.06, y: THREE.MathUtils.degToRad(-centerLon) };
    const rot = { x: home.x, y: home.y, tx: home.x, ty: home.y };
    let w = 1;
    let h = 1;
    let dragging: { x: number; y: number } | null = null;
    let lastInput = -1e9;
    let clock = 0;
    let last = performance.now();
    let visible = true;
    let raf = 0;
    // On a first visit the opening curtain is still down: wait for it, then start the lines.
    let hold = document.documentElement.classList.contains("motion") && !document.documentElement.classList.contains("seen") ? 1.35 : 0.2;
    let bias = 0;
    const tmp = new THREE.Color();
    const normal = new THREE.Vector3();

    // The globe is a square bigger than the hero, and everything below the hero's bottom edge is under the
    // next section. So the canvas only covers the rows that can show, and the camera renders just that slice
    // of the full view. On a laptop that is well under half the pixels.
    const stage = el.offsetParent instanceof HTMLElement ? el.offsetParent : null;
    function resize() {
      const full = Math.max(1, el!.offsetWidth);
      const showing = stage ? stage.offsetHeight - el!.offsetTop + 8 : full;
      w = full;
      h = Math.round(Math.min(full, Math.max(160, showing)));
      canvasHost.style.height = h + "px";
      renderer.setSize(w, h, false);
      camera.aspect = 1;
      camera.setViewOffset(full, full, 0, 0, w, h);
      dotMat.uniforms.uScale!.value = full * renderer.getPixelRatio() * 0.0135;
      pMat.uniforms.uScale!.value = Math.max(full, 700) * renderer.getPixelRatio() * 0.0088;
      pMat.uniforms.uMin!.value = renderer.getPixelRatio() * 1.3;
    }

    function step(dt: number, still: boolean) {
      if (!still) {
        if (hold > 0) hold -= dt;
        else clock += dt * (boostRef.current ? 2.6 : 1);
      }
      const intro = still ? 1 : Math.min(1, clock / 3);
      const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
      tubes.forEach((g, i) => drawTo(g, still ? 1 : ease((clock - i * 0.08) / 1.5)));
      drawTo(trunkTube, still ? 1 : ease((clock - 1.45) / 1.1));
      const f = focusRef.current;
      for (let k = 0; k < count; k++) {
        const p = seed[k]!;
        const u = (p.phase + clock * p.speed) % 2;
        const onTrunk = u >= 1;
        const t = onTrunk ? u - 1 : u;
        const c = onTrunk ? n : p.g;
        at(c, t, v);
        // Wind around the line: no width at either end, widest in the middle.
        const frame = frames[c]!;
        const fi = Math.min(SAMPLES, Math.round(t * SAMPLES));
        const swell = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.8);
        const r = (onTrunk ? 0.0125 : 0.02) * swell * p.reach + (p.bead ? 0 : 0.0015);
        const th = p.angle + u * 13 - clock * 0.45;
        v.addScaledVector(frame.normals[fi]!, Math.cos(th) * r).addScaledVector(frame.binormals[fi]!, Math.sin(th) * r);
        v.toArray(pos, k * 3);
        tmp.copy(colors[p.g]!).lerp(ao, THREE.MathUtils.smoothstep(u, 0.9, 1.08));
        tmp.toArray(col, k * 3);
        // Light runs down the strands a little faster than the beads themselves.
        const wave = 0.5 + 0.5 * Math.sin((u * 4 - clock * 0.75) * Math.PI * 2 + p.g * 1.3);
        let al = p.bead ? 0.42 + 0.58 * wave * wave : 0.3 + 0.22 * Math.sin(clock * 2.1 + p.tw);
        al *= onTrunk ? 1 - THREE.MathUtils.smoothstep(t, 0.95, 1) : Math.min(1, t * 24);
        if (u > intro * 2.05) al = 0;
        let sz = p.s;
        if (f >= 0) {
          if (p.g === f) {
            al = Math.min(1, al * 1.5);
            sz *= 1.35;
          } else al *= onTrunk ? 0.3 : 0.08;
        }
        alpha[k] = al;
        size[k] = sz;
      }
      pGeom.attributes.position!.needsUpdate = true;
      pGeom.attributes.color!.needsUpdate = true;
      pGeom.attributes.aAlpha!.needsUpdate = true;
      pGeom.attributes.aSize!.needsUpdate = true;
      tubeMats.forEach((m, i) => {
        m.uniforms.uOpacity!.value = f < 0 ? 1 : i === f ? 1.6 : 0.25;
        m.uniforms.uTime!.value = clock * SPEED;
      });
      trunkMat.uniforms.uTime!.value = clock * SPEED;

      const idle = performance.now() - lastInput > 2600;
      if (idle && !still) {
        rot.ty += (home.y + Math.sin(clock * 0.18) * 0.22 - rot.ty) * 0.02;
        rot.tx += (home.x - rot.tx) * 0.02;
      }
      rot.x += (rot.tx - rot.x) * 0.08;
      rot.y += (rot.ty - rot.y) * 0.08;
      globe.rotation.set(rot.x + (still ? 0 : bias * 0.12), rot.y + (still ? 0 : bias * 0.6), 0);

      const beat = boostRef.current ? 7 : 2.4;
      meetRing.quaternion.copy(camera.quaternion).premultiply(globe.quaternion.clone().invert());
      meetRing.scale.setScalar(1 + 0.12 * Math.sin(clock * beat));
      const ph = (clock * 0.6) % 1;
      ping.scale.setScalar(1 + ph * 2.6);
      (ping.material as THREE.MeshBasicMaterial).opacity = still ? 0 : 1 - ph;

      renderer.render(scene, camera);
      placeLabels();
    }

    const anchors = [
      ...travelers.map((t) => toVec(t.lat, t.lon, 1.004)),
      meetPos,
      destPos,
      trunk.getPoint(0.5),
    ];
    function placeLabels() {
      globe.updateMatrixWorld();
      anchors.forEach((a, i) => {
        const node = labels.current[i];
        if (!node) return;
        v.copy(a).applyMatrix4(globe.matrixWorld);
        normal.copy(v).normalize();
        const facing = i === n ? 1 : normal.z;
        v.project(camera);
        node.style.setProperty("--x", `${((v.x + 1) / 2) * w}px`);
        node.style.setProperty("--y", `${((1 - v.y) / 2) * h}px`);
        node.style.opacity = facing > 0.12 ? "1" : "0";
      });
    }

    function loop(now: number) {
      raf = 0;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const still = reduce();
      step(dt, still);
      if (visible && (!still || Math.abs(rot.tx - rot.x) + Math.abs(rot.ty - rot.y) > 0.0005)) raf = requestAnimationFrame(loop);
    }
    function kick() {
      if (!raf && visible) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    }
    invalidate.current = kick;

    const onDown = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY };
      lastInput = performance.now();
      canvasHost.setPointerCapture(e.pointerId);
      canvasHost.classList.add("grabbing");
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rot.ty += (e.clientX - dragging.x) * 0.005;
      rot.tx = THREE.MathUtils.clamp(rot.tx + (e.clientY - dragging.y) * 0.003, -0.8, 0.3);
      dragging = { x: e.clientX, y: e.clientY };
      lastInput = performance.now();
      kick();
    };
    const onUp = () => {
      dragging = null;
      lastInput = performance.now();
      canvasHost.classList.remove("grabbing");
    };
    canvasHost.addEventListener("pointerdown", onDown);
    canvasHost.addEventListener("pointermove", onMove);
    canvasHost.addEventListener("pointerup", onUp);
    canvasHost.addEventListener("pointercancel", onUp);

    const ro = new ResizeObserver(() => {
      resize();
      kick();
    });
    ro.observe(el);
    if (stage) ro.observe(stage);
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting) && document.visibilityState === "visible";
      if (visible) kick();
    });
    io.observe(canvasHost);
    const onVis = () => {
      visible = document.visibilityState === "visible";
      if (visible) kick();
    };
    document.addEventListener("visibilitychange", onVis);
    // Scrolling turns the globe a little, as if you were walking past it.
    const onScroll = () => {
      bias = Math.min(1.3, window.scrollY / window.innerHeight);
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    resize();
    if (reduce()) clock = 20;
    kick();
    el.dataset.ready = "true";

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("scroll", onScroll);
      canvasHost.removeEventListener("pointerdown", onDown);
      canvasHost.removeEventListener("pointermove", onMove);
      canvasHost.removeEventListener("pointerup", onUp);
      canvasHost.removeEventListener("pointercancel", onUp);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      invalidate.current = () => {};
    };
  }, [travelers, destination, meet]);

  if (failed) return <div className="globe-fallback">{fallback}</div>;

  const n = travelers.length;
  return (
    <div className="globe" ref={host}>
      <div className="gl-canvas" role="img" aria-label={`${n} friends' lines leave their home airports, meet at Iko over the Atlantic and land in ${destination.name}`} />
      {travelers.map((t, i) => (
        <button
          key={t.name}
          type="button"
          ref={(node) => {
            labels.current[i] = node;
          }}
          className={`gl-label gl-city side-${t.side ?? "l"}` + (focus === i ? " on" : "")}
          style={{ "--c": lineColors[i % lineColors.length] } as CSSProperties}
          aria-pressed={focus === i}
          onPointerEnter={() => setFocus(i)}
          onPointerLeave={() => setFocus(-1)}
          onFocus={() => setFocus(i)}
          onBlur={() => setFocus(-1)}
          onClick={() => setFocus(focus === i ? -1 : i)}
        >
          <span className="gl-name">{t.name}</span>
          <span className="gl-code">{t.from}</span>
        </button>
      ))}
      <button
        type="button"
        ref={(node) => {
          labels.current[n] = node;
        }}
        className={"gl-label gl-iko" + (boost ? " on" : "")}
        onPointerEnter={() => setBoost(true)}
        onPointerLeave={() => setBoost(false)}
        onFocus={() => setBoost(true)}
        onBlur={() => setBoost(false)}
      >
        iko
        <small>{boost ? `Merging ${n} sets of answers` : ""}</small>
      </button>
      <div
        ref={(node) => {
          labels.current[n + 1] = node;
        }}
        className="gl-label gl-dest"
      >
        <span className="gl-dest-name">
          {destination.name}
          <small>{destination.code}</small>
        </span>
        <div className="gl-ticket">{ticket}</div>
      </div>
      <div
        ref={(node) => {
          labels.current[n + 2] = node;
        }}
        className="gl-label gl-notes"
        aria-hidden="true"
      >
        {notes.map((note) => (
          <span key={note}>{note}</span>
        ))}
      </div>
      <p className={"gl-caption" + (focus >= 0 ? " said" : "")} aria-live="polite">
        {focus >= 0 && travelers[focus] ? (
          <>
            <b style={{ color: lineColors[focus % lineColors.length] }}>{travelers[focus]!.name}:</b>{" "}
            {travelers[focus]!.said}
          </>
        ) : null}
      </p>
    </div>
  );
}
