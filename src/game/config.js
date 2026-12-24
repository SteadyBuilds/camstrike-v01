export const APP_ID = 'camstrike-v01-p2p';

export const MATCH_DEFAULTS = {
  maxHp: 100,
  respawnSec: 3,
  headshotMult: 1.8,
  headTopFraction: 0.22
};

export const WEAPONS = [
  {
    id: 'pistol',
    name: 'PISTOL',
    damage: 25,
    fireMs: 240,
    magSize: 12,
    reserve: 48,
    reloadMs: 1100,
    auto: false,
    spreadPx: 14,
    zoom: 1.35,
    hasScope: false,
    recoil: 24,
    color: '#9aa7b4'
  },
  {
    id: 'smg',
    name: 'SMG',
    damage: 14,
    fireMs: 105,
    magSize: 28,
    reserve: 112,
    reloadMs: 1450,
    auto: true,
    spreadPx: 20,
    zoom: 1.5,
    hasScope: false,
    recoil: 16,
    color: '#6d7c8a'
  },
  {
    id: 'shotgun',
    name: 'SHOTGUN',
    damage: 58,
    fireMs: 760,
    magSize: 6,
    reserve: 24,
    reloadMs: 1750,
    auto: false,
    spreadPx: 54,
    zoom: 1.15,
    hasScope: false,
    recoil: 42,
    color: '#7f6d5c'
  },
  {
    id: 'sniper',
    name: 'SNIPER',
    damage: 85,
    fireMs: 1100,
    magSize: 4,
    reserve: 16,
    reloadMs: 2100,
    auto: false,
    spreadPx: 8,
    zoom: 3.6,
    hasScope: true,
    recoil: 50,
    color: '#4e6357'
  }
];
