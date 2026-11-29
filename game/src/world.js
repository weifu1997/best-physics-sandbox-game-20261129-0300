// The sandbox itself: bodies, joints, tools, presets, challenges, particles and score.
// The physics engine owns motion; this file owns what exists and what the player does.
import { FIELD, STEP, GRAVITY, GRAVITY_MOON, MAX_BODIES, MATERIALS, TOOLS, PRESETS, CHALLENGES, BEST_KEY } from './config.js';
import { createBody, createJoint, localToWorld, setBodyStatic, stepPhysics, wakeBody } from './physics.js';
import { createRandom } from './random.js';

export const EVENT_COMPLETE = 1;
export const EVENT_HIT = 2;

const TOOLBAR_H = 64;
const CHALLENGE_H = 40;

/** The pit for the bridge challenge: ground is split, the gap is a hole to fall into. */
export const GAP = { x0: 860, x1: 1020 };

function materialProps(material) {
  const m = MATERIALS[material];
  return { density: m.density, restitution: m.restitution, friction: m.friction };
}

export function createWorld(random) {
  const state = {
    bodies: [],
    joints: [],
    particles: [],
    tool: 'ball',
    tools: TOOLS,
    presets: PRESETS,
    challenges: CHALLENGES,
    gap: GAP,
    challengeIndex: 0,
    challenge: null,
    challengeDone: false,
    challengeProgress: 0,
    score: 0,
    best: 0,
    gravityMode: 'earth',
    paused: false,
    time: 0,
    shake: 0,
    message: '',
    messageUntil: 0,
    mouse: { x: 0, y: 0, down: false, grabbed: null, grabLx: 0, grabLy: 0, ropeStart: null },
    stats: { towerBlocksOff: 0, dominoesDown: 0, ballCrossed: false, impacts: 0, bombs: 0 },
    testBall: null,
    flash: 0,
    muted: false,
  };

  function addStaticBox(x, y, w, h, material = 'stone', tag = null) {
    const body = createBody({ shape: 'box', x, y, w, h, static: true, material, tag, ...materialProps(material) });
    state.bodies.push(body);
    return body;
  }

  function buildStatics() {
    // Ground in two slabs with the bridge gap between them; pit floor far below.
    addStaticBox((GAP.x0 + 0) / 2 + 0, FIELD.groundY + 36, GAP.x0, 72, 'stone', 'ground-left');
    state.bodies[state.bodies.length - 1].x = GAP.x0 / 2;
    addStaticBox((GAP.x1 + FIELD.width) / 2, FIELD.groundY + 36, FIELD.width - GAP.x1, 72, 'stone', 'ground-right');
    addStaticBox(GAP.x0 + (GAP.x1 - GAP.x0) / 2, FIELD.groundY + 130, GAP.x1 - GAP.x0, 20, 'stone', 'pit-floor');
    // Walls.
    addStaticBox(-20, FIELD.height / 2, 40, FIELD.height, 'stone', 'wall-left');
    addStaticBox(FIELD.width + 20, FIELD.height / 2, 40, FIELD.height, 'stone', 'wall-right');
    // Tower platform (a shelf the topple challenge builds on).
    addStaticBox(400, 560, 220, 16, 'metal', 'platform');
    // Wrecker crane beam across the top (below the challenge bar, so it stays visible).
    addStaticBox(1020, 140, 260, 14, 'metal', 'crane');
  }

  function addBody(body) {
    const dynamic = state.bodies.filter((b) => !b.static);
    if (dynamic.length >= MAX_BODIES) {
      const oldest = dynamic.filter((b) => !b.pinned).sort((a, b) => a.bornAt - b.bornAt)[0];
      if (oldest) removeBody(oldest);
    }
    state.bodies.push(body);
    return body;
  }

  function removeBody(body) {
    state.joints = state.joints.filter((j) => j.a !== body && j.b !== body);
    state.bodies = state.bodies.filter((b) => b !== body);
    if (state.mouse.grabbed === body) state.mouse.grabbed = null;
    if (state.testBall === body) state.testBall = null;
  }

  function spawn(kind, x, y, opts = {}) {
    const yClamped = Math.max(y, TOOLBAR_H + CHALLENGE_H + 24);
    const at = state.time;
    let body = null;
    if (kind === 'ball') {
      body = createBody({ shape: 'circle', x, y: yClamped, r: opts.r ?? 22, material: 'rubber', tag: opts.tag ?? null, bornAt: at, ...materialProps('rubber') });
    } else if (kind === 'box') {
      body = createBody({ shape: 'box', x, y: yClamped, w: 46, h: 46, material: 'wood', tag: opts.tag ?? null, bornAt: at, ...materialProps('wood') });
    } else if (kind === 'plank') {
      body = createBody({ shape: 'box', x, y: yClamped, w: 120, h: 16, material: 'wood', tag: opts.tag ?? null, bornAt: at, ...materialProps('wood') });
    } else if (kind === 'wheel') {
      body = createBody({ shape: 'circle', x, y: yClamped, r: 30, material: 'metal', tag: opts.tag ?? null, bornAt: at, ...materialProps('metal') });
    } else if (kind === 'stone') {
      body = createBody({ shape: 'box', x, y: yClamped, w: 54, h: 54, material: 'stone', tag: opts.tag ?? null, bornAt: at, ...materialProps('stone') });
    } else if (kind === 'link') {
      body = createBody({ shape: 'circle', x, y: yClamped, r: 6, material: 'rope', tag: opts.tag ?? null, bornAt: at, ...materialProps('rope') });
    }
    if (body) {
      if (opts.angle) body.angle = opts.angle;
      if (opts.vx) body.vx = opts.vx;
      if (opts.vy) body.vy = opts.vy;
      addBody(body);
    }
    return body;
  }

  function burst(x, y, count, color, speed = 260) {
    for (let i = 0; i < count; i += 1) {
      const a = random() * Math.PI * 2;
      const v = speed * (0.3 + random() * 0.7);
      state.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 80,
        life: 0.5 + random() * 0.5,
        max: 1,
        size: 2 + random() * 4,
        color,
      });
    }
    if (state.particles.length > 400) state.particles.splice(0, state.particles.length - 400);
  }

  function bomb(x, y) {
    state.stats.bombs += 1;
    state.shake = 14;
    state.flash = 0.35;
    burst(x, y, 42, '#ffb347', 520);
    burst(x, y, 24, '#e5534b', 380);
    burst(x, y, 18, '#8b93a3', 300);
    for (const body of state.bodies) {
      if (body.static) continue;
      const dx = body.x - x;
      const dy = body.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist > 300 || dist === 0) continue;
      const force = 550 * (1 - dist / 300) + 150;
      body.vx += (dx / dist) * force;
      body.vy += (dy / dist) * force - 120;
      body.angVel += (random() - 0.5) * 6;
      wakeBody(body);
    }
  }

  function clearDynamic() {
    for (const body of [...state.bodies]) {
      if (!body.static) removeBody(body);
    }
    state.joints = [];
    state.particles = [];
    state.testBall = null;
    state.stats.towerBlocksOff = 0;
    state.stats.dominoesDown = 0;
    state.stats.ballCrossed = false;
  }

  function buildTower() {
    for (let row = 0; row < 4; row += 1) {
      for (let i = 0; i < 3; i += 1) {
        const x = 400 + (i - 1) * 48;
        const y = 560 - 8 - 23 - row * 47;
        const body = spawn('box', x, y, { tag: 'tower' });
        if (body) body.angle = 0;
      }
    }
  }

  function buildBridgeGap() {
    // Two ledges are the ground slabs; park the test ball on the left ledge.
    const ball = spawn('ball', GAP.x0 - 60, FIELD.groundY - 24, { tag: 'test-ball', r: 20 });
    state.testBall = ball;
  }

  function buildDominoes() {
    for (let i = 0; i < 14; i += 1) {
      const x = 250 + i * 40;
      const body = createBody({ shape: 'box', x, y: FIELD.groundY - 32, w: 12, h: 64, material: 'wood', tag: 'domino', bornAt: state.time, ...materialProps('wood'), friction: 0.15 });
      addBody(body);
    }
    // Starter ball rolling at the first domino's upper half, to tip it into the chain.
    const ball = spawn('ball', 180, FIELD.groundY - 48, { tag: 'starter', r: 18 });
    if (ball) ball.vx = 340;
  }

  function buildPreset(id) {
    if (id === 'tower') {
      for (let row = 0; row < 5; row += 1) {
        for (let i = 0; i < 3; i += 1) {
          spawn('box', 400 + (i - 1) * 48, FIELD.groundY - 23 - row * 47, { tag: 'tower' });
        }
      }
      spawn('ball', 400, FIELD.groundY - 320, { r: 24 });
    } else if (id === 'bridge') {
      // A pinned deck, flush with the ledges: three planks end to end (a plank is 120
      // long; 80 apart leaves a 40 overlap), their tops at the ledge level so the ball
      // rolls straight across. Pinned because a 120 plank cannot span the 160 gap on
      // its own — the player pins their own planks the same way with the pin tool.
      for (let i = 0; i < 3; i += 1) {
        const plank = spawn('plank', GAP.x0 + 20 + i * 80, FIELD.groundY + 8, {});
        if (plank) {
          plank.angle = 0;
          setBodyStatic(plank, true);
        }
      }
    } else if (id === 'domino') {
      buildDominoes();
    } else if (id === 'wrecker') {
      const anchor = { x: 1020, y: 147 };
      let prev = null;
      let first = null;
      for (let i = 0; i < 8; i += 1) {
        const link = spawn('link', anchor.x, anchor.y + 16 + i * 15, { tag: 'chain' });
        if (!link) continue;
        if (first === null) first = link;
        if (prev === null) {
          state.joints.push(createJoint(link, null, 0, 0, anchor.x, anchor.y, 16));
        } else {
          state.joints.push(createJoint(prev, link, 0, 7, 0, -7));
        }
        prev = link;
      }
      const ball = spawn('ball', anchor.x, anchor.y + 16 + 8 * 15 + 26, { tag: 'wrecker', r: 34 });
      if (ball && prev) {
        ball.material = 'metal';
        state.joints.push(createJoint(prev, ball, 0, 7, 0, -30));
        // The chain links are far lighter than the metal ball, so the link joints
        // alone cannot carry it (they stretch ~40px each under its swing). Anchor
        // the ball to the pivot directly at the chain's full length: the links then
        // only carry their own weight, which they hold, and the ball pendulums.
        state.joints.push(createJoint(ball, null, 0, 0, anchor.x, anchor.y));
      }
      if (ball) ball.vx = -160;
    } else if (id === 'pyramid') {
      for (let row = 0; row < 4; row += 1) {
        const n = 4 - row;
        for (let i = 0; i < n; i += 1) {
          spawn('box', 640 + (i - (n - 1) / 2) * 48, FIELD.groundY - 23 - row * 47, {});
        }
      }
    }
  }

  function setChallenge(index) {
    state.challengeIndex = index;
    state.challenge = CHALLENGES[index];
    state.challengeDone = false;
    state.challengeProgress = 0;
    clearDynamic();
    if (state.challenge.setup === 'tower') buildTower();
    else if (state.challenge.setup === 'bridge-gap') buildBridgeGap();
    else if (state.challenge.setup === 'domino') buildDominoes();
    showMessage(`${state.challenge.title} — ${state.challenge.goal}`);
  }

  function showMessage(text, seconds = 4) {
    state.message = text;
    state.messageUntil = state.time + seconds;
  }

  function countProgress() {
    const c = state.challenge;
    if (!c) return 0;
    if (c.id === 'topple') {
      let off = 0;
      for (const b of state.bodies) {
        if (b.tag !== 'tower') continue;
        if (b.x < 290 || b.x > 510 || b.y > 600) off += 1;
      }
      state.stats.towerBlocksOff = off;
      return off;
    }
    if (c.id === 'domino') {
      let down = 0;
      for (const b of state.bodies) {
        if (b.tag !== 'domino') continue;
        if (Math.abs(b.angle) > 0.5 || b.y > FIELD.groundY - 10) down += 1;
      }
      state.stats.dominoesDown = down;
      return down;
    }
    if (c.id === 'bridge') {
      const ball = state.testBall;
      if (ball && ball.x > GAP.x1 + 10 && ball.y < FIELD.groundY) {
        state.stats.ballCrossed = true;
        return 1;
      }
      return 0;
    }
    return 0;
  }

  function bodyAt(x, y) {
    for (let i = state.bodies.length - 1; i >= 0; i -= 1) {
      const b = state.bodies[i];
      if (b.static) continue;
      if (b.shape === 'circle') {
        if (Math.hypot(x - b.x, y - b.y) <= b.r + 4) return b;
      } else {
        const c = Math.cos(-b.angle);
        const s = Math.sin(-b.angle);
        const dx = x - b.x;
        const dy = y - b.y;
        const lx = dx * c - dy * s;
        const ly = dx * s + dy * c;
        if (Math.abs(lx) <= b.w / 2 + 4 && Math.abs(ly) <= b.h / 2 + 4) return b;
      }
    }
    return null;
  }

  function pointerDown(x, y) {
    state.mouse.x = x;
    state.mouse.y = y;
    state.mouse.down = true;
    if (y < TOOLBAR_H + CHALLENGE_H) return;
    const tool = state.tool;
    if (tool === 'grab') {
      const body = bodyAt(x, y);
      if (body) {
        const c = Math.cos(-body.angle);
        const s = Math.sin(-body.angle);
        const dx = x - body.x;
        const dy = y - body.y;
        state.mouse.grabbed = body;
        state.mouse.grabLx = dx * c - dy * s;
        state.mouse.grabLy = dx * s + dy * c;
        wakeBody(body);
      }
      return;
    }
    if (tool === 'erase') {
      const body = bodyAt(x, y);
      if (body) {
        burst(body.x, body.y, 10, '#8b93a3', 160);
        removeBody(body);
      }
      return;
    }
    if (tool === 'pin') {
      const body = bodyAt(x, y);
      if (body) {
        setBodyStatic(body, !body.static);
        showMessage(body.static ? 'Pinned — it will not move' : 'Freed — it falls again', 2);
      }
      return;
    }
    if (tool === 'bomb') {
      bomb(x, y);
      return;
    }
    if (tool === 'rope') {
      state.mouse.ropeStart = { x, y };
      return;
    }
    spawn(tool, x, y);
  }

  function pointerMove(x, y) {
    state.mouse.x = x;
    state.mouse.y = y;
  }

  function pointerUp(x, y) {
    state.mouse.down = false;
    if (state.mouse.ropeStart) {
      const start = state.mouse.ropeStart;
      state.mouse.ropeStart = null;
      const dist = Math.hypot(x - start.x, y - start.y);
      if (dist < 30) return;
      const links = Math.max(3, Math.min(24, Math.round(dist / 15)));
      let prev = null;
      for (let i = 0; i <= links; i += 1) {
        const t = i / links;
        const link = spawn('link', start.x + (x - start.x) * t, start.y + (y - start.y) * t, { tag: 'rope' });
        if (!link) continue;
        if (i === 0) {
          state.joints.push(createJoint(link, null, 0, 0, start.x, start.y, 0));
        } else if (prev) {
          state.joints.push(createJoint(prev, link, 0, 0, 0, 0));
        }
        prev = link;
      }
      const endBody = bodyAt(x, y);
      if (prev && endBody && endBody !== prev) {
        state.joints.push(createJoint(prev, endBody, 0, 0, 0, 0));
      }
      return;
    }
    state.mouse.grabbed = null;
  }

  /** The grab spring: pull the held body toward the pointer, with damping. */
  function applyGrab(dt) {
    const mouse = state.mouse;
    if (!mouse.grabbed || !mouse.down) return;
    const body = mouse.grabbed;
    const anchor = localToWorld(body, mouse.grabLx, mouse.grabLy);
    const dx = mouse.x - anchor.x;
    const dy = mouse.y - anchor.y;
    const stiffness = 260;
    const damping = 14;
    const fx = dx * stiffness - body.vx * damping;
    const fy = dy * stiffness - body.vy * damping;
    body.vx += fx * body.invMass * dt;
    body.vy += fy * body.invMass * dt;
    const rx = anchor.x - body.x;
    const ry = anchor.y - body.y;
    body.angVel += body.invInertia * (rx * fy - ry * fx) * dt;
    wakeBody(body);
  }

  function onImpact(a, b, speed, x, y) {
    state.stats.impacts += 1;
    if (speed > 260) {
      const color = speed > 520 ? '#ffb347' : '#c9ced8';
      burst(x, y, Math.min(14, Math.round(speed / 60)), color, 200);
      if (speed > 520) state.shake = Math.max(state.shake, 4);
    }
  }

  function step(dt) {
    state.time += dt;
    if (state.paused) return 0;
    applyGrab(dt);
    const gravity = state.gravityMode === 'moon' ? GRAVITY_MOON : GRAVITY;
    stepPhysics(state.bodies, state.joints, gravity, dt, onImpact);
    // Safety net: a body tunnelled below the world is retired instead of falling forever.
    for (const body of [...state.bodies]) {
      if (!body.static && body.y > 900) removeBody(body);
    }
    // Particles.
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      p.vy += 500 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 30);
    if (state.flash > 0) state.flash = Math.max(0, state.flash - dt);
    // Challenge progress.
    if (state.challenge && !state.challengeDone) {
      const progress = countProgress();
      state.challengeProgress = progress;
      if (progress >= state.challenge.target) {
        state.challengeDone = true;
        state.score += state.challenge.points;
        if (state.score > state.best) {
          state.best = state.score;
          try { window.localStorage.setItem(BEST_KEY, String(state.best)); } catch { /* storage off */ }
        }
        showMessage(`Challenge complete! +${state.challenge.points} points`, 5);
        burst(640, 300, 60, '#f2c94c', 420);
        return EVENT_COMPLETE;
      }
    }
    return 0;
  }

  function reset() {
    state.bodies = [];
    state.joints = [];
    state.particles = [];
    state.time = 0;
    state.score = 0;
    state.challengeDone = false;
    state.stats = { towerBlocksOff: 0, dominoesDown: 0, ballCrossed: false, impacts: 0, bombs: 0 };
    state.testBall = null;
    state.mouse.grabbed = null;
    state.mouse.ropeStart = null;
    try {
      state.best = Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
    } catch {
      state.best = 0;
    }
    buildStatics();
  }

  reset();
  setChallenge(0);
  // A lively opening scene: a small tower already standing, a ball mid-bounce.
  buildPreset('pyramid');
  return {
    state,
    step,
    reset,
    spawn,
    bomb,
    buildPreset,
    setChallenge,
    clearDynamic,
    pointerDown,
    pointerMove,
    pointerUp,
    showMessage,
    tools: TOOLS,
    presets: PRESETS,
    challenges: CHALLENGES,
    toolbarH: TOOLBAR_H,
    challengeH: CHALLENGE_H,
    gap: GAP,
  };
}

export { STEP };
