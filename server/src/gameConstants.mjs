export const PROTOCOL_VERSION = 1;

export const MAP_WIDTH = 24;
export const MAP_HEIGHT = 24;

export const BASE_POPULATION_CAPACITY = 10;
export const INITIAL_POPULATION = 10;
export const BASE_ARMY_CAPACITY = 16;
export const MAX_ARMY_CAPACITY = 60;

export const TOWER_ATTACK_RANGE = 5.4;
export const TOWER_ATTACK_COOLDOWN = 1.6;
export const TOWER_ARROW_DAMAGE = 15;
export const KEEP_DEFENSE_RANGE = 5.8;
export const KEEP_ARROW_DAMAGE = 18;

export const MAP_PRESETS = {
  OASIS_CROSSROADS: { id: 'OASIS_CROSSROADS', mapSeed: 4207 },
  TWIN_CANYONS: { id: 'TWIN_CANYONS', mapSeed: 7813 },
  DESERT_SIEGE: { id: 'DESERT_SIEGE', mapSeed: 9351 }
};

export const TILE_TYPES = {
  SAND_LIGHT: { ordinal: 0, isBuildable: true, farmBonus: 1.0, quarryBonus: 1.0, sawmillBonus: 1.0 },
  SAND_DUNES: { ordinal: 1, isBuildable: true, farmBonus: 1.0, quarryBonus: 1.0, sawmillBonus: 1.0 },
  SAND_PEBBLES: { ordinal: 2, isBuildable: true, farmBonus: 1.0, quarryBonus: 1.0, sawmillBonus: 1.15 },
  OASIS_FERTILE: { ordinal: 3, isBuildable: true, farmBonus: 1.5, quarryBonus: 1.0, sawmillBonus: 1.25 },
  OASIS_WATER: { ordinal: 4, isBuildable: false, farmBonus: 1.0, quarryBonus: 1.0, sawmillBonus: 1.0 },
  ROCKY_PLATEAU: { ordinal: 5, isBuildable: true, farmBonus: 1.0, quarryBonus: 1.6, sawmillBonus: 1.0 }
};

export const TRADE_POLICIES = {
  LOW_TAX: { goldMultiplier: 0.8, foodMoraleModifier: 1 },
  BALANCED_TRADE: { goldMultiplier: 1.0, foodMoraleModifier: 0 },
  HIGH_TARIFF: { goldMultiplier: 1.35, foodMoraleModifier: -2 }
};

export const RATION_LEVELS = {
  HALF_RATIONS: { foodMultiplier: 0.5, happinessDeltaPerTick: -3 },
  NORMAL_RATIONS: { foodMultiplier: 1.0, happinessDeltaPerTick: 0 },
  EXTRA_RATIONS: { foodMultiplier: 1.5, happinessDeltaPerTick: 2 },
  FEAST_RATIONS: { foodMultiplier: 2.0, happinessDeltaPerTick: 4 }
};

export const UNIT_FORMATIONS = {
  LINE: { armorBonus: 0, attackSpeedMultiplier: 1.0, moveSpeedMultiplier: 1.0, chargeDamageBonus: 0 },
  SHIELD_WALL: { armorBonus: 4, attackSpeedMultiplier: 0.95, moveSpeedMultiplier: 0.85, chargeDamageBonus: 0 },
  ARCHER_VOLLEY: { armorBonus: 0, attackSpeedMultiplier: 1.18, moveSpeedMultiplier: 1.0, chargeDamageBonus: 0 },
  CAVALRY_CHARGE: { armorBonus: 1, attackSpeedMultiplier: 1.05, moveSpeedMultiplier: 1.25, chargeDamageBonus: 8 }
};

export const PROJECTILE_TYPES = {
  ARROW: { speedTilesPerSec: 9.5 },
  AP_ARROW: { speedTilesPerSec: 13.4 },
  FIRE_ARROW: { speedTilesPerSec: 9.0 },
  BOLT: { speedTilesPerSec: 12.0 },
  BALLISTA_BOLT: { speedTilesPerSec: 14.2 },
  BOULDER: { speedTilesPerSec: 5.5 },
  TREBUCHET_STONE: { speedTilesPerSec: 4.8 }
};

export const UNIT_TYPES = {
  SWORDSMAN: {
    maxHp: 120, damage: 16, attackRange: 1.3, moveSpeed: 1.95, attackCooldown: 1.0, armor: 5,
    cost: { wood: 10, stone: 0, food: 0, gold: 25, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 2.4, isRanged: false, isSiege: false, isCavalry: false,
    buildingDamageMultiplier: 1.0, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 0
  },
  SPEARMAN: {
    maxHp: 110, damage: 14, attackRange: 1.45, moveSpeed: 1.9, attackCooldown: 1.05, armor: 4,
    cost: { wood: 15, stone: 0, food: 0, gold: 20, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 2.2, isRanged: false, isSiege: false, isCavalry: false,
    buildingDamageMultiplier: 1.0, antiCavalryBonus: 10, armorPierceRatio: 0, splashRadius: 0
  },
  ARCHER: {
    maxHp: 75, damage: 13, attackRange: 4.8, moveSpeed: 2.05, attackCooldown: 1.25, armor: 1,
    cost: { wood: 15, stone: 0, food: 0, gold: 25, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 2.4, isRanged: true, isSiege: false, isCavalry: false,
    buildingDamageMultiplier: 1.0, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 0
  },
  CROSSBOWMAN: {
    maxHp: 92, damage: 22, attackRange: 5.2, moveSpeed: 1.75, attackCooldown: 1.75, armor: 3,
    cost: { wood: 20, stone: 5, food: 0, gold: 35, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 3.0, isRanged: true, isSiege: false, isCavalry: false,
    buildingDamageMultiplier: 1.0, antiCavalryBonus: 0, armorPierceRatio: 0.5, splashRadius: 0
  },
  KNIGHT: {
    maxHp: 210, damage: 27, attackRange: 1.35, moveSpeed: 2.8, attackCooldown: 1.15, armor: 8,
    cost: { wood: 15, stone: 0, food: 10, gold: 55, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 3.6, isRanged: false, isSiege: false, isCavalry: true,
    buildingDamageMultiplier: 1.0, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 0
  },
  SIEGE_ENGINEER: {
    maxHp: 88, damage: 18, attackRange: 1.4, moveSpeed: 1.75, attackCooldown: 1.05, armor: 2,
    cost: { wood: 20, stone: 10, food: 0, gold: 30, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 2.8, isRanged: false, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 3.0, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 0
  },
  CATAPULT: {
    maxHp: 175, damage: 46, attackRange: 6.5, moveSpeed: 1.18, attackCooldown: 2.9, armor: 3,
    cost: { wood: 45, stone: 25, food: 0, gold: 60, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 4.5, isRanged: true, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 2.4, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 1.15,
    crewRequired: 3
  },
  TREBUCHET: {
    maxHp: 215, damage: 74, attackRange: 8.2, moveSpeed: 0.92, attackCooldown: 4.0, armor: 2,
    cost: { wood: 60, stone: 40, food: 0, gold: 85, iron: 0, tools: 0, weapons: 0 },
    recruitTimeSec: 5.4, isRanged: true, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 2.8, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 1.45,
    crewRequired: 4
  },
  BALLISTA: {
    maxHp: 145, damage: 42, attackRange: 7.1, moveSpeed: 1.38, attackCooldown: 2.15, armor: 4,
    cost: { wood: 40, stone: 10, food: 0, gold: 58, iron: 8, tools: 0, weapons: 0 },
    recruitTimeSec: 3.9, isRanged: true, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 1.65, antiCavalryBonus: 0, armorPierceRatio: 0.65, splashRadius: 0,
    crewRequired: 2
  },
  BATTERING_RAM: {
    maxHp: 340, damage: 52, attackRange: 1.45, moveSpeed: 1.08, attackCooldown: 2.35, armor: 12,
    cost: { wood: 55, stone: 0, food: 0, gold: 62, iron: 12, tools: 0, weapons: 0 },
    recruitTimeSec: 4.4, isRanged: false, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 3.8, antiCavalryBonus: 0, armorPierceRatio: 0, splashRadius: 0,
    crewRequired: 4
  },
  SIEGE_TOWER: {
    maxHp: 420, damage: 34, attackRange: 2.8, moveSpeed: 0.96, attackCooldown: 1.85, armor: 14,
    cost: { wood: 75, stone: 0, food: 0, gold: 80, iron: 10, tools: 0, weapons: 0 },
    recruitTimeSec: 5.2, isRanged: true, isSiege: true, isCavalry: false,
    buildingDamageMultiplier: 2.5, antiCavalryBonus: 0, armorPierceRatio: 0.25, splashRadius: 0,
    crewRequired: 4
  }
};

export const BUILDING_TYPES = {
  MAIN_KEEP: {
    cost: { wood: 0, stone: 0, food: 0, gold: 0, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 2, baseProduction: { wood: 1, stone: 1, food: 2, gold: 3, iron: 0, tools: 0, weapons: 0 },
    populationCapacityBonus: 10, workersRequired: 0, buildTicksRequired: 0, defenseValue: 15,
    baseMaxHp: 900, isUniqueStartingBuilding: true, isWalkableForWorkers: false, maxLevel: 5,
    trainableUnits: []
  },
  HOUSE: {
    cost: { wood: 15, stone: 5, food: 0, gold: 10, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 6, workersRequired: 0,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 150, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  FARM: {
    cost: { wood: 25, stone: 5, food: 0, gold: 15, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { food: 8 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 140, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  SAWMILL: {
    cost: { wood: 20, stone: 10, food: 0, gold: 20, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { wood: 6 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 160, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  QUARRY: {
    cost: { wood: 20, stone: 15, food: 0, gold: 25, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { stone: 5 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 190, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  STOREHOUSE: {
    cost: { wood: 30, stone: 20, food: 0, gold: 30, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { gold: 8 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 210, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  MARKET: {
    cost: { wood: 35, stone: 20, food: 0, gold: 40, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { gold: 12 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 220, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  IRON_MINE: {
    cost: { wood: 30, stone: 25, food: 0, gold: 35, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { iron: 4 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 210, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  SMITHY: {
    cost: { wood: 35, stone: 30, food: 0, gold: 45, iron: 6, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: { tools: 2, weapons: 2 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 225, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  ROAD: {
    cost: { wood: 2, stone: 3, food: 0, gold: 0, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 0, defenseValue: 0, baseMaxHp: 90, isUniqueStartingBuilding: false,
    isWalkableForWorkers: true, maxLevel: 2, trainableUnits: []
  },
  CASTLE_WALL: {
    cost: { wood: 4, stone: 12, food: 0, gold: 4, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 6, baseMaxHp: 230, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  GATEHOUSE: {
    cost: { wood: 10, stone: 22, food: 0, gold: 12, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 10, baseMaxHp: 290, isUniqueStartingBuilding: false,
    isWalkableForWorkers: true, maxLevel: 3, trainableUnits: []
  },
  DEFENSIVE_TOWER: {
    cost: { wood: 20, stone: 35, food: 0, gold: 30, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 14, baseMaxHp: 310, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: []
  },
  BARRACKS: {
    cost: { wood: 35, stone: 20, food: 0, gold: 35, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 4, baseMaxHp: 250, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: ['SWORDSMAN', 'SPEARMAN']
  },
  ARCHERY_RANGE: {
    cost: { wood: 35, stone: 15, food: 0, gold: 40, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 2, baseMaxHp: 220, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: ['ARCHER', 'CROSSBOWMAN']
  },
  STABLE: {
    cost: { wood: 45, stone: 25, food: 0, gold: 55, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 3, defenseValue: 2, baseMaxHp: 250, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, trainableUnits: ['KNIGHT']
  },
  SIEGE_WORKSHOP: {
    cost: { wood: 55, stone: 35, food: 0, gold: 70, iron: 0, tools: 0, weapons: 0 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 3, defenseValue: 3, baseMaxHp: 270, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, materialClass: 'WOOD',
    trainableUnits: ['SIEGE_ENGINEER', 'CATAPULT', 'TREBUCHET', 'BALLISTA', 'BATTERING_RAM', 'SIEGE_TOWER']
  },
  // --- v0.8 Castle & Royal (5) ---
  ROYAL_HALL: {
    cost: { wood: 65, stone: 85, gold: 130, iron: 10 },
    footprintSize: 2, baseProduction: { gold: 18 }, populationCapacityBonus: 8, workersRequired: 2,
    buildTicksRequired: 4, defenseValue: 20, baseMaxHp: 640, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'REINFORCED_STONE', moraleBonus: 3, trainableUnits: []
  },
  ROYAL_STORAGE: {
    cost: { wood: 50, stone: 70, gold: 95, iron: 8 },
    footprintSize: 1, baseProduction: { gold: 10 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 3, defenseValue: 6, baseMaxHp: 380, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'REINFORCED_STONE', trainableUnits: []
  },
  CASTLE_COURTYARD: {
    cost: { wood: 12, stone: 26, gold: 22 },
    footprintSize: 1, baseProduction: { gold: 2 }, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 2, baseMaxHp: 180, isUniqueStartingBuilding: false,
    isWalkableForWorkers: true, maxLevel: 3, materialClass: 'STONE', moraleBonus: 1, trainableUnits: []
  },
  WATCHTOWER: {
    cost: { wood: 18, stone: 16, gold: 18 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 1, defenseValue: 9, baseMaxHp: 210, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'WOOD', trainableUnits: []
  },
  REINFORCED_GATE: {
    cost: { wood: 18, stone: 46, iron: 12, gold: 38 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 2, defenseValue: 20, baseMaxHp: 520, isUniqueStartingBuilding: false,
    isWalkableForWorkers: true, maxLevel: 5, materialClass: 'REINFORCED_STONE', trainableUnits: []
  },
  // --- v0.8 Defenses (6) ---
  WOODEN_WALL: {
    cost: { wood: 8, gold: 2 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 3, baseMaxHp: 135, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, materialClass: 'WOOD', trainableUnits: []
  },
  REINFORCED_STONE_WALL: {
    cost: { wood: 6, stone: 28, iron: 6, gold: 16 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 2, defenseValue: 14, baseMaxHp: 440, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'REINFORCED_STONE', trainableUnits: []
  },
  ARCHER_TOWER: {
    cost: { wood: 32, stone: 42, gold: 46 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 18, baseMaxHp: 350, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'STONE', trainableUnits: []
  },
  GUARD_TOWER: {
    cost: { wood: 24, stone: 60, iron: 10, gold: 64 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 24, baseMaxHp: 480, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'REINFORCED_STONE', trainableUnits: []
  },
  MOAT_TRENCH: {
    cost: { wood: 4, stone: 8, gold: 12 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 5, baseMaxHp: 260, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, materialClass: 'EARTH', trainableUnits: []
  },
  DEFENSIVE_PLATFORM: {
    cost: { wood: 22, stone: 40, iron: 4, gold: 38 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 16, baseMaxHp: 360, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'STONE', trainableUnits: []
  },
  // --- v0.8 Food Chain (5) ---
  WHEAT_FARM: {
    cost: { wood: 26, stone: 4, gold: 18 },
    footprintSize: 1, baseProduction: { wheat: 6 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 135, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'WOOD', trainableUnits: []
  },
  ORCHARD: {
    cost: { wood: 28, stone: 6, gold: 24 },
    footprintSize: 1, baseProduction: { food: 10 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 145, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'WOOD', moraleBonus: 1, trainableUnits: []
  },
  GRANARY: {
    cost: { wood: 34, stone: 26, gold: 32 },
    footprintSize: 1, baseProduction: { food: 2 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 250, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'MIXED', trainableUnits: []
  },
  WINDMILL: {
    cost: { wood: 38, stone: 28, gold: 38 },
    footprintSize: 1, baseProduction: { flour: 6 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 215, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'WOOD', trainableUnits: []
  },
  BAKERY: {
    cost: { wood: 28, stone: 30, gold: 42 },
    footprintSize: 1, baseProduction: { bread: 8 }, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 220, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'MIXED', moraleBonus: 1, trainableUnits: []
  },
  // --- v0.8 Military Logistics (3) ---
  ARMORY: {
    cost: { wood: 36, stone: 42, iron: 8, gold: 52 },
    footprintSize: 1, baseProduction: { weapons: 1 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 3, defenseValue: 6, baseMaxHp: 310, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'STONE', trainableUnits: []
  },
  TRAINING_GROUNDS: {
    cost: { wood: 42, stone: 28, iron: 6, gold: 55 },
    footprintSize: 2, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 6, baseMaxHp: 320, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'MIXED', trainableUnits: []
  },
  SUPPLY_DEPOT: {
    cost: { wood: 38, stone: 30, iron: 4, gold: 46 },
    footprintSize: 1, baseProduction: { gold: 4 }, populationCapacityBonus: 0, workersRequired: 1,
    buildTicksRequired: 2, defenseValue: 3, baseMaxHp: 260, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'MIXED', trainableUnits: []
  },
  // --- v0.8 Civilian & Support (5) ---
  LARGE_HOUSE: {
    cost: { wood: 36, stone: 28, gold: 38 },
    footprintSize: 1, baseProduction: { gold: 2 }, populationCapacityBonus: 14, workersRequired: 0,
    buildTicksRequired: 3, defenseValue: 0, baseMaxHp: 240, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'MIXED', moraleBonus: 1, trainableUnits: []
  },
  TAVERN: {
    cost: { wood: 40, stone: 24, gold: 48 },
    footprintSize: 1, baseProduction: { gold: 6 }, populationCapacityBonus: 2, workersRequired: 2,
    buildTicksRequired: 2, defenseValue: 0, baseMaxHp: 210, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'WOOD', moraleBonus: 4, trainableUnits: []
  },
  WELL: {
    cost: { wood: 12, stone: 22, gold: 16 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 1, baseMaxHp: 200, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 3, materialClass: 'STONE', moraleBonus: 2, trainableUnits: []
  },
  HOSPITAL: {
    cost: { wood: 38, stone: 36, gold: 60 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 2,
    buildTicksRequired: 3, defenseValue: 2, baseMaxHp: 260, isUniqueStartingBuilding: false,
    isWalkableForWorkers: false, maxLevel: 5, materialClass: 'STONE', moraleBonus: 3, trainableUnits: []
  },
  DESERT_GARDEN: {
    cost: { wood: 18, stone: 16, gold: 28 },
    footprintSize: 1, baseProduction: {}, populationCapacityBonus: 0, workersRequired: 0,
    buildTicksRequired: 1, defenseValue: 0, baseMaxHp: 130, isUniqueStartingBuilding: false,
    isWalkableForWorkers: true, maxLevel: 3, materialClass: 'EARTH', moraleBonus: 3, trainableUnits: []
  }
};

export function isWallType(type) {
  return type === 'CASTLE_WALL' || type === 'WOODEN_WALL' || type === 'REINFORCED_STONE_WALL';
}

export function isGateType(type) {
  return type === 'GATEHOUSE' || type === 'REINFORCED_GATE';
}

export function isTowerType(type) {
  return (
    type === 'DEFENSIVE_TOWER' ||
    type === 'WATCHTOWER' ||
    type === 'ARCHER_TOWER' ||
    type === 'GUARD_TOWER' ||
    type === 'DEFENSIVE_PLATFORM'
  );
}

export function isWalkableGroundType(type) {
  return type === 'ROAD' || type === 'CASTLE_COURTYARD' || type === 'DESERT_GARDEN';
}

export function buildingMaterialClass(type) {
  const explicit = BUILDING_TYPES[type]?.materialClass;
  if (explicit) return explicit;
  if (['HOUSE', 'FARM', 'SAWMILL', 'ARCHERY_RANGE', 'STABLE', 'SIEGE_WORKSHOP'].includes(type)) return 'WOOD';
  if (['MAIN_KEEP'].includes(type)) return 'REINFORCED_STONE';
  if (['MARKET', 'STOREHOUSE'].includes(type)) return 'MIXED';
  return 'STONE';
}

export function isFlammableType(type) {
  const m = buildingMaterialClass(type);
  return m === 'WOOD' || m === 'MIXED';
}

export function arrowDamageMultForBuilding(type, isFire = false) {
  const m = buildingMaterialClass(type);
  if (m === 'WOOD') return isFire ? 1.85 : 0.95;
  if (m === 'MIXED') return isFire ? 1.35 : 0.72;
  if (m === 'STONE') return 0.42;
  if (m === 'REINFORCED_STONE') return 0.25;
  return 0.5;
}

export function siegeDamageMultForBuilding(type) {
  const m = buildingMaterialClass(type);
  if (m === 'WOOD') return 1.35;
  if (m === 'MIXED') return 1.15;
  if (m === 'STONE') return 1.0;
  if (m === 'REINFORCED_STONE') return 0.72;
  return 0.85;
}

export function garrisonCapacityForBuilding(b) {
  const lvl = Math.max(1, b.level || 1);
  switch (b.type) {
    case 'WATCHTOWER': return 2 + Math.trunc((lvl - 1) / 2);
    case 'ARCHER_TOWER': return 3 + (lvl - 1);
    case 'GUARD_TOWER':
    case 'DEFENSIVE_TOWER': return 4 + (lvl - 1);
    case 'DEFENSIVE_PLATFORM': return 2 + Math.trunc((lvl - 1) / 2);
    case 'GATEHOUSE':
    case 'REINFORCED_GATE': return 2 + (lvl - 1);
    case 'MAIN_KEEP': return 4 + lvl * 2;
    case 'CASTLE_WALL':
    case 'REINFORCED_STONE_WALL': return 1 + Math.trunc((lvl - 1) / 2);
    case 'WOODEN_WALL': return 1;
    default: return 0;
  }
}

export function materialIgnitionDuration(type) {
  const m = buildingMaterialClass(type);
  if (m === 'WOOD') return 7.5;
  if (m === 'MIXED') return 5.5;
  return 0;
}

export function materialBaseFireIntensity(type) {
  const m = buildingMaterialClass(type);
  if (m === 'WOOD') return 1.15;
  if (m === 'MIXED') return 0.80;
  return 0;
}

export function siegeProjectileMaterialMult(projType, buildingType) {
  const m = buildingMaterialClass(buildingType);
  const baseMat = siegeDamageMultForBuilding(buildingType);
  if (projType === 'TREBUCHET_STONE') {
    if (m === 'STONE') return 1.25;
    if (m === 'REINFORCED_STONE') return 1.15;
    return baseMat * 1.15;
  }
  if (projType === 'BOULDER') {
    if (m === 'WOOD' || m === 'MIXED') return baseMat * 1.15;
    if (m === 'STONE') return 1.05;
    return baseMat;
  }
  if (projType === 'BALLISTA_BOLT') {
    if (m === 'WOOD') return 1.35;
    if (m === 'MIXED') return 1.10;
    return baseMat * 0.85;
  }
  return arrowDamageMultForBuilding(buildingType, projType === 'FIRE_ARROW');
}

export const TOWER_PROFILES = {
  MAIN_KEEP: { range: KEEP_DEFENSE_RANGE, damage: KEEP_ARROW_DAMAGE, cooldown: TOWER_ATTACK_COOLDOWN, proj: 'ARROW', armorPierce: 0.1 },
  DEFENSIVE_TOWER: { range: TOWER_ATTACK_RANGE, damage: TOWER_ARROW_DAMAGE, cooldown: TOWER_ATTACK_COOLDOWN, proj: 'ARROW', armorPierce: 0 },
  WATCHTOWER: { range: TOWER_ATTACK_RANGE + 1.4, damage: 10, cooldown: 1.85, proj: 'ARROW', armorPierce: 0 },
  ARCHER_TOWER: { range: TOWER_ATTACK_RANGE + 0.9, damage: 15, cooldown: 1.05, proj: 'ARROW', armorPierce: 0.1 },
  GUARD_TOWER: { range: TOWER_ATTACK_RANGE + 0.7, damage: 24, cooldown: 1.45, proj: 'AP_ARROW', armorPierce: 0.45 },
  DEFENSIVE_PLATFORM: { range: TOWER_ATTACK_RANGE + 0.4, damage: 16, cooldown: 1.3, proj: 'BOLT', armorPierce: 0.25 }
};

export const WEAPON_CATEGORIES = [
  'INFANTRY_MELEE', 'SHIELD', 'ARMOR', 'RANGED_WEAPON', 'AMMUNITION', 'SIEGE_COMPONENT'
];

export const DEFAULT_STARTER_ARROWS = 40;
export const MAX_QUEUE_PER_BUILDING = 5;
export const BASE_RESOURCE_STORAGE = 800;
export const BASE_FOOD_STORAGE = 700;
export const BASE_WEAPON_STORAGE = 36;
export const BASE_ARROW_STORAGE = 240;

export const AMMO_TYPES = {
  STANDARD_ARROWS: { weaponType: 'STANDARD_ARROWS', damageBonus: 0, armorPierceBonus: 0, buildingMult: 1.0, ignitesWood: false, arrowProj: 'ARROW', boltProj: 'BOLT' },
  ARMOR_PIERCING_ARROWS: { weaponType: 'ARMOR_PIERCING_ARROWS', damageBonus: 4, armorPierceBonus: 0.4, buildingMult: 0.95, ignitesWood: false, arrowProj: 'AP_ARROW', boltProj: 'AP_ARROW' },
  FIRE_ARROWS: { weaponType: 'FIRE_ARROWS', damageBonus: 3, armorPierceBonus: 0.05, buildingMult: 2.15, ignitesWood: true, arrowProj: 'FIRE_ARROW', boltProj: 'FIRE_ARROW' }
};

export const WEAPON_TYPES = {
  SHORT_SWORD: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 4, armorBonus: 0, attackSpeedMult: 1.12, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 4, iron: 3, gold: 12 }, craftTimeSec: 2.2, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  LONG_SWORD: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 9, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0.2, moveSpeedPenalty: 0.06, armorPierceBonus: 0.1, buildingDamageBonus: 0, craftCost: { wood: 5, iron: 6, gold: 24 }, craftTimeSec: 3.2, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  BATTLE_AXE: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 13, armorBonus: 0, attackSpeedMult: 0.86, rangeBonus: 0.1, moveSpeedPenalty: 0.12, armorPierceBonus: 0.25, buildingDamageBonus: 0.55, craftCost: { wood: 10, iron: 7, gold: 28 }, craftTimeSec: 3.6, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  SPEAR: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 4, armorBonus: 0, attackSpeedMult: 1.04, rangeBonus: 0.3, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 10, iron: 2, gold: 10 }, craftTimeSec: 2.0, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  LONG_SPEAR: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 8, armorBonus: 0, attackSpeedMult: 0.94, rangeBonus: 0.6, moveSpeedPenalty: 0.1, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 15, iron: 5, gold: 22 }, craftTimeSec: 3.1, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  MACE: { category: 'INFANTRY_MELEE', slot: 'PRIMARY_WEAPON', damageBonus: 10, armorBonus: 0, attackSpeedMult: 0.92, rangeBonus: 0.05, moveSpeedPenalty: 0.08, armorPierceBonus: 0.45, buildingDamageBonus: 0.3, craftCost: { wood: 6, iron: 7, gold: 26 }, craftTimeSec: 3.3, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  LIGHT_SHIELD: { category: 'SHIELD', slot: 'SHIELD', damageBonus: 0, armorBonus: 3, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0.02, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 12, iron: 2, gold: 12 }, craftTimeSec: 2.0, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  HEAVY_SHIELD: { category: 'SHIELD', slot: 'SHIELD', damageBonus: 0, armorBonus: 7, attackSpeedMult: 0.95, rangeBonus: 0, moveSpeedPenalty: 0.16, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 14, iron: 6, gold: 26 }, craftTimeSec: 3.2, batchQuantity: 1, requiredBuilding: 'ARMORY' },
  LIGHT_ARMOR: { category: 'ARMOR', slot: 'ARMOR', damageBonus: 0, armorBonus: 4, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0.05, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 4, iron: 4, gold: 18 }, craftTimeSec: 2.6, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  HEAVY_ARMOR: { category: 'ARMOR', slot: 'ARMOR', damageBonus: 0, armorBonus: 9, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0.22, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 4, iron: 10, gold: 42 }, craftTimeSec: 4.0, batchQuantity: 1, requiredBuilding: 'ARMORY' },
  BASIC_BOW: { category: 'RANGED_WEAPON', slot: 'PRIMARY_WEAPON', damageBonus: 3, armorBonus: 0, attackSpeedMult: 1.08, rangeBonus: 0.35, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 14, gold: 12 }, craftTimeSec: 2.1, batchQuantity: 1, requiredBuilding: 'ARCHERY_RANGE' },
  LONGBOW: { category: 'RANGED_WEAPON', slot: 'PRIMARY_WEAPON', damageBonus: 8, armorBonus: 0, attackSpeedMult: 0.96, rangeBonus: 1.35, moveSpeedPenalty: 0.05, armorPierceBonus: 0.15, buildingDamageBonus: 0, craftCost: { wood: 22, iron: 3, gold: 28 }, craftTimeSec: 3.4, batchQuantity: 1, requiredBuilding: 'ARCHERY_RANGE' },
  CROSSBOW: { category: 'RANGED_WEAPON', slot: 'PRIMARY_WEAPON', damageBonus: 11, armorBonus: 0, attackSpeedMult: 0.84, rangeBonus: 0.85, moveSpeedPenalty: 0.1, armorPierceBonus: 0.35, buildingDamageBonus: 0, craftCost: { wood: 18, iron: 6, gold: 32 }, craftTimeSec: 3.6, batchQuantity: 1, requiredBuilding: 'SMITHY' },
  IMPROVED_CROSSBOW: { category: 'RANGED_WEAPON', slot: 'PRIMARY_WEAPON', damageBonus: 16, armorBonus: 0, attackSpeedMult: 0.92, rangeBonus: 1.45, moveSpeedPenalty: 0.12, armorPierceBonus: 0.55, buildingDamageBonus: 0, craftCost: { wood: 24, iron: 10, tools: 2, gold: 50 }, craftTimeSec: 4.6, batchQuantity: 1, requiredBuilding: 'ARMORY' },
  STANDARD_ARROWS: { category: 'AMMUNITION', slot: 'AMMO', damageBonus: 0, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0, craftCost: { wood: 10, gold: 8 }, craftTimeSec: 1.8, batchQuantity: 25, requiredBuilding: 'ARCHERY_RANGE' },
  ARMOR_PIERCING_ARROWS: { category: 'AMMUNITION', slot: 'AMMO', damageBonus: 4, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0.4, buildingDamageBonus: 0, craftCost: { wood: 10, iron: 5, gold: 20 }, craftTimeSec: 2.6, batchQuantity: 20, requiredBuilding: 'SMITHY' },
  FIRE_ARROWS: { category: 'AMMUNITION', slot: 'AMMO', damageBonus: 3, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 1.15, craftCost: { wood: 14, iron: 2, gold: 22 }, craftTimeSec: 2.8, batchQuantity: 18, requiredBuilding: 'SMITHY' },
  SIEGE_FRAME: { category: 'SIEGE_COMPONENT', slot: 'COMPONENT', damageBonus: 0, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0.25, craftCost: { wood: 26, iron: 4, gold: 24 }, craftTimeSec: 3.5, batchQuantity: 1, requiredBuilding: 'SIEGE_WORKSHOP' },
  COUNTERWEIGHT: { category: 'SIEGE_COMPONENT', slot: 'COMPONENT', damageBonus: 14, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0.35, craftCost: { stone: 24, iron: 6, gold: 30 }, craftTimeSec: 4.0, batchQuantity: 1, requiredBuilding: 'SIEGE_WORKSHOP' },
  IRON_RAM_HEAD: { category: 'SIEGE_COMPONENT', slot: 'COMPONENT', damageBonus: 18, armorBonus: 0, attackSpeedMult: 1.0, rangeBonus: 0, moveSpeedPenalty: 0, armorPierceBonus: 0, buildingDamageBonus: 0.65, craftCost: { iron: 12, tools: 2, gold: 38 }, craftTimeSec: 4.2, batchQuantity: 1, requiredBuilding: 'SMITHY' }
};

export const SUPPLY_PRIORITIES = ['BALANCED', 'FRONTLINE_MELEE', 'RANGED_GARRISON', 'SIEGE_CORPS'];

export function createInitialArmory() {
  return {
    stock: { STANDARD_ARROWS: DEFAULT_STARTER_ARROWS },
    tierByCategory: {},
    activeAmmoType: 'STANDARD_ARROWS',
    queue: [],
    supplyPriority: 'BALANCED',
    autoDistributeEnabled: true,
    reservedStock: {},
    resuppliedUnitsCount: 0
  };
}

export function categoryStorageCapacityForSlot(buildings, slot, category, isConstructedFn) {
  if (category === 'AMMUNITION') {
    return storageCapacitiesForSlot(buildings, slot, isConstructedFn).arrowCap;
  }
  let cap = category === 'INFANTRY_MELEE' ? 14 : category === 'SHIELD' ? 10 : category === 'ARMOR' ? 10 : category === 'RANGED_WEAPON' ? 12 : 8;
  for (const b of buildings) {
    if (b.ownerSlot !== slot || !isConstructedFn(b)) continue;
    if (category === 'INFANTRY_MELEE') {
      if (b.type === 'MAIN_KEEP') cap += (b.level - 1) * 6;
      else if (b.type === 'ARMORY') cap += 18 * b.level;
      else if (b.type === 'SMITHY') cap += 14 * b.level;
      else if (b.type === 'BARRACKS') cap += 10 * b.level;
      else if (b.type === 'SUPPLY_DEPOT') cap += 14 * b.level;
      else if (b.type === 'ROYAL_STORAGE') cap += 10 * b.level;
    } else if (category === 'SHIELD') {
      if (b.type === 'MAIN_KEEP') cap += (b.level - 1) * 4;
      else if (b.type === 'ARMORY') cap += 14 * b.level;
      else if (b.type === 'SMITHY') cap += 8 * b.level;
      else if (b.type === 'BARRACKS') cap += 8 * b.level;
      else if (b.type === 'SUPPLY_DEPOT') cap += 12 * b.level;
      else if (b.type === 'ROYAL_STORAGE') cap += 8 * b.level;
    } else if (category === 'ARMOR') {
      if (b.type === 'MAIN_KEEP') cap += (b.level - 1) * 4;
      else if (b.type === 'ARMORY') cap += 16 * b.level;
      else if (b.type === 'SMITHY') cap += 8 * b.level;
      else if (b.type === 'ROYAL_STORAGE') cap += 12 * b.level;
      else if (b.type === 'SUPPLY_DEPOT') cap += 12 * b.level;
    } else if (category === 'RANGED_WEAPON') {
      if (b.type === 'MAIN_KEEP') cap += (b.level - 1) * 4;
      else if (b.type === 'ARCHERY_RANGE') cap += 16 * b.level;
      else if (b.type === 'ARMORY') cap += 12 * b.level;
      else if (b.type === 'SUPPLY_DEPOT') cap += 12 * b.level;
      else if (b.type === 'ROYAL_STORAGE') cap += 8 * b.level;
    } else if (category === 'SIEGE_COMPONENT') {
      if (b.type === 'MAIN_KEEP') cap += (b.level - 1) * 4;
      else if (b.type === 'SIEGE_WORKSHOP') cap += 14 * b.level;
      else if (b.type === 'ARMORY') cap += 8 * b.level;
      else if (b.type === 'SUPPLY_DEPOT') cap += 10 * b.level;
      else if (b.type === 'ROYAL_STORAGE') cap += 6 * b.level;
    }
  }
  return cap;
}

export function canBuildingForgeWeapon(buildingType, weaponType) {
  const w = WEAPON_TYPES[weaponType];
  if (!w) return false;
  if (buildingType === w.requiredBuilding) return true;
  if (buildingType === 'ARMORY' && w.requiredBuilding === 'SMITHY' && w.slot !== 'COMPONENT') return true;
  if (buildingType === 'SMITHY' && weaponType === 'STANDARD_ARROWS') return true;
  if (buildingType === 'SUPPLY_DEPOT' && w.slot === 'AMMO') return true;
  return false;
}

export function isWeaponCompatible(weaponType, unitType) {
  const w = WEAPON_TYPES[weaponType];
  const u = UNIT_TYPES[unitType];
  if (!w || !u) return false;
  if (w.slot === 'ARMOR') return !u.isSiege || unitType === 'SIEGE_ENGINEER';
  if (w.slot === 'SHIELD') return ['SWORDSMAN', 'SPEARMAN', 'KNIGHT', 'SIEGE_ENGINEER'].includes(unitType);
  if (w.slot === 'PRIMARY_WEAPON') {
    if (w.category === 'INFANTRY_MELEE') {
      if (weaponType === 'SPEAR' || weaponType === 'LONG_SPEAR') return ['SPEARMAN', 'KNIGHT', 'SWORDSMAN'].includes(unitType);
      return ['SWORDSMAN', 'KNIGHT', 'SIEGE_ENGINEER'].includes(unitType);
    }
    if (w.category === 'RANGED_WEAPON') {
      if (weaponType === 'BASIC_BOW' || weaponType === 'LONGBOW') return unitType === 'ARCHER';
      return unitType === 'CROSSBOWMAN' || unitType === 'ARCHER';
    }
  }
  if (w.slot === 'AMMO') return unitType === 'ARCHER' || unitType === 'CROSSBOWMAN';
  if (w.slot === 'COMPONENT') return u.isSiege && unitType !== 'SIEGE_ENGINEER';
  return false;
}

export function tierDamageBonus(tier) {
  return (Math.max(1, Math.min(5, tier)) - 1) * 3;
}

export function tierArmorBonus(tier) {
  return (Math.max(1, Math.min(5, tier)) - 1) * 2;
}

export function tierAttackSpeedMult(tier) {
  return 1 + (Math.max(1, Math.min(5, tier)) - 1) * 0.05;
}

export function qualityArmorPierceBonus(tier) {
  const t = Math.max(1, Math.min(5, tier || 1));
  return t === 2 ? 0.02 : t === 3 ? 0.04 : t === 4 ? 0.06 : t >= 5 ? 0.10 : 0;
}

export function qualityShieldDeflectBonus(tier) {
  const t = Math.max(1, Math.min(5, tier || 1));
  return t >= 5 ? 2 : t >= 3 ? 1 : 0;
}

export function tierUpgradeCost(category, currentTier) {
  const t = Math.max(1, Math.min(4, currentTier));
  const baseGold = category === 'AMMUNITION' ? 55 : category === 'SHIELD' ? 65 : category === 'ARMOR' ? 90 : category === 'SIEGE_COMPONENT' ? 105 : 80;
  const baseIron = category === 'AMMUNITION' ? 6 : category === 'SHIELD' ? 8 : category === 'INFANTRY_MELEE' ? 10 : category === 'RANGED_WEAPON' ? 7 : category === 'ARMOR' ? 12 : 14;
  const baseWood = (category === 'RANGED_WEAPON' || category === 'AMMUNITION') ? 24 : category === 'SIEGE_COMPONENT' ? 32 : 14;
  const scale = t === 1 ? 1.0 : t === 2 ? 1.65 : t === 3 ? 2.4 : 3.4;
  return {
    wood: Math.trunc(baseWood * scale),
    iron: Math.trunc(baseIron * scale),
    tools: t >= 2 ? t * 3 : 0,
    gold: Math.trunc(baseGold * scale)
  };
}

export function zeroResources() {
  return {
    wood: 0, stone: 0, food: 0, gold: 0, iron: 0, tools: 0, weapons: 0,
    wheat: 0, flour: 0, bread: 0, armor: 0, arrows: 0, siegeParts: 0
  };
}

export function canAfford(bank, cost) {
  return (
    (bank.wood || 0) >= (cost.wood || 0) &&
    (bank.stone || 0) >= (cost.stone || 0) &&
    (bank.food || 0) >= (cost.food || 0) &&
    (bank.gold || 0) >= (cost.gold || 0) &&
    (bank.iron || 0) >= (cost.iron || 0) &&
    (bank.tools || 0) >= (cost.tools || 0) &&
    (bank.weapons || 0) >= (cost.weapons || 0)
  );
}

export function subtractResources(bank, cost) {
  return {
    wood: Math.max(0, (bank.wood || 0) - (cost.wood || 0)),
    stone: Math.max(0, (bank.stone || 0) - (cost.stone || 0)),
    food: Math.max(0, (bank.food || 0) - (cost.food || 0)),
    gold: Math.max(0, (bank.gold || 0) - (cost.gold || 0)),
    iron: Math.max(0, (bank.iron || 0) - (cost.iron || 0)),
    tools: Math.max(0, (bank.tools || 0) - (cost.tools || 0)),
    weapons: Math.max(0, (bank.weapons || 0) - (cost.weapons || 0)),
    wheat: Math.max(0, bank.wheat || 0),
    flour: Math.max(0, bank.flour || 0),
    bread: Math.max(0, bank.bread || 0),
    armor: Math.max(0, bank.armor || 0),
    arrows: Math.max(0, bank.arrows || 0),
    siegeParts: Math.max(0, bank.siegeParts || 0)
  };
}

export function addResources(bank, delta) {
  return {
    wood: Math.max(0, (bank.wood || 0) + (delta.wood || 0)),
    stone: Math.max(0, (bank.stone || 0) + (delta.stone || 0)),
    food: Math.max(0, (bank.food || 0) + (delta.food || 0)),
    gold: Math.max(0, (bank.gold || 0) + (delta.gold || 0)),
    iron: Math.max(0, (bank.iron || 0) + (delta.iron || 0)),
    tools: Math.max(0, (bank.tools || 0) + (delta.tools || 0)),
    weapons: Math.max(0, (bank.weapons || 0) + (delta.weapons || 0)),
    wheat: Math.max(0, (bank.wheat || 0) + (delta.wheat || 0)),
    flour: Math.max(0, (bank.flour || 0) + (delta.flour || 0)),
    bread: Math.max(0, (bank.bread || 0) + (delta.bread || 0)),
    armor: Math.max(0, (bank.armor || 0) + (delta.armor || 0)),
    arrows: Math.max(0, (bank.arrows || 0) + (delta.arrows || 0)),
    siegeParts: Math.max(0, (bank.siegeParts || 0) + (delta.siegeParts || 0))
  };
}

export function buildingUpgradeCost(building) {
  if (building.type === 'MAIN_KEEP') {
    if (building.level === 1) return { wood: 60, stone: 60, food: 0, gold: 90, iron: 0, tools: 0, weapons: 0 };
    if (building.level === 2) return { wood: 95, stone: 110, food: 0, gold: 160, iron: 12, tools: 0, weapons: 0 };
    if (building.level === 3) return { wood: 140, stone: 170, food: 0, gold: 260, iron: 28, tools: 10, weapons: 0 };
    return { wood: 200, stone: 240, food: 0, gold: 420, iron: 50, tools: 22, weapons: 0 };
  }
  const spec = BUILDING_TYPES[building.type];
  let base = spec.cost;
  if (building.type === 'ROAD') base = { wood: 3, stone: 5, gold: 2 };
  else if (building.type === 'CASTLE_WALL') base = { wood: 6, stone: 16, gold: 6 };
  else if (building.type === 'GATEHOUSE') base = { wood: 12, stone: 24, gold: 12 };
  const mult = building.level + 1;
  return {
    wood: Math.max(3, Math.trunc((base.wood || 0) * mult * 0.75)),
    stone: Math.max(4, Math.trunc((base.stone || 0) * mult * 0.75)),
    food: 0,
    gold: Math.max(2, Math.trunc((base.gold || 0) * mult * 0.85)),
    iron: Math.trunc((base.iron || 0) * mult * 0.65),
    tools: 0,
    weapons: 0
  };
}

export function buildingDemolishRefund(building) {
  if (building.type === 'MAIN_KEEP') return zeroResources();
  const cost = BUILDING_TYPES[building.type].cost;
  return {
    wood: (cost.wood || 0) > 0 ? Math.max(1, Math.trunc(cost.wood / 2)) : 0,
    stone: (cost.stone || 0) > 0 ? Math.max(1, Math.trunc(cost.stone / 2)) : 0,
    food: 0,
    gold: Math.trunc((cost.gold || 0) / 3),
    iron: Math.trunc((cost.iron || 0) / 3),
    tools: 0,
    weapons: 0
  };
}

export function buildingCancelRefund(building) {
  if (building.type === 'MAIN_KEEP') return zeroResources();
  const cost = BUILDING_TYPES[building.type].cost;
  return {
    wood: Math.trunc((cost.wood || 0) * 0.75),
    stone: Math.trunc((cost.stone || 0) * 0.75),
    food: Math.trunc((cost.food || 0) * 0.75),
    gold: Math.trunc((cost.gold || 0) * 0.75),
    iron: Math.trunc((cost.iron || 0) * 0.75),
    tools: Math.trunc((cost.tools || 0) * 0.75),
    weapons: Math.trunc((cost.weapons || 0) * 0.75)
  };
}

export function buildingRepairCost(building) {
  const missingRatio = Math.max(0, Math.min(1, (building.maxHp - building.hp) / Math.max(1, building.maxHp)));
  if (missingRatio <= 0) return zeroResources();
  const base = building.type === 'MAIN_KEEP'
    ? { wood: 80, stone: 100, gold: 120 }
    : BUILDING_TYPES[building.type].cost;
  const scale = missingRatio * 0.55;
  return {
    wood: (base.wood || 0) > 0 ? Math.max(1, Math.round((base.wood || 0) * scale)) : 0,
    stone: (base.stone || 0) > 0 ? Math.max(1, Math.round((base.stone || 0) * scale)) : 0,
    gold: Math.max(1, Math.round((base.gold || 0) * scale)),
    iron: (base.iron || 0) > 0 ? Math.round((base.iron || 0) * scale) : 0
  };
}

export function buildingMaxHp(type, level) {
  const base = BUILDING_TYPES[type].baseMaxHp;
  return Math.trunc(base * (1 + (level - 1) * 0.4));
}

export function storageCapacitiesForSlot(buildings, slot, isConstructedFn) {
  let matCap = BASE_RESOURCE_STORAGE;
  let foodCap = BASE_FOOD_STORAGE;
  let weaponCap = BASE_WEAPON_STORAGE;
  for (const b of buildings) {
    if (b.ownerSlot !== slot || !isConstructedFn(b)) continue;
    if (b.type === 'MAIN_KEEP') {
      matCap += (b.level - 1) * 350;
      foodCap += (b.level - 1) * 200;
      weaponCap += (b.level - 1) * 16;
    } else if (b.type === 'STOREHOUSE') {
      matCap += 450 * b.level;
      foodCap += 200 * b.level;
    } else if (b.type === 'ROYAL_STORAGE') {
      matCap += 900 * b.level;
      foodCap += 400 * b.level;
      weaponCap += 30 * b.level;
    } else if (b.type === 'SUPPLY_DEPOT') {
      matCap += 350 * b.level;
      weaponCap += 36 * b.level;
    } else if (b.type === 'MARKET') {
      matCap += 180 * b.level;
    } else if (b.type === 'GRANARY') {
      foodCap += 550 * b.level;
    } else if (b.type === 'BAKERY') {
      foodCap += 120 * b.level;
    } else if (b.type === 'ARMORY') {
      weaponCap += 48 * b.level;
    } else if (b.type === 'SMITHY') {
      weaponCap += 18 * b.level;
    } else if (b.type === 'SIEGE_WORKSHOP') {
      weaponCap += 14 * b.level;
    } else if (b.type === 'BARRACKS' || b.type === 'ARCHERY_RANGE') {
      weaponCap += 10 * b.level;
    }
  }
  const arrowCap = BASE_ARROW_STORAGE + (weaponCap - BASE_WEAPON_STORAGE) * 8;
  return { matCap, foodCap, weaponCap, arrowCap };
}
