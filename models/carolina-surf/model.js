// Carolina Surf: a 22-bedroom house on the beach, 60 rooms on four storeys, with pool, decks and ocean. A HouseWorld: docs/house-world.md
import { clamp } from '../../engine/core/util.js';
import { fileTrack } from '../../engine/ui/tour.js';
import { HouseWorld } from '../../engine/worlds/house.js';
import { surfaces } from './surfaces.js';
import { coast } from './coast.js';
import { TIMES, LOOKS, QUALITY } from './lighting.js';
import { sound } from './sound.js';

const LABELS = { sunrise: 'Sunrise', day: 'Day', sunset: 'Sunset', night: 'Night' },
  assets = new URL('./assets/', import.meta.url).href;
export default {
  id: 'carolina-surf',
  World: HouseWorld,
  assets,
  times: Object.fromEntries(Object.entries(LABELS).map(([k, label]) => [k, { label, ...TIMES[k] }])),
  looks: { natural: LOOKS.natural, classic: LOOKS.classic },
  quality: QUALITY,
  soundscape: sound,
  scenery: coast,
  oldNames: { dusk: 'sunset' },
  light: {
    surfaces,
    softEdges: true,
    look: 'classic',
    main: 'GT',
    open: ['STAIR', 'EL'],
    like: { OT: 'GS' },
    shadow: { box: [-14, 78, -2, 12.6, -14, 5.5], center: [24, 3, -4.5], distance: 120, back: 45 },
    /** the street lies in the west */ shadeSide: p => clamp((8 - p.x) / 14, 0, 1),
    windows: { power: { FR: 3.7, GS: 2.6, GT: 1.5, G8: 1.5 }, legs: { FR: 0.12 } },
    lamps: /_can_|sputnik/,
    /** the ceiling of the great room slopes 2 in 3 from a ridge along the middle */
    halos: { not: /^(GT|T\d)/, power: { TH: 2.4 }, sloped: { GT: { ridge: -4.572, top: 11.866, slope: 2 / 3, below: 10 } } },
  },
  /** rooms that open into each other without a door in the plan: the double-height foyer, the loft over the great room, the stairs with the elevator */
  open(out, start) {
    if (start) {
      if (out.has('GS') || out.has('OT') || out.has('H1')) out.add('OT').add('GS');
      if (out.has('GT')) out.add('H3').add('ST3');
      else if (out.has('H3') && start.startsWith('H3')) out.add('GT');
    }
    if (start?.startsWith('ST') || [...out].some(r => r.startsWith('ST'))) out.add('STAIR').add('EL');
  },
  liftRoom: floor => 'ST' + floor,
  settings: {
    start: 'street',
    switches: /switches|sconce|lamp|_can_|fan|sputnik/,
    orbit: { yaw: 215, pitch: -32, dist: 62, target: [20, 4, -4.6], min: 6, max: 220, top: -0.03 },
    limits: { fall: -12 },
    pictures: { waves: 'waves.jpg' },
    picture: { ao: 0.85, aoRadius: 0.26, glow: 0.05, glowRadius: 0.45, glowFrom: 1.8, glowHalf: false, shadows: 1.32 },
    speed: { flyFast: 16 },
    softFlight: true,
    pool: { at: [44.4, -0.6, -2.2], wall: 37.1 },
    neighbours: /^(neighbor|bg_house|ridge_caps_site)/,
    probeOutside: [56, 7, 6],
    /** the third storey covers only the street half: behind it the cut steps down so that the great room lies open too */
    cut: { above: 2.1, steps: { 3: { above: 1.62, floor: 2 } } },
  },
  tour: fileTrack({ url: assets + 'tour.json', down: p => p.y < 4.5 && p.x < -2 }),
  page: {
    store: 'cs',
    modes: [
      ['walk', 'Walk'],
      ['fly', 'Fly'],
      ['orbit', 'Dollhouse'],
    ],
    looks: { natural: 'Natural (fuller shadows)', classic: 'Classic (bright, like the photos)' },
    autoDoors: true,
    slices: [
      ['', 'Whole house'],
      ['3', 'Third'],
      ['2', 'Second'],
      ['1', 'First'],
      ['0', 'Ground'],
    ],
    lift: [
      ['0', 'Ground'],
      ['1', '1'],
      ['2', '2'],
      ['3', '3'],
    ],
    floors: ['Ground floor', 'First floor', 'Second floor', 'Third floor'],
    plan: { x0: -4, z0: -10.4, scale: 24.5, width: 1040, height: 300, top: 20 },
    turn: [0.005, 0.005],
    tip: 'Click to look around, W A S D to walk',
    walkWord: 'walking',
    app: 'Carolina Surf',
    help: {
      touch: [
        ['Left thumb', 'Touch and drag to walk. Push further out to run'],
        ['Right thumb', 'Drag to look around'],
        ['Down button', 'Crouch, tap again to stand'],
        ['Tap', 'Doors, elevator, TVs, lights, fireplace, seats'],
        ['Full screen', 'The corner arrows at the top. On an iPhone: Share, Add to Home Screen, and open it from there'],
        ['Dollhouse', 'Drag to turn, pinch to zoom'],
        ['Keyboard', 'With a keyboard attached: W A S D, E to use. The on-screen buttons hide by themselves'],
      ],
      keys: [
        ['Click the view', 'Look around with the mouse (T or Esc releases it)'],
        ['W A S D / arrows', 'Move. Ctrl sprints: tap it while walking and keep going (double-tapping W works too)'],
        ['E or click', 'Doors, elevator, TVs, lights, fireplace, seats'],
        ['Shift', 'Crouch'],
        ['Space', 'Jump'],
        ['F', 'Fly: Space goes up, Shift goes down, Ctrl for speed'],
        ['L', 'Lights in this room'],
        ['M', 'Show or hide the plan. Click it to jump there'],
        ['Dollhouse', 'Drag to turn, right-drag to pan, wheel to zoom'],
      ],
    },
  },
};
