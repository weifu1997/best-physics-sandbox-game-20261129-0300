// Keyboard and pointer input. Held keys steer nothing here — the mouse does the work —
// but number keys pick tools, Space pauses, G toggles gravity, C clears the sandbox.
// One-shot presses are queued as bit flags and taken once by the loop, so a press between
// two frames is never lost and never counted twice. Pointer positions are mapped from
// client pixels into the 1280x720 logical field the renderer draws.
import { FIELD } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;

const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(canvas, world, toolbarHit) {
  let actions = 0;

  function toLogical(event) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.max(rect.width / FIELD.width, rect.height / FIELD.height);
    const offsetX = (rect.width - FIELD.width * scale) / 2;
    const offsetY = (rect.height - FIELD.height * scale) / 2;
    return {
      x: (event.clientX - rect.left - offsetX) / scale,
      y: (event.clientY - rect.top - offsetY) / scale,
    };
  }

  function handleToolbar(x, y) {
    const hit = toolbarHit(world.state, x, y);
    if (!hit) return false;
    if (hit.type === 'tool') {
      world.state.tool = hit.id;
      return true;
    }
    if (hit.type === 'preset') {
      world.buildPreset(hit.id);
      world.showMessage(`Stamped a ${hit.label} — break it however you like`);
      return true;
    }
    if (hit.type === 'challenge-next') {
      world.setChallenge((world.state.challengeIndex + 1) % world.challenges.length);
      return true;
    }
    if (hit.type === 'gravity') {
      world.state.gravityMode = world.state.gravityMode === 'earth' ? 'moon' : 'earth';
      world.showMessage(world.state.gravityMode === 'moon' ? 'Moon gravity — everything floats' : 'Earth gravity restored', 2);
      return true;
    }
    if (hit.type === 'pause') {
      world.state.paused = !world.state.paused;
      return true;
    }
    if (hit.type === 'clear') {
      world.clearDynamic();
      world.showMessage('Sandbox cleared', 2);
      return true;
    }
    if (hit.type === 'roll') {
      const ball = world.state.testBall;
      if (ball) {
        ball.vx = 420;
        ball.vy = -60;
        world.showMessage('Test ball rolling — did your bridge hold?', 3);
      }
      return true;
    }
    return false;
  }

  window.addEventListener('keydown', (event) => {
    if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (event.code === 'KeyG') {
      world.state.gravityMode = world.state.gravityMode === 'earth' ? 'moon' : 'earth';
      world.showMessage(world.state.gravityMode === 'moon' ? 'Moon gravity — everything floats' : 'Earth gravity restored', 2);
    } else if (event.code === 'KeyC') {
      world.clearDynamic();
      world.showMessage('Sandbox cleared', 2);
    } else if (event.code.startsWith('Digit')) {
      const tool = world.tools.find((t) => t.key === event.code.slice(5));
      if (tool) world.state.tool = tool.id;
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener('blur', () => {
    world.pointerUp(world.state.mouse.x, world.state.mouse.y);
  });

  canvas.addEventListener('pointerdown', (event) => {
    const { x, y } = toLogical(event);
    canvas.setPointerCapture(event.pointerId);
    actions |= ACTION_CONFIRM;
    if (handleToolbar(x, y)) return;
    world.pointerDown(x, y);
  });
  canvas.addEventListener('pointermove', (event) => {
    const { x, y } = toLogical(event);
    world.pointerMove(x, y);
  });
  canvas.addEventListener('pointerup', (event) => {
    const { x, y } = toLogical(event);
    world.pointerUp(x, y);
  });
  canvas.addEventListener('pointercancel', (event) => {
    const { x, y } = toLogical(event);
    world.pointerUp(x, y);
  });

  return {
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
