export const APP_ID = 'camstrike-v01-p2p';

export const MATCH_DEFAULTS = {
  maxHp: 100,
  respawnSec: 3,
  headshotMult: 1.8,
  headTopFraction: 0.22
};

export const WEAPONS = [
  {
    id: 'm4a1',
    name: 'M4A1',
    use3d: true,
    damage: 24,
    fireMs: 92,
    magSize: 30,
    reserve: 120,
    reloadMs: 2100,
    auto: true,
    spreadPx: 14,
    zoom: 1.55,
    hasScope: false,
    recoil: 20,
    recoilPitch: 4.8,
    recoilYaw: 2.1,
    recoilRecover: 10.5,
    adsRecoilMult: 0.44,
    maxPitch: 32,
    maxYaw: 18,
    camKick: { kickY: 14, kickX: 5.5, roll: 0.7, maxY: 36, maxX: 18, decay: 7.2, pulse: 0.02 },
    color: '#4f575f',
    model: {
      url: './assets/m4_pbr.glb',
      scale: 1,
      camPos: [0.011, 1.576, -0.101],
      pivotOrigin: [0.011, 1.48, 0.05],
      hipOffset: [0, 0, 0],
      adsOffset: [0.071, 0.054, 0.02],
      hipFov: 62,
      adsFov: 50,
      muzzleLocal: [-0.071, -0.02, 0.61],
      flashScale: 0.24,
      clips: {
        draw: { name: 'Draw', range: [8.97, 10.00], speed: 1.35 },
        fire: { name: 'Fire', range: [7.53, 8.33], speed: 1.85 },
        reload: { name: 'Reload', range: [0.00, 3.67], matchMs: true },
        reloadEmpty: { name: 'Reload_Empty', range: [3.70, 7.50], matchMs: true },
        holster: { name: 'Holster', range: [8.37, 8.93], speed: 1.5 }
      },
      mats: {
        hand: { env: 0.10, roughMin: 0.88, colorMult: 0.68 },
        glove: { env: 0.18, roughMin: 0.82 },
        gun: { env: 0.95, metalMax: 0.55 }
      }
    }
  },
  {
    id: 'pistol',
    name: 'PISTOL',
    use3d: true,
    damage: 25,
    fireMs: 220,
    magSize: 12,
    reserve: 48,
    reloadMs: 1550,
    auto: false,
    spreadPx: 14,
    zoom: 1.35,
    hasScope: false,
    recoil: 24,
    recoilPitch: 6.5,
    recoilYaw: 1.1,
    recoilRecover: 13.0,
    adsRecoilMult: 0.55,
    maxPitch: 28,
    maxYaw: 8,
    camKick: { kickY: 17, kickX: 5.0, roll: 0.9, maxY: 32, maxX: 14, decay: 8.5, pulse: 0.025 },
    color: '#9aa7b4',
    model: {
      url: './assets/pistol.glb',
      scale: 0.01,
      camPos: [0.011, 1.576, -0.101],
      pivotOrigin: [0.011, 1.48, 0.05],
      hipOffset: [0.042, 0.020, 0.140],
      adsOffset: [0.119, 0.048, 0.115],
      hipFov: 62,
      adsFov: 58,
      muzzleLocal: [-0.119, 0.032, 0.175],
      flashScale: 0.15,
      clips: {
        draw: { name: 'Draw', range: [4.50, 5.33], speed: 1.35 },
        fire: { name: 'Shoot', range: [3.77, 4.10], speed: 1.45 },
        reload: { name: 'Reload', range: [0.00, 3.77], matchMs: true },
        holster: { name: 'Hide', range: [4.10, 4.47], speed: 1.45 }
      },
      mats: {
        hand: { env: 0.10, roughMin: 0.88, colorMult: 0.58 },
        glove: { env: 0.18, roughMin: 0.84 },
        gun: { env: 0.90, metalMax: 0.55 }
      }
    }
  },
  {
    id: 'smg',
    name: 'SMG',
    use3d: true,
    damage: 14,
    fireMs: 100,
    magSize: 28,
    reserve: 112,
    reloadMs: 1450,
    auto: true,
    spreadPx: 20,
    zoom: 1.5,
    hasScope: false,
    recoil: 16,
    recoilPitch: 3.9,
    recoilYaw: 3.1,
    recoilRecover: 11.5,
    adsRecoilMult: 0.50,
    maxPitch: 34,
    maxYaw: 20,
    camKick: { kickY: 11, kickX: 6.5, roll: 0.7, maxY: 30, maxX: 20, decay: 7.6, pulse: 0.02 },
    color: '#6d7c8a',
    model: {
      url: './assets/smg.glb',
      scale: 0.01,
      camPos: [0.011, 1.576, -0.101],
      pivotOrigin: [0.011, 1.48, 0.05],
      hipOffset: [0.022, 0.012, 0.055],
      adsOffset: [0.132, 0.076, 0.065],
      hipFov: 62,
      adsFov: 52,
      muzzleLocal: [-0.132, -0.04, 0.375],
      flashScale: 0.19,
      clips: {
        draw: { name: 'Draw', range: [4.17, 4.67], speed: 1.25 },
        fire: { name: 'Shoot', range: [3.37, 3.57], speed: 1.8 },
        reload: { name: 'Reload', range: [0.00, 3.33], matchMs: true },
        holster: { name: 'Hide', range: [3.60, 4.13], speed: 1.45 }
      },
      mats: {
        hand: { env: 0.10, roughMin: 0.88, colorMult: 0.58 },
        glove: { env: 0.18, roughMin: 0.84 },
        gun: { env: 0.90, metalMax: 0.55 }
      }
    }
  },
  {
    id: 'shotgun',
    name: 'SHOTGUN',
    use3d: true,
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
    recoilPitch: 18.0,
    recoilYaw: 4.5,
    recoilRecover: 6.8,
    adsRecoilMult: 0.78,
    maxPitch: 36,
    maxYaw: 14,
    camKick: { kickY: 34, kickX: 11.0, roll: 1.8, maxY: 46, maxX: 18, decay: 5.6, pulse: 0.04 },
    color: '#7f6d5c',
    model: {
      url: './assets/shotgun.glb',
      scale: 0.01,
      camPos: [0, 0, 0],
      pivotOrigin: [0, 0, 0],
      hipOffset: [-0.085, -0.132, 0.14],
      adsOffset: [0.0, -0.068, 0.15],
      hipFov: 62,
      adsFov: 52,
      muzzleLocal: [0.0, 0.0468, 0.8249],
      flashScale: 0.34,
      kickScale: 0.35,
      clips: {
        draw: { name: 'allanims', range: [5.52, 5.97], speed: 1.0 },
        fire: { name: 'allanims', range: [0.00, 1.45], speed: 1.85 },
        reload: { name: 'allanims', range: [1.55, 4.65], matchMs: true }
      },
      mats: {
        hand: { env: 0.10, roughMin: 0.92, colorMult: 0.62 },
        gun: { env: 0.85 }
      }
    }
  },
  {
    id: 'sniper',
    name: 'SNIPER',
    use3d: true,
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
    recoilPitch: 24.0,
    recoilYaw: 1.8,
    recoilRecover: 5.2,
    adsRecoilMult: 0.45,
    maxPitch: 40,
    maxYaw: 10,
    camKick: { kickY: 48, kickX: 15.0, roll: 2.5, maxY: 60, maxX: 24, decay: 4.8, pulse: 0.055 },
    color: '#4e6357',
    model: {
      url: './assets/sniper.glb',
      scale: 0.01,
      camPos: [0, 0, 0],
      pivotOrigin: [0, 0, 0],
      hipOffset: [-0.105, -0.255, 0.24],
      adsOffset: [0.0, -0.1727, 0.24],
      hipFov: 64,
      adsFov: 50,
      muzzleLocal: [0.0, 0.1013, 1.0255],
      flashScale: 0.36,
      kickScale: 0.38,
      clips: {
        draw: { name: 'allanims', range: [5.60, 6.50], speed: 1.05 },
        fire: { name: 'allanims', range: [0.00, 1.75], speed: 1.6 },
        reload: { name: 'allanims', range: [2.25, 4.75], matchMs: true }
      },
      mats: {
        hand: { env: 0.10, roughMin: 0.92, colorMult: 0.62 },
        gun: { env: 0.85 }
      }
    }
  }
];
