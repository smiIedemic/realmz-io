import assert from "assert";
import { ColyseusTestServer, boot } from "@colyseus/testing";

import appConfig from "../src/app.config.js";
import { MyRoomState } from "../src/rooms/schema/MyRoomState.js";

function collisionMapMessage(width: number, height: number, solidIndices: number[]) {
  const solidBits = new Uint8Array(Math.ceil(width * height / 8));
  for (const index of solidIndices) {
    solidBits[index >> 3] |= 1 << (index & 7);
  }
  return { width, height, topOffset: 10, solidBits };
}

describe("my_room", () => {
  let colyseus: ColyseusTestServer<typeof appConfig>;

  before(async () => colyseus = await boot(appConfig));
  after(async () => colyseus.shutdown());

  beforeEach(async () => {
    await colyseus.cleanup();
  });

  it("synchronizes joining players and movement", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client1 = await colyseus.connectTo(room);
    client1.onMessage("m", () => {});

    assert.strictEqual(client1.sessionId, room.clients[0].sessionId);
    const joiningPlayer = client1.state.players.get(client1.sessionId);
    assert.strictEqual(joiningPlayer?.name, client1.sessionId);
    assert.strictEqual(joiningPlayer?.x, 2000);
    assert.ok(joiningPlayer && joiningPlayer.y >= 1000);
    assert.strictEqual(joiningPlayer?.facing, 1);
    assert.strictEqual(joiningPlayer?.weapon, "NoWeapon");

    const secondPlayerAdded = new Promise<void>((resolve) => {
      client1.onStateChange((state) => {
        if (state.players.size === 2) resolve();
      });
    });
    const client2 = await colyseus.connectTo(room);
    client2.onMessage("m", () => {});
    await secondPlayerAdded;
    assert.strictEqual(client2.state.players.size, 2);

    client1.send("mapCollision", collisionMapMessage(85, 105, []));
    const movementApplied = new Promise<void>((resolve) => {
      client1.onStateChange((state) => {
        if (state.players.get(client1.sessionId)?.x === 2008) resolve();
      });
    });
    client1.send("moveInput", { mask: 16 });
    await movementApplied;

    assert.strictEqual(client1.state.players.get(client1.sessionId)?.x, 2008);
    assert.strictEqual(client1.state.players.get(client1.sessionId)?.facing, 1);

    const facingLeft = new Promise<void>((resolve) => {
      client1.onStateChange((state) => {
        if (state.players.get(client1.sessionId)?.facing === -1) resolve();
      });
    });
    client1.send("moveInput", { mask: 4 });
    await facingLeft;
    assert.strictEqual(client1.state.players.get(client1.sessionId)?.facing, -1);
  });

  it("disconnects clients that try to set their own position", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    const disconnected = new Promise<number>((resolve) => {
      client.onLeave((code) => resolve(code));
    });

    client.send("move", { x: 100, y: 100 });

    assert.notStrictEqual(await disconnected, 1000);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(room.clients.length, 0);
  });

  it("applies gravity and lands players on map solids", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    client.onMessage("m", () => {});
    const landed = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        const player = state.players.get(client.sessionId);
        if (player?.x === 50 && player.y === 160) resolve();
      });
    });

    client.send("mapCollision", collisionMapMessage(2, 3, [4]));
    await landed;
    await new Promise((resolve) => setTimeout(resolve, 150));

    assert.strictEqual(client.state.players.get(client.sessionId)?.y, 160);

    const jumped = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        const player = state.players.get(client.sessionId);
        if (player && player.y < 160) resolve();
      });
    });
    client.send("moveInput", { mask: 2 });
    await jumped;
    assert.ok(client.state.players.get(client.sessionId)!.y < 160);
  });

  it("waits for the static collision map before applying gravity", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    client.onMessage("m", () => {});
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.strictEqual(client.state.players.get(client.sessionId)?.y, 1000);

    const falling = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        if ((state.players.get(client.sessionId)?.y ?? 1000) > 1000) resolve();
      });
    });
    client.send("mapCollision", collisionMapMessage(85, 105, []));
    await falling;
    assert.ok(client.state.players.get(client.sessionId)!.y > 1000);
  });

  it("finds a clear spawn when the default position is embedded in tiles", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    client.onMessage("m", () => {});
    const safeSpawn = new Promise<{ x: number; y: number }>((resolve) => {
      client.onStateChange((state) => {
        const player = state.players.get(client.sessionId);
        if (player && player.y - 29 >= 1080) resolve({ x: player.x, y: player.y });
      });
    });
    const solids: number[] = [];
    for (let row = 0; row < 12; row++) {
      for (let column = 0; column < 25; column++) {
        solids.push(row * 25 + column);
      }
    }

    client.send("mapCollision", collisionMapMessage(25, 15, solids));
    const spawn = await safeSpawn;

    assert.ok(spawn.x >= 29 && spawn.x <= 25 * 100 - 29);
    assert.ok(spawn.y - 29 >= 1080);
  });

  it("offers starter weapons and accepts the selected weapon", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    const weaponOptions = new Promise<unknown>((resolve) => {
      client.onMessage("weapon", resolve);
    });

    client.send("startGame");
    assert.deepStrictEqual(await weaponOptions, [
      [
        { name: "Swordsman", next: ["Lancer", "Sabre", "Shield", "Paladin"], evolutionCount: 4 },
        { name: "Archer", next: ["Marksman", "Grenadier", "Gunner", "Shurikenier"], evolutionCount: 4 },
        { name: "Magician", next: ["Charge Blaster", "Sorcerer", "Aura Shield"], evolutionCount: 3 },
      ],
      0,
    ]);

    const weaponSelected = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        if (state.players.get(client.sessionId)?.weapon === "Archer") resolve();
      });
    });
    client.send("upgradeWeapon", "Archer");
    await weaponSelected;
    assert.strictEqual(client.state.players.get(client.sessionId)?.weapon, "Archer");
  });

  it("awards PvE XP and offers the scheduled player upgrade", async () => {
    const room = await colyseus.createRoom<MyRoomState>("my_room", {});
    const client = await colyseus.connectTo(room);
    const weaponOptions = new Promise<unknown>((resolve) => {
      client.onMessage("weapon", resolve);
    });
    client.send("startGame");
    await weaponOptions;

    const weaponSelected = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        if (state.players.get(client.sessionId)?.weapon === "Swordsman") resolve();
      });
    });
    client.send("upgradeWeapon", "Swordsman");
    await weaponSelected;

    const mobSpawned = new Promise<void>((resolve) => {
      client.onMessage("m", (message: unknown) => {
        if (Array.isArray(message) && message[0] === 0 && message[2] === 4) resolve();
      });
    });
    const levelUpOffer = new Promise<unknown>((resolve) => {
      client.onMessage("upgrade", resolve);
    });
    client.send("mapCollision", collisionMapMessage(
      85,
      105,
      Array.from({ length: 6 }, (_, index) => 12 * 85 + 18 + index)
    ));
    await mobSpawned;

    const xpAwarded = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        if ((state.players.get(client.sessionId)?.xp ?? 0) >= 30) resolve();
      });
    });
    client.send("attack", { x: 1, y: 0 });
    await new Promise((resolve) => setTimeout(resolve, 350));
    client.send("attack", { x: 1, y: 0 });
    await xpAwarded;

    assert.strictEqual(client.state.players.get(client.sessionId)?.level, 3);
    const offer = await levelUpOffer as [Array<{ id: string; name: string }>, number];
    assert.strictEqual(offer[1], 2);
    assert.deepStrictEqual(offer[0].map(({ id }) => id), ["s", "jump", "dash"]);

    const speedApplied = new Promise<void>((resolve) => {
      client.onStateChange((state) => {
        if (state.players.get(client.sessionId)?.speedLevel === 1) resolve();
      });
    });
    client.send("upgraded", { type: "s" });
    await speedApplied;
  });
});
