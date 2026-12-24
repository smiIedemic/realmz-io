import { Room, Client, CloseCode } from "colyseus";
import { MyRoomState, Player } from "./schema/MyRoomState.js";
import {
  getNextWeaponNames,
  getUpgradeChoices,
  getWeaponInfo,
  getWeaponOptions,
  STARTER_WEAPONS,
  type UpgradeChoice,
} from "./progression.js";

type CollisionMapMessage = {
  width: number;
  height: number;
  topOffset: number;
  solidBits: Uint8Array;
};
type SolidTile = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  topOffset: number;
};
type CollisionMap = {
  width: number;
  height: number;
  topOffset: number;
  solids: Map<number, SolidTile>;
};
type Mob = {
  id: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
};
type ProgressionEvent =
  | { kind: "weapon"; level: number }
  | { kind: "upgrade"; level: number; options: UpgradeChoice[] };
type AttackMessage = { x: number; y: number };

const PLAYER_RADIUS = 29;
const DEFAULT_SPAWN = { x: 2000, y: 1000 };
const MAX_COLLISION_MAP_BYTES = 3 * 1024;
const DEFAULT_ROOM_MAX_CLIENTS = 4;
const WEAPON_UPGRADE_LEVELS = new Set([15, 35, 70]);
const MOB_TYPE = 4;
const MOB_RADIUS = 15;
const MOB_MAX_HP = 20;
const MOB_XP = 30;
const MOB_SPAWN_OFFSETS = [100, 200, -100, -200];
const ATTACK_COOLDOWN_MS = 300;

function getRoomMaxClients() {
  const configured = process.env.ROOM_MAX_CLIENTS;
  if (configured === undefined) return DEFAULT_ROOM_MAX_CLIENTS;
  const maxClients = Number(configured);
  if (!Number.isInteger(maxClients) || maxClients < 1 || maxClients > 100) {
    throw new Error("ROOM_MAX_CLIENTS must be an integer from 1 to 100.");
  }
  return maxClients;
}

function isMoveInput(message: unknown): message is { mask: number } {
  return (
    typeof message === "object" &&
    message !== null &&
    "mask" in message &&
    typeof message.mask === "number" &&
    Number.isInteger(message.mask) &&
    message.mask >= 0 &&
    message.mask <= 63
  );
}

function isAttackMessage(message: unknown): message is AttackMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "x" in message &&
    "y" in message &&
    typeof message.x === "number" &&
    Number.isFinite(message.x) &&
    typeof message.y === "number" &&
    Number.isFinite(message.y) &&
    Math.hypot(message.x, message.y) > 0
  );
}

function isCollisionMapMessage(message: unknown): message is CollisionMapMessage {
  if (
    typeof message !== "object" ||
    message === null ||
    !("width" in message) ||
    !("height" in message) ||
    !("topOffset" in message) ||
    !("solidBits" in message)
  ) {
    return false;
  }
  const { width, height, topOffset, solidBits } = message;
  if (
    typeof width !== "number" ||
    !Number.isInteger(width) ||
    width <= 0 ||
    width > 200 ||
    typeof height !== "number" ||
    !Number.isInteger(height) ||
    height <= 0 ||
    height > 200 ||
    typeof topOffset !== "number" ||
    !Number.isInteger(topOffset) ||
    topOffset < 0 ||
    topOffset > 90 ||
    !(solidBits instanceof Uint8Array)
  ) {
    return false;
  }
  const expectedLength = Math.ceil(width * height / 8);
  if (expectedLength > MAX_COLLISION_MAP_BYTES || solidBits.byteLength !== expectedLength) return false;
  const unusedBits = expectedLength * 8 - width * height;
  return unusedBits === 0 || (solidBits[expectedLength - 1] >> (8 - unusedBits)) === 0;
}

export class MyRoom extends Room<{ state: MyRoomState }> {
  maxClients = getRoomMaxClients();
  state = new MyRoomState();
  private readonly inputMasks = new Map<string, number>();
  private readonly previousInputMasks = new Map<string, number>();
  private readonly verticalVelocities = new Map<string, number>();
  private readonly groundedPlayers = new Set<string>();
  private readonly spawnedPlayers = new Set<string>();
  private readonly mobs = new Map<number, Mob>();
  private readonly lastAttacks = new Map<string, number>();
  private readonly pendingWeaponChoices = new Map<string, Set<string>>();
  private readonly pendingUpgradeChoices = new Map<string, Set<string>>();
  private readonly progressionQueues = new Map<string, ProgressionEvent[]>();
  private readonly upgradeRanks = new Map<string, Map<string, number>>();
  private nextMobId = 1;
  private mobsSpawned = false;
  private collisionMap: CollisionMap | null = null;

  messages = {
    ping: (client: Client, timestamp: unknown) => {
      client.send("ping", timestamp);
    },
    setName: (client: Client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof message !== "object" || message === null || !("name" in message)) return;
      if (typeof message.name !== "string") {
        client.send("error", { message: "Player name must be a string." });
        return;
      }
      player.name = message.name.trim().slice(0, 25) || client.sessionId;
    },
    moveInput: (client: Client, message: unknown) => {
      if (!isMoveInput(message)) {
        client.send("error", { message: "Movement input mask must be an integer from 0 to 63." });
        return;
      }
      this.inputMasks.set(client.sessionId, message.mask);
    },
    mapCollision: (client: Client, message: unknown) => {
      if (!isCollisionMapMessage(message)) {
        client.send("error", { message: "Collision map data is invalid." });
        return;
      }

      if (this.collisionMap === null) {
        const solids = new Map<number, SolidTile>();
        for (let index = 0; index < message.width * message.height; index++) {
          if ((message.solidBits[index >> 3] & (1 << (index & 7))) === 0) continue;
          const column = index % message.width;
          const row = Math.floor(index / message.width);
          solids.set(index, {
            left: column * 100,
            right: (column + 1) * 100,
            top: row * 90 + message.topOffset,
            bottom: (row + 1) * 90,
            topOffset: message.topOffset,
          });
        }
        this.collisionMap = {
          width: message.width,
          height: message.height,
          topOffset: message.topOffset,
          solids,
        };
        const spawn = this.findSpawnPoint();
        if (!spawn) {
          this.collisionMap = null;
          client.send("error", { message: "Map has no clear position for a player." });
          return;
        }
        for (const [sessionId, player] of this.state.players) {
          if (this.spawnedPlayers.has(sessionId)) continue;
          player.x = spawn.x;
          player.y = spawn.y;
          this.verticalVelocities.set(sessionId, 0);
          this.spawnedPlayers.add(sessionId);
          if (this.isGroundedAt(spawn.x, spawn.y)) this.groundedPlayers.add(sessionId);
          else this.groundedPlayers.delete(sessionId);
        }
        this.spawnMobs(spawn);
      } else if (!this.matchesCollisionMap(message)) {
        client.send("error", { message: "All clients in a room must use the same map layout." });
      }
    },
    upgradeWeapon: (client: Client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      const offered = this.pendingWeaponChoices.get(client.sessionId);
      if (typeof message !== "string" || !offered?.has(message)) {
        client.send("error", { message: "Choose one of the currently offered weapons." });
        return;
      }
      player.weapon = message;
      this.pendingWeaponChoices.delete(client.sessionId);
      this.sendNextProgression(client, player);
    },
    upgraded: (client: Client, message: unknown) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || typeof message !== "object" || message === null || !("type" in message)) return;
      const id = message.type;
      const offered = this.pendingUpgradeChoices.get(client.sessionId);
      if (typeof id !== "string" || !offered?.has(id)) {
        client.send("error", { message: "Choose one of the currently offered upgrades." });
        return;
      }
      this.pendingUpgradeChoices.delete(client.sessionId);
      const ranks = this.upgradeRanks.get(client.sessionId) ?? new Map<string, number>();
      const rank = (ranks.get(id) ?? 0) + 1;
      ranks.set(id, rank);
      this.upgradeRanks.set(client.sessionId, ranks);
      if (id === "s") player.speedLevel++;
      if (id === "jump") player.jumpLevel++;
      if (id === "dash") player.dashLevel++;
      this.sendNextProgression(client, player);
    },
    attack: (client: Client, message: unknown) => {
      if (!isAttackMessage(message)) {
        client.send("error", { message: "Attack aim must contain a non-zero finite direction." });
        return;
      }
      this.attackMob(client, message);
    },
    startGame: (client: Client) => {
      const player = this.state.players.get(client.sessionId);
      if (!player) return;
      if (player.weapon === "NoWeapon") {
        const choices = new Set<string>(STARTER_WEAPONS);
        this.pendingWeaponChoices.set(client.sessionId, choices);
        client.send("weapon", [getWeaponOptions(STARTER_WEAPONS), player.level]);
      } else {
        this.sendNextProgression(client, player);
      }
      for (const mob of this.mobs.values()) this.sendMob(client, mob);
    },
  };

  onCreate() {
    this.setSimulationInterval(() => {
      if (!this.collisionMap) return;
      for (const [sessionId, player] of this.state.players) {
        const mask = this.inputMasks.get(sessionId) ?? 0;
        const previousMask = this.previousInputMasks.get(sessionId) ?? 0;
        let velocityY = this.verticalVelocities.get(sessionId) ?? 0;

        if ((mask & 2) !== 0 && (previousMask & 2) === 0 && this.groundedPlayers.has(sessionId)) {
          velocityY = -45.5 - player.jumpLevel * 2.5;
          this.groundedPlayers.delete(sessionId);
        }
        this.previousInputMasks.set(sessionId, mask);

        const horizontal = Number(Boolean(mask & 16)) - Number(Boolean(mask & 4));
        this.moveHorizontally(player, horizontal * (8 + player.speedLevel));
        if ((mask & 32) !== 0 && (previousMask & 32) === 0) {
          const dashDirection = horizontal || player.facing;
          this.moveHorizontally(player, dashDirection * (40 + player.dashLevel * 8));
        }

        velocityY = Math.min(velocityY + 4, 26);
        this.groundedPlayers.delete(sessionId);
        this.verticalVelocities.set(sessionId, this.moveVertically(sessionId, player, velocityY));
      }
    }, 50);
  }

  private spawnMobs(spawn: { x: number; y: number }) {
    if (this.mobsSpawned || !this.collisionMap) return;
    this.mobsSpawned = true;
    for (const offset of MOB_SPAWN_OFFSETS) {
      const x = Math.max(PLAYER_RADIUS, Math.min(this.collisionMap!.width * 100 - PLAYER_RADIUS, spawn.x + offset));
      const y = spawn.y + MOB_RADIUS;
      if (!this.isMobSpawnClear(x, y)) continue;
      if ([...this.mobs.values()].some((mob) => Math.abs(mob.x - x) < 70)) continue;
      const mob = { id: this.nextMobId++, x, y, hp: MOB_MAX_HP, maxHp: MOB_MAX_HP };
      this.mobs.set(mob.id, mob);
      this.broadcastMob(mob);
    }
  }

  private sendMob(client: Client, mob: Mob) {
    client.send("m", [0, mob.id, MOB_TYPE]);
    client.send("m", [2, mob.id, "x", mob.x]);
    client.send("m", [2, mob.id, "y", mob.y]);
    client.send("m", [2, mob.id, "hp", Math.ceil(mob.hp / mob.maxHp * 100)]);
  }

  private broadcastMob(mob: Mob) {
    this.broadcast("m", [0, mob.id, MOB_TYPE]);
    this.broadcast("m", [2, mob.id, "x", mob.x]);
    this.broadcast("m", [2, mob.id, "y", mob.y]);
    this.broadcast("m", [2, mob.id, "hp", Math.ceil(mob.hp / mob.maxHp * 100)]);
  }

  private attackMob(client: Client, aim: AttackMessage) {
    const player = this.state.players.get(client.sessionId);
    if (!player || player.weapon === "NoWeapon") return;
    const now = Date.now();
    if (now - (this.lastAttacks.get(client.sessionId) ?? 0) < ATTACK_COOLDOWN_MS) return;
    this.lastAttacks.set(client.sessionId, now);

    const aimLength = Math.hypot(aim.x, aim.y);
    const aimX = aim.x / aimLength;
    const aimY = aim.y / aimLength;
    const weaponInfo = getWeaponInfo(player.weapon);
    if (!weaponInfo) return;
    const ranged = weaponInfo.root !== "Swordsman";
    const range = (ranged ? 500 : 150) + weaponInfo.tier * 45;
    const ranks = this.upgradeRanks.get(client.sessionId);
    const damage = 10 + weaponInfo.tier * 3 + (ranks?.get("mobdmg") ?? 0) * 3;

    const target = [...this.mobs.values()]
      .map((mob) => {
        const dx = mob.x - player.x;
        const dy = mob.y - player.y;
        const distance = Math.hypot(dx, dy);
        const aimDot = distance === 0 ? 1 : (dx * aimX + dy * aimY) / distance;
        return { mob, distance, aimDot };
      })
      .filter(({ mob, distance, aimDot }) =>
        distance <= range &&
        aimDot >= 0.75 &&
        this.hasLineOfSight(player.x, player.y, mob.x, mob.y)
      )
      .sort((a, b) => a.distance - b.distance)[0]?.mob;
    if (!target) return;

    target.hp = Math.max(0, target.hp - damage);
    if (target.hp > 0) {
      this.broadcast("m", [2, target.id, "hp", Math.ceil(target.hp / target.maxHp * 100)]);
      return;
    }

    this.mobs.delete(target.id);
    this.broadcast("m", [1, target.id]);
    player.kills++;
    const wisdomBonus = 1 + (ranks?.get("wisdom") ?? 0) * 0.1;
    this.awardXp(client, player, Math.round(MOB_XP * wisdomBonus));
    this.clock.setTimeout(() => this.respawnMob(target.x, target.y), 2500);
  }

  private hasLineOfSight(startX: number, startY: number, endX: number, endY: number) {
    const distance = Math.hypot(endX - startX, endY - startY);
    const steps = Math.ceil(distance / 20);
    for (let step = 1; step < steps; step++) {
      const progress = step / steps;
      const x = startX + (endX - startX) * progress;
      const y = startY + (endY - startY) * progress;
      if (this.nearbySolidTiles(x, y).some((tile) =>
        x > tile.left && x < tile.right && y > tile.top && y < tile.bottom
      )) return false;
    }
    return true;
  }

  private respawnMob(x: number, y: number) {
    if (this.state.players.size === 0 || !this.isMobSpawnClear(x, y)) return;
    const mob = { id: this.nextMobId++, x, y, hp: MOB_MAX_HP, maxHp: MOB_MAX_HP };
    this.mobs.set(mob.id, mob);
    this.broadcastMob(mob);
  }

  private awardXp(client: Client, player: Player, amount: number) {
    player.xp += amount;
    const queue = this.progressionQueues.get(client.sessionId) ?? [];
    while (player.level < 100 && player.xp >= (player.level + 1) ** 3) {
      player.level++;
      if (WEAPON_UPGRADE_LEVELS.has(player.level)) {
        if (getNextWeaponNames(player.weapon).length > 0) {
          queue.push({ kind: "weapon", level: player.level });
        }
        continue;
      }
      const options = getUpgradeChoices(
        player.level,
        this.upgradeRanks.get(client.sessionId) ?? new Map<string, number>()
      );
      if (options.length > 0) queue.push({ kind: "upgrade", level: player.level, options });
    }
    this.progressionQueues.set(client.sessionId, queue);
    this.sendNextProgression(client, player);
  }

  private sendNextProgression(client: Client, player: Player) {
    if (this.pendingWeaponChoices.has(client.sessionId) || this.pendingUpgradeChoices.has(client.sessionId)) return;
    const event = this.progressionQueues.get(client.sessionId)?.shift();
    if (!event) return;

    if (event.kind === "weapon") {
      const names = getNextWeaponNames(player.weapon);
      if (names.length === 0) {
        this.sendNextProgression(client, player);
        return;
      }
      this.pendingWeaponChoices.set(client.sessionId, new Set(names));
      client.send("weapon", [getWeaponOptions(names), event.level]);
      return;
    }

    this.pendingUpgradeChoices.set(
      client.sessionId,
      new Set(event.options.map((option) => option.id))
    );
    client.send("upgrade", [event.options, event.level]);
  }

  private moveHorizontally(player: Player, amount: number) {
    const map = this.collisionMap;
    if (!map || amount === 0) return;
    player.facing = amount > 0 ? 1 : -1;
    const nextX = Math.max(PLAYER_RADIUS, Math.min(map.width * 100 - PLAYER_RADIUS, player.x + amount));
    player.x = nextX;

    let resolvedX = player.x;
    for (const tile of this.nearbySolidTiles(player.x, player.y)) {
      if (!this.overlaps(player.x, player.y, tile.left, tile.right, tile.top, tile.bottom)) continue;
      resolvedX = amount > 0
        ? Math.min(resolvedX, tile.left - PLAYER_RADIUS - 1)
        : Math.max(resolvedX, tile.right + PLAYER_RADIUS + 1);
    }
    player.x = Math.max(PLAYER_RADIUS, Math.min(map.width * 100 - PLAYER_RADIUS, resolvedX));
  }

  private moveVertically(sessionId: string, player: Player, amount: number) {
    const map = this.collisionMap;
    if (!map) {
      player.y += amount;
      return amount;
    }

    player.y += amount;
    let resolvedY = player.y;
    let collidedVertically = false;
    const movingDown = amount > 0;
    for (const tile of this.nearbySolidTiles(player.x, player.y)) {
      if (!this.overlaps(player.x, player.y, tile.left, tile.right, tile.top, tile.bottom)) continue;
      if (amount > 0) {
        resolvedY = Math.min(resolvedY, tile.top - PLAYER_RADIUS - 1);
        collidedVertically = true;
      } else if (amount < 0) {
        resolvedY = Math.max(resolvedY, tile.bottom + PLAYER_RADIUS + 1);
        collidedVertically = true;
      }
    }
    player.y = resolvedY;
    if (collidedVertically) amount = 0;
    if (collidedVertically && movingDown) {
      this.groundedPlayers.add(sessionId);
    }

    const worldHeight = map.height * 90;
    if (player.y > worldHeight - PLAYER_RADIUS) {
      player.y = worldHeight - PLAYER_RADIUS;
      this.groundedPlayers.add(sessionId);
    } else if (player.y < PLAYER_RADIUS) {
      player.y = PLAYER_RADIUS;
    }

    return this.groundedPlayers.has(sessionId) ? 0 : amount;
  }

  private nearbySolidTiles(x: number, y: number): SolidTile[] {
    const map = this.collisionMap;
    if (!map) return [];
    const minColumn = Math.max(0, Math.floor((x - PLAYER_RADIUS) / 100) - 1);
    const maxColumn = Math.min(map.width - 1, Math.floor((x + PLAYER_RADIUS) / 100));
    const minRow = Math.max(0, Math.floor((y - PLAYER_RADIUS) / 90) - 1);
    const maxRow = Math.min(map.height - 1, Math.floor((y + PLAYER_RADIUS) / 90));
    const nearby: SolidTile[] = [];

    for (let row = minRow; row <= maxRow; row++) {
      for (let column = minColumn; column <= maxColumn; column++) {
        const tile = map.solids.get(row * map.width + column);
        if (tile) nearby.push(tile);
      }
    }
    return nearby;
  }

  private overlaps(x: number, y: number, left: number, right: number, top: number, bottom: number) {
    return (
      x + PLAYER_RADIUS > left &&
      x - PLAYER_RADIUS < right &&
      y + PLAYER_RADIUS > top &&
      y - PLAYER_RADIUS < bottom
    );
  }

  private isSpawnClear(x: number, y: number) {
    const map = this.collisionMap;
    if (!map || x < PLAYER_RADIUS || y < PLAYER_RADIUS || x > map.width * 100 - PLAYER_RADIUS || y > map.height * 90 - PLAYER_RADIUS) {
      return false;
    }
    return this.nearbySolidTiles(x, y).every((tile) =>
      !this.overlaps(x, y, tile.left, tile.right, tile.top, tile.bottom)
    );
  }

  private isMobSpawnClear(x: number, y: number) {
    const map = this.collisionMap;
    if (!map || x < MOB_RADIUS || y < MOB_RADIUS ||
        x > map.width * 100 - MOB_RADIUS || y > map.height * 90 - MOB_RADIUS) {
      return false;
    }
    return this.nearbySolidTiles(x, y).every((tile) =>
      x + MOB_RADIUS <= tile.left ||
      x - MOB_RADIUS >= tile.right ||
      y + MOB_RADIUS <= tile.top ||
      y - MOB_RADIUS >= tile.bottom
    );
  }

  private isGroundedAt(x: number, y: number) {
    const map = this.collisionMap;
    if (!map) return false;
    if (y >= map.height * 90 - PLAYER_RADIUS) return true;
    const feet = y + PLAYER_RADIUS;
    return this.nearbySolidTiles(x, y + 1).some((tile) =>
      tile.left < x + PLAYER_RADIUS &&
      tile.right > x - PLAYER_RADIUS &&
      tile.top >= feet &&
      tile.top <= feet + 2
    );
  }

  private matchesCollisionMap(message: CollisionMapMessage) {
    const map = this.collisionMap;
    if (!map || map.width !== message.width || map.height !== message.height ||
        map.topOffset !== message.topOffset) return false;
    for (let index = 0; index < message.width * message.height; index++) {
      const isSolid = (message.solidBits[index >> 3] & (1 << (index & 7))) !== 0;
      if (map.solids.has(index) !== isSolid) return false;
    }
    return true;
  }

  private findSpawnPoint() {
    const map = this.collisionMap;
    if (!map) return DEFAULT_SPAWN;

    let bestSpawn: { x: number; y: number } | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const tile of map.solids.values()) {
      const spawn = {
        x: tile.left + 50,
        y: tile.top - PLAYER_RADIUS - 1,
      };
      if (!this.isSpawnClear(spawn.x, spawn.y)) continue;
      const distance = (spawn.x - DEFAULT_SPAWN.x) ** 2 + (spawn.y - DEFAULT_SPAWN.y) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestSpawn = spawn;
      }
    }

    if (bestSpawn) return bestSpawn;

    const defaultSpawn = {
      x: Math.max(PLAYER_RADIUS, Math.min(map.width * 100 - PLAYER_RADIUS, DEFAULT_SPAWN.x)),
      y: Math.max(PLAYER_RADIUS, Math.min(map.height * 90 - PLAYER_RADIUS, DEFAULT_SPAWN.y)),
    };
    if (this.isSpawnClear(defaultSpawn.x, defaultSpawn.y)) return defaultSpawn;

    let clearSpawn: { x: number; y: number } | null = null;
    let clearDistance = Number.POSITIVE_INFINITY;
    for (let y = PLAYER_RADIUS; y <= map.height * 90 - PLAYER_RADIUS; y += PLAYER_RADIUS) {
      for (let x = PLAYER_RADIUS; x <= map.width * 100 - PLAYER_RADIUS; x += PLAYER_RADIUS) {
        if (!this.isSpawnClear(x, y)) continue;
        const distance = (x - DEFAULT_SPAWN.x) ** 2 + (y - DEFAULT_SPAWN.y) ** 2;
        if (distance < clearDistance) {
          clearDistance = distance;
          clearSpawn = { x, y };
        }
      }
    }
    return clearSpawn;
  }

  onJoin(client: Client) {
    const spawn = this.collisionMap ? this.findSpawnPoint() : DEFAULT_SPAWN;
    this.state.players.set(
      client.sessionId,
      Object.assign(new Player(), {
        name: client.sessionId,
        x: spawn.x,
        y: spawn.y,
        weapon: "NoWeapon",
      })
    );
    if (this.collisionMap) {
      this.spawnedPlayers.add(client.sessionId);
      if (this.isGroundedAt(spawn.x, spawn.y)) this.groundedPlayers.add(client.sessionId);
    }
  }

  onLeave(client: Client, _code: CloseCode) {
    this.inputMasks.delete(client.sessionId);
    this.previousInputMasks.delete(client.sessionId);
    this.verticalVelocities.delete(client.sessionId);
    this.groundedPlayers.delete(client.sessionId);
    this.spawnedPlayers.delete(client.sessionId);
    this.lastAttacks.delete(client.sessionId);
    this.pendingWeaponChoices.delete(client.sessionId);
    this.pendingUpgradeChoices.delete(client.sessionId);
    this.progressionQueues.delete(client.sessionId);
    this.upgradeRanks.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
  }

  onDispose() {
    console.log("room", this.roomId, "disposing...");
  }
}
