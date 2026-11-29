// Everything the player sees: the sandbox scene, the build toolbar, the challenge bar,
// particles, and the title / paused / complete overlays. The canvas is a fixed 1280x720
// logical field; CSS scales it to the window. `toolbarHit` shares this file's exact button
// geometry with the input handler, so a drawn button is always the button you click.
import { FIELD, MATERIALS, PALETTE, FONT } from './config.js';
import { localToWorld } from './physics.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_COMPLETE = 'complete';

/** Toolbar geometry: ten tool buttons, then gravity / pause / clear on the right. */
const TOOLBAR = { y: 8, h: 48, x0: 8, w: 84, gap: 8 };
const SIDE_BUTTONS = [
  { id: 'gravity', x: 944, w: 104, label: 'Gravity' },
  { id: 'pause', x: 1056, w: 72, label: 'Pause' },
  { id: 'clear', x: 1136, w: 72, label: 'Clear' },
];
/** Challenge bar geometry: text left, preset stamps middle, Next / Roll on the right. */
const PRESET_BAR = { y: 70, h: 28, x0: 580, w: 92, gap: 8 };
const NEXT_BUTTON = { x: 1088, y: 70, w: 88, h: 28 };
const ROLL_BUTTON = { x: 1184, y: 70, w: 88, h: 28 };

function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

/** What, if anything, the point (x, y) hits in the toolbar or the challenge bar. */
export function toolbarHit(state, x, y) {
  if (y < 64) {
    for (let i = 0; i < state.tools?.length; i += 1) {
      const r = { x: TOOLBAR.x0 + i * (TOOLBAR.w + TOOLBAR.gap), y: TOOLBAR.y, w: TOOLBAR.w, h: TOOLBAR.h };
      if (inRect(x, y, r)) return { type: 'tool', id: state.tools[i].id };
    }
    for (const b of SIDE_BUTTONS) {
      if (inRect(x, y, { ...b, y: TOOLBAR.y, h: TOOLBAR.h })) return { type: b.id };
    }
    return null;
  }
  if (y >= 64 && y < 104) {
    for (let i = 0; i < state.presets?.length; i += 1) {
      const r = { x: PRESET_BAR.x0 + i * (PRESET_BAR.w + PRESET_BAR.gap), y: PRESET_BAR.y, w: PRESET_BAR.w, h: PRESET_BAR.h };
      if (inRect(x, y, r)) return { type: 'preset', id: state.presets[i].id, label: state.presets[i].label };
    }
    if (inRect(x, y, NEXT_BUTTON)) return { type: 'challenge-next' };
    if (state.challenge && state.challenge.id === 'bridge' && inRect(x, y, ROLL_BUTTON)) {
      return { type: 'roll' };
    }
    return null;
  }
  return null;
}

/** Deterministic speckle for one body: the same body always draws the same grain. */
function hash(n, i) {
  const v = Math.sin(n * 127.1 + i * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

export function createRenderer(canvas) {
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  const ctx = canvas.getContext('2d');

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBackground(state) {
    const sky = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    sky.addColorStop(0, '#1a2030');
    sky.addColorStop(0.55, '#232a3d');
    sky.addColorStop(1, '#141821');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Faint stars and a far skyline, so the scene reads as a place, not a void.
    ctx.fillStyle = 'rgba(238, 241, 245, 0.35)';
    for (let i = 0; i < 40; i += 1) {
      const sx = hash(7, i) * FIELD.width;
      const sy = hash(13, i) * 240;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.fillStyle = '#1d2334';
    for (let i = 0; i < 9; i += 1) {
      const bx = i * 150 + hash(3, i) * 60;
      const bh = 90 + hash(5, i) * 130;
      ctx.fillRect(bx, FIELD.groundY - bh, 120, bh);
    }
    // The pit: a dark hole between the ground slabs.
    ctx.fillStyle = PALETTE.pit;
    ctx.fillRect(state.gap.x0, FIELD.groundY, state.gap.x1 - state.gap.x0, FIELD.height - FIELD.groundY);
  }

  function drawBody(body) {
    const mat = MATERIALS[body.material];
    ctx.save();
    ctx.translate(body.x, body.y);
    ctx.rotate(body.angle);
    if (body.shape === 'circle') {
      const g = ctx.createRadialGradient(-body.r * 0.35, -body.r * 0.4, body.r * 0.1, 0, 0, body.r);
      g.addColorStop(0, mat.light);
      g.addColorStop(0.6, mat.fill);
      g.addColorStop(1, mat.dark);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, body.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = mat.line;
      ctx.stroke();
      if (body.material === 'metal') {
        // Wheel spokes.
        ctx.strokeStyle = mat.line;
        ctx.lineWidth = 3;
        for (let i = 0; i < 4; i += 1) {
          const a = (i * Math.PI) / 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * body.r * 0.25, Math.sin(a) * body.r * 0.25);
          ctx.lineTo(Math.cos(a) * body.r * 0.85, Math.sin(a) * body.r * 0.85);
          ctx.stroke();
        }
        ctx.fillStyle = mat.light;
        ctx.beginPath();
        ctx.arc(0, 0, body.r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else if (body.r > 10) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(-body.r * 0.35, -body.r * 0.4, body.r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const hw = body.w / 2;
      const hh = body.h / 2;
      const g = ctx.createLinearGradient(0, -hh, 0, hh);
      g.addColorStop(0, mat.light);
      g.addColorStop(0.5, mat.fill);
      g.addColorStop(1, mat.dark);
      ctx.fillStyle = g;
      ctx.fillRect(-hw, -hh, body.w, body.h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = mat.line;
      ctx.strokeRect(-hw, -hh, body.w, body.h);
      if (body.material === 'wood') {
        ctx.strokeStyle = 'rgba(110, 69, 25, 0.55)';
        ctx.lineWidth = 1.5;
        for (let i = -1; i <= 1; i += 1) {
          const gy = (i * hh) / 2;
          ctx.beginPath();
          ctx.moveTo(-hw + 4, gy + hash(body.id, i + 2) * 3 - 1.5);
          ctx.lineTo(hw - 4, gy + hash(body.id, i + 5) * 3 - 1.5);
          ctx.stroke();
        }
      } else if (body.material === 'stone') {
        ctx.fillStyle = 'rgba(84, 88, 95, 0.6)';
        for (let i = 0; i < 5; i += 1) {
          const sx = (hash(body.id, i) - 0.5) * (body.w - 10);
          const sy = (hash(body.id, i + 9) - 0.5) * (body.h - 10);
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        }
      } else if (body.material === 'metal') {
        ctx.fillStyle = mat.light;
        for (const [rx, ry] of [[-hw + 7, -hh + 7], [hw - 7, -hh + 7], [-hw + 7, hh - 7], [hw - 7, hh - 7]]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (body.material === 'glass') {
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.beginPath();
        ctx.moveTo(-hw + 6, hh - 4);
        ctx.lineTo(-hw + 16, -hh + 4);
        ctx.lineTo(-hw + 24, -hh + 4);
        ctx.lineTo(-hw + 14, hh - 4);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    if (body.pinned && !body.static) {
      ctx.fillStyle = PALETTE.accent;
      ctx.beginPath();
      ctx.arc(body.x, body.y - (body.shape === 'circle' ? body.r : body.h / 2) - 8, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(body.x, body.y - (body.shape === 'circle' ? body.r : body.h / 2) - 8, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (body.tag === 'test-ball') {
      ctx.fillStyle = PALETTE.accent;
      ctx.font = `bold 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('TEST BALL', body.x, body.y - body.r - 10);
    }
  }

  function drawJoints(state) {
    ctx.strokeStyle = '#c9a86a';
    ctx.lineWidth = 3;
    for (const joint of state.joints) {
      const a = localToWorld(joint.a, joint.ax, joint.ay);
      const b = joint.b === null ? { x: joint.bx, y: joint.by } : localToWorld(joint.b, joint.bx, joint.by);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // The rope being drawn, and the grab spring.
    const mouse = state.mouse;
    if (mouse.ropeStart) {
      ctx.strokeStyle = 'rgba(201, 168, 106, 0.8)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(mouse.ropeStart.x, mouse.ropeStart.y);
      ctx.lineTo(mouse.x, mouse.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (mouse.grabbed && mouse.down) {
      const anchor = localToWorld(mouse.grabbed, mouse.grabLx, mouse.grabLy);
      ctx.strokeStyle = 'rgba(242, 201, 76, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(mouse.x, mouse.y);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawParticles(state) {
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function toolIcon(tool, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = PALETTE.text;
    ctx.fillStyle = PALETTE.text;
    ctx.lineWidth = 2;
    if (tool === 'ball') {
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
    } else if (tool === 'box') {
      ctx.strokeRect(-8, -8, 16, 16);
    } else if (tool === 'plank') {
      ctx.fillRect(-13, -3, 26, 6);
    } else if (tool === 'wheel') {
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    } else if (tool === 'stone') {
      ctx.fillStyle = '#8d929c'; ctx.fillRect(-8, -8, 16, 16);
      ctx.strokeStyle = '#54585f'; ctx.strokeRect(-8, -8, 16, 16);
    } else if (tool === 'rope') {
      ctx.beginPath(); ctx.moveTo(-12, 6);
      ctx.quadraticCurveTo(-6, -8, 0, 2); ctx.quadraticCurveTo(6, 10, 12, -4); ctx.stroke();
    } else if (tool === 'bomb') {
      ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(5, -5); ctx.lineTo(10, -11); ctx.stroke();
    } else if (tool === 'pin') {
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 2); ctx.lineTo(-7, 2); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 10); ctx.stroke();
    } else if (tool === 'grab') {
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(0, 10); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-8, -2); ctx.lineTo(0, -10); ctx.lineTo(8, -2); ctx.stroke();
    } else if (tool === 'erase') {
      ctx.beginPath(); ctx.moveTo(-7, -7); ctx.lineTo(7, 7); ctx.moveTo(7, -7); ctx.lineTo(-7, 7); ctx.stroke();
    }
    ctx.restore();
  }

  function drawToolbar(state) {
    ctx.fillStyle = PALETTE.toolbarBg;
    ctx.fillRect(0, 0, FIELD.width, 64);
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.fillRect(0, 63, FIELD.width, 1);
    state.tools.forEach((tool, i) => {
      const x = TOOLBAR.x0 + i * (TOOLBAR.w + TOOLBAR.gap);
      const selected = state.tool === tool.id;
      ctx.fillStyle = selected ? '#3a4a6b' : PALETTE.panel;
      roundRect(x, TOOLBAR.y, TOOLBAR.w, TOOLBAR.h, 8);
      ctx.fill();
      ctx.lineWidth = selected ? 2 : 1;
      ctx.strokeStyle = selected ? PALETTE.accent : PALETTE.panelEdge;
      ctx.stroke();
      toolIcon(tool.id, x + TOOLBAR.w / 2, TOOLBAR.y + 17);
      ctx.fillStyle = selected ? PALETTE.accent : PALETTE.text;
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(tool.label, x + TOOLBAR.w / 2, TOOLBAR.y + 40);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `10px ${FONT}`;
      ctx.fillText(tool.key, x + TOOLBAR.w - 10, TOOLBAR.y + 13);
    });
    for (const b of SIDE_BUTTONS) {
      const label = b.id === 'gravity' ? (state.gravityMode === 'moon' ? 'Moon G' : 'Gravity') : b.id === 'pause' ? (state.paused ? 'Resume' : 'Pause') : 'Clear';
      ctx.fillStyle = PALETTE.panel;
      roundRect(b.x, TOOLBAR.y, b.w, TOOLBAR.h, 8);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = PALETTE.panelEdge;
      ctx.stroke();
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, b.x + b.w / 2, TOOLBAR.y + 29);
    }
    // The active tool's hint, bottom-right of the bar.
    const tool = state.tools.find((t) => t.id === state.tool);
    if (tool) {
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `12px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText(tool.hint, FIELD.width - 16, 58);
    }
  }

  function drawChallengeBar(state) {
    ctx.fillStyle = '#1a1f2d';
    ctx.fillRect(0, 64, FIELD.width, 40);
    ctx.fillStyle = PALETTE.panelEdge;
    ctx.fillRect(0, 103, FIELD.width, 1);
    const c = state.challenge;
    ctx.textAlign = 'left';
    if (c) {
      ctx.fillStyle = PALETTE.accent;
      ctx.font = `bold 14px ${FONT}`;
      ctx.fillText(`★ ${c.title}`, 16, 82);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `12px ${FONT}`;
      ctx.fillText(`${state.challengeProgress}/${c.target}  ·  ${c.goal}`, 16, 98);
      // Progress bar.
      ctx.fillStyle = '#2b3040';
      roundRect(300, 90, 180, 7, 3);
      ctx.fill();
      ctx.fillStyle = state.challengeDone ? PALETTE.good : PALETTE.accent;
      roundRect(300, 90, 180 * Math.min(1, state.challengeProgress / c.target), 7, 3);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 14px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE ${state.score}`, 500, 82);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `12px ${FONT}`;
    ctx.fillText(`BEST ${state.best}`, 500, 98);
    state.presets.forEach((preset, i) => {
      const x = PRESET_BAR.x0 + i * (PRESET_BAR.w + PRESET_BAR.gap);
      ctx.fillStyle = PALETTE.panel;
      roundRect(x, PRESET_BAR.y, PRESET_BAR.w, PRESET_BAR.h, 6);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = PALETTE.panelEdge;
      ctx.stroke();
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(preset.label, x + PRESET_BAR.w / 2, PRESET_BAR.y + 19);
    });
    ctx.fillStyle = PALETTE.panel;
    roundRect(NEXT_BUTTON.x, NEXT_BUTTON.y, NEXT_BUTTON.w, NEXT_BUTTON.h, 6);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.stroke();
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('Next ▶', NEXT_BUTTON.x + NEXT_BUTTON.w / 2, NEXT_BUTTON.y + 19);
    if (c && c.id === 'bridge') {
      ctx.fillStyle = '#3a4a6b';
      roundRect(ROLL_BUTTON.x, ROLL_BUTTON.y, ROLL_BUTTON.w, ROLL_BUTTON.h, 6);
      ctx.fill();
      ctx.strokeStyle = PALETTE.accent;
      ctx.stroke();
      ctx.fillStyle = PALETTE.accent;
      ctx.font = `bold 12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('Roll ball ▶', ROLL_BUTTON.x + ROLL_BUTTON.w / 2, ROLL_BUTTON.y + 19);
    }
  }

  function drawMessage(state) {
    if (!state.message || state.time > state.messageUntil) return;
    ctx.font = `bold 16px ${FONT}`;
    const w = ctx.measureText(state.message).width + 36;
    const x = (FIELD.width - w) / 2;
    const y = 118;
    ctx.fillStyle = 'rgba(24, 28, 40, 0.92)';
    roundRect(x, y, w, 34, 8);
    ctx.fill();
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'center';
    ctx.fillText(state.message, FIELD.width / 2, y + 22);
  }

  function drawTitleCard() {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.45)';
    ctx.fillRect(0, 104, FIELD.width, FIELD.height - 104);
    const w = 560;
    const h = 168;
    const x = (FIELD.width - w) / 2;
    const y = 190;
    ctx.fillStyle = 'rgba(24, 28, 40, 0.95)';
    roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.strokeStyle = PALETTE.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `bold 44px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('TUMBLEWORKS', FIELD.width / 2, y + 62);
    ctx.fillStyle = PALETTE.text;
    ctx.font = `18px ${FONT}`;
    ctx.fillText('Build it. Break it. Beat the challenge.', FIELD.width / 2, y + 96);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `14px ${FONT}`;
    ctx.fillText('Pick a tool, drop parts, drag them around — or stamp a preset and smash it.', FIELD.width / 2, y + 124);
    ctx.fillStyle = PALETTE.accent;
    ctx.font = `bold 14px ${FONT}`;
    ctx.fillText('Click anywhere to play', FIELD.width / 2, y + 150);
  }

  function drawOverlay(state, screen) {
    if (screen === SCREEN_TITLE) drawTitleCard();
    if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(10, 12, 18, 0.55)';
      ctx.fillRect(0, 104, FIELD.width, FIELD.height - 104);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `bold 40px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', FIELD.width / 2, 380);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `16px ${FONT}`;
      ctx.fillText('Press P or click Pause to keep playing', FIELD.width / 2, 412);
    }
    if (screen === SCREEN_COMPLETE) {
      ctx.fillStyle = 'rgba(10, 12, 18, 0.35)';
      ctx.fillRect(0, 104, FIELD.width, FIELD.height - 104);
      const w = 520;
      const x = (FIELD.width - w) / 2;
      const y = 220;
      ctx.fillStyle = 'rgba(24, 28, 40, 0.95)';
      roundRect(x, y, w, 110, 14);
      ctx.fill();
      ctx.strokeStyle = PALETTE.good;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = PALETTE.good;
      ctx.font = `bold 30px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('CHALLENGE COMPLETE!', FIELD.width / 2, y + 48);
      ctx.fillStyle = PALETTE.text;
      ctx.font = `16px ${FONT}`;
      ctx.fillText(`+${state.challenge ? state.challenge.points : 0} points  ·  Score ${state.score}`, FIELD.width / 2, y + 82);
    }
  }

  function draw(state, screen, best) {
    ctx.save();
    if (state.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }
    drawBackground(state);
    for (const body of state.bodies) {
      if (body.tag === 'wall-left' || body.tag === 'wall-right') continue;
      drawBody(body);
    }
    drawJoints(state);
    drawParticles(state);
    ctx.restore();
    drawToolbar(state);
    drawChallengeBar(state);
    drawMessage(state);
    drawOverlay(state, screen);
    if (state.flash > 0) {
      ctx.fillStyle = `rgba(255, 200, 120, ${state.flash * 0.5})`;
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    }
  }

  return { draw };
}
