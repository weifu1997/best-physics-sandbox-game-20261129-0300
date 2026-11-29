// A small 2D rigid-body engine: circles and oriented boxes, gravity, distance joints,
// and impulse collisions with restitution and friction. Fixed step, semi-implicit Euler.
// Bodies carry everything the world and the renderer need; the engine owns only motion.
import { GRAVITY, JOINT_ITERATIONS, COLLISION_ITERATIONS, SLEEP_SPEED, SLEEP_SECONDS } from './config.js';

let nextId = 1;

/** Mass, inertia and inverse mass for a body from its material density and size. */
function computeMass(body) {
  if (body.static) {
    body.mass = Infinity;
    body.invMass = 0;
    body.inertia = Infinity;
    body.invInertia = 0;
    return;
  }
  const area = body.shape === 'circle' ? Math.PI * body.r * body.r : body.w * body.h;
  body.mass = Math.max(0.05, body.density * area);
  body.invMass = 1 / body.mass;
  body.inertia = body.shape === 'circle'
    ? 0.5 * body.mass * body.r * body.r
    : (body.mass * (body.w * body.w + body.h * body.h)) / 12;
  body.invInertia = 1 / body.inertia;
}

export function createBody(opts) {
  const body = {
    id: nextId,
    shape: opts.shape,
    x: opts.x,
    y: opts.y,
    vx: opts.vx ?? 0,
    vy: opts.vy ?? 0,
    angle: opts.angle ?? 0,
    angVel: opts.angVel ?? 0,
    r: opts.r ?? 0,
    w: opts.w ?? 0,
    h: opts.h ?? 0,
    static: !!opts.static,
    material: opts.material ?? 'wood',
    density: opts.density,
    restitution: opts.restitution,
    friction: opts.friction,
    pinned: !!opts.static,
    tag: opts.tag ?? null,
    sleepTimer: 0,
    asleep: false,
    bornAt: opts.bornAt ?? 0,
  };
  nextId += 1;
  computeMass(body);
  return body;
}

/** A distance joint between two bodies (or a body and a fixed world point when `b` is null). */
export function createJoint(a, b, ax, ay, bx, by, rest = null) {
  const pa = localToWorld(a, ax, ay);
  const pb = b === null ? { x: bx, y: by } : localToWorld(b, bx, by);
  return {
    a,
    b,
    ax,
    ay,
    bx,
    by,
    rest: rest ?? Math.hypot(pb.x - pa.x, pb.y - pa.y),
  };
}

export function localToWorld(body, lx, ly) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return { x: body.x + lx * c - ly * s, y: body.y + lx * s + ly * c };
}

function worldToLocal(body, wx, wy) {
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  const dx = wx - body.x;
  const dy = wy - body.y;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function boxCorners(body) {
  const hw = body.w / 2;
  const hh = body.h / 2;
  return [
    localToWorld(body, -hw, -hh),
    localToWorld(body, hw, -hh),
    localToWorld(body, hw, hh),
    localToWorld(body, -hw, hh),
  ];
}

function boxAxes(body) {
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  return [{ x: c, y: s }, { x: -s, y: c }];
}

/** Apply an impulse at a world point, changing linear and angular velocity. */
function applyImpulse(body, ix, iy, px, py) {
  if (body.invMass === 0) return;
  body.vx += ix * body.invMass;
  body.vy += iy * body.invMass;
  const rx = px - body.x;
  const ry = py - body.y;
  body.angVel += body.invInertia * (rx * iy - ry * ix);
}

/** Velocity of a body at a world point (linear plus the spin around its centre). */
function pointVelocity(body, px, py) {
  const rx = px - body.x;
  const ry = py - body.y;
  return { x: body.vx - body.angVel * ry, y: body.vy + body.angVel * rx };
}

/**
 * Push two overlapping bodies apart along the normal, split by inverse mass.
 * Returns the impact speed, so the world can spark particles and count hard hits.
 */
function correctPosition(a, b, nx, ny, penetration) {
  const totalInv = a.invMass + b.invMass;
  if (totalInv === 0) return;
  const percent = 0.8;
  const slop = 0.5;
  const push = (Math.max(penetration - slop, 0) / totalInv) * percent;
  a.x -= nx * push * a.invMass;
  a.y -= ny * push * a.invMass;
  b.x += nx * push * b.invMass;
  b.y += ny * push * b.invMass;
}

/** A normal impulse (with restitution) and a friction impulse at one contact point. */
function applyContactImpulse(a, b, nx, ny, px, py) {
  const totalInv = a.invMass + b.invMass;
  if (totalInv === 0) return 0;
  const va = pointVelocity(a, px, py);
  const vb = pointVelocity(b, px, py);
  const rvx = vb.x - va.x;
  const rvy = vb.y - va.y;
  const vn = rvx * nx + rvy * ny;
  if (vn > 0) return 0;
  const restitution = Math.min(a.restitution, b.restitution);
  // Restitution slop: a gentle touch does not bounce, so a settled stack stays settled.
  const rest = -vn < 30 ? 0 : restitution;
  const ra = { x: px - a.x, y: py - a.y };
  const rb = { x: px - b.x, y: py - b.y };
  const raCn = ra.x * ny - ra.y * nx;
  const rbCn = rb.x * ny - rb.y * nx;
  const kn = totalInv + a.invInertia * raCn * raCn + b.invInertia * rbCn * rbCn;
  const jn = (-(1 + rest) * vn) / kn;
  applyImpulse(a, -jn * nx, -jn * ny, px, py);
  applyImpulse(b, jn * nx, jn * ny, px, py);
  applyFriction(a, b, nx, ny, px, py, jn);
  return -vn;
}

/** A Coulomb friction impulse at a point, from the relative velocity right now. */
function applyFriction(a, b, nx, ny, px, py, jnCap) {
  const totalInv = a.invMass + b.invMass;
  if (totalInv === 0 || jnCap <= 0) return;
  const va = pointVelocity(a, px, py);
  const vb = pointVelocity(b, px, py);
  const tx = -ny;
  const ty = nx;
  const vt = (vb.x - va.x) * tx + (vb.y - va.y) * ty;
  if (vt === 0) return;
  const ra = { x: px - a.x, y: py - a.y };
  const rb = { x: px - b.x, y: py - b.y };
  const raCt = ra.x * ty - ra.y * tx;
  const rbCt = rb.x * ty - rb.y * tx;
  const kt = totalInv + a.invInertia * raCt * raCt + b.invInertia * rbCt * rbCt;
  let jt = -vt / kt;
  const mu = Math.sqrt(a.friction * b.friction);
  jt = Math.max(-mu * jnCap, Math.min(mu * jnCap, jt));
  applyImpulse(a, -jt * tx, -jt * ty, px, py);
  applyImpulse(b, jt * tx, jt * ty, px, py);
}

/**
 * Resolve one contact: push the bodies apart along the normal, then a normal impulse
 * (with restitution) and a friction impulse at the contact point.
 * Returns the impact speed, so the world can spark particles and count hard hits.
 */
function resolveContact(a, b, nx, ny, penetration, px, py) {
  correctPosition(a, b, nx, ny, penetration);
  return applyContactImpulse(a, b, nx, ny, px, py);
}

function collideCircleCircle(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = a.r + b.r;
  if (dist >= min || dist === 0) return 0;
  const nx = dx / dist;
  const ny = dy / dist;
  return resolveContact(a, b, nx, ny, min - dist, a.x + nx * a.r, a.y + ny * a.r);
}

function collideCircleBox(circle, box) {
  const local = worldToLocal(box, circle.x, circle.y);
  const hw = box.w / 2;
  const hh = box.h / 2;
  const cx = Math.max(-hw, Math.min(hw, local.x));
  const cy = Math.max(-hh, Math.min(hh, local.y));
  const closest = localToWorld(box, cx, cy);
  let dx = circle.x - closest.x;
  let dy = circle.y - closest.y;
  let dist = Math.hypot(dx, dy);
  if (dist > circle.r) return 0;
  if (dist === 0) {
    // Centre inside the box: push out along the least-penetrating face.
    const px = hw - Math.abs(local.x);
    const py = hh - Math.abs(local.y);
    if (px < py) {
      const s = local.x >= 0 ? 1 : -1;
      const p = localToWorld(box, s * hw, local.y);
      return resolveContact(box, circle, s * Math.cos(box.angle), s * Math.sin(box.angle), circle.r + px, p.x, p.y);
    }
    const s = local.y >= 0 ? 1 : -1;
    const p = localToWorld(box, local.x, s * hh);
    return resolveContact(box, circle, -s * Math.sin(box.angle), s * Math.cos(box.angle), circle.r + py, p.x, p.y);
  }
  dx /= dist;
  dy /= dist;
  return resolveContact(box, circle, dx, dy, circle.r - dist, closest.x, closest.y);
}

function projectOnto(corners, ax, ay) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of corners) {
    const v = p.x * ax + p.y * ay;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

function collideBoxBox(a, b) {
  const cornersA = boxCorners(a);
  const cornersB = boxCorners(b);
  const axes = [...boxAxes(a), ...boxAxes(b)];
  let bestOverlap = Infinity;
  let bestAxis = null;
  for (const axis of axes) {
    const pa = projectOnto(cornersA, axis.x, axis.y);
    const pb = projectOnto(cornersB, axis.x, axis.y);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return 0;
    if (overlap < bestOverlap) {
      bestOverlap = overlap;
      bestAxis = axis;
    }
  }
  let nx = bestAxis.x;
  let ny = bestAxis.y;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // Two-point manifold: the two deepest vertices of each box along the normal, paired
  // by their position along the tangent, so the two impulses' torques cancel on a flat
  // stack instead of spinning it. One positional correction at their midpoint.
  const tx = -ny;
  const ty = nx;
  const alongA = [...cornersA].sort((p, q) => (p.x * nx + p.y * ny) - (q.x * nx + q.y * ny));
  const alongB = [...cornersB].sort((p, q) => (p.x * nx + p.y * ny) - (q.x * nx + q.y * ny));
  const deepA = [alongA[alongA.length - 1], alongA[alongA.length - 2]].sort((p, q) => (p.x * tx + p.y * ty) - (q.x * tx + q.y * ty));
  const deepB = [alongB[0], alongB[1]].sort((p, q) => (p.x * tx + p.y * ty) - (q.x * tx + q.y * ty));
  const points = [
    { x: (deepA[0].x + deepB[0].x) / 2, y: (deepA[0].y + deepB[0].y) / 2 },
    { x: (deepA[1].x + deepB[1].x) / 2, y: (deepA[1].y + deepB[1].y) / 2 },
  ];
  // Clamp the points into the contacting faces' overlap along the tangent: a small box
  // on a wide floor must not borrow the floor's far corners as its contact points (their
  // lever arm would shrink the effective mass to nothing and spin the box). The faces
  // are the two deepest corners of each box, not all four corners: for a tilted box the
  // whole box spans far wider than the face that actually touches.
  const projA = deepA.map((p) => p.x * tx + p.y * ty);
  const projB = deepB.map((p) => p.x * tx + p.y * ty);
  const tMin = Math.max(Math.min(...projA), Math.min(...projB));
  const tMax = Math.min(Math.max(...projA), Math.max(...projB));
  for (const p of points) {
    const t = p.x * tx + p.y * ty;
    const clamped = Math.max(tMin, Math.min(tMax, t));
    p.x += tx * (clamped - t);
    p.y += ty * (clamped - t);
  }
  correctPosition(a, b, nx, ny, bestOverlap);
  // Solve the two contact points as one coupled 2x2 system: an impulse at one point
  // changes the normal velocity at the other through the bodies' spin, so solving them
  // one after another leaves a residual torque that spins a settled stack. The matrix
  // below is the exact coupling; solving it once gives both impulses at once.
  const totalInv = a.invMass + b.invMass;
  if (totalInv === 0) return 0;
  const vns = [];
  const cs = [[], []];
  for (let i = 0; i < 2; i += 1) {
    const va = pointVelocity(a, points[i].x, points[i].y);
    const vb = pointVelocity(b, points[i].x, points[i].y);
    vns.push((vb.x - va.x) * nx + (vb.y - va.y) * ny);
    cs[0].push((points[i].x - a.x) * ny - (points[i].y - a.y) * nx);
    cs[1].push((points[i].x - b.x) * ny - (points[i].y - b.y) * nx);
  }
  if (vns[0] > 0 && vns[1] > 0) return 0;
  const restitution = Math.min(a.restitution, b.restitution);
  const rest = Math.max(-vns[0], -vns[1]) < 30 ? 0 : restitution;
  const k = (i, j) => totalInv + a.invInertia * cs[0][i] * cs[0][j] + b.invInertia * cs[1][i] * cs[1][j];
  const k11 = k(0, 0);
  const k12 = k(0, 1);
  const k22 = k(1, 1);
  const det = k11 * k22 - k12 * k12;
  let j1 = 0;
  let j2 = 0;
  if (det > 1e-9) {
    const r1 = -(1 + rest) * vns[0];
    const r2 = -(1 + rest) * vns[1];
    j1 = (r1 * k22 - r2 * k12) / det;
    j2 = (r2 * k11 - r1 * k12) / det;
    if (j1 < 0) {
      j1 = 0;
      j2 = Math.max(0, (-(1 + rest) * vns[1]) / k22);
    } else if (j2 < 0) {
      j2 = 0;
      j1 = Math.max(0, (-(1 + rest) * vns[0]) / k11);
    }
  } else {
    // Degenerate manifold (both points nearly the same): fall back to independent solves.
    return Math.max(
      applyContactImpulse(a, b, nx, ny, points[0].x, points[0].y),
      applyContactImpulse(a, b, nx, ny, points[1].x, points[1].y),
    );
  }
  const js = [j1, j2];
  let impact = 0;
  for (let i = 0; i < 2; i += 1) {
    if (js[i] <= 0) continue;
    applyImpulse(a, -js[i] * nx, -js[i] * ny, points[i].x, points[i].y);
    applyImpulse(b, js[i] * nx, js[i] * ny, points[i].x, points[i].y);
    applyFriction(a, b, nx, ny, points[i].x, points[i].y, js[i]);
    impact = Math.max(impact, -vns[i]);
  }
  return impact;
}

/** Collide one pair; returns the hardest impact speed (0 when they do not touch). */
export function collidePair(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return collideCircleCircle(a, b);
  if (a.shape === 'circle') return collideCircleBox(a, b);
  if (b.shape === 'circle') return collideCircleBox(b, a);
  return collideBoxBox(a, b);
}

/** One distance-joint pass: pull the two anchor points back to their rest length. */
function solveJoint(joint) {
  const a = joint.a;
  const b = joint.b;
  const pa = localToWorld(a, joint.ax, joint.ay);
  const pb = b === null ? { x: joint.bx, y: joint.by } : localToWorld(b, joint.bx, joint.by);
  let dx = pb.x - pa.x;
  let dy = pb.y - pa.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return;
  dx /= dist;
  dy /= dist;
  // Velocity: cancel the separating part of the anchors' relative velocity, or the
  // position fix alone loses to a heavy mass that keeps accelerating apart (the
  // wrecker chain stretched to 3x its length under its ball).
  const va = pointVelocity(a, pa.x, pa.y);
  const vb = b === null ? { x: 0, y: 0 } : pointVelocity(b, pb.x, pb.y);
  const rvn = (vb.x - va.x) * dx + (vb.y - va.y) * dy;
  if (rvn > 0) {
    const rax = pa.x - a.x;
    const ray = pa.y - a.y;
    const rbx = b === null ? 0 : pb.x - b.x;
    const rby = b === null ? 0 : pb.y - b.y;
    // Effective mass along the joint axis; circles take the impulse at their centre
    // (no torque), so they contribute only their inverse mass.
    const ka = a.shape === 'circle' ? a.invMass : a.invMass + a.invInertia * (rax * dy - ray * dx) ** 2;
    const kb = b === null ? 0 : (b.shape === 'circle' ? b.invMass : b.invMass + b.invInertia * (rbx * dy - rby * dx) ** 2);
    const j = rvn / (ka + kb);
    // Apply the impulse at the anchor — except on circles, whose spin is invisible
    // and whose tiny inertia would whirl (the chain links spun at 600+ deg/s from
    // joint torque alone). A circle's anchor velocity is its centre velocity.
    if (a.shape === 'circle') { a.vx += dx * j * a.invMass; a.vy += dy * j * a.invMass; }
    else applyImpulse(a, dx * j, dy * j, pa.x, pa.y);
    if (b !== null) {
      if (b.shape === 'circle') { b.vx -= dx * j * b.invMass; b.vy -= dy * j * b.invMass; }
      else applyImpulse(b, -dx * j, -dy * j, pb.x, pb.y);
    }
  }
  const diff = dist - joint.rest;
  const wa = a.invMass;
  const wb = b === null ? 0 : b.invMass;
  const total = wa + wb;
  if (total === 0) return;
  const k = 0.9;
  a.x += dx * diff * k * (wa / total);
  a.y += dy * diff * k * (wa / total);
  if (b !== null) {
    b.x -= dx * diff * k * (wb / total);
    b.y -= dy * diff * k * (wb / total);
  }
}

/**
 * Advance the world one fixed step. `bodies` are all bodies (static first is fine),
 * `joints` the distance constraints, `gravity` the current pull, `onImpact` is called
 * with (bodyA, bodyB, speed, x, y) for the hardest hit of the step, if any.
 */
export function stepPhysics(bodies, joints, gravity, dt, onImpact) {
  for (const body of bodies) {
    if (body.static || body.asleep) continue;
    body.vy += gravity * dt;
    body.vx *= 0.999;
    body.vy *= 0.999;
    // Cap speed so a hard hit can never tunnel a body through the floor.
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > 1100) {
      body.vx = (body.vx / speed) * 1100;
      body.vy = (body.vy / speed) * 1100;
    }
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.angVel * dt;
    body.angVel *= 0.995;
  }
  for (let i = 0; i < JOINT_ITERATIONS; i += 1) {
    for (const joint of joints) solveJoint(joint);
  }
  let hardest = 0;
  let hardestAt = null;
  let hardestPair = null;
  for (let iter = 0; iter < COLLISION_ITERATIONS; iter += 1) {
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const a = bodies[i];
        const b = bodies[j];
        if (a.invMass === 0 && b.invMass === 0) continue;
        if (a.asleep && b.asleep) continue;
        // Cheap broadphase: bounding circles.
        const ra = a.shape === 'circle' ? a.r : Math.hypot(a.w, a.h) / 2;
        const rb = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (dx * dx + dy * dy > (ra + rb) * (ra + rb)) continue;
        const impact = collidePair(a, b);
        if (impact > hardest) {
          hardest = impact;
          hardestAt = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          hardestPair = [a, b];
        }
      }
    }
  }
  // Sleep slow bodies so a settled tower stops jittering; any hit wakes its bodies.
  for (const body of bodies) {
    if (body.static) continue;
    const speed = Math.hypot(body.vx, body.vy) + Math.abs(body.angVel) * 20;
    if (speed < SLEEP_SPEED) {
      body.sleepTimer += dt;
      if (body.sleepTimer > SLEEP_SECONDS) {
        body.asleep = true;
        body.vx = 0;
        body.vy = 0;
        body.angVel = 0;
      }
    } else {
      body.sleepTimer = 0;
      body.asleep = false;
    }
  }
  if (hardest > 0 && onImpact && hardestPair) {
    for (const body of hardestPair) {
      body.asleep = false;
      body.sleepTimer = 0;
    }
    onImpact(hardestPair[0], hardestPair[1], hardest, hardestAt.x, hardestAt.y);
  }
}

/** Wake a body and everything touching it (a bomb, a grab, or a hard hit does this). */
export function wakeBody(body) {
  body.asleep = false;
  body.sleepTimer = 0;
}

/** Pin a body still (or free it): static bodies have no mass and never move. */
export function setBodyStatic(body, value) {
  body.static = value;
  body.pinned = value;
  if (value) {
    body.invMass = 0;
    body.invInertia = 0;
    body.vx = 0;
    body.vy = 0;
    body.angVel = 0;
    body.asleep = false;
  } else {
    computeMass(body);
  }
}

export { GRAVITY };
