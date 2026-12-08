// The 60-second guided tour: a time-based camera path (independent of frame rate).
//   0 – 8.5 s   walk down the avenue: the ticket queue, the gate, the hologram planet
//   8.5 – 57.5  one lap of the ring path, looking into each enclosure in turn
//   57.5 – 60   turn back to the hologram, fade, and start again
import * as THREE from 'three';
import { R, TOUR_SECONDS, ENCLOSURES, clamp, smooth, polar } from './config.js';

const A = new THREE.Vector3(1.6, 1.45, 29.0), B = new THREE.Vector3(0, 3.6, 17.2), C = new THREE.Vector3(0, 3.6, 0);
const AV = 8.5, RING = TOUR_SECONDS - 2.5 - AV, LEAD = 10, EYE = 1.75, CRANE = 2.5;
// where each enclosure starts, as an unwrapped angle (the lap runs from 90 to 450 degrees)
const STARTS = ENCLOSURES.map((e) => e.a0 + (e.a0 < 90 ? 360 : 0)).sort((p, q) => p - q);
// strolling pace: the camera lingers in front of each enclosure and hurries through the gaps
function ringAngle(lin) {
  let i = 0; while (i < STARTS.length - 1 && lin >= STARTS[i + 1] - 2) i++;
  const pitch = i < STARTS.length - 1 ? STARTS[i + 1] - STARTS[i] : 36;
  return lin - 2.0 * Math.sin((lin - STARTS[i] - 6) / pitch * 2 * Math.PI);
}
const d0 = new THREE.Vector3(), d1 = new THREE.Vector3(), ring = new THREE.Vector3();

// Smoothly turns the view from the direction d0 towards the direction d1 (yaw and pitch are
// interpolated separately, so the camera pans instead of flipping over the top and never
// looks at a point it is walking through).
function turn(out, from, to, w) {
  const y0 = Math.atan2(from.x, from.z), y1 = Math.atan2(to.x, to.z);
  let dy = y1 - y0; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  const p0 = Math.asin(clamp(from.y, -1, 1)), p1 = Math.asin(clamp(to.y, -1, 1));
  const yaw = y0 + dy * w, pitch = p0 + (p1 - p0) * w, cp = Math.cos(pitch);
  out.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
}

export function tourPose(t, pos, look) {
  t = ((t % TOUR_SECONDS) + TOUR_SECONDS) % TOUR_SECONDS;
  if (t < AV) {
    const u = t / AV, e = 0.35 * u + 0.65 * smooth(u);    // mostly steady walking pace
    pos.set(-1.3 * (1 - e), EYE + (CRANE - EYE) * smooth((t - (AV - 1.4)) / 3.2), 31.5 + (R.cam - 31.5) * e);
    d0.copy(A).sub(pos).normalize(); d1.copy(B).sub(pos).normalize();
    turn(look, d0, d1, smooth((t - 1.7) / 2.0));          // the ticket queue, then the gate
    d0.copy(C).sub(pos).normalize(); d1.copy(look);
    turn(look, d1, d0, smooth((t - 3.8) / 1.7));          // through the gate to the hologram
    look.add(pos);
    return { phase: 'avenue', angle: 90 };
  }
  const a = ringAngle(90 + 360 * clamp((t - AV) / RING, 0, 1));
  pos.copy(polar(R.cam, a, CRANE));   // a little above head height, so the camera sees over the visitors
  ring.copy(polar(21, a + LEAD, 1.2)).sub(pos).normalize();
  if (t < AV + 2.6) { d0.copy(C).sub(pos).normalize(); turn(look, d0, ring, smooth((t - AV) / 2.6)); }      // pan from the hologram to the first enclosure
  else if (t > TOUR_SECONDS - 2.5) { d0.copy(C).sub(pos).normalize(); turn(look, ring, d0, smooth((t - (TOUR_SECONDS - 2.5)) / 2.5)); }
  else look.copy(ring);
  look.add(pos);
  return { phase: 'ring', angle: a + LEAD };
}
