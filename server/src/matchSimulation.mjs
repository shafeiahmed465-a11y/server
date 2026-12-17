import crypto from 'node:crypto';
import {
  AMMO_TYPES,
  BASE_ARMY_CAPACITY,
  BASE_POPULATION_CAPACITY,
  BUILDING_TYPES,
  DEFAULT_STARTER_ARROWS,
  INITIAL_POPULATION,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_ARMY_CAPACITY,
  MAX_QUEUE_PER_BUILDING,
  PROJECTILE_TYPES,
  PROTOCOL_VERSION,
  RATION_LEVELS,
  SUPPLY_PRIORITIES,
  TILE_TYPES,
  TOWER_PROFILES,
  TRADE_POLICIES,
  UNIT_FORMATIONS,
  UNIT_TYPES,
  WEAPON_CATEGORIES,
  WEAPON_TYPES,
  addResources,
  arrowDamageMultForBuilding,
  buildingCancelRefund,
  buildingDemolishRefund,
  buildingMaterialClass,
  buildingMaxHp,
  buildingRepairCost,
  buildingUpgradeCost,
  canAfford,
  canBuildingForgeWeapon,
  categoryStorageCapacityForSlot,
  createInitialArmory,
  garrisonCapacityForBuilding,
  isFlammableType,
  isGateType,
  isTowerType,
  isWalkableGroundType,
  isWallType,
  isWeaponCompatible,
  materialBaseFireIntensity,
  materialIgnitionDuration,
  siegeDamageMultForBuilding,
  siegeProjectileMaterialMult,
  storageCapacitiesForSlot,
  subtractResources,
  tierArmorBonus,
  tierAttackSpeedMult,
  tierDamageBonus,
  qualityArmorPierceBonus,
  qualityShieldDeflectBonus,
  tierUpgradeCost,
  zeroResources
} from './gameConstants.mjs';
import {
  createInitialMultiplayerEntities,
  encodeCompactTiles,
  generateBattlefieldTiles
} from './mapGen.mjs';

function hasOwn(obj, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function calcUnitDamage(attackerType, baseDamage, targetArmor, targetIsCavalry, chargeBonus = 0, extraPierce = 0, extraAntiCav = 0) {
  const spec = hasOwn(UNIT_TYPES, attackerType) ? UNIT_TYPES[attackerType] : UNIT_TYPES.SWORDSMAN;
  const raw = baseDamage + chargeBonus + (targetIsCavalry ? spec.antiCavalryBonus + extraAntiCav : 0);
  const pierce = Math.min(0.85, spec.armorPierceRatio + extraPierce);
  const effectiveArmor = Math.trunc(targetArmor * (1 - pierce));
  return Math.max(2, raw - effectiveArmor);
}

function calcBuildingDamage(baseDamage, mult) {
  return Math.max(3, Math.trunc(baseDamage * mult));
}

function occupies(building, tx, ty) {
  const size = BUILDING_TYPES[building.type].footprintSize;
  return tx >= building.gridX && tx < building.gridX + size && ty >= building.gridY && ty < building.gridY + size;
}

function isConstructed(b) {
  return b.buildTicksCompleted >= BUILDING_TYPES[b.type].buildTicksRequired;
}

function hasAdjacentRoad(building, sameOwnerBuildings) {
  const size = BUILDING_TYPES[building.type].footprintSize;
  for (const b of sameOwnerBuildings) {
    if (b.type === 'ROAD' && isConstructed(b)) {
      const nearX = b.gridX >= building.gridX - 1 && b.gridX <= building.gridX + size;
      const nearY = b.gridY >= building.gridY - 1 && b.gridY <= building.gridY + size;
      const corner =
        (b.gridX < building.gridX || b.gridX >= building.gridX + size) &&
        (b.gridY < building.gridY || b.gridY >= building.gridY + size);
      if (nearX && nearY && !corner) return true;
    }
  }
  return false;
}

function computeFormationSlots(selectedUnits, targetX, targetY, formationName) {
  if (selectedUnits.length === 0) return new Map();
  const maxX = MAP_WIDTH - 1;
  const maxY = MAP_HEIGHT - 1;
  const clampedX = Math.max(0, Math.min(maxX, targetX));
  const clampedY = Math.max(0, Math.min(maxY, targetY));
  if (selectedUnits.length === 1) {
    return new Map([[selectedUnits[0].id, [clampedX, clampedY]]]);
  }

  let avgX = 0;
  let avgY = 0;
  for (const u of selectedUnits) {
    avgX += u.gridX;
    avgY += u.gridY;
  }
  avgX /= selectedUnits.length;
  avgY /= selectedUnits.length;

  const rawDx = clampedX - avgX;
  const rawDy = clampedY - avgY;
  const dist = Math.hypot(rawDx, rawDy);
  const fwdX = dist > 0.1 ? rawDx / dist : 1;
  const fwdY = dist > 0.1 ? rawDy / dist : 0;
  const rightX = -fwdY;
  const rightY = fwdX;

  const rankOf = (u) => {
    const spec = UNIT_TYPES[u.type];
    if (formationName === 'SHIELD_WALL') {
      if (u.type === 'SWORDSMAN' || u.type === 'SPEARMAN') return 0;
      if (u.type === 'SIEGE_ENGINEER' || u.type === 'KNIGHT') return 1;
      if (!spec.isRanged) return 2;
      if (!spec.isSiege) return 3;
      return 4;
    }
    if (formationName === 'ARCHER_VOLLEY') {
      if (u.type === 'ARCHER' || u.type === 'CROSSBOWMAN') return 0;
      if (spec.isSiege) return 1;
      return 2;
    }
    if (formationName === 'CAVALRY_CHARGE') {
      if (spec.isCavalry) return 0;
      if (!spec.isRanged) return 1;
      return 2;
    }
    if (!spec.isRanged) return 0;
    if (!spec.isSiege) return 1;
    return 2;
  };

  const ordered = [...selectedUnits].sort((a, b) => rankOf(a) - rankOf(b));
  const perRow = formationName === 'SHIELD_WALL' ? 6 : 5;
  const lateralSpacing =
    formationName === 'SHIELD_WALL' ? 0.56 : formationName === 'ARCHER_VOLLEY' ? 0.86 : 0.72;
  const rowDepth =
    formationName === 'SHIELD_WALL'
      ? 0.72
      : formationName === 'ARCHER_VOLLEY'
        ? 0.9
        : formationName === 'CAVALRY_CHARGE'
          ? 0.85
          : 0.82;

  const slots = new Map();
  for (let idx = 0; idx < ordered.length; idx++) {
    const u = ordered[idx];
    const spec = UNIT_TYPES[u.type];
    const row = Math.floor(idx / perRow);
    const col = idx % perRow;
    const rowCount = Math.min(perRow, ordered.length - row * perRow);
    const centeredCol = col - (rowCount - 1) * 0.5;

    let forwardShift = -row * rowDepth;
    if (formationName === 'CAVALRY_CHARGE') {
      const cavLead = spec.isCavalry ? 0.85 : -0.45;
      forwardShift = cavLead - row * rowDepth - Math.abs(centeredCol) * 0.35;
    } else if (formationName === 'ARCHER_VOLLEY') {
      const stagger = row % 2 === 1 ? 0.25 : 0;
      forwardShift = !spec.isRanged ? 0.95 : -row * rowDepth - stagger;
    } else if (formationName === 'SHIELD_WALL') {
      forwardShift = spec.isRanged ? -0.9 - row * 0.4 : 0.45 - row * rowDepth;
    }

    const lateralOffset =
      centeredCol * lateralSpacing +
      (formationName === 'ARCHER_VOLLEY' && row % 2 === 1 ? lateralSpacing * 0.35 : 0);

    const sx = Math.max(0, Math.min(maxX, clampedX + rightX * lateralOffset + fwdX * forwardShift));
    const sy = Math.max(0, Math.min(maxY, clampedY + rightY * lateralOffset + fwdY * forwardShift));
    slots.set(u.id, [sx, sy]);
  }
  return slots;
}

export class MatchSimulation {
  constructor({
    matchId,
    roomCode,
    mapPreset = 'OASIS_CROSSROADS',
    maxDurationSec = 900,
    players // [{ playerId, displayName, factionColor, kingdomTitle, slot: 1|2 }]
  }) {
    this.matchId = matchId || `match_${crypto.randomUUID().slice(0, 12)}`;
    this.roomCode = roomCode;
    this.mapPreset = mapPreset;
    this.maxDurationSec = Math.max(120, Math.min(3600, Number(maxDurationSec) || 900));
    this.tiles = generateBattlefieldTiles(mapPreset);
    this.compactTiles = encodeCompactTiles(this.tiles);

    const { buildings, units } = createInitialMultiplayerEntities();
    this.buildings = buildings;
    this.units = units;
    this.dyingUnits = [];
    this.recruitmentQueue = [];
    this.projectiles = [];
    this.pendingEffects = [];
    this.pendingEvents = [];

    this.serverTick = 0;
    this.economyTickCount = 0;
    this.dayCount = 1;
    this.elapsedSec = 0;
    this._econAccumMs = 0;
    this._autoSupplyAccumSec = 0;
    this._idCounter = 1;

    this.status = 'ONGOING'; // ONGOING | FINISHED
    this.winnerSlot = null;
    this.endReason = null;
    this._lastKeepAlertSecBySlot = { 1: -10, 2: -10 };

    this.playerStates = {};
    this.seenCmdIds = {};
    this.statsBySlot = {
      1: {
        unitsRecruited: 0,
        unitsLost: 0,
        buildingsPlaced: 0,
        buildingsDestroyed: 0,
        wallsBreached: 0,
        damageDealt: 0
      },
      2: {
        unitsRecruited: 0,
        unitsLost: 0,
        buildingsPlaced: 0,
        buildingsDestroyed: 0,
        wallsBreached: 0,
        damageDealt: 0
      }
    };

    for (const p of players) {
      this.playerStates[p.slot] = {
        slot: p.slot,
        playerId: p.playerId,
        displayName: p.displayName,
        factionColor: p.factionColor,
        kingdomTitle: p.kingdomTitle,
        resources: {
          wood: 180, stone: 150, food: 190, gold: 320, iron: 0, tools: 0, weapons: 0,
          wheat: 0, flour: 0, bread: 0, armor: 0, arrows: DEFAULT_STARTER_ARROWS, siegeParts: 0
        },
        armory: createInitialArmory(),
        population: INITIAL_POPULATION,
        populationCapacity: BASE_POPULATION_CAPACITY,
        morale: 88,
        rationLevel: 'NORMAL_RATIONS',
        tradePolicy: 'BALANCED_TRADE',
        activeFormation: 'LINE',
        connected: true,
        disconnectedAtMs: null,
        economyReport: {}
      };
      this.seenCmdIds[p.slot] = [];
    }

    this._refreshEconomyReports();
    this._prevSignatureById = new Map();
    this._updateBaselineSignatures();
  }

  _nextId(prefix) {
    this._idCounter += 1;
    return `${prefix}_${this._idCounter}`;
  }

  getSlotForPlayer(playerId) {
    if (this.playerStates[1]?.playerId === playerId) return 1;
    if (this.playerStates[2]?.playerId === playerId) return 2;
    return null;
  }

  _armyCapacity(slot) {
    let barracksCount = 0;
    let stableCount = 0;
    let trainingGroundsCount = 0;
    let supplyDepotCount = 0;
    let keepLevel = 1;
    for (const b of this.buildings) {
      if (b.ownerSlot !== slot) continue;
      if (b.type === 'MAIN_KEEP') keepLevel = b.level;
      if (!isConstructed(b)) continue;
      if (b.type === 'BARRACKS') barracksCount += 1;
      else if (b.type === 'STABLE') stableCount += 1;
      else if (b.type === 'TRAINING_GROUNDS') trainingGroundsCount += 1;
      else if (b.type === 'SUPPLY_DEPOT') supplyDepotCount += 1;
    }
    return Math.min(
      MAX_ARMY_CAPACITY,
      BASE_ARMY_CAPACITY + barracksCount * 5 + stableCount * 3 + trainingGroundsCount * 8 + supplyDepotCount * 4 + (keepLevel - 1) * 4
    );
  }

  _syncArmoryCounters(pState) {
    const stock = pState.armory.stock;
    let armor = 0;
    let arrows = 0;
    let siegeParts = 0;
    for (const [key, val] of Object.entries(stock)) {
      const n = Math.max(0, val || 0);
      const spec = WEAPON_TYPES[key];
      if (!spec) continue;
      if (spec.slot === 'AMMO') arrows += n;
      else if (spec.slot === 'COMPONENT') siegeParts += n;
      else if (spec.slot === 'ARMOR' || spec.slot === 'SHIELD') armor += n;
    }
    pState.resources.armor = armor;
    pState.resources.arrows = arrows;
    pState.resources.siegeParts = siegeParts;
  }

  _armoryTotals(armory) {
    let equip = 0;
    let arrows = 0;
    for (const [k, v] of Object.entries(armory.stock)) {
      const spec = WEAPON_TYPES[k];
      if (!spec) continue;
      if (spec.slot === 'AMMO') arrows += Math.max(0, v || 0);
      else equip += Math.max(0, v || 0);
    }
    return { equip, arrows };
  }

  _recomputeUnitStats(u, armory) {
    const base = UNIT_TYPES[u.type];
    if (!base) return;
    const w = u.equippedWeapon ? WEAPON_TYPES[u.equippedWeapon] : null;
    const sh = u.equippedShield ? WEAPON_TYPES[u.equippedShield] : null;
    const ar = u.equippedArmor ? WEAPON_TYPES[u.equippedArmor] : null;
    const primaryCat = w
      ? w.category
      : (base.isSiege && u.type !== 'SIEGE_ENGINEER')
        ? 'SIEGE_COMPONENT'
        : base.isRanged
          ? 'RANGED_WEAPON'
          : 'INFANTRY_MELEE';
    const primaryTier = Math.max(1, Math.min(5, armory.tierByCategory[primaryCat] || 1));
    const armorTier = Math.max(1, Math.min(5, armory.tierByCategory.ARMOR || 1));
    const shieldTier = sh ? Math.max(1, Math.min(5, armory.tierByCategory.SHIELD || 1)) : 1;
    const shieldDeflect = sh ? qualityShieldDeflectBonus(shieldTier) : 0;

    const maxHpBonus = (armorTier - 1) * 10 + (u.equippedArmor === 'HEAVY_ARMOR' ? 25 : u.equippedArmor === 'LIGHT_ARMOR' ? 12 : 0);
    const nextMaxHp = base.maxHp + maxHpBonus;
    const hpDelta = Math.max(0, nextMaxHp - u.maxHp);
    u.maxHp = nextMaxHp;
    if (u.hp > 0) u.hp = Math.min(nextMaxHp, u.hp + hpDelta);
    u.damage = Math.max(1, base.damage + (w?.damageBonus || 0) + tierDamageBonus(primaryTier));
    u.armor = Math.max(0, base.armor + (sh?.armorBonus || 0) + (ar?.armorBonus || 0) + tierArmorBonus(armorTier) + (sh ? (shieldTier - 1) + shieldDeflect : 0));
    const spdMult = (w?.attackSpeedMult || 1) * (sh?.attackSpeedMult || 1) * tierAttackSpeedMult(primaryTier);
    u.attackCooldown = Math.max(0.45, Math.round((base.attackCooldown / Math.max(0.45, spdMult)) * 100) / 100);
    u.attackRange = Math.max(1.0, base.attackRange + (w?.rangeBonus || 0));
    const movePen = (w?.moveSpeedPenalty || 0) + (sh?.moveSpeedPenalty || 0) + (ar?.moveSpeedPenalty || 0);
    u.moveSpeed = Math.max(0.55, base.moveSpeed - movePen);
    u.weaponTier = primaryTier;
    u.shieldTier = shieldTier;
    u.armorTier = armorTier;
  }

  _armyCount(slot) {
    let count = 0;
    for (const u of this.units) {
      if (u.ownerSlot === slot && u.hp > 0) count += 1;
    }
    for (const q of this.recruitmentQueue) {
      if (q.ownerSlot === slot) count += 1;
    }
    return count;
  }

  _recordCmdId(slot, cmdId) {
    if (!cmdId || typeof cmdId !== 'string') return true;
    const list = this.seenCmdIds[slot];
    if (list.includes(cmdId)) return false;
    list.push(cmdId);
    if (list.length > 200) list.shift();
    return true;
  }

  applyCommand(playerId, msg) {
    if (this.status !== 'ONGOING') {
      return { ok: false, code: 'MATCH_FINISHED', message: 'Match already ended.' };
    }
    const slot = this.getSlotForPlayer(playerId);
    if (!slot) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Player is not in this match.' };
    }
    if (msg.cmdId !== undefined && msg.cmdId !== null) {
      if (typeof msg.cmdId !== 'string' || msg.cmdId.length === 0 || msg.cmdId.length > 64) {
        return { ok: false, code: 'INVALID_CMD_ID', message: 'Invalid command identifier.' };
      }
      if (!this._recordCmdId(slot, msg.cmdId)) {
        return { ok: false, code: 'DUPLICATE_COMMAND', message: 'Duplicate command ignored.' };
      }
    }

    const pState = this.playerStates[slot];
    const type = msg.type;

    switch (type) {
      case 'PLACE_BUILDING': {
        const bType = msg.buildingType;
        const spec = hasOwn(BUILDING_TYPES, bType) ? BUILDING_TYPES[bType] : null;
        if (!spec || spec.isUniqueStartingBuilding) {
          return { ok: false, code: 'INVALID_BUILDING', message: 'Invalid or unique building type.' };
        }
        const gx = Number(msg.gridX);
        const gy = Number(msg.gridY);
        if (!Number.isInteger(gx) || !Number.isInteger(gy)) {
          return { ok: false, code: 'INVALID_COORDS', message: 'Grid coordinates must be integers.' };
        }
        const size = spec.footprintSize;
        if (gx < 0 || gy < 0 || gx + size > MAP_WIDTH || gy + size > MAP_HEIGHT) {
          return { ok: false, code: 'OUT_OF_BOUNDS', message: 'Placement out of bounds.' };
        }

        const opposingKeep = this.buildings.find((b) => b.type === 'MAIN_KEEP' && b.ownerSlot !== slot);
        if (opposingKeep) {
          const distToEnemyKeep = Math.hypot(gx - (opposingKeep.gridX + 0.5), gy - (opposingKeep.gridY + 0.5));
          if (distToEnemyKeep < 5.5) {
            return { ok: false, code: 'ENEMY_TERRITORY', message: 'Cannot build inside enemy citadel perimeter.' };
          }
        }

        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const tx = gx + dx;
            const ty = gy + dy;
            const tile = this.tiles[ty * MAP_WIDTH + tx];
            if (!tile || !TILE_TYPES[tile.type].isBuildable) {
              return { ok: false, code: 'TERRAIN_BLOCKED', message: 'Tile terrain is not buildable.' };
            }
            if (this.buildings.some((b) => occupies(b, tx, ty))) {
              return { ok: false, code: 'TILE_OCCUPIED', message: 'Tile is already occupied.' };
            }
          }
        }

        if (!canAfford(pState.resources, spec.cost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources.' };
        }

        pState.resources = subtractResources(pState.resources, spec.cost);
        const maxHp = buildingMaxHp(bType, 1);
        const placed = {
          id: this._nextId(`b${slot}`),
          type: bType,
          gridX: gx,
          gridY: gy,
          level: 1,
          buildTicksCompleted: bType === 'ROAD' ? spec.buildTicksRequired : 0,
          isActive: true,
          ownerSlot: slot,
          maxHp,
          hp: maxHp,
          isGateOpen: true,
          burnRemainingSec: 0,
          garrisonedUnitIds: [],
          gateOpenProgress: 1,
          repairProgress: 0,
          fireIntensity: 0,
          attackCooldownRemaining: 0
        };
        this.buildings.push(placed);
        this.statsBySlot[slot].buildingsPlaced += 1;
        this._refreshEconomyReports();
        return { ok: true, buildingId: placed.id };
      }

      case 'UPGRADE_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_OWNED', message: 'Invalid building identifier.' };
        }
        const b = this.buildings.find((x) => x.id === msg.buildingId);
        if (!b || b.ownerSlot !== slot) {
          return { ok: false, code: 'NOT_OWNED', message: 'Building not found or not owned.' };
        }
        const spec = BUILDING_TYPES[b.type];
        if (!isConstructed(b) || b.level >= spec.maxLevel) {
          return { ok: false, code: 'CANNOT_UPGRADE', message: 'Building cannot be upgraded.' };
        }
        const cost = buildingUpgradeCost(b);
        if (!canAfford(pState.resources, cost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources for upgrade.' };
        }
        pState.resources = subtractResources(pState.resources, cost);
        const nextLevel = b.level + 1;
        const nextMaxHp = buildingMaxHp(b.type, nextLevel);
        const hpGain = Math.max(0, nextMaxHp - b.maxHp);
        b.level = nextLevel;
        b.maxHp = nextMaxHp;
        b.hp = Math.min(nextMaxHp, b.hp + hpGain);
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'TOGGLE_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'CANNOT_TOGGLE', message: 'Invalid building identifier.' };
        }
        const b = this.buildings.find((x) => x.id === msg.buildingId);
        if (!b || b.ownerSlot !== slot || b.type === 'MAIN_KEEP') {
          return { ok: false, code: 'CANNOT_TOGGLE', message: 'Building cannot be toggled.' };
        }
        b.isActive = !b.isActive;
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'DEMOLISH_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const idx = this.buildings.findIndex((x) => x.id === msg.buildingId);
        if (idx === -1) return { ok: false, code: 'NOT_FOUND', message: 'Building not found.' };
        const b = this.buildings[idx];
        if (b.ownerSlot !== slot || b.type === 'MAIN_KEEP') {
          return { ok: false, code: 'CANNOT_DEMOLISH', message: 'Cannot demolish building.' };
        }
        if ((b.garrisonedUnitIds?.length || 0) > 0 || this.units.some((u) => u.garrisonedBuildingId === b.id)) {
          this._ungarrisonBuilding(slot, b.id);
        }
        for (const u of this.units) {
          if (u.dockedBuildingId === b.id) {
            u.dockedBuildingId = null;
            u.siegeState = 'MOBILE';
          }
        }
        pState.resources = addResources(pState.resources, buildingDemolishRefund(b));
        this.buildings.splice(idx, 1);
        this.recruitmentQueue = this.recruitmentQueue.filter((q) => q.buildingId !== b.id);
        pState.armory.queue = pState.armory.queue.filter((q) => q.buildingId !== b.id);
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'REPAIR_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const b = this.buildings.find((x) => x.id === msg.buildingId && x.ownerSlot === slot);
        if (!b) return { ok: false, code: 'NOT_FOUND', message: 'Building not found or not owned.' };
        if (!isConstructed(b) || b.hp <= 0 || b.hp >= b.maxHp) {
          return { ok: false, code: 'NOT_DAMAGED', message: 'Building does not need repair.' };
        }
        const cost = buildingRepairCost(b);
        if (!canAfford(pState.resources, cost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources to repair.' };
        }
        pState.resources = subtractResources(pState.resources, cost);
        b.hp = b.maxHp;
        b.burnRemainingSec = 0;
        b.fireIntensity = 0;
        b.repairProgress = 0;
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'CANCEL_CONSTRUCTION': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const idx = this.buildings.findIndex((x) => x.id === msg.buildingId && x.ownerSlot === slot);
        if (idx === -1) return { ok: false, code: 'NOT_FOUND', message: 'Building not found or not owned.' };
        const b = this.buildings[idx];
        if (isConstructed(b) || b.type === 'MAIN_KEEP') {
          return { ok: false, code: 'ALREADY_CONSTRUCTED', message: 'Building is already completed.' };
        }
        pState.resources = addResources(pState.resources, buildingCancelRefund(b));
        this.buildings.splice(idx, 1);
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'TOGGLE_GATE': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const b = this.buildings.find((x) => x.id === msg.buildingId && x.ownerSlot === slot);
        if (!b || !isGateType(b.type)) {
          return { ok: false, code: 'NOT_A_GATE', message: 'Target building is not a gate.' };
        }
        b.isGateOpen = b.isGateOpen === false ? true : false;
        return { ok: true, isGateOpen: b.isGateOpen };
      }

      case 'GARRISON_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const unitIds = Array.isArray(msg.unitIds) ? msg.unitIds.filter((x) => typeof x === 'string').slice(0, 60) : [];
        const ok = this._garrisonUnits(slot, msg.buildingId, unitIds);
        return ok
          ? { ok: true }
          : { ok: false, code: 'GARRISON_REJECTED', message: 'Unable to garrison selected defenders.' };
      }

      case 'UNGARRISON_BUILDING': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'NOT_FOUND', message: 'Invalid building identifier.' };
        }
        const ok = this._ungarrisonBuilding(slot, msg.buildingId);
        return ok
          ? { ok: true }
          : { ok: false, code: 'EMPTY_GARRISON', message: 'No garrisoned defenders to release.' };
      }

      case 'FORGE_WEAPON': {
        const wType = msg.weaponType;
        const wSpec = hasOwn(WEAPON_TYPES, wType) ? WEAPON_TYPES[wType] : null;
        if (!wSpec) return { ok: false, code: 'INVALID_WEAPON', message: 'Unknown weapon type.' };
        const armory = pState.armory;
        let bld = null;
        if (typeof msg.buildingId === 'string' && msg.buildingId.length > 0) {
          bld = this.buildings.find((x) => x.id === msg.buildingId && x.ownerSlot === slot);
        } else {
          const candidates = this.buildings.filter(
            (x) => x.ownerSlot === slot && isConstructed(x) && x.isActive && canBuildingForgeWeapon(x.type, wType)
          );
          candidates.sort(
            (a, b) => armory.queue.filter((q) => q.buildingId === a.id).length - armory.queue.filter((q) => q.buildingId === b.id).length
          );
          bld = candidates[0] || null;
        }
        if (!bld || !isConstructed(bld) || !bld.isActive || !canBuildingForgeWeapon(bld.type, wType)) {
          return { ok: false, code: 'WRONG_BUILDING_TYPE', message: 'Required forging building unavailable.' };
        }
        if (armory.queue.filter((q) => q.buildingId === bld.id).length >= MAX_QUEUE_PER_BUILDING) {
          return { ok: false, code: 'QUEUE_FULL', message: 'Forge queue is full.' };
        }
        const caps = storageCapacitiesForSlot(this.buildings, slot, isConstructed);
        const totals = this._armoryTotals(armory);
        const isAmmo = wSpec.slot === 'AMMO';
        const queuedSame = armory.queue
          .filter((q) => (WEAPON_TYPES[q.weaponType]?.slot === 'AMMO') === isAmmo)
          .reduce((acc, q) => acc + q.batchQuantity, 0);
        const catCap = categoryStorageCapacityForSlot(this.buildings, slot, wSpec.category, isConstructed);
        const catStored = Object.entries(armory.stock)
          .filter(([k]) => WEAPON_TYPES[k]?.category === wSpec.category)
          .reduce((acc, [, v]) => acc + Math.max(0, v || 0), 0);
        const catQueued = armory.queue
          .filter((q) => WEAPON_TYPES[q.weaponType]?.category === wSpec.category)
          .reduce((acc, q) => acc + q.batchQuantity, 0);
        if (catStored + catQueued >= catCap || (isAmmo ? totals.arrows : totals.equip) + queuedSame >= (isAmmo ? caps.arrowCap : caps.weaponCap)) {
          return { ok: false, code: 'STORAGE_FULL', message: 'Armory storage full.' };
        }
        if (!canAfford(pState.resources, wSpec.craftCost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources to forge.' };
        }
        pState.resources = subtractResources(pState.resources, wSpec.craftCost);
        const totalSec = Math.max(0.8, wSpec.craftTimeSec / (1 + (bld.level - 1) * 0.14));
        const orderId = this._nextId(`fg${slot}`);
        armory.queue.push({
          id: orderId,
          buildingId: bld.id,
          weaponType: wType,
          remainingSec: totalSec,
          totalSec,
          batchQuantity: wSpec.batchQuantity
        });
        this._syncArmoryCounters(pState);
        return { ok: true, orderId };
      }

      case 'UPGRADE_WEAPON_TIER': {
        const cat = msg.category;
        if (!WEAPON_CATEGORIES.includes(cat)) {
          return { ok: false, code: 'INVALID_CATEGORY', message: 'Unknown weapon category.' };
        }
        const hasForge = this.buildings.some(
          (b) =>
            b.ownerSlot === slot &&
            isConstructed(b) &&
            (b.type === 'SMITHY' ||
              b.type === 'ARMORY' ||
              (cat === 'SIEGE_COMPONENT' && b.type === 'SIEGE_WORKSHOP') ||
              ((cat === 'RANGED_WEAPON' || cat === 'AMMUNITION') && b.type === 'ARCHERY_RANGE'))
        );
        if (!hasForge) return { ok: false, code: 'NO_SMITHY', message: 'Build a Smithy or Armory first.' };
        const curTier = Math.max(1, Math.min(5, pState.armory.tierByCategory[cat] || 1));
        if (curTier >= 5) return { ok: false, code: 'MAX_TIER_REACHED', message: 'Already at Elite Level 5.' };
        const cost = tierUpgradeCost(cat, curTier);
        if (!canAfford(pState.resources, cost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources for smithing upgrade.' };
        }
        pState.resources = subtractResources(pState.resources, cost);
        pState.armory.tierByCategory[cat] = curTier + 1;
        for (const u of this.units) {
          if (u.ownerSlot === slot && u.hp > 0) this._recomputeUnitStats(u, pState.armory);
        }
        this.pendingEvents.push({ type: 'WEAPON_UPGRADED', ownerSlot: slot, detail: cat });
        return { ok: true, tier: curTier + 1 };
      }

      case 'EQUIP_UNIT': {
        const wType = msg.weaponType;
        const wSpec = hasOwn(WEAPON_TYPES, wType) ? WEAPON_TYPES[wType] : null;
        if (!wSpec) return { ok: false, code: 'INVALID_WEAPON', message: 'Unknown weapon type.' };
        const unitIds = Array.isArray(msg.unitIds) ? msg.unitIds.filter((x) => typeof x === 'string').slice(0, 60) : [];
        if (unitIds.length === 0) return { ok: false, code: 'NO_VALID_UNITS', message: 'No units selected.' };
        if (wSpec.slot === 'AMMO') {
          pState.armory.activeAmmoType = wType;
          for (const u of this.units) {
            if (u.ownerSlot === slot && unitIds.includes(u.id) && (u.type === 'ARCHER' || u.type === 'CROSSBOWMAN')) {
              u.ammoType = wType;
            }
          }
          return { ok: true };
        }
        let equipped = 0;
        const stock = pState.armory.stock;
        for (const id of unitIds) {
          const u = this.units.find((x) => x.id === id && x.ownerSlot === slot && x.hp > 0);
          if (!u || !isWeaponCompatible(wType, u.type)) continue;
          const avail = Math.max(0, stock[wType] || 0);
          if (avail <= 0) break;
          const field = wSpec.slot === 'SHIELD' ? 'equippedShield' : wSpec.slot === 'ARMOR' ? 'equippedArmor' : 'equippedWeapon';
          if (u[field] === wType) continue;
          const prev = u[field] || null;
          stock[wType] = avail - 1;
          if (prev) stock[prev] = (stock[prev] || 0) + 1;
          u[field] = wType;
          this._recomputeUnitStats(u, pState.armory);
          equipped += 1;
        }
        if (equipped <= 0) return { ok: false, code: 'CANNOT_EQUIP', message: 'Out of stock or incompatible unit.' };
        this._syncArmoryCounters(pState);
        return { ok: true, equipped };
      }

      case 'SET_AMMO_TYPE': {
        const ammo = msg.ammoType;
        if (!hasOwn(AMMO_TYPES, ammo)) {
          return { ok: false, code: 'INVALID_AMMO', message: 'Unknown ammunition type.' };
        }
        const unitIds = Array.isArray(msg.unitIds) ? msg.unitIds.filter((x) => typeof x === 'string').slice(0, 60) : [];
        pState.armory.activeAmmoType = ammo;
        for (const u of this.units) {
          if (u.ownerSlot === slot && (u.type === 'ARCHER' || u.type === 'CROSSBOWMAN') && (unitIds.length === 0 || unitIds.includes(u.id))) {
            u.ammoType = ammo;
          }
        }
        return { ok: true };
      }

      case 'SET_SUPPLY_PRIORITY': {
        const prio = msg.priority;
        if (!SUPPLY_PRIORITIES.includes(prio)) {
          return { ok: false, code: 'INVALID_PRIORITY', message: 'Unknown supply priority.' };
        }
        pState.armory.supplyPriority = prio;
        return { ok: true, priority: prio };
      }

      case 'TOGGLE_AUTO_SUPPLY': {
        pState.armory.autoDistributeEnabled = msg.enabled !== false;
        return { ok: true, enabled: pState.armory.autoDistributeEnabled };
      }

      case 'RESERVE_WEAPON': {
        const wType = msg.weaponType;
        if (!hasOwn(WEAPON_TYPES, wType)) {
          return { ok: false, code: 'INVALID_WEAPON', message: 'Unknown weapon type.' };
        }
        const avail = Math.max(0, pState.armory.stock[wType] || 0);
        const count = Math.max(0, Math.min(avail, Math.trunc(Number(msg.count) || 0)));
        if (!pState.armory.reservedStock) pState.armory.reservedStock = {};
        if (count <= 0) {
          delete pState.armory.reservedStock[wType];
        } else {
          pState.armory.reservedStock[wType] = count;
        }
        return { ok: true, count };
      }

      case 'RECRUIT_UNIT': {
        if (typeof msg.buildingId !== 'string') {
          return { ok: false, code: 'INVALID_BARRACKS', message: 'Invalid training building.' };
        }
        const b = this.buildings.find((x) => x.id === msg.buildingId);
        if (!b || b.ownerSlot !== slot || !isConstructed(b) || !b.isActive) {
          return { ok: false, code: 'INVALID_BARRACKS', message: 'Training building unavailable.' };
        }
        const spec = BUILDING_TYPES[b.type];
        const uType = msg.unitType;
        if (!hasOwn(UNIT_TYPES, uType) || !spec.trainableUnits.includes(uType)) {
          return { ok: false, code: 'UNSUPPORTED_UNIT', message: 'Building cannot train this unit.' };
        }
        if (this._armyCount(slot) >= this._armyCapacity(slot)) {
          return { ok: false, code: 'ARMY_FULL', message: 'Army capacity reached.' };
        }
        const uSpec = UNIT_TYPES[uType];
        if (!canAfford(pState.resources, uSpec.cost)) {
          return { ok: false, code: 'INSUFFICIENT_RESOURCES', message: 'Insufficient resources.' };
        }
        pState.resources = subtractResources(pState.resources, uSpec.cost);
        const speedMult = 1 / (1 + (b.level - 1) * 0.2);
        const totalSec = Math.max(1.0, uSpec.recruitTimeSec * speedMult);
        this.recruitmentQueue.push({
          id: this._nextId(`rec${slot}`),
          buildingId: b.id,
          unitType: uType,
          ownerSlot: slot,
          remainingSec: totalSec,
          totalSec
        });
        return { ok: true };
      }

      case 'MOVE_UNITS':
      case 'ATTACK_MOVE': {
        const unitIds = Array.isArray(msg.unitIds)
          ? msg.unitIds.filter((id) => typeof id === 'string').slice(0, 60)
          : [];
        const tx = Number(msg.targetX);
        const ty = Number(msg.targetY);
        if (!Number.isFinite(tx) || !Number.isFinite(ty)) {
          return { ok: false, code: 'INVALID_COORDS', message: 'Invalid move destination.' };
        }
        const ownedSelected = this.units.filter(
          (u) => unitIds.includes(u.id) && u.ownerSlot === slot && u.hp > 0 && !u.garrisonedBuildingId
        );
        if (ownedSelected.length === 0) {
          return { ok: false, code: 'NO_VALID_UNITS', message: 'No owned alive units selected.' };
        }
        const formation = hasOwn(UNIT_FORMATIONS, msg.formation) ? msg.formation : pState.activeFormation;
        const attackMove = type === 'ATTACK_MOVE' || Boolean(msg.attackMove);
        const slots = computeFormationSlots(ownedSelected, tx, ty, formation);
        for (const u of ownedSelected) {
          const coord = slots.get(u.id);
          if (coord) {
            u.formation = formation;
            u.commandState = attackMove ? 'ATTACK_MOVE' : 'MOVING';
            u.targetGridX = coord[0];
            u.targetGridY = coord[1];
            u.targetUnitId = null;
            u.targetBuildingId = null;
            u.dockedBuildingId = null;
            if (u.siegeState === 'DOCKED') u.siegeState = 'MOBILE';
          }
        }
        return { ok: true };
      }

      case 'ATTACK_TARGET': {
        const unitIds = Array.isArray(msg.unitIds)
          ? msg.unitIds.filter((id) => typeof id === 'string').slice(0, 60)
          : [];
        const ownedSelected = this.units.filter(
          (u) => unitIds.includes(u.id) && u.ownerSlot === slot && u.hp > 0 && !u.garrisonedBuildingId
        );
        if (ownedSelected.length === 0) {
          return { ok: false, code: 'NO_VALID_UNITS', message: 'No valid units.' };
        }
        if (typeof msg.targetUnitId === 'string' && msg.targetUnitId.length > 0) {
          const tu = this.units.find((u) => u.id === msg.targetUnitId && u.hp > 0 && u.ownerSlot !== slot);
          if (!tu) return { ok: false, code: 'INVALID_TARGET', message: 'Target unit unavailable.' };
          for (const u of ownedSelected) {
            u.commandState = 'ATTACK_TARGET';
            u.targetUnitId = tu.id;
            u.targetBuildingId = null;
            u.targetGridX = null;
            u.targetGridY = null;
            u.dockedBuildingId = null;
            if (u.siegeState === 'DOCKED') u.siegeState = 'MOBILE';
          }
          return { ok: true };
        }
        if (typeof msg.targetBuildingId === 'string' && msg.targetBuildingId.length > 0) {
          const tb = this.buildings.find((b) => b.id === msg.targetBuildingId && b.hp > 0 && b.ownerSlot !== slot);
          if (!tb) return { ok: false, code: 'INVALID_TARGET', message: 'Target building unavailable.' };
          for (const u of ownedSelected) {
            u.commandState = 'ATTACK_TARGET';
            u.targetUnitId = null;
            u.targetBuildingId = tb.id;
            u.targetGridX = null;
            u.targetGridY = null;
            if (u.dockedBuildingId !== tb.id) u.dockedBuildingId = null;
          }
          return { ok: true };
        }
        return { ok: false, code: 'INVALID_TARGET', message: 'Missing target.' };
      }

      case 'HOLD_UNITS': {
        const unitIds = Array.isArray(msg.unitIds)
          ? msg.unitIds.filter((id) => typeof id === 'string').slice(0, 60)
          : [];
        for (const u of this.units) {
          if (unitIds.includes(u.id) && u.ownerSlot === slot && u.hp > 0 && !u.garrisonedBuildingId) {
            u.commandState = 'HOLD';
            u.targetUnitId = null;
            u.targetBuildingId = null;
            u.targetGridX = null;
            u.targetGridY = null;
            u.animState = u.formation === 'SHIELD_WALL' ? 'DEFENDING' : 'IDLE';
          }
        }
        return { ok: true };
      }

      case 'SET_FORMATION': {
        const formation = msg.formation;
        if (!hasOwn(UNIT_FORMATIONS, formation)) {
          return { ok: false, code: 'INVALID_FORMATION', message: 'Unknown formation.' };
        }
        pState.activeFormation = formation;
        const unitIds = Array.isArray(msg.unitIds)
          ? msg.unitIds.filter((id) => typeof id === 'string').slice(0, 60)
          : [];
        const selected = this.units.filter(
          (u) => unitIds.includes(u.id) && u.ownerSlot === slot && u.hp > 0
        );
        if (selected.length > 0) {
          const moving = selected.find((u) => u.targetGridX != null && u.targetGridY != null);
          const anchorX = moving
            ? moving.targetGridX
            : selected.reduce((acc, u) => acc + u.gridX, 0) / selected.length;
          const anchorY = moving
            ? moving.targetGridY
            : selected.reduce((acc, u) => acc + u.gridY, 0) / selected.length;
          const slots = computeFormationSlots(selected, anchorX, anchorY, formation);
          for (const u of selected) {
            u.formation = formation;
            const coord = slots.get(u.id);
            if (selected.length > 1 && coord && u.commandState !== 'HOLD' && u.commandState !== 'ATTACK_TARGET') {
              if (u.commandState === 'IDLE') u.commandState = 'MOVING';
              u.targetGridX = coord[0];
              u.targetGridY = coord[1];
            }
          }
        }
        return { ok: true };
      }

      case 'SET_POLICY': {
        if (!hasOwn(TRADE_POLICIES, msg.tradePolicy)) {
          return { ok: false, code: 'INVALID_POLICY', message: 'Unknown trade policy.' };
        }
        pState.tradePolicy = msg.tradePolicy;
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'SET_RATIONS': {
        if (!hasOwn(RATION_LEVELS, msg.rationLevel)) {
          return { ok: false, code: 'INVALID_RATIONS', message: 'Unknown ration level.' };
        }
        pState.rationLevel = msg.rationLevel;
        this._refreshEconomyReports();
        return { ok: true };
      }

      case 'SURRENDER': {
        this._finishMatch(slot === 1 ? 2 : 1, 'SURRENDER');
        return { ok: true };
      }

      default:
        return { ok: false, code: 'UNKNOWN_COMMAND', message: `Unsupported command ${type}` };
    }
  }

  forfeitSlot(loserSlot, reason = 'DISCONNECT_TIMEOUT') {
    if (this.status !== 'ONGOING') return;
    this._finishMatch(loserSlot === 1 ? 2 : 1, reason);
  }

  _finishMatch(winnerSlot, reason) {
    if (this.status === 'FINISHED') return;
    this.status = 'FINISHED';
    this.winnerSlot = winnerSlot;
    this.endReason = reason;
    for (const u of this.units) {
      if (winnerSlot && u.ownerSlot === winnerSlot) {
        u.animState = 'VICTORY';
      }
    }
    this.pendingEvents.push({
      type: 'MATCH_ENDED',
      winnerSlot,
      reason
    });
  }

  step(deltaMs, economyIntervalMs = 2000) {
    if (this.status !== 'ONGOING') return { ticked: false };
    this.serverTick += 1;
    const totalDt = Math.min(0.2, Math.max(0.01, deltaMs / 1000));
    this.elapsedSec += totalDt;

    // Step combat in fixed <=0.05s sub-steps for precision
    const subSteps = totalDt > 0.06 ? 2 : 1;
    const subDt = totalDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this._stepCombat(subDt);
      if (this.status !== 'ONGOING') break;
    }

    // Step economy every economyIntervalMs
    this._econAccumMs += deltaMs;
    while (this._econAccumMs >= economyIntervalMs && this.status === 'ONGOING') {
      this._econAccumMs -= economyIntervalMs;
      this._stepEconomy();
    }

    // Check match duration limit
    if (this.status === 'ONGOING' && this.elapsedSec >= this.maxDurationSec) {
      this._resolveTimeoutVictory();
    }

    return { ticked: true };
  }

  _resolveTimeoutVictory() {
    const scoreOf = (slot) => {
      const keep = this.buildings.find((b) => b.ownerSlot === slot && b.type === 'MAIN_KEEP');
      const keepPct = keep ? (keep.hp / Math.max(1, keep.maxHp)) * 1000 : 0;
      const bCount = this.buildings.filter((b) => b.ownerSlot === slot && b.type !== 'ROAD').length * 40;
      const uCount = this.units.filter((u) => u.ownerSlot === slot && u.hp > 0).length * 25;
      return Math.round(keepPct + bCount + uCount);
    };
    const s1 = scoreOf(1);
    const s2 = scoreOf(2);
    if (s1 === s2) {
      this._finishMatch(null, 'TIME_DRAW');
    } else {
      this._finishMatch(s1 > s2 ? 1 : 2, 'TIME_LIMIT');
    }
  }

  _calcSlotEconomy(slot, buildingsList) {
    const pState = this.playerStates[slot];
    const owned = buildingsList.filter((b) => b.ownerSlot === slot);
    let capacity = 0;
    let requiredWorkers = 0;
    let defenseRating = 0;
    let roadCount = 0;
    for (const b of owned) {
      const spec = BUILDING_TYPES[b.type];
      const levelMult = 1 + (b.level - 1) * 0.5;
      if (isConstructed(b)) {
        capacity += Math.trunc(spec.populationCapacityBonus * levelMult);
        defenseRating += Math.trunc(spec.defenseValue * levelMult);
        if (b.isActive) requiredWorkers += spec.workersRequired;
        if (b.type === 'ROAD') roadCount += 1;
      }
    }
    capacity = Math.max(BASE_POPULATION_CAPACITY, capacity);
    const efficiency = requiredWorkers <= 0 ? 1 : Math.max(0.45, Math.min(1, pState.population / requiredWorkers));
    const policy = TRADE_POLICIES[pState.tradePolicy];
    const moraleMult = pState.morale >= 85 ? 1.1 : pState.morale >= 50 ? 1.0 : 0.75;

    let wood = 0;
    let stone = 0;
    let foodProd = 0;
    let gold = 0;
    let iron = 0;
    let tools = 0;
    let weapons = 0;
    let wheatProd = 0;

    for (const b of owned) {
      if (!isConstructed(b) || !b.isActive) continue;
      const spec = BUILDING_TYPES[b.type];
      const levelMult = 1 + (b.level - 1) * 0.5;
      const roadMult = hasAdjacentRoad(b, owned) ? 1.25 : 1.0;
      const tile = this.tiles[b.gridY * MAP_WIDTH + b.gridX];
      const tileSpec = TILE_TYPES[tile?.type || 'SAND_LIGHT'];
      const eff = b.type === 'MAIN_KEEP' ? 1 : efficiency;

      if (b.type === 'MAIN_KEEP') {
        wood += Math.round((spec.baseProduction.wood || 0) * levelMult);
        stone += Math.round((spec.baseProduction.stone || 0) * levelMult);
        foodProd += Math.round((spec.baseProduction.food || 0) * levelMult);
        gold += Math.round((spec.baseProduction.gold || 0) * levelMult);
        if (b.level >= 3) iron += b.level - 2;
      } else if (b.type === 'FARM' || b.type === 'ORCHARD') {
        foodProd += Math.max(1, Math.round(spec.baseProduction.food * levelMult * tileSpec.farmBonus * roadMult * moraleMult * eff));
      } else if (b.type === 'WHEAT_FARM') {
        wheatProd += Math.max(1, Math.round(spec.baseProduction.wheat * levelMult * tileSpec.farmBonus * roadMult * moraleMult * eff));
      } else if (b.type === 'GRANARY') {
        foodProd += Math.max(1, Math.round(spec.baseProduction.food * levelMult * eff));
      } else if (b.type === 'SAWMILL') {
        wood += Math.max(1, Math.round(spec.baseProduction.wood * levelMult * tileSpec.sawmillBonus * roadMult * moraleMult * eff));
      } else if (b.type === 'QUARRY') {
        stone += Math.max(1, Math.round(spec.baseProduction.stone * levelMult * tileSpec.quarryBonus * roadMult * moraleMult * eff));
      } else if (b.type === 'STOREHOUSE') {
        const activeEcon = owned.filter(
          (x) => isConstructed(x) && x.isActive && ['FARM', 'WHEAT_FARM', 'ORCHARD', 'SAWMILL', 'QUARRY', 'IRON_MINE'].includes(x.type)
        ).length;
        gold += Math.max(1, Math.round((spec.baseProduction.gold + Math.trunc(activeEcon / 2)) * levelMult * policy.goldMultiplier * roadMult * moraleMult * eff));
      } else if (b.type === 'ROYAL_STORAGE' || b.type === 'ROYAL_HALL') {
        gold += Math.max(2, Math.round(spec.baseProduction.gold * levelMult * policy.goldMultiplier * roadMult * moraleMult * eff));
      } else if (b.type === 'SUPPLY_DEPOT') {
        gold += Math.max(1, Math.round((spec.baseProduction.gold || 0) * levelMult * roadMult * eff));
      } else if (b.type === 'CASTLE_COURTYARD' || b.type === 'LARGE_HOUSE' || b.type === 'TAVERN') {
        gold += Math.max(1, Math.round((spec.baseProduction.gold || 0) * levelMult * eff));
      } else if (b.type === 'MARKET') {
        const shops = owned.filter(
          (x) => isConstructed(x) && x.isActive && ['STOREHOUSE', 'SMITHY', 'FARM', 'BAKERY', 'ARMORY'].includes(x.type)
        ).length;
        gold += Math.max(2, Math.round((spec.baseProduction.gold + shops) * levelMult * policy.goldMultiplier * roadMult * moraleMult * eff));
      } else if (b.type === 'IRON_MINE') {
        iron += Math.max(1, Math.round(spec.baseProduction.iron * levelMult * tileSpec.quarryBonus * roadMult * moraleMult * eff));
      } else if (b.type === 'SMITHY') {
        tools += Math.max(1, Math.round(spec.baseProduction.tools * levelMult * roadMult * moraleMult * eff));
        weapons += Math.max(1, Math.round(spec.baseProduction.weapons * levelMult * roadMult * moraleMult * eff));
      } else if (b.type === 'ARMORY') {
        weapons += Math.max(1, Math.round(spec.baseProduction.weapons * levelMult * eff));
      }
    }

    let simWheat = (pState.resources.wheat || 0) + wheatProd;
    let simFlour = pState.resources.flour || 0;
    let flourProd = 0;
    let breadProd = 0;
    let wheatUsed = 0;
    let flourUsed = 0;
    for (const b of owned) {
      if (b.type === 'WINDMILL' && isConstructed(b) && b.isActive && simWheat > 0) {
        const cap = Math.max(1, Math.round(4 * (1 + (b.level - 1) * 0.5) * moraleMult * efficiency));
        const conv = Math.min(simWheat, cap);
        simWheat -= conv;
        wheatUsed += conv;
        simFlour += conv;
        flourProd += conv;
      }
    }
    for (const b of owned) {
      if (b.type === 'BAKERY' && isConstructed(b) && b.isActive && simFlour > 0) {
        const cap = Math.max(1, Math.round(4 * (1 + (b.level - 1) * 0.5) * moraleMult * efficiency));
        const conv = Math.min(simFlour, cap);
        simFlour -= conv;
        flourUsed += conv;
        breadProd += conv * 2;
      }
    }

    const amenityRaw =
      owned.reduce((acc, b) => acc + (isConstructed(b) && b.isActive ? BUILDING_TYPES[b.type].moraleBonus || 0 : 0), 0) +
      ((pState.resources.bread || 0) > 0 ? 1 : 0);
    const amenityEffect = Math.min(8, amenityRaw);
    const caps = storageCapacitiesForSlot(buildingsList, slot, isConstructed);
    const rations = RATION_LEVELS[pState.rationLevel];
    const foodConsumed = Math.max(1, Math.ceil(pState.population * 0.45 * rations.foodMultiplier));
    return {
      produced: { wood, stone, food: foodProd, gold, iron, tools, weapons, wheat: wheatProd, flour: flourProd, bread: breadProd },
      wheatUsed,
      flourUsed,
      foodConsumed,
      capacity,
      requiredWorkers,
      defenseRating,
      roadCount,
      amenityEffect,
      caps
    };
  }

  _refreshEconomyReports() {
    for (const slot of [1, 2]) {
      const pState = this.playerStates[slot];
      if (!pState) continue;
      const e = this._calcSlotEconomy(slot, this.buildings);
      const totalFoodAvail = (pState.resources.food || 0) + (pState.resources.bread || 0) + e.produced.food + e.produced.bread - e.foodConsumed;
      const foodPositive = totalFoodAvail > 0;
      const rations = RATION_LEVELS[pState.rationLevel];
      const policy = TRADE_POLICIES[pState.tradePolicy];
      pState.populationCapacity = e.capacity;
      pState.economyReport = {
        woodPerTick: e.produced.wood,
        stonePerTick: e.produced.stone,
        foodProducedPerTick: e.produced.food + e.produced.bread,
        foodConsumedPerTick: e.foodConsumed,
        goldPerTick: e.produced.gold,
        ironPerTick: e.produced.iron,
        toolsPerTick: e.produced.tools,
        weaponsPerTick: e.produced.weapons,
        wheatPerTick: e.produced.wheat,
        flourPerTick: e.produced.flour,
        breadPerTick: e.produced.bread,
        netFoodPerTick: e.produced.food + e.produced.bread - e.foodConsumed,
        populationCapacity: e.capacity,
        employedWorkers: Math.min(pState.population, e.requiredWorkers),
        morale: pState.morale,
        defenseRating: e.defenseRating,
        roadCount: e.roadCount,
        storageCapacity: e.caps.matCap,
        foodStorageCapacity: e.caps.foodCap,
        weaponStorageCapacity: e.caps.weaponCap,
        rationEffect: foodPositive ? rations.happinessDeltaPerTick : 0,
        taxEffect: policy.foodMoraleModifier,
        housingEffect: pState.population < e.capacity ? 1 : 0,
        securityEffect: e.defenseRating >= 27 ? 1 : 0,
        faminePenalty: foodPositive ? 0 : -7,
        amenityEffect: e.amenityEffect
      };
    }
  }

  _stepEconomy() {
    for (const b of this.buildings) {
      const req = BUILDING_TYPES[b.type].buildTicksRequired;
      if (b.buildTicksCompleted < req) {
        b.buildTicksCompleted = Math.min(req, b.buildTicksCompleted + 1);
        if (b.buildTicksCompleted >= req) {
          b.hp = Math.max(b.hp, buildingMaxHp(b.type, b.level));
        }
      }
    }

    this.economyTickCount += 1;
    this.dayCount = 1 + Math.trunc(this.economyTickCount / 6);

    const addCapped = (cur, gain, cap) => {
      const base = Math.max(0, cur || 0);
      if (gain <= 0) return Math.max(0, base + gain);
      return base >= cap ? base : Math.min(cap, base + gain);
    };

    for (const slot of [1, 2]) {
      const pState = this.playerStates[slot];
      const e = this._calcSlotEconomy(slot, this.buildings);
      const { matCap, foodCap } = e.caps;
      const nextWheat = Math.max(0, addCapped(pState.resources.wheat, e.produced.wheat, foodCap) - e.wheatUsed);
      const nextFlour = Math.max(0, addCapped(pState.resources.flour, e.produced.flour, foodCap) - e.flourUsed);
      let nextBread = addCapped(pState.resources.bread, e.produced.bread, foodCap);
      let nextFood = addCapped(pState.resources.food, e.produced.food, foodCap);
      const breadEaten = Math.min(nextBread, e.foodConsumed);
      nextBread -= breadEaten;
      nextFood = Math.max(0, nextFood - (e.foodConsumed - breadEaten));

      pState.resources = {
        ...pState.resources,
        wood: addCapped(pState.resources.wood, e.produced.wood, matCap),
        stone: addCapped(pState.resources.stone, e.produced.stone, matCap),
        food: nextFood,
        gold: Math.max(0, pState.resources.gold + e.produced.gold),
        iron: addCapped(pState.resources.iron, e.produced.iron, matCap),
        tools: addCapped(pState.resources.tools, e.produced.tools, matCap),
        weapons: addCapped(pState.resources.weapons, e.produced.weapons, matCap),
        wheat: nextWheat,
        flour: nextFlour,
        bread: nextBread
      };
      this._syncArmoryCounters(pState);

      const foodPositive = pState.resources.food + pState.resources.bread > 0;
      const rations = RATION_LEVELS[pState.rationLevel];
      const policy = TRADE_POLICIES[pState.tradePolicy];
      const deltaMorale =
        (foodPositive ? rations.happinessDeltaPerTick : 0) +
        policy.foodMoraleModifier +
        (pState.population < e.capacity ? 1 : 0) +
        (e.defenseRating >= 27 ? 1 : 0) +
        (foodPositive ? 0 : -7) +
        e.amenityEffect;
      pState.morale = Math.max(10, Math.min(100, pState.morale + deltaMorale));
      pState.populationCapacity = e.capacity;

      let nextPop = Math.min(pState.population, e.capacity);
      const growthInterval = pState.morale >= 80 ? 2 : 3;
      if (foodPositive && nextPop < e.capacity && pState.morale >= 50 && this.economyTickCount % growthInterval === 0) {
        nextPop += 1;
      } else if ((!foodPositive || pState.morale <= 30) && nextPop > 2 && this.economyTickCount % 2 === 0) {
        nextPop -= 1;
      }
      pState.population = nextPop;
    }

    this._refreshEconomyReports();
  }

  _findSpawnTile(building) {
    const size = BUILDING_TYPES[building.type]?.footprintSize || 1;
    for (let oy = -1; oy <= size; oy++) {
      for (let ox = -1; ox <= size; ox++) {
        if (ox >= 0 && ox < size && oy >= 0 && oy < size) continue;
        const gx = Math.max(0, Math.min(MAP_WIDTH - 1, building.gridX + ox));
        const gy = Math.max(0, Math.min(MAP_HEIGHT - 1, building.gridY + oy));
        const tile = this.tiles[gy * MAP_WIDTH + gx];
        if (tile && TILE_TYPES[tile.type].isBuildable) {
          const blocked = this.buildings.some(
            (b) =>
              b.hp > 0 &&
              occupies(b, gx, gy) &&
              !isWalkableGroundType(b.type) &&
              !(b.ownerSlot === building.ownerSlot && isGateType(b.type) && b.isGateOpen !== false)
          );
          if (!blocked) return [gx, gy];
        }
      }
    }
    return [building.gridX, building.gridY];
  }

  _buildNavCosts(ownerSlot) {
    const size = MAP_WIDTH * MAP_HEIGHT;
    const costs = new Int32Array(size).fill(20);
    for (let i = 0; i < this.tiles.length && i < size; i++) {
      if (this.tiles[i].type === 'OASIS_WATER') {
        costs[i] = 9999;
      }
    }
    for (const b of this.buildings) {
      if (b.hp <= 0) continue;
      const bSize = BUILDING_TYPES[b.type]?.footprintSize || 1;
      for (let dy = 0; dy < bSize; dy++) {
        for (let dx = 0; dx < bSize; dx++) {
          const tx = b.gridX + dx;
          const ty = b.gridY + dy;
          if (tx < 0 || tx >= MAP_WIDTH || ty < 0 || ty >= MAP_HEIGHT) continue;
          const idx = ty * MAP_WIDTH + tx;
          if (costs[idx] === 9999) continue;
          if (isWalkableGroundType(b.type) || (b.ownerSlot === ownerSlot && isGateType(b.type) && b.isGateOpen !== false)) {
            costs[idx] = 10;
          } else {
            costs[idx] = 9999;
          }
        }
      }
    }
    return costs;
  }

  _isLineBlocked(fromX, fromY, toX, toY, navCosts, targetBld) {
    const dist = Math.hypot(toX - fromX, toY - fromY);
    if (dist <= 0.75) return false;
    const samples = Math.max(2, Math.min(32, Math.trunc(dist * 2.2)));
    const sx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(fromX)));
    const sy = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(fromY)));
    for (let s = 1; s <= samples; s++) {
      const t = s / samples;
      const gx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(fromX + (toX - fromX) * t)));
      const gy = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(fromY + (toY - fromY) * t)));
      if (gx === sx && gy === sy) continue;
      if (targetBld && occupies(targetBld, gx, gy)) continue;
      if (navCosts[gy * MAP_WIDTH + gx] >= 9999) return true;
    }
    return false;
  }

  _findNextWaypoint(fromX, fromY, toX, toY, navCosts, targetBld) {
    const sx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(fromX)));
    const sy = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(fromY)));
    const gx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(toX)));
    const gy = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(toY)));
    if (sx === gx && sy === gy) return [toX, toY];

    const size = MAP_WIDTH * MAP_HEIGHT;
    const startIdx = sy * MAP_WIDTH + sx;
    const goalIdx = gy * MAP_WIDTH + gx;

    const gScore = new Int32Array(size).fill(1e9);
    const fScore = new Int32Array(size).fill(1e9);
    const cameFrom = new Int32Array(size).fill(-1);
    const closed = new Uint8Array(size);
    const inOpen = new Uint8Array(size);
    const open = [startIdx];
    inOpen[startIdx] = 1;
    gScore[startIdx] = 0;

    const heuristic = (x1, y1, x2, y2) => {
      const adx = Math.abs(x1 - x2);
      const ady = Math.abs(y1 - y2);
      const diag = Math.min(adx, ady);
      const straight = Math.max(adx, ady) - diag;
      return straight * 10 + diag * 14;
    };
    fScore[startIdx] = heuristic(sx, sy, gx, gy);

    let expansions = 0;
    let reached = false;
    while (open.length > 0 && expansions < 420) {
      expansions += 1;
      let bestPos = 0;
      let bestF = fScore[open[0]];
      for (let i = 1; i < open.length; i++) {
        const f = fScore[open[i]];
        if (f < bestF) {
          bestF = f;
          bestPos = i;
        }
      }
      const current = open[bestPos];
      open[bestPos] = open[open.length - 1];
      open.pop();
      inOpen[current] = 0;
      closed[current] = 1;

      if (current === goalIdx) {
        reached = true;
        break;
      }

      const cx = current % MAP_WIDTH;
      const cy = Math.trunc(current / MAP_WIDTH);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= MAP_WIDTH || ny < 0 || ny >= MAP_HEIGHT) continue;
          const nIdx = ny * MAP_WIDTH + nx;
          if (closed[nIdx]) continue;

          const isGoalCell = nIdx === goalIdx || (targetBld && occupies(targetBld, nx, ny));
          const baseCost = navCosts[nIdx];
          if (baseCost >= 9999 && !isGoalCell) continue;

          if (dx !== 0 && dy !== 0) {
            if (navCosts[cy * MAP_WIDTH + (cx + dx)] >= 9999 || navCosts[(cy + dy) * MAP_WIDTH + cx] >= 9999) {
              continue;
            }
          }

          const stepCost = isGoalCell ? 20 : baseCost;
          const moveCost = dx !== 0 && dy !== 0 ? Math.trunc((stepCost * 14) / 10) : stepCost;
          const tentativeG = gScore[current] + moveCost;
          if (tentativeG < gScore[nIdx]) {
            cameFrom[nIdx] = current;
            gScore[nIdx] = tentativeG;
            fScore[nIdx] = tentativeG + heuristic(nx, ny, gx, gy);
            if (!inOpen[nIdx]) {
              open.push(nIdx);
              inOpen[nIdx] = 1;
            }
          }
        }
      }
    }

    if (!reached) return null;
    let curr = goalIdx;
    let prev = cameFrom[curr];
    let guard = 0;
    while (prev !== -1 && prev !== startIdx && guard++ < size) {
      curr = prev;
      prev = cameFrom[curr];
    }
    if (prev !== startIdx && curr === startIdx) return [toX, toY];
    return [curr % MAP_WIDTH, Math.trunc(curr / MAP_WIDTH)];
  }

  _convoyEfficiencyForSlot(slot) {
    const owned = this.buildings.filter((b) => b.ownerSlot === slot && isConstructed(b) && b.isActive && b.hp > 0);
    const depots = owned.filter((b) => b.type === 'SUPPLY_DEPOT');
    if (depots.length === 0) return 1.0;
    let bonus = 0;
    for (const d of depots) {
      bonus += 0.08 * d.level;
      if (hasAdjacentRoad(d, owned)) bonus += 0.08;
    }
    return Math.min(1.48, 1.0 + bonus);
  }

  _stepAutoSupply(dt) {
    this._autoSupplyAccumSec += dt;
    if (this._autoSupplyAccumSec < 1.5) return;
    this._autoSupplyAccumSec = 0;

    const hubTypes = new Set(['MAIN_KEEP', 'ARMORY', 'SUPPLY_DEPOT', 'BARRACKS', 'ARCHERY_RANGE', 'SIEGE_WORKSHOP', 'SMITHY']);
    const meleePrefs = ['LONG_SWORD', 'BATTLE_AXE', 'MACE', 'LONG_SPEAR', 'SHORT_SWORD', 'SPEAR'];
    const rangedPrefs = ['IMPROVED_CROSSBOW', 'CROSSBOW', 'LONGBOW', 'BASIC_BOW'];
    const shieldPrefs = ['HEAVY_SHIELD', 'LIGHT_SHIELD'];
    const armorPrefs = ['HEAVY_ARMOR', 'LIGHT_ARMOR'];
    const siegePrefs = ['IRON_RAM_HEAD', 'COUNTERWEIGHT', 'SIEGE_FRAME'];

    for (const slot of [1, 2]) {
      const pState = this.playerStates[slot];
      const armory = pState?.armory;
      if (!armory || armory.autoDistributeEnabled === false) continue;

      const owned = this.buildings.filter((b) => b.ownerSlot === slot && isConstructed(b) && b.isActive && b.hp > 0);
      if (!owned.some((b) => b.type === 'SUPPLY_DEPOT' || b.type === 'ARMORY')) continue;
      const hubs = owned
        .filter((b) => hubTypes.has(b.type))
        .map((h) => {
          const linked = hasAdjacentRoad(h, owned);
          const lvl = (h.level - 1) * (h.type === 'SUPPLY_DEPOT' ? 1.25 : h.type === 'ARMORY' || h.type === 'MAIN_KEEP' ? 0.8 : 0.55);
          const road = linked ? (h.type === 'SUPPLY_DEPOT' ? 1.5 : 1.0) : 0;
          const base = h.type === 'SUPPLY_DEPOT' ? 5.5 : h.type === 'ARMORY' || h.type === 'MAIN_KEEP' ? 5.0 : h.type === 'SMITHY' ? 3.6 : 4.0;
          const half = (BUILDING_TYPES[h.type].footprintSize - 1) * 0.5;
          return { cx: h.gridX + half, cy: h.gridY + half, r: base + lvl + road };
        });
      if (hubs.length === 0) continue;

      const inHub = this.units.filter(
        (u) => u.ownerSlot === slot && u.hp > 0 && hubs.some((h) => Math.hypot(u.gridX - h.cx, u.gridY - h.cy) <= h.r)
      );
      if (inHub.length === 0) continue;

      const prio = armory.supplyPriority || 'BALANCED';
      const prioScore = (u) => {
        if (prio === 'FRONTLINE_MELEE') return ['SWORDSMAN', 'SPEARMAN', 'KNIGHT'].includes(u.type) ? 0 : 1;
        if (prio === 'RANGED_GARRISON') return ['ARCHER', 'CROSSBOWMAN'].includes(u.type) ? 0 : 1;
        if (prio === 'SIEGE_CORPS') return UNIT_TYPES[u.type].isSiege ? 0 : 1;
        return 0;
      };
      inHub.sort((a, b) => prioScore(a) - prioScore(b));

      const avail = (wt) => {
        const s = Math.max(0, armory.stock[wt] || 0);
        const r = Math.max(0, Math.min(s, armory.reservedStock?.[wt] || 0));
        return Math.max(0, s - r);
      };
      const pickBest = (u, prefs, cur) => {
        const curRank = cur ? prefs.indexOf(cur) : -1;
        const limit = curRank >= 0 ? curRank : prefs.length;
        for (let i = 0; i < limit; i++) {
          const wt = prefs[i];
          if (isWeaponCompatible(wt, u.type) && avail(wt) > 0) return wt;
        }
        return null;
      };

      let changed = 0;
      for (const u of inHub) {
        let uChanged = false;
        const pPrefs = UNIT_TYPES[u.type].isSiege && u.type !== 'SIEGE_ENGINEER' ? siegePrefs : UNIT_TYPES[u.type].isRanged ? rangedPrefs : meleePrefs;
        const bw = pickBest(u, pPrefs, u.equippedWeapon);
        if (bw) {
          if (u.equippedWeapon) armory.stock[u.equippedWeapon] = (armory.stock[u.equippedWeapon] || 0) + 1;
          armory.stock[bw] -= 1;
          u.equippedWeapon = bw;
          uChanged = true;
        }
        const bs = pickBest(u, shieldPrefs, u.equippedShield);
        if (bs) {
          if (u.equippedShield) armory.stock[u.equippedShield] = (armory.stock[u.equippedShield] || 0) + 1;
          armory.stock[bs] -= 1;
          u.equippedShield = bs;
          uChanged = true;
        }
        const ba = pickBest(u, armorPrefs, u.equippedArmor);
        if (ba) {
          if (u.equippedArmor) armory.stock[u.equippedArmor] = (armory.stock[u.equippedArmor] || 0) + 1;
          armory.stock[ba] -= 1;
          u.equippedArmor = ba;
          uChanged = true;
        }
        if (uChanged) {
          this._recomputeUnitStats(u, armory);
          changed += 1;
        }
      }
      if (changed > 0) {
        armory.resuppliedUnitsCount = (armory.resuppliedUnitsCount || 0) + changed;
        this._syncArmoryCounters(pState);
      }
    }
  }

  _stepArmoryQueues(dt) {
    for (const slot of [1, 2]) {
      const pState = this.playerStates[slot];
      if (!pState || pState.armory.queue.length === 0) continue;
      const armory = pState.armory;
      const caps = storageCapacitiesForSlot(this.buildings, slot, isConstructed);
      const convoyMult = this._convoyEfficiencyForSlot(slot);
      const activeHead = new Set();
      const nextQ = [];
      for (const order of armory.queue) {
        const b = this.buildings.find((x) => x.id === order.buildingId && x.ownerSlot === slot && x.hp > 0);
        if (!b) continue;
        if (!isConstructed(b) || !b.isActive || activeHead.has(b.id)) {
          nextQ.push(order);
          continue;
        }
        activeHead.add(b.id);
        const rem = order.remainingSec - dt * convoyMult;
        if (rem <= 0) {
          const wSpec = WEAPON_TYPES[order.weaponType];
          const isAmmo = wSpec?.slot === 'AMMO';
          const totals = this._armoryTotals(armory);
          const bucketCap = isAmmo ? caps.arrowCap : caps.weaponCap;
          const catCap = categoryStorageCapacityForSlot(this.buildings, slot, wSpec.category, isConstructed);
          const catStored = Object.entries(armory.stock)
            .filter(([k]) => WEAPON_TYPES[k]?.category === wSpec.category)
            .reduce((acc, [, v]) => acc + Math.max(0, v || 0), 0);
          const addable = Math.max(
            0,
            Math.min(order.batchQuantity, bucketCap - (isAmmo ? totals.arrows : totals.equip), catCap - catStored)
          );
          if (addable > 0) {
            armory.stock[order.weaponType] = (armory.stock[order.weaponType] || 0) + addable;
          }
          this.pendingEvents.push({ type: 'WEAPON_FORGED', ownerSlot: slot, detail: order.weaponType });
        } else {
          nextQ.push({ ...order, remainingSec: rem });
        }
      }
      armory.queue = nextQ;
      this._syncArmoryCounters(pState);
    }
  }

  _canUnitGarrison(u) {
    if (!u || u.hp <= 0) return false;
    const spec = UNIT_TYPES[u.type];
    return Boolean(spec && !spec.isSiege && !spec.isCavalry);
  }

  _garrisonUnits(slot, buildingId, requestedUnitIds = []) {
    const targetBld = this.buildings.find((b) => b.id === buildingId && b.ownerSlot === slot);
    if (!targetBld || !isConstructed(targetBld) || targetBld.hp <= 0) return false;
    const cap = garrisonCapacityForBuilding(targetBld);
    if (cap <= 0) return false;
    const existing = Array.isArray(targetBld.garrisonedUnitIds) ? targetBld.garrisonedUnitIds : [];
    const freeSlots = Math.max(0, cap - existing.length);
    if (freeSlots <= 0) return false;

    const cx = targetBld.gridX + (BUILDING_TYPES[targetBld.type].footprintSize - 1) * 0.5;
    const cy = targetBld.gridY + (BUILDING_TYPES[targetBld.type].footprintSize - 1) * 0.5;
    let chosenIds = [];
    if (Array.isArray(requestedUnitIds) && requestedUnitIds.length > 0) {
      const reqSet = new Set(requestedUnitIds);
      chosenIds = this.units
        .filter((u) => u.ownerSlot === slot && reqSet.has(u.id) && u.garrisonedBuildingId !== buildingId && this._canUnitGarrison(u))
        .slice(0, freeSlots)
        .map((u) => u.id);
    } else {
      const pool = this.units.filter(
        (u) =>
          u.ownerSlot === slot &&
          !u.garrisonedBuildingId &&
          this._canUnitGarrison(u) &&
          Math.hypot(u.gridX - cx, u.gridY - cy) <= 7.0
      );
      pool.sort((a, b) => {
        const ra = UNIT_TYPES[a.type]?.isRanged ? 1 : 0;
        const rb = UNIT_TYPES[b.type]?.isRanged ? 1 : 0;
        if (rb !== ra) return rb - ra;
        return Math.hypot(a.gridX - cx, a.gridY - cy) - Math.hypot(b.gridX - cx, b.gridY - cy);
      });
      chosenIds = pool.slice(0, freeSlots).map((u) => u.id);
    }
    if (chosenIds.length === 0) return false;

    const chosenSet = new Set(chosenIds);
    for (const b of this.buildings) {
      if (b.id === buildingId) {
        const merged = [...existing];
        for (const id of chosenIds) {
          if (!merged.includes(id)) merged.push(id);
        }
        b.garrisonedUnitIds = merged.slice(0, cap);
      } else if (Array.isArray(b.garrisonedUnitIds) && b.garrisonedUnitIds.length > 0) {
        b.garrisonedUnitIds = b.garrisonedUnitIds.filter((id) => !chosenSet.has(id));
      }
    }
    for (const u of this.units) {
      if (chosenSet.has(u.id)) {
        u.gridX = cx;
        u.gridY = cy;
        u.commandState = 'HOLD';
        u.animState = 'DEFENDING';
        u.targetGridX = null;
        u.targetGridY = null;
        u.targetUnitId = null;
        u.targetBuildingId = null;
        u.garrisonedBuildingId = buildingId;
        u.dockedBuildingId = null;
      }
    }
    return true;
  }

  _ungarrisonBuilding(slot, buildingId) {
    const targetBld = this.buildings.find((b) => b.id === buildingId && (slot == null || b.ownerSlot === slot));
    if (!targetBld) return false;
    const oldIds = new Set(Array.isArray(targetBld.garrisonedUnitIds) ? targetBld.garrisonedUnitIds : []);
    const toRelease = this.units.filter(
      (u) => u.hp > 0 && (u.garrisonedBuildingId === buildingId || oldIds.has(u.id))
    );
    if (toRelease.length === 0 && oldIds.size === 0) return false;

    const cx = targetBld.gridX + (BUILDING_TYPES[targetBld.type].footprintSize - 1) * 0.5;
    const cy = targetBld.gridY + (BUILDING_TYPES[targetBld.type].footprintSize - 1) * 0.5;
    const offsets = [
      [0, 1], [1, 0], [-1, 0], [0, -1],
      [1, 1], [-1, 1], [1, -1], [-1, -1]
    ];
    let releaseIdx = 0;
    for (const u of toRelease) {
      const [ox, oy] = offsets[releaseIdx % offsets.length];
      releaseIdx += 1;
      u.gridX = Math.max(0.5, Math.min(MAP_WIDTH - 1.5, cx + ox));
      u.gridY = Math.max(0.5, Math.min(MAP_HEIGHT - 1.5, cy + oy));
      u.animState = 'IDLE';
      u.commandState = 'IDLE';
      u.garrisonedBuildingId = null;
    }
    targetBld.garrisonedUnitIds = [];
    return true;
  }

  _effectiveTowerProfile(b) {
    const garrisoned = this.units.filter((u) => u.hp > 0 && u.garrisonedBuildingId === b.id);
    const rangedUnits = garrisoned.filter((u) => UNIT_TYPES[u.type]?.isRanged);
    const rangedCount = rangedUnits.length;
    const totalCount = garrisoned.length;
    const inherentShooter = isTowerType(b.type) || b.type === 'MAIN_KEEP';
    if (!inherentShooter && rangedCount === 0) return null;

    const base = hasOwn(TOWER_PROFILES, b.type)
      ? TOWER_PROFILES[b.type]
      : { range: 5.1, damage: 13, cooldown: 1.35, proj: 'ARROW', armorPierce: 0.05 };

    const lvl = Math.max(1, b.level || 1);
    const rangeBonus = (lvl - 1) * 0.55 + Math.min(4, rangedCount) * 0.45 + (totalCount > rangedCount ? 0.2 : 0);
    const cooldownDivisor = 1 + (lvl - 1) * 0.14 + rangedCount * 0.16 + (totalCount - rangedCount) * 0.06;

    const ownerArmory = this.playerStates[b.ownerSlot]?.armory;
    const hasCrossbow = rangedUnits.some((u) => u.type === 'CROSSBOWMAN');
    const activeAmmoKey = rangedCount > 0 && ownerArmory?.activeAmmoType && hasOwn(AMMO_TYPES, ownerArmory.activeAmmoType)
      ? ownerArmory.activeAmmoType
      : null;
    const ammoSpec = activeAmmoKey ? AMMO_TYPES[activeAmmoKey] : null;
    const ammoTierBonus = rangedCount > 0 && ownerArmory
      ? Math.max(0, ((ownerArmory.tierByCategory?.AMMUNITION || 1) - 1))
      : 0;

    let projectile = base.proj;
    if (ammoSpec) {
      projectile = hasCrossbow ? ammoSpec.boltProj : ammoSpec.arrowProj;
    } else if (hasCrossbow) {
      projectile = 'BOLT';
    }

    const volleyCount = rangedCount >= 4 ? 3 : rangedCount >= 2 ? 2 : 1;
    const damage = base.damage + (lvl - 1) * 4 + (rangedCount > 0 ? 2 : 0) + (ammoSpec?.damageBonus || 0) + ammoTierBonus;
    const armorPierce = Math.max(0, Math.min(0.9, (base.armorPierce || 0) + (ammoSpec?.armorPierceBonus || 0)));

    return {
      range: base.range + rangeBonus,
      cooldown: Math.max(0.45, base.cooldown / cooldownDivisor),
      damage,
      proj: projectile,
      armorPierce,
      volleyCount,
      ignitesWood: Boolean(ammoSpec?.ignitesWood),
      totalGarrison: totalCount,
      rangedGarrison: rangedCount
    };
  }

  _resolveSiegeState(u, cooldown, isMoving, hasHostileTarget, inRange) {
    if (!UNIT_TYPES[u.type]?.isSiege || u.type === 'SIEGE_ENGINEER') return 'MOBILE';
    if (u.type === 'SIEGE_TOWER' && u.dockedBuildingId) return 'DOCKED';
    if (inRange && hasHostileTarget) {
      const baseCd = Math.max(0.42, u.attackCooldown || 1.0);
      const frac = Math.max(0, Math.min(1, cooldown / baseCd));
      if (frac > 0.76) return 'FIRING';
      if (frac > 0.22) return 'RELOADING';
      return 'AIMING';
    }
    if (isMoving) return 'MOBILE';
    return cooldown > 0.1 ? 'RELOADING' : 'MOBILE';
  }

  _selectPrioritySiegeBuilding(u, opposingBuildings, maxRadius) {
    const spec = UNIT_TYPES[u.type];
    if (!spec?.isSiege || u.type === 'SIEGE_ENGINEER') return null;
    let best = null;
    let bestScore = Infinity;
    for (const b of opposingBuildings) {
      if (b.hp <= 0 || !isConstructed(b) || isWalkableGroundType(b.type)) continue;
      const half = (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
      const d = Math.hypot(b.gridX + half - u.gridX, b.gridY + half - u.gridY);
      if (d > maxRadius) continue;
      let bias = 0;
      if (u.type === 'BATTERING_RAM') {
        if (isGateType(b.type)) bias = -5.5;
        else if (isWallType(b.type)) bias = -3.8;
        else if (isTowerType(b.type) || b.type === 'MAIN_KEEP') bias = -2.2;
        else bias = 1.5;
      } else if (u.type === 'SIEGE_TOWER') {
        if (isWallType(b.type)) bias = -6.0;
        else if (isGateType(b.type)) bias = -4.2;
        else if (isTowerType(b.type)) bias = -2.0;
        else bias = 3.0;
      } else if (u.type === 'TREBUCHET' || u.type === 'CATAPULT') {
        if (isTowerType(b.type)) bias = -3.6;
        else if (isWallType(b.type) || isGateType(b.type)) bias = -3.0;
        else if (b.type === 'MAIN_KEEP') bias = -2.5;
      } else if (u.type === 'BALLISTA') {
        if (isTowerType(b.type)) bias = -3.2;
        else if (isWallType(b.type) || isGateType(b.type)) bias = -1.8;
        else bias = 0.5;
      }
      if (d + bias < bestScore) {
        bestScore = d + bias;
        best = b;
      }
    }
    return best;
  }

  _canSiegeTowerDock(tower, b) {
    if (tower.type !== 'SIEGE_TOWER' || tower.hp <= 0) return false;
    if (tower.ownerSlot === b.ownerSlot || !isConstructed(b) || b.hp <= 0) return false;
    if (!isWallType(b.type) && !isGateType(b.type)) return false;
    const cx = b.gridX + (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
    const cy = b.gridY + (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
    return Math.hypot(cx - tower.gridX, cy - tower.gridY) <= 1.85;
  }

  _findBreachInteriorTile(wall, stepX, stepY) {
    const wx = wall.gridX + (BUILDING_TYPES[wall.type].footprintSize - 1) * 0.5;
    const wy = wall.gridY + (BUILDING_TYPES[wall.type].footprintSize - 1) * 0.5;
    const candidates = [
      [1.35, 0],
      [1.65, 0.6],
      [1.65, -0.6],
      [1.0, 1.0],
      [1.0, -1.0]
    ];
    for (const [fwd, side] of candidates) {
      const px = Math.max(0, Math.min(MAP_WIDTH - 1, wx + stepX * fwd - stepY * side));
      const py = Math.max(0, Math.min(MAP_HEIGHT - 1, wy + stepY * fwd + stepX * side));
      const tx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(px)));
      const ty = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(py)));
      const tile = this.tiles[ty * MAP_WIDTH + tx];
      if (!tile || tile.type === 'OASIS_WATER') continue;
      const occupied = this.buildings.some(
        (b) => b.hp > 0 && occupies(b, tx, ty) && !isWalkableGroundType(b.type)
      );
      if (!occupied) return [px, py];
    }
    return [
      Math.max(0, Math.min(MAP_WIDTH - 1, wx + stepX * 1.35)),
      Math.max(0, Math.min(MAP_HEIGHT - 1, wy + stepY * 1.35))
    ];
  }

  _deploySiegeTowerAssault(tower, wallBuilding, opposingBuildings) {
    const wx = wallBuilding.gridX + (BUILDING_TYPES[wallBuilding.type].footprintSize - 1) * 0.5;
    const wy = wallBuilding.gridY + (BUILDING_TYPES[wallBuilding.type].footprintSize - 1) * 0.5;
    const ddx = wx - tower.gridX;
    const ddy = wy - tower.gridY;
    const len = Math.max(0.01, Math.hypot(ddx, ddy));
    const stepX = ddx / len;
    const stepY = ddy / len;
    const [dropX, dropY] = this._findBreachInteriorTile(wallBuilding, stepX, stepY);
    const enemyKeep = opposingBuildings.find((b) => b.type === 'MAIN_KEEP' && b.hp > 0);
    const marchX = enemyKeep
      ? enemyKeep.gridX + (BUILDING_TYPES[enemyKeep.type].footprintSize - 1) * 0.5
      : Math.max(0, Math.min(MAP_WIDTH - 1, dropX + stepX * 3));
    const marchY = enemyKeep
      ? enemyKeep.gridY + (BUILDING_TYPES[enemyKeep.type].footprintSize - 1) * 0.5
      : Math.max(0, Math.min(MAP_HEIGHT - 1, dropY + stepY * 3));

    const deployed = [];
    if (!tower.siegePayloadDeployed) {
      const pState = this.playerStates[tower.ownerSlot];
      const spec = UNIT_TYPES.SWORDSMAN;
      for (const idx of [0, 1]) {
        const sx = Math.max(0, Math.min(MAP_WIDTH - 1, dropX + (idx - 0.5) * 0.45));
        const sy = Math.max(0, Math.min(MAP_HEIGHT - 1, dropY + (idx - 0.5) * 0.35));
        const stormer = {
          id: this._nextId(`u${tower.ownerSlot}`),
          type: 'SWORDSMAN',
          ownerSlot: tower.ownerSlot,
          gridX: sx,
          gridY: sy,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          damage: spec.damage,
          attackRange: spec.attackRange,
          moveSpeed: spec.moveSpeed,
          attackCooldown: spec.attackCooldown,
          armor: spec.armor,
          cooldownRemaining: 0,
          animState: 'IDLE',
          animPhase: idx * 0.8,
          facingDirX: stepX,
          facingDirY: stepY,
          commandState: 'ATTACK_MOVE',
          formation: 'SHIELD_WALL',
          targetGridX: marchX,
          targetGridY: marchY,
          targetUnitId: null,
          targetBuildingId: null,
          equippedWeapon: null,
          equippedShield: null,
          equippedArmor: null,
          ammoType: pState?.armory?.activeAmmoType || 'STANDARD_ARROWS',
          weaponTier: 1,
          shieldTier: 1,
          armorTier: 1,
          garrisonedBuildingId: null,
          dockedBuildingId: null,
          siegePayloadDeployed: false,
          siegeState: 'MOBILE'
        };
        if (pState?.armory) this._recomputeUnitStats(stormer, pState.armory);
        deployed.push(stormer);
      }
      this.statsBySlot[tower.ownerSlot].unitsRecruited += deployed.length;
    }

    this._pushEffect('WOOD_SPLINTER', wx, wy, 0.65);
    this._pushEffect('DUST_PUFF', dropX, dropY, 0.55);

    tower.dockedBuildingId = wallBuilding.id;
    tower.siegePayloadDeployed = true;
    tower.siegeState = 'DOCKED';
    tower.commandState = 'HOLD';
    tower.targetGridX = null;
    tower.targetGridY = null;
    tower.facingDirX = stepX;
    tower.facingDirY = stepY;
    tower.animState = 'ATTACKING';
    return deployed;
  }

  _batteringRamBuildingMult(ram, target) {
    const ironRamBonus = ram.equippedWeapon === 'IRON_RAM_HEAD' ? 0.55 : 0;
    const wallOrGateBonus = isGateType(target.type) ? 1.55 : isWallType(target.type) ? 1.35 : 1.05;
    const weaponBonus = ram.equippedWeapon ? (WEAPON_TYPES[ram.equippedWeapon]?.buildingDamageBonus || 0) : 0;
    return (UNIT_TYPES.BATTERING_RAM.buildingDamageMultiplier + weaponBonus + ironRamBonus) * wallOrGateBonus;
  }

  _evaluateFireSpread(wells) {
    const result = new Set();
    for (let i = 0; i < this.buildings.length; i++) {
      const source = this.buildings[i];
      if ((source.burnRemainingSec || 0) <= 0 || source.hp <= 0 || !isConstructed(source)) continue;
      if (source.burnRemainingSec < 1.2) continue;

      const sHalf = (BUILDING_TYPES[source.type].footprintSize - 1) * 0.5;
      const sx = source.gridX + sHalf;
      const sy = source.gridY + sHalf;
      const suppressedByWell = wells.some(
        (w) => w.ownerSlot === source.ownerSlot && Math.hypot(w.gridX - sx, w.gridY - sy) <= 4.5
      );
      if (suppressedByWell) continue;

      const sMat = buildingMaterialClass(source.type);
      const burnRatio = source.burnRemainingSec / Math.max(1, materialIgnitionDuration(source.type));
      if (burnRatio > 0.88 && sMat !== 'WOOD') continue;

      for (let j = 0; j < this.buildings.length; j++) {
        if (i === j) continue;
        const neighbor = this.buildings[j];
        if (!isConstructed(neighbor) || neighbor.hp <= 0 || (neighbor.burnRemainingSec || 0) > 0) continue;
        if (!isFlammableType(neighbor.type)) continue;
        if (buildingMaterialClass(neighbor.type) === 'MIXED' && source.burnRemainingSec < 3.6) continue;
        const nHalf = (BUILDING_TYPES[neighbor.type].footprintSize - 1) * 0.5;
        const nx = neighbor.gridX + nHalf;
        const ny = neighbor.gridY + nHalf;
        const maxDist = 1.65 + (BUILDING_TYPES[source.type].footprintSize + BUILDING_TYPES[neighbor.type].footprintSize - 2) * 0.5;
        if (Math.hypot(nx - sx, ny - sy) <= maxDist) {
          result.add(neighbor.id);
        }
      }
    }
    return result;
  }

  _stepCombat(dt) {
    this._stepArmoryQueues(dt);
    this._stepAutoSupply(dt);
    const unitHpDelta = new Map();
    const buildingHpDelta = new Map();
    const activeHead = new Set();
    const nextQueue = [];
    const deployedStormers = [];

    // 1. Recruitment Queue
    for (const order of this.recruitmentQueue) {
      const b = this.buildings.find((x) => x.id === order.buildingId && x.hp > 0);
      if (!b) continue;
      if (activeHead.has(order.buildingId)) {
        nextQueue.push(order);
        continue;
      }
      activeHead.add(order.buildingId);
      const rem = order.remainingSec - dt;
      if (rem <= 0) {
        const [sx, sy] = this._findSpawnTile(b);
        const spec = UNIT_TYPES[order.unitType];
        const pState = this.playerStates[order.ownerSlot];
        const spawned = {
          id: this._nextId(`u${order.ownerSlot}`),
          type: order.unitType,
          ownerSlot: order.ownerSlot,
          gridX: sx,
          gridY: sy,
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
          facingDirX: order.ownerSlot === 1 ? 1 : -1,
          facingDirY: order.ownerSlot === 1 ? -1 : 1,
          commandState: 'IDLE',
          formation: pState?.activeFormation || 'LINE',
          targetGridX: null,
          targetGridY: null,
          targetUnitId: null,
          targetBuildingId: null,
          equippedWeapon: null,
          equippedShield: null,
          equippedArmor: null,
          ammoType: pState?.armory?.activeAmmoType || 'STANDARD_ARROWS',
          weaponTier: 1,
          shieldTier: 1,
          armorTier: 1,
          garrisonedBuildingId: null,
          dockedBuildingId: null,
          siegePayloadDeployed: false,
          siegeState: 'MOBILE'
        };
        if (pState?.armory) this._recomputeUnitStats(spawned, pState.armory);
        this.units.push(spawned);
        this.statsBySlot[order.ownerSlot].unitsRecruited += 1;
        this.pendingEvents.push({
          type: 'UNIT_TRAINED',
          ownerSlot: order.ownerSlot,
          detail: order.unitType
        });
      } else {
        nextQueue.push({ ...order, remainingSec: rem });
      }
    }
    this.recruitmentQueue = nextQueue;

    const unitById = new Map(this.units.map((u) => [u.id, u]));
    const buildingById = new Map(this.buildings.map((b) => [b.id, b]));
    const roadCells = new Set();
    for (const b of this.buildings) {
      if (isWalkableGroundType(b.type) || (isGateType(b.type) && b.isGateOpen !== false)) {
        roadCells.add(b.gridY * MAP_WIDTH + b.gridX);
      }
    }

    const navCostsBySlot = {
      1: this._buildNavCosts(1),
      2: this._buildNavCosts(2)
    };
    let pathQueriesThisStep = 0;

    // 2. Step units
    const ignitedBuildings = new Set();
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      u.cooldownRemaining = Math.max(0, u.cooldownRemaining - dt);

      // Garrisoned defenders hold station inside their fortification
      if (u.garrisonedBuildingId) {
        const host = buildingById.get(u.garrisonedBuildingId);
        if (host && host.hp > 0 && isConstructed(host)) {
          const half = (BUILDING_TYPES[host.type].footprintSize - 1) * 0.5;
          u.gridX = host.gridX + half;
          u.gridY = host.gridY + half;
          u.animState = 'DEFENDING';
          u.animPhase += dt * 2.5;
          u.commandState = 'HOLD';
          u.targetGridX = null;
          u.targetGridY = null;
          u.targetUnitId = null;
          u.targetBuildingId = null;
          continue;
        }
        u.garrisonedBuildingId = null;
      }

      const uSpec = UNIT_TYPES[u.type];
      const fSpec = UNIT_FORMATIONS[u.formation] || UNIT_FORMATIONS.LINE;
      const navCosts = navCostsBySlot[u.ownerSlot];
      const opposingBuildings = this.buildings.filter(
        (b) => b.ownerSlot !== u.ownerSlot && b.hp > 0 && !isWalkableGroundType(b.type)
      );

      if (u.targetUnitId) {
        const tu = unitById.get(u.targetUnitId);
        if (!tu || tu.hp <= 0) {
          u.targetUnitId = null;
          if (u.commandState === 'ATTACK_TARGET') {
            u.commandState = u.targetGridX != null && u.targetGridY != null ? 'ATTACK_MOVE' : 'IDLE';
          }
        }
      }
      if (u.targetBuildingId) {
        const tb = buildingById.get(u.targetBuildingId);
        if (!tb || tb.hp <= 0) {
          u.targetBuildingId = null;
          if (u.commandState === 'ATTACK_TARGET') {
            u.commandState = u.targetGridX != null && u.targetGridY != null ? 'ATTACK_MOVE' : 'IDLE';
          }
        }
      }

      if (u.dockedBuildingId) {
        const dockedHost = buildingById.get(u.dockedBuildingId);
        if (u.type !== 'SIEGE_TOWER' || !dockedHost || dockedHost.hp <= 0) {
          u.dockedBuildingId = null;
        }
      }

      // Auto-aggro if not purely MOVING
      if (!u.targetUnitId && !u.targetBuildingId && u.commandState !== 'MOVING') {
        const aggroRadius = u.commandState === 'HOLD' ? u.attackRange : Math.max(u.attackRange + 3.2, 5.5);
        const bRadius = uSpec.isSiege
          ? (u.commandState === 'ATTACK_MOVE' ? 10.5 : u.attackRange + 3.5)
          : (u.commandState === 'ATTACK_MOVE' ? 8.5 : u.attackRange + 2.5);
        const priorityFort = (u.type === 'BATTERING_RAM' || u.type === 'SIEGE_TOWER') && u.commandState !== 'HOLD'
          ? this._selectPrioritySiegeBuilding(u, opposingBuildings, bRadius)
          : null;
        if (priorityFort) {
          u.targetBuildingId = priorityFort.id;
        } else {
          let bestUnit = null;
          let bestDistSq = aggroRadius * aggroRadius;
          for (const other of this.units) {
            if (other.ownerSlot === u.ownerSlot || other.hp <= 0) continue;
            if (other.garrisonedBuildingId && !uSpec.isRanged) continue;
            const dx = other.gridX - u.gridX;
            const dy = other.gridY - u.gridY;
            const dSq = dx * dx + dy * dy;
            if (dSq <= bestDistSq) {
              bestDistSq = dSq;
              bestUnit = other;
            }
          }
          if (bestUnit) {
            u.targetUnitId = bestUnit.id;
          } else if (u.commandState !== 'HOLD') {
            let bestBld = uSpec.isSiege ? this._selectPrioritySiegeBuilding(u, opposingBuildings, bRadius) : null;
            if (!bestBld) {
              let bestScore = Infinity;
              for (const b of opposingBuildings) {
                const half = (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
                const d = Math.hypot(b.gridX + half - u.gridX, b.gridY + half - u.gridY);
                if (d > bRadius) continue;
                let prio = 0;
                if (uSpec.isSiege && (isWallType(b.type) || isGateType(b.type) || isTowerType(b.type) || b.type === 'MAIN_KEEP')) prio = -2.2;
                else if (isTowerType(b.type) || b.type === 'MAIN_KEEP') prio = -1.0;
                if (d + prio < bestScore) {
                  bestScore = d + prio;
                  bestBld = b;
                }
              }
            }
            if (bestBld) u.targetBuildingId = bestBld.id;
          }
        }
      }

      const targetUnit = u.targetUnitId ? unitById.get(u.targetUnitId) : null;
      const targetBld = u.targetBuildingId ? buildingById.get(u.targetBuildingId) : null;
      let tx = u.gridX;
      let ty = u.gridY;
      let targetRadius = 0;
      if (targetUnit) {
        tx = targetUnit.gridX;
        ty = targetUnit.gridY;
        targetRadius = 0.35;
      } else if (targetBld) {
        const bSize = BUILDING_TYPES[targetBld.type].footprintSize;
        const half = (bSize - 1) * 0.5;
        tx = targetBld.gridX + half;
        ty = targetBld.gridY + half;
        targetRadius = bSize > 1 ? 1.05 : 0.55;
      } else if (u.targetGridX != null && u.targetGridY != null) {
        tx = u.targetGridX;
        ty = u.targetGridY;
      }

      // Siege Tower docking upon reaching enemy wall/gate
      if (u.type === 'SIEGE_TOWER' && targetBld && !u.dockedBuildingId && this._canSiegeTowerDock(u, targetBld)) {
        const stormers = this._deploySiegeTowerAssault(u, targetBld, opposingBuildings);
        if (stormers.length > 0) deployedStormers.push(...stormers);
        continue;
      }

      const dx = tx - u.gridX;
      const dy = ty - u.gridY;
      const distSq = dx * dx + dy * dy;
      const effectiveRange = u.attackRange + targetRadius;
      const hasHostile = Boolean(targetUnit || targetBld);

      if (hasHostile && distSq <= effectiveRange * effectiveRange) {
        const dist = Math.hypot(dx, dy);
        u.facingDirX = dist > 0.01 ? dx / dist : u.facingDirX;
        u.facingDirY = dist > 0.01 ? dy / dist : u.facingDirY;
        u.animPhase += dt * 7.5;

        if (u.cooldownRemaining <= 0) {
          u.cooldownRemaining = Math.max(0.42, u.attackCooldown / fSpec.attackSpeedMultiplier);
          if (uSpec.isRanged) {
            let projType = 'ARROW';
            let shotDmg = u.damage;
            let vsBldMult = uSpec.buildingDamageMultiplier + (u.equippedWeapon ? WEAPON_TYPES[u.equippedWeapon]?.buildingDamageBonus || 0 : 0);
            let pierceRatio = uSpec.armorPierceRatio + (u.equippedWeapon ? WEAPON_TYPES[u.equippedWeapon]?.armorPierceBonus || 0 : 0) + qualityArmorPierceBonus(u.weaponTier);
            let ignitesWood = false;
            if (u.type === 'ARCHER' || u.type === 'CROSSBOWMAN') {
              const armory = this.playerStates[u.ownerSlot]?.armory;
              let reqAmmo = u.ammoType || armory?.activeAmmoType || 'STANDARD_ARROWS';
              if (!hasOwn(AMMO_TYPES, reqAmmo)) reqAmmo = 'STANDARD_ARROWS';
              let usedAmmo = 'STANDARD_ARROWS';
              let depletedMult = 1.0;
              if (armory) {
                if ((armory.stock[reqAmmo] || 0) > 0) {
                  armory.stock[reqAmmo] -= 1;
                  usedAmmo = reqAmmo;
                } else if ((armory.stock.STANDARD_ARROWS || 0) > 0) {
                  armory.stock.STANDARD_ARROWS -= 1;
                  usedAmmo = 'STANDARD_ARROWS';
                } else {
                  depletedMult = 0.72;
                }
                this._syncArmoryCounters(this.playerStates[u.ownerSlot]);
              }
              const aSpec = AMMO_TYPES[usedAmmo];
              projType = u.type === 'CROSSBOWMAN' ? aSpec.boltProj : aSpec.arrowProj;
              shotDmg = Math.max(2, Math.round((shotDmg + aSpec.damageBonus) * depletedMult));
              vsBldMult *= aSpec.buildingMult;
              pierceRatio += aSpec.armorPierceBonus;
              ignitesWood = aSpec.ignitesWood;
            } else if (u.type === 'BALLISTA') {
              projType = 'BALLISTA_BOLT';
            } else if (u.type === 'CATAPULT') {
              projType = 'BOULDER';
            } else if (u.type === 'TREBUCHET') {
              projType = 'TREBUCHET_STONE';
            } else if (u.type === 'SIEGE_TOWER') {
              projType = 'ARROW';
            }
            this.projectiles.push({
              id: this._nextId('prj'),
              type: projType,
              ownerSlot: u.ownerSlot,
              startX: u.gridX,
              startY: u.gridY,
              currentX: u.gridX,
              currentY: u.gridY,
              targetX: tx,
              targetY: ty,
              targetUnitId: targetUnit ? targetUnit.id : null,
              targetBuildingId: targetBld ? targetBld.id : null,
              progress: 0,
              totalDistance: Math.max(0.6, dist),
              damage: shotDmg,
              vsBuildingMultiplier: vsBldMult,
              armorPierceRatio: Math.min(0.90, pierceRatio),
              splashRadius: uSpec.splashRadius,
              ignitesWood
            });
          } else {
            const chargeBonus = uSpec.isCavalry && u.formation === 'CAVALRY_CHARGE' ? fSpec.chargeDamageBonus : 0;
            if (targetUnit) {
              const tForm = UNIT_FORMATIONS[targetUnit.formation] || UNIT_FORMATIONS.LINE;
              const extraPierce = (u.equippedWeapon ? WEAPON_TYPES[u.equippedWeapon]?.armorPierceBonus || 0 : 0) +
                qualityArmorPierceBonus(u.weaponTier);
              const dmg = calcUnitDamage(
                u.type,
                u.damage,
                targetUnit.armor + tForm.armorBonus,
                UNIT_TYPES[targetUnit.type].isCavalry,
                chargeBonus,
                extraPierce
              );
              unitHpDelta.set(targetUnit.id, (unitHpDelta.get(targetUnit.id) || 0) + dmg);
              this.statsBySlot[u.ownerSlot].damageDealt += dmg;
              this._pushEffect('SWORD_CLASH', targetUnit.gridX, targetUnit.gridY, 0.35);
            } else if (targetBld) {
              const weaponBldBonus = u.equippedWeapon ? (WEAPON_TYPES[u.equippedWeapon]?.buildingDamageBonus || 0) : 0;
              const bldMult = u.type === 'BATTERING_RAM'
                ? this._batteringRamBuildingMult(u, targetBld)
                : uSpec.buildingDamageMultiplier + weaponBldBonus;
              const matMult = uSpec.isSiege ? siegeDamageMultForBuilding(targetBld.type) : 1.0;
              const gateMult = targetBld.type === 'REINFORCED_GATE' && u.type !== 'BATTERING_RAM' ? 0.78 : 1.0;
              const dmg = calcBuildingDamage(u.damage + chargeBonus, bldMult * matMult * gateMult);
              buildingHpDelta.set(targetBld.id, (buildingHpDelta.get(targetBld.id) || 0) + dmg);
              this.statsBySlot[u.ownerSlot].damageDealt += dmg;
              this._pushEffect(u.type === 'BATTERING_RAM' ? 'SIEGE_BREACH' : 'WALL_RUBBLE', tx, ty, u.type === 'BATTERING_RAM' ? 0.65 : 0.45);
            }
          }
        }
        u.animState =
          u.formation === 'SHIELD_WALL' && !uSpec.isRanged && u.cooldownRemaining > u.attackCooldown * 0.45
            ? 'DEFENDING'
            : 'ATTACKING';
        u.siegeState = this._resolveSiegeState(u, u.cooldownRemaining, false, true, true);
      } else if (u.commandState !== 'HOLD' && distSq > 0.14 * 0.14 && (hasHostile || u.targetGridX != null)) {
        const dist = Math.hypot(dx, dy);
        let steerX = tx;
        let steerY = ty;
        if (
          dist > 1.25 &&
          pathQueriesThisStep < 18 &&
          this._isLineBlocked(u.gridX, u.gridY, tx, ty, navCosts, targetBld)
        ) {
          pathQueriesThisStep += 1;
          const wp = this._findNextWaypoint(u.gridX, u.gridY, tx, ty, navCosts, targetBld);
          if (wp) {
            steerX = wp[0];
            steerY = wp[1];
          }
        }
        const sdx = steerX - u.gridX;
        const sdy = steerY - u.gridY;
        const sDist = Math.max(0.001, Math.hypot(sdx, sdy));
        const curTileIdx =
          Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(u.gridY))) * MAP_WIDTH +
          Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(u.gridX)));
        const roadBonus = roadCells.has(curTileIdx) ? 1.25 : 1.0;
        const stepDist = Math.min(dist, u.moveSpeed * fSpec.moveSpeedMultiplier * roadBonus * dt);
        const dirX = sdx / sDist;
        const dirY = sdy / sDist;

        let nextX = Math.max(0, Math.min(MAP_WIDTH - 1, u.gridX + dirX * stepDist));
        let nextY = Math.max(0, Math.min(MAP_HEIGHT - 1, u.gridY + dirY * stepDist));
        const nx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(nextX)));
        const ny = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(nextY)));

        const blockingWall = this.buildings.find(
          (b) =>
            b.ownerSlot !== u.ownerSlot &&
            b.hp > 0 &&
            (isWallType(b.type) || isGateType(b.type)) &&
            occupies(b, nx, ny)
        );
        if (blockingWall) {
          if (u.type === 'SIEGE_TOWER' && this._canSiegeTowerDock(u, blockingWall)) {
            const stormers = this._deploySiegeTowerAssault(u, blockingWall, opposingBuildings);
            if (stormers.length > 0) deployedStormers.push(...stormers);
          } else {
            u.commandState = 'ATTACK_TARGET';
            u.targetBuildingId = blockingWall.id;
            u.targetUnitId = null;
            u.facingDirX = dirX;
            u.facingDirY = dirY;
            u.animState = 'IDLE';
            u.siegeState = this._resolveSiegeState(u, u.cooldownRemaining, false, true, false);
          }
        } else {
          const curTx = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(u.gridX)));
          const curTy = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(u.gridY)));
          const isPassableTile = (cx, cy) => {
            const txInt = Math.max(0, Math.min(MAP_WIDTH - 1, Math.trunc(cx)));
            const tyInt = Math.max(0, Math.min(MAP_HEIGHT - 1, Math.trunc(cy)));
            const destTile = this.tiles[tyInt * MAP_WIDTH + txInt];
            if (!destTile || destTile.type === 'OASIS_WATER') return false;
            const solidBlock = this.buildings.some(
              (b) =>
                b.hp > 0 &&
                b.id !== u.targetBuildingId &&
                !isWalkableGroundType(b.type) &&
                !(b.ownerSlot === u.ownerSlot && isGateType(b.type) && b.isGateOpen !== false) &&
                !occupies(b, curTx, curTy) &&
                occupies(b, txInt, tyInt)
            );
            return !solidBlock;
          };

          if (!isPassableTile(nextX, nextY)) {
            const slide1X = Math.max(0, Math.min(MAP_WIDTH - 1, u.gridX - dirY * stepDist));
            const slide1Y = Math.max(0, Math.min(MAP_HEIGHT - 1, u.gridY + dirX * stepDist));
            const slide2X = Math.max(0, Math.min(MAP_WIDTH - 1, u.gridX + dirY * stepDist));
            const slide2Y = Math.max(0, Math.min(MAP_HEIGHT - 1, u.gridY - dirX * stepDist));
            if (isPassableTile(slide1X, slide1Y)) {
              nextX = slide1X;
              nextY = slide1Y;
            } else if (isPassableTile(slide2X, slide2Y)) {
              nextX = slide2X;
              nextY = slide2Y;
            } else {
              nextX = u.gridX;
              nextY = u.gridY;
            }
          }
          u.gridX = nextX;
          u.gridY = nextY;
          u.facingDirX = dirX;
          u.facingDirY = dirY;
          u.dockedBuildingId = null;
          u.animPhase += dt * 10;
          const arrived = !hasHostile && Math.hypot(tx - nextX, ty - nextY) <= 0.18;
          if (arrived) {
            u.commandState = 'IDLE';
            u.targetGridX = null;
            u.targetGridY = null;
            u.animState = u.formation === 'SHIELD_WALL' ? 'DEFENDING' : 'IDLE';
          } else {
            u.animState = 'WALKING';
          }
          u.siegeState = this._resolveSiegeState(u, u.cooldownRemaining, !arrived, hasHostile, false);
        }
      } else {
        if (u.commandState === 'MOVING' || u.commandState === 'ATTACK_MOVE') {
          u.commandState = 'IDLE';
          u.targetGridX = null;
          u.targetGridY = null;
        }
        u.animState = u.formation === 'SHIELD_WALL' && u.commandState === 'HOLD' ? 'DEFENDING' : 'IDLE';
        u.animPhase += dt * 2.2;
        u.siegeState = this._resolveSiegeState(u, u.cooldownRemaining, false, hasHostile, false);
      }
    }
    if (deployedStormers.length > 0) {
      for (const s of deployedStormers) {
        this.units.push(s);
        unitById.set(s.id, s);
      }
    }

    // 3. Towers, Keeps & Garrisoned Walls/Gates animate portcullis & fire defensive volleys
    for (const b of this.buildings) {
      const gateTarget = b.isGateOpen !== false ? 1 : 0;
      const curProg = typeof b.gateOpenProgress === 'number' ? b.gateOpenProgress : gateTarget;
      if (curProg < gateTarget) b.gateOpenProgress = Math.min(gateTarget, curProg + dt * 2.8);
      else if (curProg > gateTarget) b.gateOpenProgress = Math.max(gateTarget, curProg - dt * 2.8);
      else b.gateOpenProgress = gateTarget;

      if (Array.isArray(b.garrisonedUnitIds) && b.garrisonedUnitIds.length > 0) {
        b.garrisonedUnitIds = b.garrisonedUnitIds.filter((gid) => {
          const gu = unitById.get(gid);
          return gu && gu.hp > 0;
        });
      }

      if (!isConstructed(b) || !b.isActive || b.hp <= 0) continue;
      const profile = this._effectiveTowerProfile(b);
      if (!profile) continue;
      b.attackCooldownRemaining = Math.max(0, (b.attackCooldownRemaining || 0) - dt);
      if (b.attackCooldownRemaining > 0) continue;
      const cx = b.gridX + (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
      const cy = b.gridY + (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
      const rangeSq = profile.range * profile.range;
      const candidates = [];
      for (const u of this.units) {
        if (u.ownerSlot === b.ownerSlot || u.hp <= 0) continue;
        const dSq = (u.gridX - cx) ** 2 + (u.gridY - cy) ** 2;
        if (dSq <= rangeSq) candidates.push({ u, dSq });
      }
      if (candidates.length > 0) {
        candidates.sort((a, c) => a.dSq - c.dSq);
        b.attackCooldownRemaining = profile.cooldown;
        for (let sIdx = 0; sIdx < profile.volleyCount; sIdx++) {
          const target = candidates[sIdx % candidates.length].u;
          this.projectiles.push({
            id: this._nextId('prj'),
            type: profile.proj,
            ownerSlot: b.ownerSlot,
            startX: cx,
            startY: cy,
            currentX: cx,
            currentY: cy,
            targetX: target.gridX,
            targetY: target.gridY,
            targetUnitId: target.id,
            targetBuildingId: null,
            progress: 0,
            totalDistance: Math.max(0.6, Math.hypot(target.gridX - cx, target.gridY - cy)),
            damage: profile.damage,
            vsBuildingMultiplier: 1.0,
            armorPierceRatio: profile.armorPierce,
            splashRadius: 0,
            ignitesWood: profile.ignitesWood
          });
        }
      }
    }

    // 3b. Hospitals heal nearby friendly wounded non-garrisoned units
    for (const h of this.buildings) {
      if (h.type !== 'HOSPITAL' || !isConstructed(h) || !h.isActive || h.hp <= 0) continue;
      const healAmt = Math.max(0, (6 + (h.level - 1) * 2) * dt);
      for (const u of this.units) {
        if (u.ownerSlot !== h.ownerSlot || u.hp <= 0 || u.hp >= u.maxHp || u.garrisonedBuildingId || UNIT_TYPES[u.type]?.isSiege) continue;
        if ((u.gridX - h.gridX) ** 2 + (u.gridY - h.gridY) ** 2 <= 4.5 * 4.5) {
          u.hp = Math.min(u.maxHp, Math.ceil(u.hp + healAmt));
        }
      }
    }

    // 4. Advance projectiles
    const survivingProjectiles = [];
    for (const p of this.projectiles) {
      let tx = p.targetX;
      let ty = p.targetY;
      if (['ARROW', 'AP_ARROW', 'FIRE_ARROW', 'BOLT', 'BALLISTA_BOLT'].includes(p.type) && p.targetUnitId) {
        const live = unitById.get(p.targetUnitId);
        if (live && live.hp > 0) {
          tx = live.gridX;
          ty = live.gridY;
        }
      }
      const speed = (PROJECTILE_TYPES[p.type] || PROJECTILE_TYPES.ARROW).speedTilesPerSec;
      const nextProgress = p.progress + (dt * speed) / Math.max(0.5, p.totalDistance);
      if (nextProgress >= 1) {
        const isSiege = p.type === 'BOULDER' || p.type === 'TREBUCHET_STONE';
        this._pushEffect(isSiege ? 'SIEGE_EXPLOSION' : p.ignitesWood || p.type === 'FIRE_ARROW' ? 'FIRE_EMBER' : 'ARROW_SPARK', tx, ty, isSiege ? 0.78 : 0.35);
        const calcType =
          p.type === 'BOLT'
            ? 'CROSSBOWMAN'
            : p.type === 'BALLISTA_BOLT'
              ? 'BALLISTA'
              : p.type === 'BOULDER'
                ? 'CATAPULT'
                : p.type === 'TREBUCHET_STONE'
                  ? 'TREBUCHET'
                  : 'ARCHER';

        if (p.targetUnitId) {
          const tu = unitById.get(p.targetUnitId);
          if (tu && tu.hp > 0) {
            const tForm = UNIT_FORMATIONS[tu.formation] || UNIT_FORMATIONS.LINE;
            const baseDmg = calcUnitDamage(calcType, p.damage, tu.armor + tForm.armorBonus, UNIT_TYPES[tu.type].isCavalry, 0, Math.max(0, (p.armorPierceRatio || 0) - UNIT_TYPES[calcType].armorPierceRatio));
            const dmg = p.type === 'BALLISTA_BOLT' && UNIT_TYPES[tu.type]?.isSiege ? Math.trunc(baseDmg * 1.55) : baseDmg;
            unitHpDelta.set(tu.id, (unitHpDelta.get(tu.id) || 0) + dmg);
            this.statsBySlot[p.ownerSlot].damageDealt += dmg;
          }
        }
        if (p.targetBuildingId) {
          const tb = buildingById.get(p.targetBuildingId);
          if (tb && tb.hp > 0) {
            const matMult = siegeProjectileMaterialMult(p.type, tb.type);
            const gateMult = tb.type === 'REINFORCED_GATE' && !isSiege ? 0.78 : 1.0;
            const dmg = calcBuildingDamage(p.damage, p.vsBuildingMultiplier * gateMult * matMult);
            buildingHpDelta.set(tb.id, (buildingHpDelta.get(tb.id) || 0) + dmg);
            this.statsBySlot[p.ownerSlot].damageDealt += dmg;
            if ((p.ignitesWood || p.type === 'FIRE_ARROW') && isFlammableType(tb.type)) {
              ignitedBuildings.add(tb.id);
            }
          }
        }
        if (p.splashRadius > 0) {
          const sSq = p.splashRadius * p.splashRadius;
          for (const u of this.units) {
            if (u.ownerSlot === p.ownerSlot || u.hp <= 0 || u.id === p.targetUnitId) continue;
            if ((u.gridX - tx) ** 2 + (u.gridY - ty) ** 2 <= sSq) {
              const tForm = UNIT_FORMATIONS[u.formation] || UNIT_FORMATIONS.LINE;
              const sDmg = calcUnitDamage(
                calcType,
                Math.trunc(p.damage * 0.55),
                u.armor + tForm.armorBonus,
                UNIT_TYPES[u.type].isCavalry
              );
              unitHpDelta.set(u.id, (unitHpDelta.get(u.id) || 0) + sDmg);
              this.statsBySlot[p.ownerSlot].damageDealt += sDmg;
            }
          }
          const bSq = (p.splashRadius + 0.5) ** 2;
          for (const b of this.buildings) {
            if (b.ownerSlot === p.ownerSlot || b.hp <= 0 || b.id === p.targetBuildingId || b.type === 'ROAD') continue;
            const half = (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
            if ((b.gridX + half - tx) ** 2 + (b.gridY + half - ty) ** 2 <= bSq) {
              const sDmg = calcBuildingDamage(Math.trunc(p.damage * 0.5), p.vsBuildingMultiplier);
              buildingHpDelta.set(b.id, (buildingHpDelta.get(b.id) || 0) + sDmg);
              this.statsBySlot[p.ownerSlot].damageDealt += sDmg;
            }
          }
        }
      } else {
        p.targetX = tx;
        p.targetY = ty;
        p.currentX = p.startX + (tx - p.startX) * nextProgress;
        p.currentY = p.startY + (ty - p.startY) * nextProgress;
        p.progress = nextProgress;
        survivingProjectiles.push(p);
      }
    }
    this.projectiles = survivingProjectiles;

    // 4b. Controlled fire spread, material intensity & Well fire suppression
    const wells = this.buildings.filter((w) => w.type === 'WELL' && isConstructed(w) && w.isActive && w.hp > 0);
    const spreadIgnited = this._evaluateFireSpread(wells);
    for (const b of this.buildings) {
      if (b.hp <= 0) continue;
      const newlyIgnited = (ignitedBuildings.has(b.id) || spreadIgnited.has(b.id)) && isFlammableType(b.type);
      const matDuration = Math.max(5.5, materialIgnitionDuration(b.type));
      const matIntensity = Math.max(0.75, materialBaseFireIntensity(b.type));
      if (newlyIgnited) {
        const wasBurning = (b.burnRemainingSec || 0) > 0;
        b.burnRemainingSec = Math.max(b.burnRemainingSec || 0, matDuration);
        b.fireIntensity = Math.max(b.fireIntensity || 0, matIntensity);
        if (!wasBurning) {
          this.pendingEvents.push({ type: 'BUILDING_IGNITED', ownerSlot: b.ownerSlot, detail: b.type });
        }
      }
      if ((b.burnRemainingSec || 0) > 0) {
        const nearWell = wells.some(
          (w) => w.ownerSlot === b.ownerSlot && (w.gridX - b.gridX) ** 2 + (w.gridY - b.gridY) ** 2 <= 4.5 * 4.5
        );
        if (nearWell) {
          b.burnRemainingSec = Math.max(0, b.burnRemainingSec - dt * 4.5);
          b.fireIntensity = b.burnRemainingSec <= 0 ? 0 : Math.max(0.2, (b.fireIntensity || matIntensity) - dt * 0.45);
        } else {
          b.burnRemainingSec = Math.max(0, b.burnRemainingSec - dt);
          b.fireIntensity = b.burnRemainingSec <= 0 ? 0 : Math.min(1.4, (b.fireIntensity || matIntensity) + dt * 0.04);
          b._burnDmgAccum = (b._burnDmgAccum || 0) + 6.5 * Math.max(0.6, b.fireIntensity || 1.0) * dt;
          if (b._burnDmgAccum >= 1) {
            const tickBurn = Math.trunc(b._burnDmgAccum);
            b._burnDmgAccum -= tickBurn;
            buildingHpDelta.set(b.id, (buildingHpDelta.get(b.id) || 0) + tickBurn);
          }
        }
      } else {
        b.fireIntensity = 0;
      }
    }

    // 5. Apply damage to units & collect dying
    this.dyingUnits = this.dyingUnits
      .map((du) => ({ ...du, deathProgress: du.deathProgress + dt / 0.65 }))
      .filter((du) => du.deathProgress < 1);

    const aliveUnits = [];
    for (const u of this.units) {
      const dmg = unitHpDelta.get(u.id) || 0;
      u.hp -= dmg;
      if (u.hp <= 0) {
        this.statsBySlot[u.ownerSlot].unitsLost += 1;
        this.dyingUnits.push({
          ...u,
          hp: 0,
          animState: 'DYING',
          deathProgress: 0.05
        });
        this._pushEffect('DUST_PUFF', u.gridX, u.gridY, 0.5);
      } else {
        aliveUnits.push(u);
      }
    }
    this.units = aliveUnits;

    // 6. Apply damage to buildings, eject survivors from collapsed garrisons & check victory
    const aliveBuildings = [];
    const destroyedGarrisonIds = new Set();
    for (const b of this.buildings) {
      const dmg = buildingHpDelta.get(b.id) || 0;
      b.hp -= dmg;
      if (dmg > 0 && b.type === 'MAIN_KEEP' && b.hp > 0) {
        if (this.elapsedSec - (this._lastKeepAlertSecBySlot[b.ownerSlot] ?? -10) >= 5.0) {
          this._lastKeepAlertSecBySlot[b.ownerSlot] = this.elapsedSec;
          this.pendingEvents.push({
            type: 'KEEP_UNDER_ATTACK',
            ownerSlot: b.ownerSlot,
            detail: b.id
          });
        }
      }
      if (b.hp <= 0) {
        if (Array.isArray(b.garrisonedUnitIds) && b.garrisonedUnitIds.length > 0) {
          destroyedGarrisonIds.add(b.id);
        }
        const half = (BUILDING_TYPES[b.type].footprintSize - 1) * 0.5;
        this._pushEffect('SIEGE_BREACH', b.gridX + half, b.gridY + half, 0.95);
        const attackerSlot = b.ownerSlot === 1 ? 2 : 1;
        this.statsBySlot[attackerSlot].buildingsDestroyed += 1;
        if (isWallType(b.type) || isGateType(b.type)) {
          this.statsBySlot[attackerSlot].wallsBreached += 1;
        }
        if (isWallType(b.type)) {
          this.pendingEvents.push({ type: 'WALL_BREACHED', ownerSlot: b.ownerSlot, detail: b.type });
        } else if (isGateType(b.type)) {
          this.pendingEvents.push({ type: 'GATE_DESTROYED', ownerSlot: b.ownerSlot, detail: b.type });
        } else if (isTowerType(b.type)) {
          this.pendingEvents.push({ type: 'TOWER_DESTROYED', ownerSlot: b.ownerSlot, detail: b.type });
        } else if (isFlammableType(b.type)) {
          this.pendingEvents.push({ type: 'WOOD_DESTROYED', ownerSlot: b.ownerSlot, detail: b.type });
        }
        this.pendingEvents.push({
          type: 'BUILDING_DESTROYED',
          ownerSlot: b.ownerSlot,
          detail: b.type
        });
      } else {
        aliveBuildings.push(b);
      }
    }
    this.buildings = aliveBuildings;
    if (destroyedGarrisonIds.size > 0) {
      for (const u of this.units) {
        if (u.garrisonedBuildingId && destroyedGarrisonIds.has(u.garrisonedBuildingId)) {
          const collapseDmg = Math.max(8, Math.trunc(u.maxHp * 0.25));
          u.hp = Math.max(8, u.hp - collapseDmg);
          u.garrisonedBuildingId = null;
          u.animState = 'IDLE';
          u.commandState = 'IDLE';
        }
      }
    }
    this.recruitmentQueue = this.recruitmentQueue.filter((q) =>
      this.buildings.some((b) => b.id === q.buildingId)
    );

    const keep1Alive = this.buildings.some((b) => b.ownerSlot === 1 && b.type === 'MAIN_KEEP');
    const keep2Alive = this.buildings.some((b) => b.ownerSlot === 2 && b.type === 'MAIN_KEEP');
    if (!keep1Alive && keep2Alive) {
      this._finishMatch(2, 'KEEP_DESTROYED');
    } else if (!keep2Alive && keep1Alive) {
      this._finishMatch(1, 'KEEP_DESTROYED');
    } else if (!keep1Alive && !keep2Alive) {
      this._finishMatch(null, 'MUTUAL_DESTRUCTION');
    }
  }

  _pushEffect(type, gridX, gridY, durationSec) {
    if (this.pendingEffects.length >= 24) return;
    this.pendingEffects.push({
      id: this._nextId('fx'),
      type,
      gridX: Number(gridX.toFixed(2)),
      gridY: Number(gridY.toFixed(2)),
      durationSec
    });
  }

  _unitWire(u) {
    return {
      id: u.id,
      type: u.type,
      ownerSlot: u.ownerSlot,
      gridX: Number(u.gridX.toFixed(3)),
      gridY: Number(u.gridY.toFixed(3)),
      hp: u.hp,
      maxHp: u.maxHp,
      animState: u.animState,
      animPhase: Number(u.animPhase.toFixed(2)),
      facingDirX: Number(u.facingDirX.toFixed(2)),
      facingDirY: Number(u.facingDirY.toFixed(2)),
      commandState: u.commandState,
      formation: u.formation,
      targetGridX: u.targetGridX != null ? Number(u.targetGridX.toFixed(2)) : null,
      targetGridY: u.targetGridY != null ? Number(u.targetGridY.toFixed(2)) : null,
      targetUnitId: u.targetUnitId,
      targetBuildingId: u.targetBuildingId,
      equippedWeapon: u.equippedWeapon || null,
      equippedShield: u.equippedShield || null,
      equippedArmor: u.equippedArmor || null,
      ammoType: u.ammoType || 'STANDARD_ARROWS',
      weaponTier: u.weaponTier || 1,
      shieldTier: u.shieldTier || 1,
      armorTier: u.armorTier || 1,
      garrisonedBuildingId: u.garrisonedBuildingId || null,
      dockedBuildingId: u.dockedBuildingId || null,
      siegePayloadDeployed: Boolean(u.siegePayloadDeployed),
      siegeState: u.siegeState || 'MOBILE'
    };
  }

  _buildingWire(b) {
    return {
      id: b.id,
      type: b.type,
      gridX: b.gridX,
      gridY: b.gridY,
      level: b.level,
      buildTicksCompleted: b.buildTicksCompleted,
      isActive: b.isActive,
      ownerSlot: b.ownerSlot,
      hp: b.hp,
      maxHp: b.maxHp,
      isGateOpen: b.isGateOpen !== false,
      burnRemainingSec: Number((b.burnRemainingSec || 0).toFixed(1)),
      garrisonedUnitIds: Array.isArray(b.garrisonedUnitIds) ? b.garrisonedUnitIds : [],
      gateOpenProgress: Number((b.gateOpenProgress ?? (b.isGateOpen === false ? 0 : 1)).toFixed(2)),
      repairProgress: Number((b.repairProgress || 0).toFixed(2)),
      fireIntensity: Number((b.fireIntensity || 0).toFixed(2))
    };
  }

  _updateBaselineSignatures() {
    this._prevSignatureById.clear();
    for (const b of this.buildings) {
      this._prevSignatureById.set(`b:${b.id}`, JSON.stringify(this._buildingWire(b)));
    }
    for (const u of this.units) {
      this._prevSignatureById.set(`u:${u.id}`, JSON.stringify(this._unitWire(u)));
    }
  }

  buildSnapshot() {
    const snapshot = {
      type: 'MATCH_SNAPSHOT',
      v: PROTOCOL_VERSION,
      matchId: this.matchId,
      roomCode: this.roomCode,
      mapPreset: this.mapPreset,
      tilesCompact: this.compactTiles,
      serverTick: this.serverTick,
      dayCount: this.dayCount,
      elapsedSec: Number(this.elapsedSec.toFixed(1)),
      remainingSec: Math.max(0, Number((this.maxDurationSec - this.elapsedSec).toFixed(1))),
      status: this.status,
      winnerSlot: this.winnerSlot,
      endReason: this.endReason,
      players: {
        1: this.playerStates[1],
        2: this.playerStates[2]
      },
      buildings: this.buildings.map((b) => this._buildingWire(b)),
      units: this.units.map((u) => this._unitWire(u)),
      dyingUnits: this.dyingUnits.map((u) => ({
        ...this._unitWire(u),
        deathProgress: Number(u.deathProgress.toFixed(2))
      })),
      recruitmentQueue: this.recruitmentQueue.map((q) => ({
        ...q,
        remainingSec: Number(q.remainingSec.toFixed(2)),
        totalSec: Number(q.totalSec.toFixed(2))
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        type: p.type,
        ownerSlot: p.ownerSlot,
        startX: Number(p.startX.toFixed(2)),
        startY: Number(p.startY.toFixed(2)),
        currentX: Number(p.currentX.toFixed(2)),
        currentY: Number(p.currentY.toFixed(2)),
        targetX: Number(p.targetX.toFixed(2)),
        targetY: Number(p.targetY.toFixed(2)),
        progress: Number(p.progress.toFixed(3))
      })),
      effects: this.pendingEffects.splice(0),
      events: this.pendingEvents.splice(0),
      stats: this.statsBySlot
    };
    this._updateBaselineSignatures();
    return snapshot;
  }

  buildDelta() {
    const nextSignatures = new Map();
    const updatedBuildings = [];
    const currentBldKeys = new Set();
    for (const b of this.buildings) {
      const wire = this._buildingWire(b);
      const sig = JSON.stringify(wire);
      const key = `b:${b.id}`;
      currentBldKeys.add(key);
      nextSignatures.set(key, sig);
      if (this._prevSignatureById.get(key) !== sig) {
        updatedBuildings.push(wire);
      }
    }
    const removedBuildingIds = [];
    for (const key of this._prevSignatureById.keys()) {
      if (key.startsWith('b:') && !currentBldKeys.has(key)) {
        removedBuildingIds.push(key.slice(2));
      }
    }

    const updatedUnits = [];
    const currentUnitKeys = new Set();
    for (const u of this.units) {
      const wire = this._unitWire(u);
      const sig = JSON.stringify(wire);
      const key = `u:${u.id}`;
      currentUnitKeys.add(key);
      nextSignatures.set(key, sig);
      if (this._prevSignatureById.get(key) !== sig) {
        updatedUnits.push(wire);
      }
    }
    const removedUnitIds = [];
    for (const key of this._prevSignatureById.keys()) {
      if (key.startsWith('u:') && !currentUnitKeys.has(key)) {
        removedUnitIds.push(key.slice(2));
      }
    }

    this._prevSignatureById = nextSignatures;

    return {
      type: 'MATCH_DELTA',
      v: PROTOCOL_VERSION,
      matchId: this.matchId,
      serverTick: this.serverTick,
      dayCount: this.dayCount,
      elapsedSec: Number(this.elapsedSec.toFixed(1)),
      remainingSec: Math.max(0, Number((this.maxDurationSec - this.elapsedSec).toFixed(1))),
      status: this.status,
      winnerSlot: this.winnerSlot,
      endReason: this.endReason,
      players: {
        1: this.playerStates[1],
        2: this.playerStates[2]
      },
      updatedBuildings,
      removedBuildingIds,
      updatedUnits,
      removedUnitIds,
      dyingUnits: this.dyingUnits.map((u) => ({
        ...this._unitWire(u),
        deathProgress: Number(u.deathProgress.toFixed(2))
      })),
      recruitmentQueue: this.recruitmentQueue.map((q) => ({
        ...q,
        remainingSec: Number(q.remainingSec.toFixed(2)),
        totalSec: Number(q.totalSec.toFixed(2))
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        type: p.type,
        ownerSlot: p.ownerSlot,
        startX: Number(p.startX.toFixed(2)),
        startY: Number(p.startY.toFixed(2)),
        currentX: Number(p.currentX.toFixed(2)),
        currentY: Number(p.currentY.toFixed(2)),
        targetX: Number(p.targetX.toFixed(2)),
        targetY: Number(p.targetY.toFixed(2)),
        progress: Number(p.progress.toFixed(3))
      })),
      effects: this.pendingEffects.splice(0),
      events: this.pendingEvents.splice(0),
      stats: this.statsBySlot
    };
  }
}
