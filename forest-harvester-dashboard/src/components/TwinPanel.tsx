import '@google/model-viewer';
import React, { useEffect, useRef } from 'react';
// @ts-ignore – access the internal three.js scene that model-viewer exposes
import * as THREE from 'three';

type Severity = 'low' | 'med' | 'high';
type PartState = { score: number; severity: Severity };

type Props = {
  src: string;
  statusMap: Record<string, PartState>;
  focus?: string;
  pulseTopN?: number;
  flashKey?: number;
};

export default function TwinPanel(props: Props) {
  const { src, statusMap, focus, pulseTopN, flashKey } = props;
  const pulseCount = pulseTopN ?? 2;

  const ref = useRef<any>(null);
  const nodesRef = useRef<Record<string, THREE.Mesh>>({});   // <— ADDED
  const rafRef = useRef<number | null>(null);                 // <— ADDED
  const anchorsRef = useRef<Record<string, THREE.Vector3>>({});
  const rootMeshRef = useRef<THREE.Mesh | null>(null);
  const pulseSetRef = useRef<Set<string>>(new Set());
  const timeRef = useRef<number>(0);

  const sevRank = (s: Severity) => (s === 'high' ? 2 : s === 'med' ? 1 : 0);

  const colorForState = (st: PartState) => {
    const t = Math.min(1, Math.max(0, st.score));
    return new THREE.Color().setHSL((1 - t) * 0.33, 1, 0.5); // green→red
  };

  useEffect(() => {
    const el = ref.current as any;
    if (!el) return;

    function initFromScene(scene: THREE.Scene) {
      // Collect meshes (give fallback names if missing)
      const nodes: Record<string, THREE.Mesh> = {};
      let idx = 0;
      scene.traverse((o: any) => {
        if (o.isMesh) {
          const name = o.name && o.name.trim().length ? o.name : `Mesh_${idx++}`;
          nodes[name] = o;
          if (!rootMeshRef.current) rootMeshRef.current = o;
        }
      });
      nodesRef.current = nodes;

      // Compute anchors from scene bounds (tweak these offsets later if needed)
      const rootBox = new THREE.Box3().setFromObject(scene);
      const size = rootBox.getSize(new THREE.Vector3());
      const center = rootBox.getCenter(new THREE.Vector3());
      anchorsRef.current = {
        Engine_Compartment: center.clone().add(new THREE.Vector3(-0.30 * size.x,  0.10 * size.y,  0.00 * size.z)),
        Arm_Base:           center.clone().add(new THREE.Vector3( 0.00 * size.x, -0.10 * size.y,  0.10 * size.z)),
        Grapple_Head:       center.clone().add(new THREE.Vector3( 0.50 * size.x, -0.20 * size.y,  0.30 * size.z)),
      };

      // DevTools helpers
      // @ts-ignore
      (window as any).twin = {
        el: ref.current,
        list: () => Object.keys(nodesRef.current),
        inspect: () => {
          const out: Array<{ name: string; size: string }> = [];
          Object.entries(nodesRef.current).forEach(([name, m]) => {
            const b = new THREE.Box3().setFromObject(m);
            const s = b.getSize(new THREE.Vector3());
            out.push({ name, size: `${s.x.toFixed(2)}×${s.y.toFixed(2)}×${s.z.toFixed(2)}` });
          });
          out.sort((a, b) => b.size.localeCompare(a.size));
          console.table(out);
          return out;
        },
        focus: (name: string) => focusPart(name),
      };
      console.log('[Twin] DevTools: twin.list(), twin.inspect(), twin.focus("Name")');

      applyStatus(statusMap);
      if (focus) focusPart(focus);
      startPulseLoop();
    }

    function handleLoad() {
      const scene: THREE.Scene | undefined = el?.model?.scene;
      if (scene) initFromScene(scene);
    }

    // Normal load path
    el.addEventListener('load', handleLoad);

    // Fallback poll (if 'load' is missed by the browser)
    let pollId: number | null = null;
    const poll = () => {
      // @ts-ignore
      const scene: THREE.Scene | undefined = el?.model?.scene;
      if (!scene) {
        pollId = window.setTimeout(poll, 200);
      } else {
        if (pollId) window.clearTimeout(pollId);
        initFromScene(scene);
      }
    };
    poll();

    return () => {
      el.removeEventListener('load', handleLoad);
      if (pollId) window.clearTimeout(pollId);
      stopPulseLoop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recolor + choose which parts pulse when status changes
  useEffect(() => {
    applyStatus(statusMap);
    const ranked = Object.entries(statusMap)
      .sort(([, a], [, b]) => (sevRank(b.severity) - sevRank(a.severity)) || (b.score - a.score))
      .map(([name]) => name);

    // Only pulse meshes that actually exist
    const existing = ranked.filter((n) => !!nodesRef.current[n]);
    pulseSetRef.current = new Set(existing.slice(0, pulseCount));

    // If none exist (e.g., anchors only), pulse the root mesh as a visible fallback
    if (pulseSetRef.current.size === 0 && rootMeshRef.current) {
      pulseSetRef.current = new Set([Object.keys(nodesRef.current)[0] ?? '']);
    }
  }, [statusMap, pulseCount]);

  // One-shot flash on focus changes triggered by flashKey
  useEffect(() => {
    if (!focus) return;
    const mesh = nodesRef.current[focus] || rootMeshRef.current; // fall back to root if using anchor
    if (!mesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const base = mat.emissiveIntensity ?? 0.8;
    const dur = 1000;
    const start = performance.now();

    function kick(now: number) {
      const t = Math.min(1, (now - start) / dur);
      const s = Math.sin(t * Math.PI); // up & down once
      mat.emissiveIntensity = base + 1.4 * s;
      mat.needsUpdate = true;
      if (t < 1) requestAnimationFrame(kick);
      else mat.emissiveIntensity = base;
    }
    requestAnimationFrame(kick);
  }, [flashKey, focus]);

  function applyStatus(map: Record<string, PartState>) {
    const nodes = nodesRef.current;
    for (const [name, st] of Object.entries(map)) {
      const mesh = nodes[name];
      if (!mesh) continue; // anchors won't have meshes; focus uses anchors, coloring needs meshes
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat) continue;
      if (!mat.userData.__baseIntensity) mat.userData.__baseIntensity = mat.emissiveIntensity ?? 0.5;
      mat.emissive.copy(colorForState(st));
      mat.emissiveIntensity = st.severity === 'high' ? 0.9 : st.severity === 'med' ? 0.6 : 0.35;
      mat.needsUpdate = true;
    }
  }

  function focusPart(name: string) {
    const el = ref.current as any;
    if (!el) return;

    let target: THREE.Vector3 | null = null;
    const mesh = nodesRef.current[name];
    if (mesh) {
      const box = new THREE.Box3().setFromObject(mesh);
      target = box.getCenter(new THREE.Vector3());
    } else if (anchorsRef.current[name]) {
      target = anchorsRef.current[name].clone();
    } else if (rootMeshRef.current) {
      const box = new THREE.Box3().setFromObject(rootMeshRef.current);
      target = box.getCenter(new THREE.Vector3());
    }

    if (!target) return;
    const t = `${target.x} ${target.y} ${target.z}`;
    el.cameraTarget = t;
    el.setAttribute('camera-target', t);
    el.fieldOfView = '22deg';
    el.setAttribute('field-of-view', '22deg');
  }

  function startPulseLoop() {
    if (rafRef.current != null) return;
    let lastT = 0;
    const tick = (t: number) => {
      const dt = lastT ? (t - lastT) / 1000 : 0.016;
      lastT = t;
      timeRef.current += dt;

      const nodes = nodesRef.current;
      const names = Array.from(pulseSetRef.current);
      names.forEach((name, i) => {
        const mesh = nodes[name] || rootMeshRef.current;
        if (!mesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const base = mat.userData?.__baseIntensity ?? 0.5;
        const pulse = 0.35 + 0.35 * Math.sin(timeRef.current * 2 + i * 0.8);
        mat.emissiveIntensity = base + pulse;
        mat.needsUpdate = true;
      });

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function stopPulseLoop() {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }

  return (
    <model-viewer
      ref={ref}
      src={src}
      camera-controls
      interaction-prompt="none"
      style={{ width: '100%', height: '100%', borderRadius: 12, background: '#0b1020' }}
      exposure="1.0"
      ar-status="not-presenting"
    />
  );
}