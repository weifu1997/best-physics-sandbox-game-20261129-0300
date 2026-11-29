// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720, groundY: 648 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Gravity in px/s^2, and the low-gravity mode the player can toggle. */
export const GRAVITY = 1400;
export const GRAVITY_MOON = 420;

/** How many dynamic bodies the sandbox keeps at once; the oldest unpinned body is retired. */
export const MAX_BODIES = 140;

/** A body slower than this for this long is put to sleep (skipped until touched). */
export const SLEEP_SPEED = 6;
export const SLEEP_SECONDS = 1.2;

/** Distance-joint solver passes per step; collision passes per step (stacks need several). */
export const JOINT_ITERATIONS = 14;
export const COLLISION_ITERATIONS = 10;

/** Materials: density (mass per area), bounce, grip and the colours the renderer paints. */
export const MATERIALS = {
  wood:   { density: 0.0016, restitution: 0.25, friction: 0.55, fill: '#b07a3e', dark: '#8a5a28', light: '#d29a5b', line: '#6e4519' },
  stone:  { density: 0.0032, restitution: 0.08, friction: 0.75, fill: '#8d929c', dark: '#6a6f78', light: '#a9adb6', line: '#54585f' },
  metal:  { density: 0.0042, restitution: 0.35, friction: 0.35, fill: '#7d8aa0', dark: '#5b6678', light: '#a7b4c8', line: '#49525f' },
  rubber: { density: 0.0012, restitution: 0.82, friction: 0.85, fill: '#e5534b', dark: '#b23a33', light: '#f28a83', line: '#8f2b25' },
  glass:  { density: 0.0018, restitution: 0.15, friction: 0.2,  fill: '#9fd8e8', dark: '#6fb3c6', light: '#c8ecf5', line: '#4d8ea3' },
  rope:   { density: 0.0009, restitution: 0.1,  friction: 0.4,  fill: '#c9a86a', dark: '#a3864e', light: '#e0c48d', line: '#7d6434' },
};

/** The toolbar, in order: key, label, what a click spawns or does. */
export const TOOLS = [
  { id: 'ball',   key: '1', label: 'Ball',    hint: 'Click to drop a bouncy ball' },
  { id: 'box',    key: '2', label: 'Box',     hint: 'Click to drop a wooden crate' },
  { id: 'plank',  key: '3', label: 'Plank',   hint: 'Click to drop a wooden plank' },
  { id: 'wheel',  key: '4', label: 'Wheel',   hint: 'Click to drop a rolling wheel' },
  { id: 'stone',  key: '5', label: 'Stone',   hint: 'Click to drop a heavy stone block' },
  { id: 'rope',   key: '6', label: 'Rope',    hint: 'Drag to string a rope, release to pin it' },
  { id: 'bomb',   key: '7', label: 'Bomb',    hint: 'Click to blast everything nearby' },
  { id: 'pin',    key: '8', label: 'Pin',     hint: 'Click a body to pin it still (again to free it)' },
  { id: 'grab',   key: '9', label: 'Grab',    hint: 'Drag bodies around, fling them' },
  { id: 'erase',  key: '0', label: 'Erase',   hint: 'Click a body to remove it' },
];

/** One-click scenes the player can stamp into the sandbox. */
export const PRESETS = [
  { id: 'tower',   label: 'Tower',    hint: 'A tall block tower, ready to topple' },
  { id: 'bridge',  label: 'Bridge',   hint: 'A plank bridge across the gap' },
  { id: 'domino',  label: 'Dominoes', hint: 'A domino run with a starter ball' },
  { id: 'wrecker', label: 'Wrecker',  hint: 'A wrecking ball on a chain' },
  { id: 'pyramid', label: 'Pyramid',  hint: 'A pyramid of crates' },
];

/** The three challenges: a goal, how progress is counted, and the points it pays. */
export const CHALLENGES = [
  {
    id: 'topple',
    title: 'Topple the Tower',
    goal: 'Knock every tower block off its platform',
    target: 12,
    points: 300,
    setup: 'tower',
    count: (s) => s.towerBlocksOff,
  },
  {
    id: 'bridge',
    title: 'Bridge the Gap',
    goal: 'Get the test ball across the gap without touching the pit',
    target: 1,
    points: 300,
    setup: 'bridge-gap',
    count: (s) => (s.ballCrossed ? 1 : 0),
  },
  {
    id: 'domino',
    title: 'Domino Rally',
    goal: 'Knock down all 14 dominoes in one chain',
    target: 14,
    points: 300,
    setup: 'domino',
    count: (s) => s.dominoesDown,
  },
];

export const PALETTE = {
  backdrop: '#141821',
  sky: '#1c2130',
  ground: '#2b3040',
  groundTop: '#3a4152',
  panel: '#222836',
  panelEdge: '#39415a',
  text: '#eef1f5',
  muted: '#8b93a3',
  accent: '#f2c94c',
  accentDark: '#c9a227',
  danger: '#e5534b',
  good: '#5ec98a',
  toolbarBg: 'rgba(24, 28, 40, 0.92)',
  pit: '#0d0f16',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'tumbleworks.best';
