// World layout constants, vehicle specs and tuning tables.  Units: metres, seconds, radians.
// Axes: x = east, z = south, y = up.  Heading `yaw`: forward = (sin yaw, cos yaw), left turn = +yaw rate.
import { mulberry32 } from './util.js';

export const PITCH = 80;            // distance between parallel roads
export const ROAD_HALF = 6;         // kerb to centre line
export const WALK = 4;              // sidewalk width
export const CURB = 0.15;           // sidewalk height
export const LANE = 1.75;           // driving lane centre, right of the centre line
export const PARK = 4.75;           // parking lane centre
export const NI = 10;               // north-south roads, index i: x = roadX(i)
export const NJ = 9;                // east-west roads, index j: z = roadZ(j)
export const roadX = (i) => -360 + PITCH * i;
export const roadZ = (j) => -320 + PITCH * j;

export const CANAL_I = 7;           // the road at x = 200 is replaced by the canal
export const CANAL_X0 = 188, CANAL_X1 = 212;
export const BRIDGE_J = [0, 2, 4, 6, 8];
export const DRAWBRIDGE_J = 8;
export const HUMP_HALF = 24;        // half length of the humpback bridges (ramps start before the canal)
export const HUMP_H = 2.3;

export const BOUNDS = { x0: -400, x1: 440, z0: -400, z1: 446 };
export const WATER_Y = -0.6;
export const BEACH_Z0 = 336, BEACH_Z1 = 366;
export const PIER = { x0: 18, x1: 58, z1: 412 };
export const DOCK_X = -400;         // west quay edge
export const FERRY = { x: 338, wid: 15, z0: 340, z1: 380, ramp: 6, deckY: 0.9 };
export const WORLD_SEED = 20261204;

export const TIME_SCALE_MISSION = 12;   // game seconds per real second
export const TIME_SCALE_FREE = 48;
export const START_HOUR = 19.4;
export const FERRY_HOUR = 21.25;

/** District of every block (c: 0..8, r: 0..7). */
export function districtOf(c, r) {
  if (c <= 1 && r >= 2) return 'port';
  if (c >= 7) return 'old';
  if (r <= 1) return 'suburb';
  if (r >= 2 && r <= 4 && c >= 2 && c <= 6) return 'downtown';
  if (r === 7 && c >= 4 && c <= 6) return 'beachfront';
  return 'mixed';
}
export const SPECIAL = {
  police: [4, 3], bram: [7, 4], park: [4, 4], pier9: [0, 7], hospital: [5, 2], yard: [0, 5], yard2: [1, 5],
  yard3: [0, 6], yard4: [1, 6],
};
export const isSpecial = (c, r, name) => SPECIAL[name][0] === c && SPECIAL[name][1] === r;

export const CAR_COLORS = [
  '#d9443f', '#2f6fd0', '#f2f2f2', '#22252b', '#8a8f99', '#f0b429', '#2fa56b', '#e87a2e', '#7b4fc9', '#35b6c9',
  '#b8c0cc', '#5b2d2d', '#274b3a', '#c9d6df', '#e85d9a',
];
export const POLICE_COLORS = ['#f4f4f4'];

/**
 * Vehicle catalogue.  paint = palette cell [col,row] of the car colormap that is repainted per car.
 * vmax m/s, accel m/s^2, mass relative, hp hit points before the engine dies.
 */
export const CAR_SPECS = {
  sedan: { label: 'Marlow Sedan', model: 'sedan', paint: [13, 1], vmax: 30, accel: 8.5, turn: 2.5, mass: 1.0, hp: 100 },
  'sedan-sports': { label: 'Comet GT', model: 'sedan-sports', paint: [13, 1], vmax: 38, accel: 12.5, turn: 2.8, mass: 0.95, hp: 110 },
  'hatchback-sports': { label: 'Pico RS', model: 'hatchback-sports', paint: [7, 1], vmax: 34, accel: 11, turn: 2.9, mass: 0.9, hp: 90 },
  suv: { label: 'Ridgeback', model: 'suv', paint: [7, 1], vmax: 28, accel: 8, turn: 2.3, mass: 1.5, hp: 130 },
  'suv-luxury': { label: 'Vance Special', model: 'suv-luxury', paint: [9, 1], vmax: 31, accel: 9.5, turn: 2.4, mass: 1.6, hp: 140 },
  taxi: { label: 'Port Cab', model: 'taxi', paint: null, vmax: 30, accel: 9, turn: 2.6, mass: 1.0, hp: 100 },
  police: { label: 'Patrol Car', model: 'police', paint: null, vmax: 37, accel: 13, turn: 2.8, mass: 1.35, hp: 150, police: true },
  ambulance: { label: 'Ambulance', model: 'ambulance', paint: null, vmax: 30, accel: 8.5, turn: 2.2, mass: 1.9, hp: 150, bar: 'white' },
  van: { label: 'Panel Van', model: 'van', paint: [15, 1], vmax: 27, accel: 7.5, turn: 2.3, mass: 1.5, hp: 120 },
  delivery: { label: 'Delivery Truck', model: 'delivery', paint: [7, 1], vmax: 26, accel: 7, turn: 2.2, mass: 1.7, hp: 120 },
  truck: { label: 'Box Truck', model: 'truck', paint: [7, 1], vmax: 24, accel: 6, turn: 2.1, mass: 2.2, hp: 150 },
  'truck-flat': { label: 'Flatbed', model: 'truck-flat', paint: [13, 2], vmax: 25, accel: 6.5, turn: 2.2, mass: 2.0, hp: 140 },
  'garbage-truck': { label: 'Garbage Truck', model: 'garbage-truck', paint: [7, 1], vmax: 22, accel: 5.5, turn: 2.0, mass: 2.6, hp: 170 },
  firetruck: { label: 'Fire Engine', model: 'firetruck', paint: null, vmax: 27, accel: 7, turn: 2.0, mass: 2.6, hp: 180, bar: 'red' },
  race: { label: 'Formula S', model: 'race', paint: [13, 1], vmax: 46, accel: 16, turn: 3.1, mass: 0.8, hp: 80 },
  'race-future': { label: 'Hover GT', model: 'race-future', paint: [15, 1], vmax: 44, accel: 15, turn: 3.0, mass: 0.9, hp: 90 },
  tractor: { label: 'Tractor', model: 'tractor', paint: [9, 1], vmax: 14, accel: 5, turn: 2.8, mass: 3.0, hp: 200 },
  'tractor-police': { label: 'Tractor Unit', model: 'tractor-police', paint: null, vmax: 17, accel: 6.5, turn: 2.8, mass: 4.0, hp: 260, police: true },
};
/** Traffic mix (model -> weight). */
export const TRAFFIC_MIX = [
  ['sedan', 5], ['hatchback-sports', 3], ['suv', 3], ['taxi', 2.5], ['van', 2], ['delivery', 1.5], ['suv-luxury', 1.2],
  ['truck', 1], ['truck-flat', 0.6], ['garbage-truck', 0.5], ['ambulance', 0.4], ['firetruck', 0.25], ['tractor', 0.35],
  ['sedan-sports', 1.2], ['race', 0.25],
];

export const COMET = { model: 'sedan-sports', color: '#ff4a1c', respray: '#f6c21c' };

export const WANTED = {
  // heat added per offence
  crime: { carjack: 1.0, stealSeen: 1.0, hitPed: 1.0, killPed: 1.6, hitCop: 2.2, ramCop: 0.9, property: 0.08, copCarTheft: 2.5 },
  // heat needed for n stars
  thresholds: [0, 1, 2.6, 4.6, 7.2, 10.5],
  maxCars: [0, 2, 3, 4, 5, 6],
  searchTime: [0, 16, 22, 28, 34, 40],
};

export const DISTRICTS = {
  suburb: { name: 'Maple Heights', color: '#6fae5c' },
  downtown: { name: 'Downtown', color: '#9a9da8' },
  port: { name: 'Port Sable', color: '#8c8f97' },
  old: { name: 'Old Town', color: '#b9a98c' },
  beachfront: { name: 'Ocean Drive', color: '#d9c89a' },
  mixed: { name: 'Southside', color: '#a7a58f' },
};

export const rng = mulberry32(WORLD_SEED);
