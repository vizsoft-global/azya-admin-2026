import * as THREE from "three";
import { KIND_COLOR, LANE_LINES, type Step } from "./sv-timeline-data";

/**
 * The 3D sequence diagram behind the Store Valley timeline: six lanes, time
 * running into the screen, one arc per step with a dot travelling along the
 * current one. The page owns the state; this only draws it.
 */
export type SceneState = { step: number; progress: number };
export type TimelineScene = { setSteps: (steps: Step[]) => void; setTheme: () => void; dispose: () => void };

const GAP = 2.4;
const LANE_X = 2.1;
const laneX = (lane: number) => (lane - (LANE_LINES.length - 1) / 2) * LANE_X;

type Arc = { curve: THREE.QuadraticBezierCurve3; parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]; label: THREE.Sprite; color: string };

export function mountTimelineScene(host: HTMLElement, read: () => SceneState): TimelineScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  const rails = new THREE.Group();
  const world = new THREE.Group();
  scene.add(rails, world);
  const packet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), new THREE.MeshBasicMaterial());
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 40), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  pulse.rotation.x = -Math.PI / 2;
  scene.add(packet, pulse);

  let colors = { bg: "#ffffff", fg: "#111111", line: "#cccccc" };
  let arcs: Arc[] = [];
  let camZ = 0;
  let yaw = 0;
  let painted = -1;

  function readColors() {
    const style = getComputedStyle(host);
    const fg = style.color || "#111111";
    colors = { bg: style.backgroundColor || "#ffffff", fg, line: style.borderTopColor || "#cccccc" };
  }

  function sprite(lines: string[], size: { w: number; h: number; font: number; disc?: string }) {
    const canvas = document.createElement("canvas");
    canvas.width = size.w;
    canvas.height = size.h;
    const texture = new THREE.CanvasTexture(canvas);
    const made = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }));
    made.userData.draw = () => {
      const g = canvas.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, canvas.width, canvas.height);
      if (size.disc) {
        g.fillStyle = size.disc;
        g.beginPath();
        g.arc(canvas.width / 2, canvas.height / 2, canvas.height / 2 - 4, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = size.disc ? "#ffffff" : colors.fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `600 ${size.font}px ui-sans-serif, system-ui, "Segoe UI", sans-serif`;
      const lineHeight = size.font * 1.15;
      const top = canvas.height / 2 - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, index) => g.fillText(line, canvas.width / 2, top + index * lineHeight));
      texture.needsUpdate = true;
    };
    made.userData.draw();
    return made;
  }

  const heads = LANE_LINES.map((lines) => {
    const head = sprite(lines, { w: 320, h: 150, font: 48 });
    scene.add(head);
    return head;
  });

  function empty(group: THREE.Group) {
    for (const child of [...group.children]) {
      group.remove(child);
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> & THREE.Sprite;
      mesh.geometry?.dispose();
      mesh.material?.map?.dispose();
      mesh.material?.dispose();
    }
  }

  function setSteps(steps: Step[]) {
    empty(world);
    empty(rails);
    const length = (steps.length - 1) * GAP + 6;
    LANE_LINES.forEach((_, lane) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, length), new THREE.MeshBasicMaterial({ color: colors.line }));
      rail.position.set(laneX(lane), 0, -length / 2 + 3);
      rails.add(rail);
    });
    arcs = steps.map((step, index) => {
      const z = -index * GAP;
      const from = laneX(step.a);
      const to = laneX(step.b);
      const height = 0.7 + 0.42 * Math.abs(step.a - step.b);
      const color = KIND_COLOR[step.k];
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(from, 0.02, z), new THREE.Vector3((from + to) / 2, height * 2, z), new THREE.Vector3(to, 0.02, z));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.05, 8, false), new THREE.MeshBasicMaterial({ color, transparent: true }));
      const ends = [from, to].map((x, end) => {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(end ? 0.11 : 0.075, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true }));
        dot.position.set(x, 0.02, z);
        return dot;
      });
      const label = sprite([String(index + 1)], { w: 96, h: 96, font: 50, disc: color });
      label.position.copy(curve.getPoint(0.5));
      label.position.y += 0.34;
      world.add(tube, ...ends, label);
      return { curve, parts: [tube, ...ends], label, color };
    });
    camZ = -read().step * GAP;
    painted = -1;
  }

  function paint(current: number) {
    arcs.forEach((arc, index) => {
      const opacity = index === current ? 1 : index < current ? 0.5 : 0.16;
      for (const part of arc.parts) part.material.opacity = opacity;
      arc.label.material.opacity = index === current ? 1 : index < current ? 0.7 : 0.35;
      arc.label.scale.setScalar(index === current ? 0.6 : 0.46);
    });
    const arc = arcs[current];
    if (arc) {
      packet.material.color.set(arc.color);
      pulse.material.color.set(arc.color);
    }
    painted = current;
  }

  function setTheme() {
    readColors();
    scene.fog = new THREE.Fog(new THREE.Color(colors.bg), 11, 30);
    for (const rail of rails.children) (rail as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.set(colors.line);
    for (const head of heads) head.userData.draw();
  }

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  let drag: { x: number; yaw: number } | null = null;
  const down = (event: PointerEvent) => (drag = { x: event.clientX, yaw });
  const move = (event: PointerEvent) => {
    if (drag) yaw = Math.max(-0.9, Math.min(0.9, drag.yaw - (event.clientX - drag.x) * 0.006));
  };
  const up = () => (drag = null);
  host.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  setTheme();
  resize();

  let last = 0;
  let raf = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    const { step, progress } = read();
    if (step !== painted) paint(step);
    const arc = arcs[step];
    if (arc) {
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
      packet.position.copy(arc.curve.getPoint(eased));
      const end = arc.curve.getPoint(1);
      const ring = Math.max(0, (progress - 0.82) / 0.18);
      pulse.position.set(end.x, 0.03, end.z);
      pulse.scale.setScalar(1 + ring * 2.2);
      pulse.material.opacity = ring > 0 && progress < 1 ? 1 - ring : 0;
    }
    camZ += (-step * GAP - camZ) * Math.min(1, dt * 3.2);
    const wide = Math.max(1, 1.9 / camera.aspect);
    const radius = 7.4 * wide;
    camera.position.set(Math.sin(yaw) * radius, 4.4 * wide, camZ + 1 + Math.cos(yaw) * radius);
    camera.lookAt(0, 0.9, camZ - 1);
    heads.forEach((head, lane) => {
      head.position.set(laneX(lane), 0.45, camZ + 2.1);
      head.scale.set(1.7 * Math.min(1.2, wide), 0.8 * Math.min(1.2, wide), 1);
    });
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return {
    setSteps,
    setTheme,
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      host.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      empty(world);
      empty(rails);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
