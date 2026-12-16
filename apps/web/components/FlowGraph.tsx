"use client";

import { lineColors, palette } from "@iko/ui";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";

export interface FlowTraveler {
  name: string;
  from: string;
  /** What they told Iko, shown when you follow their line. */
  said: string;
}

interface Props {
  travelers: FlowTraveler[];
  destination: { name: string; code: string };
  notes: string[];
  ticket: ReactNode;
  /** Shown if WebGL isn't available. */
  fallback: ReactNode;
}

const PER_TRAVELER = 280;
const SAMPLES = 240;

/**
 * The hero: a 3D particle flow. Each traveler's answers stream out of their
 * home airport, merge at Iko, and run on as one teal line to the destination.
 * Drag to turn it; hover or focus a name to follow that person's line; hover
 * Iko to watch it work faster.
 */
export function FlowGraph({ travelers, destination, notes, ticket, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<(HTMLElement | null)[]>([]);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState(-1);
  const focusRef = useRef(-1);
  const boostRef = useRef(false);
  const [boost, setBoost] = useState(false);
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
    const canvasHost = el.querySelector<HTMLDivElement>(".fg-canvas")!;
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
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const world = new THREE.Group();
    world.position.x = 0.55;
    scene.add(world);

    // Layout: origins on the left at different depths, Iko in the middle, the destination on the right.
    const n = travelers.length;
    // Depth grows with distance from the middle so rows never cross in perspective.
    const gap = Math.min(1.5, 6 / Math.max(n - 1, 1));
    const origins = travelers.map((_, i) => {
      const y = ((n - 1) / 2 - i) * gap;
      return new THREE.Vector3(-4.8, y, 0.35 * Math.abs(y) - 0.4 + (i % 2 ? 0.25 : -0.25));
    });
    const iko = new THREE.Vector3(-0.1, 0, 0);
    const dest = new THREE.Vector3(4.9, 0, 0);
    const curves = origins.map(
      (o) =>
        new THREE.CubicBezierCurve3(
          o,
          o.clone().add(new THREE.Vector3(2.3, 0, 0)),
          iko.clone().add(new THREE.Vector3(-2.1, o.y * 0.12, o.z * 0.25)),
          iko,
        ),
    );
    const trunk = new THREE.CubicBezierCurve3(
      iko,
      iko.clone().add(new THREE.Vector3(1.4, 0.18, 0.7)),
      dest.clone().add(new THREE.Vector3(-1.4, 0.18, 0.7)),
      dest,
    );
    const lut = [...curves, trunk].map((c) => {
      const pts = c.getSpacedPoints(SAMPLES);
      const arr = new Float32Array((SAMPLES + 1) * 3);
      pts.forEach((p, i) => p.toArray(arr, i * 3));
      return arr;
    });
    const at = (curve: number, t: number, out: THREE.Vector3) => {
      const a = lut[curve]!;
      const f = Math.min(Math.max(t, 0), 1) * SAMPLES;
      const i = Math.min(Math.floor(f), SAMPLES - 1);
      const k = f - i;
      out.set(
        a[i * 3]! + (a[i * 3 + 3]! - a[i * 3]!) * k,
        a[i * 3 + 1]! + (a[i * 3 + 4]! - a[i * 3 + 1]!) * k,
        a[i * 3 + 2]! + (a[i * 3 + 5]! - a[i * 3 + 2]!) * k,
      );
      return out;
    };

    const disposables: { dispose: () => void }[] = [];
    const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
    const ao = new THREE.Color(palette.ao);
    const ink = new THREE.Color(palette.ink);
    const colors = travelers.map((_, i) => new THREE.Color(lineColors[i % lineColors.length]));

    // Faint tubes show the routes; the particles carry the motion.
    const tubeMats = curves.map((c, i) => {
      const mat = keep(new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: 0.22, depthWrite: false }));
      world.add(new THREE.Mesh(keep(new THREE.TubeGeometry(c, 120, 0.016, 6)), mat));
      return mat;
    });
    const trunkMat = keep(new THREE.MeshBasicMaterial({ color: ao, transparent: true, opacity: 0.3, depthWrite: false }));
    world.add(new THREE.Mesh(keep(new THREE.TubeGeometry(trunk, 120, 0.05, 8)), trunkMat));

    // Stations: rings that always face the camera.
    const rings: THREE.Mesh[] = [];
    const ring = (r: number, tube: number, color: THREE.Color, where: THREE.Vector3) => {
      const m = new THREE.Mesh(keep(new THREE.TorusGeometry(r, tube, 12, 48)), keep(new THREE.MeshBasicMaterial({ color })));
      m.position.copy(where);
      world.add(m);
      rings.push(m);
      return m;
    };
    const dot = (r: number, color: THREE.Color, where: THREE.Vector3) => {
      const m = new THREE.Mesh(keep(new THREE.SphereGeometry(r, 20, 20)), keep(new THREE.MeshBasicMaterial({ color })));
      m.position.copy(where);
      world.add(m);
      return m;
    };
    origins.forEach((o, i) => ring(0.13, 0.03, colors[i]!, o));
    const ikoRing = ring(0.26, 0.045, ink, iko);
    const ikoCore = dot(0.11, ao, iko);
    ring(0.34, 0.07, ink, dest);
    dot(0.12, ink, dest);

    // Particles.
    const count = n * PER_TRAVELER;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const alpha = new Float32Array(count);
    const size = new Float32Array(count);
    const seed = Array.from({ length: count }, (_, k) => ({
      g: Math.floor(k / PER_TRAVELER),
      phase: Math.random() * 2,
      speed: 0.1 + Math.random() * 0.06,
      jy: (Math.random() - 0.5) * 2,
      jz: (Math.random() - 0.5) * 2,
      spin: Math.random() * Math.PI * 2,
      s: 0.7 + Math.random() * 1.1,
    }));
    const geom = keep(new THREE.BufferGeometry());
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geom.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
    geom.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    const pointMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        uniforms: { uScale: { value: 1 } },
        vertexShader: `
          attribute float aAlpha; attribute float aSize; varying vec3 vColor; varying float vAlpha; uniform float uScale;
          void main() {
            vColor = color; vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * uScale / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec3 vColor; varying float vAlpha;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float a = smoothstep(0.5, 0.0, d);
            gl_FragColor = vec4(vColor, a * a * vAlpha);
          }`,
      }),
    );
    world.add(new THREE.Points(geom, pointMat));

    // Interaction state.
    let w = 1;
    let h = 1;
    const rot = { x: 0, y: 0, tx: 0, ty: 0 };
    let dragging: { x: number; y: number } | null = null;
    let lastInput = -1e9;
    let clock = 0;
    let last = performance.now();
    let visible = true;
    let raf = 0;
    const v = new THREE.Vector3();
    const tmp = new THREE.Color();

    function resize() {
      const r = canvasHost.getBoundingClientRect();
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Narrow screens: pull back and shift right so the names on the left stay in frame.
      const fit = Math.max(1, 1.66 / camera.aspect);
      world.position.x = camera.aspect < 1.25 ? 0.95 : 0.55;
      camera.position.set(0, 0.4, 12.4 * fit);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      pointMat.uniforms.uScale!.value = h * renderer.getPixelRatio() * 0.19;
    }

    function step(dt: number, still: boolean) {
      if (!still) clock += dt * (boostRef.current ? 3 : 1);
      const intro = still ? 1 : Math.min(1, clock / 3.2);
      const f = focusRef.current;
      for (let k = 0; k < count; k++) {
        const p = seed[k]!;
        const u = (p.phase + clock * p.speed) % 2;
        const onTrunk = u >= 1;
        const t = onTrunk ? u - 1 : u;
        at(onTrunk ? n : p.g, t, v);
        // Spread wide at home, pinch together at Iko, swirl gently on Iko's line.
        const spread = onTrunk ? 0.07 + 0.05 * Math.sin(t * Math.PI) : 0.32 * Math.pow(1 - t, 0.8) + 0.03;
        const a = p.spin + u * 5;
        v.y += (p.jy * Math.cos(a) - p.jz * Math.sin(a)) * spread;
        v.z += (p.jy * Math.sin(a) + p.jz * Math.cos(a)) * spread;
        v.toArray(pos, k * 3);
        const mix = THREE.MathUtils.smoothstep(u, 0.86, 1.14);
        tmp.copy(colors[p.g]!).lerp(ao, mix);
        tmp.toArray(col, k * 3);
        let al = onTrunk ? 1 - THREE.MathUtils.smoothstep(t, 0.9, 1) : 0.95;
        if (u > intro * 2.05) al = 0;
        let sz = p.s * (onTrunk ? 0.9 : 1);
        if (f >= 0) {
          if (p.g === f) {
            al = Math.min(1, al * 1.4);
            sz *= 1.5;
          } else {
            al *= onTrunk ? 0.35 : 0.12;
          }
        }
        alpha[k] = al;
        size[k] = sz;
      }
      geom.attributes.position!.needsUpdate = true;
      geom.attributes.color!.needsUpdate = true;
      geom.attributes.aAlpha!.needsUpdate = true;
      geom.attributes.aSize!.needsUpdate = true;
      tubeMats.forEach((m, i) => (m.opacity = f < 0 ? 0.22 : i === f ? 0.7 : 0.08));

      // Turning: follow the drag, drift back to a slow idle sway.
      const idle = performance.now() - lastInput > 2600;
      if (idle && !still) {
        rot.ty = Math.sin(clock * 0.22) * 0.16;
        rot.tx = 0.06 + Math.sin(clock * 0.15) * 0.04;
      }
      rot.x += (rot.tx - rot.x) * 0.08;
      rot.y += (rot.ty - rot.y) * 0.08;
      world.rotation.set(rot.x, rot.y, 0);
      const pulse = 1 + (boostRef.current ? 0.18 : 0.06) * Math.sin(clock * (boostRef.current ? 9 : 3));
      ikoRing.scale.setScalar(pulse);
      ikoCore.scale.setScalar(pulse);
      rings.forEach((r) => r.quaternion.copy(camera.quaternion).premultiply(world.quaternion.clone().invert()));

      renderer.render(scene, camera);
      placeLabels();
    }

    const anchors = [...origins, iko, dest, trunk.getPoint(0.36)];
    function placeLabels() {
      world.updateMatrixWorld();
      anchors.forEach((a, i) => {
        const node = labels.current[i];
        if (!node) return;
        v.copy(a).applyMatrix4(world.matrixWorld).project(camera);
        node.style.setProperty("--x", `${((v.x + 1) / 2) * w}px`);
        node.style.setProperty("--y", `${((1 - v.y) / 2) * h}px`);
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

    // Pointer: drag to turn. Vertical swipes still scroll the page on touch.
    const onDown = (e: PointerEvent) => {
      dragging = { x: e.clientX, y: e.clientY };
      lastInput = performance.now();
      canvasHost.setPointerCapture(e.pointerId);
      canvasHost.classList.add("grabbing");
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rot.ty = THREE.MathUtils.clamp(rot.ty + (e.clientX - dragging.x) * 0.006, -0.9, 0.9);
      rot.tx = THREE.MathUtils.clamp(rot.tx + (e.clientY - dragging.y) * 0.004, -0.45, 0.45);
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
    ro.observe(canvasHost);
    const io = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting) && document.visibilityState === "visible";
      if (visible) kick();
    });
    io.observe(el);
    const onVis = () => {
      visible = document.visibilityState === "visible";
      if (visible) kick();
    };
    document.addEventListener("visibilitychange", onVis);

    resize();
    if (reduce()) clock = 22;
    kick();
    el.dataset.ready = "true";

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvasHost.removeEventListener("pointerdown", onDown);
      canvasHost.removeEventListener("pointermove", onMove);
      canvasHost.removeEventListener("pointerup", onUp);
      canvasHost.removeEventListener("pointercancel", onUp);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      invalidate.current = () => {};
    };
  }, [travelers]);

  if (failed) return <>{fallback}</>;

  const n = travelers.length;
  return (
    <figure className="flow" ref={host} aria-label={`${n} friends' answers flowing into Iko and on to ${destination.name}`}>
      <div className="fg-canvas" />
      {travelers.map((t, i) => (
        <button
          key={t.name}
          type="button"
          ref={(node) => {
            labels.current[i] = node;
          }}
          className={"fg-label fg-origin" + (focus === i ? " on" : "")}
          style={{ "--c": lineColors[i % lineColors.length] } as CSSProperties}
          aria-pressed={focus === i}
          onPointerEnter={() => setFocus(i)}
          onPointerLeave={() => setFocus(-1)}
          onFocus={() => setFocus(i)}
          onBlur={() => setFocus(-1)}
          onClick={() => setFocus(focus === i ? -1 : i)}
        >
          <span className="fg-name">{t.name}</span>
          <span className="fg-code">{t.from}</span>
        </button>
      ))}
      <p className="fg-caption" aria-live="polite">
        {focus >= 0 && travelers[focus] ? (
          <>
            <b style={{ color: lineColors[focus % lineColors.length] }}>{travelers[focus]!.name}:</b>{" "}
            {travelers[focus]!.said}
          </>
        ) : null}
      </p>
      <button
        type="button"
        ref={(node) => {
          labels.current[n] = node;
        }}
        className={"fg-label fg-iko" + (boost ? " on" : "")}
        onPointerEnter={() => setBoost(true)}
        onPointerLeave={() => setBoost(false)}
        onFocus={() => setBoost(true)}
        onBlur={() => setBoost(false)}
      >
        iko
        <span className="fg-said">{boost ? `Merging ${n} sets of answers` : ""}</span>
      </button>
      <div
        ref={(node) => {
          labels.current[n + 1] = node;
        }}
        className="fg-label fg-dest"
      >
        <span className="fg-dest-name">
          {destination.name}
          <small>{destination.code}</small>
        </span>
        <div className="fg-ticket">{ticket}</div>
      </div>
      <div
        ref={(node) => {
          labels.current[n + 2] = node;
        }}
        className="fg-label fg-notes"
        aria-hidden="true"
      >
        {notes.map((note) => (
          <span key={note}>{note}</span>
        ))}
      </div>
      <figcaption className="fg-hint">Drag to turn it. Hover a name to follow their line.</figcaption>
    </figure>
  );
}
