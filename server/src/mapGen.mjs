import {
  BUILDING_TYPES,
  MAP_HEIGHT,
  MAP_PRESETS,
  MAP_WIDTH,
  UNIT_TYPES,
  buildingMaxHp
} from './gameConstants.mjs';

// Deterministic Mulberry32 PRNG for reproducible battlefield generation per map preset
function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function nextFloat() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateBattlefieldTiles(mapPresetName) {
  const preset = MAP_PRESETS[mapPresetName] || MAP_PRESETS.OASIS_CROSSROADS;
  const rand = createRng(preset.mapSeed);
  const centerX = MAP_WIDTH / 2;
  const centerY = MAP_HEIGHT / 2;
  const tiles = [];

  for (let y = 0; y < MAP_HEIGHT; y++) {
    for (let x = 0; x < MAP_WIDTH; x++) {
      const inP1Zone = x >= 1 && x <= 7 && y >= 15 && y <= 21;
      const inP2Zone = x >= 15 && x <= 21 && y >= 1 && y <= 7;

      const oasisDist = Math.hypot(x - (centerX - 5), y - (centerY + 4));
      const oasisMirrorDist = Math.hypot(x - (centerX + 5), y - (centerY - 4));
      const rockClusterDist = Math.hypot(x - (centerX + 4), y - (centerY - 3));
      const secondRockDist = Math.hypot(x - (centerX - 4), y - (centerY + 3));
      const distFromCenter = Math.hypot(x - centerX, y - centerY);

      let type = 'SAND_LIGHT';
      let decor = 'NONE';

      if (inP1Zone || inP2Zone) {
        type = 'SAND_LIGHT';
        decor = 'NONE';
      } else {
        const hasWaterPond =
          preset.id === 'OASIS_CROSSROADS'
            ? oasisDist < 1.65 || oasisMirrorDist < 1.65
            : preset.id === 'TWIN_CANYONS'
              ? oasisDist < 1.5 || Math.hypot(x - centerX, y - centerY) < 1.35
              : oasisDist < 1.35;

        const r1 = rand();
        const r2 = rand();
        if (hasWaterPond) {
          type = 'OASIS_WATER';
        } else if (oasisDist < 3.6 || oasisMirrorDist < 3.6) {
          type = 'OASIS_FERTILE';
        } else if (rockClusterDist < 2.8 || secondRockDist < 2.8) {
          type = 'ROCKY_PLATEAU';
        } else if (distFromCenter > 9.5 && r1 < 0.45) {
          type = 'SAND_DUNES';
        } else if (r1 < 0.25) {
          type = 'SAND_PEBBLES';
        } else if (r2 < 0.30) {
          type = 'SAND_DUNES';
        }

        if (type === 'OASIS_FERTILE' && rand() < 0.32) decor = 'PALM_TREE';
        else if (type === 'ROCKY_PLATEAU' && rand() < 0.28) decor = 'ROCK_OUTCROP';
        else if (type === 'SAND_PEBBLES' && rand() < 0.14) decor = 'DESERT_SHRUB';
        else if (type === 'SAND_DUNES' && rand() < 0.06) decor = 'CACTUS_SCRUB';
        else if (type === 'SAND_LIGHT' && rand() < 0.05) decor = 'DESERT_SHRUB';
      }

      tiles.push({
        x,
        y,
        type,
        variant: Math.floor(rand() * 4),
        decor
      });
    }
  }
  return tiles;
}

function makeBuilding(id, type, gridX, gridY, ownerSlot) {
  const spec = BUILDING_TYPES[type];
  const hp = buildingMaxHp(type, 1);
  return {
    id,
    type,
    gridX,
    gridY,
    level: 1,
    buildTicksCompleted: spec.buildTicksRequired,
    isActive: true,
    ownerSlot,
    maxHp: hp,
    hp,
    isGateOpen: true,
    burnRemainingSec: 0,
    garrisonedUnitIds: [],
    gateOpenProgress: 1,
    repairProgress: 0,
    fireIntensity: 0,
    attackCooldownRemaining: 0
  };
}

function makeUnit(id, type, ownerSlot, gridX, gridY) {
  const spec = UNIT_TYPES[type];
  return {
    id,
    type,
    ownerSlot,
    gridX,
    gridY,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    damage: spec.damage,
    attackRange: spec.attackRange,
    moveSpeed: spec.moveSpeed,
    attackCooldown: spec.attackCooldown,
    armor: spec.armor,
    cooldownRemaining: 0,
    animState: 'IDLE',
    animPhase: 0,
    facingDirX: ownerSlot === 1 ? 1 : -1,
    facingDirY: ownerSlot === 1 ? -1 : 1,
    commandState: 'IDLE',
    formation: 'LINE',
    targetGridX: null,
    targetGridY: null,
    targetUnitId: null,
    targetBuildingId: null,
    garrisonedBuildingId: null,
    dockedBuildingId: null,
    siegePayloadDeployed: false,
    siegeState: 'MOBILE'
  };
}

export function createInitialMultiplayerEntities() {
  // Symmetric 1v1 starting strongholds:
  // Slot 1 at South-West Keep (3, 18); Slot 2 at North-East Keep (18, 3)
  const buildings = [
    // Slot 1
    makeBuilding('keep_s1', 'MAIN_KEEP', 3, 18, 1),
    makeBuilding('rd_s1_1', 'ROAD', 5, 18, 1),
    makeBuilding('rd_s1_2', 'ROAD', 6, 18, 1),
    makeBuilding('rd_s1_3', 'ROAD', 4, 17, 1),
    makeBuilding('farm_s1', 'FARM', 2, 16, 1),
    makeBuilding('barracks_s1', 'BARRACKS', 5, 19, 1),
    makeBuilding('wall_s1_1', 'CASTLE_WALL', 6, 16, 1),
    makeBuilding('gate_s1_1', 'GATEHOUSE', 6, 17, 1),
    makeBuilding('wall_s1_2', 'CASTLE_WALL', 7, 17, 1),

    // Slot 2 (symmetric mirror across 24x24 grid)
    makeBuilding('keep_s2', 'MAIN_KEEP', 18, 3, 2),
    makeBuilding('rd_s2_1', 'ROAD', 17, 4, 2),
    makeBuilding('rd_s2_2', 'ROAD', 16, 4, 2),
    makeBuilding('rd_s2_3', 'ROAD', 18, 5, 2),
    makeBuilding('farm_s2', 'FARM', 20, 6, 2),
    makeBuilding('barracks_s2', 'BARRACKS', 17, 2, 2),
    makeBuilding('wall_s2_1', 'CASTLE_WALL', 16, 6, 2),
    makeBuilding('gate_s2_1', 'GATEHOUSE', 16, 5, 2),
    makeBuilding('wall_s2_2', 'CASTLE_WALL', 15, 5, 2)
  ];

  const units = [
    // Slot 1 starter garrison
    makeUnit('u_s1_1', 'SWORDSMAN', 1, 6.2, 16.5),
    makeUnit('u_s1_2', 'SWORDSMAN', 1, 7.0, 17.5),
    makeUnit('u_s1_3', 'ARCHER', 1, 5.4, 16.4),
    makeUnit('u_s1_4', 'ARCHER', 1, 6.2, 17.6),

    // Slot 2 starter garrison (symmetric)
    makeUnit('u_s2_1', 'SWORDSMAN', 2, 16.8, 6.5),
    makeUnit('u_s2_2', 'SWORDSMAN', 2, 16.0, 5.5),
    makeUnit('u_s2_3', 'ARCHER', 2, 17.6, 6.6),
    makeUnit('u_s2_4', 'ARCHER', 2, 16.8, 5.4)
  ];

  return { buildings, units };
}

export function encodeCompactTiles(tiles) {
  // Compact format: "typeOrd:variant:decorOrd|..." -> ~2.8 KB for 576 tiles
  const typeOrd = {
    SAND_LIGHT: 0,
    SAND_DUNES: 1,
    SAND_PEBBLES: 2,
    OASIS_FERTILE: 3,
    OASIS_WATER: 4,
    ROCKY_PLATEAU: 5
  };
  const decorOrd = {
    NONE: 0,
    PALM_TREE: 1,
    DESERT_SHRUB: 2,
    ROCK_OUTCROP: 3,
    CACTUS_SCRUB: 4
  };
  return tiles
    .map((t) => `${typeOrd[t.type] ?? 0}:${t.variant ?? 0}:${decorOrd[t.decor] ?? 0}`)
    .join('|');
}
