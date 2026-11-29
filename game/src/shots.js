// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules forward
// from a fresh world for a fixed number of steps, steered by a fixed script of spawns and
// bombs, so the frame is what a short game really looks like and the same seed always
// gives the same frame.
import { STEP } from './config.js';
import { SCREEN_COMPLETE, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

function runFor(world, seconds, script = []) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const t = i * STEP;
    for (const at of script) {
      if (!at.done && t >= at.t) {
        at.done = true;
        at.run();
      }
    }
    world.step(STEP);
  }
}

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and return the
 * screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  if (name !== 'play' && name !== 'end') {
    // Cover: the tower and a pyramid standing, the wrecking ball mid-swing, a ball in the air.
    world.reset();
    world.setChallenge(0);
    world.buildPreset('pyramid');
    world.buildPreset('wrecker');
    runFor(world, 2.5, [
      { t: 0.4, run: () => world.spawn('ball', 640, 200, { r: 22 }) },
      { t: 1.2, run: () => world.spawn('box', 900, 160, {}) },
    ]);
    return { screen: SCREEN_TITLE, best: world.state.best };
  }
  if (name === 'play') {
    // Mid-collapse: a ball and a bomb into the tower, blocks still in the air.
    world.reset();
    world.setChallenge(0);
    world.buildPreset('pyramid');
    runFor(world, 4, [
      { t: 0.5, run: () => world.spawn('ball', 400, 140, { r: 26 }) },
      { t: 1.6, run: () => world.bomb(400, 500) },
      { t: 2.4, run: () => world.spawn('ball', 300, 120, { r: 22 }) },
      { t: 3.0, run: () => world.spawn('wheel', 700, 140, {}) },
    ]);
    return { screen: SCREEN_PLAY, best: world.state.best };
  }
  // End: the tower fully toppled, the challenge complete banner over the wreckage.
  world.reset();
  world.setChallenge(0);
  runFor(world, 12, [
    { t: 0.3, run: () => world.spawn('ball', 400, 140, { r: 30 }) },
    { t: 0.8, run: () => world.bomb(400, 500) },
    { t: 1.8, run: () => world.spawn('ball', 320, 120, { r: 26 }) },
    { t: 2.4, run: () => world.spawn('ball', 480, 120, { r: 26 }) },
    { t: 3.2, run: () => world.bomb(420, 460) },
    { t: 4.2, run: () => world.spawn('wheel', 640, 120, {}) },
  ]);
  // If the tower somehow survived, keep dropping weight until it falls: aim each
  // ball straight at a block still sitting over the platform and bomb the pile.
  let guard = 0;
  while (!world.state.challengeDone && guard < 8) {
    const remaining = world.state.bodies.filter(
      (b) => b.tag === 'tower' && b.x >= 290 && b.x <= 510 && b.y <= 600,
    );
    for (const b of remaining) world.spawn('ball', b.x, 120, { r: 28 });
    if (remaining.length) world.bomb(400, 520);
    runFor(world, 1.5);
    guard += 1;
  }
  return { screen: SCREEN_COMPLETE, best: world.state.best };
}
