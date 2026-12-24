import { schema, t, type SchemaType } from "@colyseus/schema";

export const Player = schema({
  name: t.string().default(""),
  x: t.number().default(0),
  y: t.number().default(0),
  facing: t.number().default(1),
  weapon: t.string().default("Swordsman"),
  level: t.number().default(0),
  xp: t.number().default(0),
  kills: t.number().default(0),
  speedLevel: t.number().default(0),
  jumpLevel: t.number().default(0),
  dashLevel: t.number().default(0),
});
export type Player = SchemaType<typeof Player>;

export const MyRoomState = schema({
  players: t.map(Player),
});
export type MyRoomState = SchemaType<typeof MyRoomState>;
