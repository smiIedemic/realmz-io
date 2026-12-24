export const STARTER_WEAPONS = ["Swordsman", "Archer", "Magician"] as const;

const WEAPON_EVOLUTIONS: Record<string, string[]> = {
  Swordsman: ["Lancer", "Sabre", "Shield", "Paladin"],
  Lancer: ["Dragoon", "Spear", "Puncher"],
  Dragoon: ["Jouster", "Fang"],
  Spear: ["Spork"],
  Puncher: ["Slap Hand"],
  Sabre: ["Katana", "Scythe"],
  Katana: ["Excalibur", "Death Sabre"],
  Scythe: ["Berserker"],
  Shield: ["Mirror", "Umbrellar"],
  Mirror: ["Reflector", "Chrome Orb"],
  Umbrellar: ["Storm Rider"],
  Paladin: ["Champion", "Giant"],
  Champion: ["Holy Hammer", "Slasher"],
  Giant: ["Behemoth"],
  Archer: ["Marksman", "Grenadier", "Gunner", "Shurikenier"],
  Marksman: ["Crossbower", "Winged Bow"],
  Crossbower: ["Sharpshooter"],
  "Winged Bow": ["Pulse Bow"],
  Grenadier: ["Bomber", "Blunderbuss", "Cake Cannon"],
  Bomber: ["Rocketeer", "Dynamiter"],
  Blunderbuss: ["Cannon"],
  "Cake Cannon": ["Cake Blaster"],
  Gunner: ["Sniper", "Shotgun", "Pistol"],
  Sniper: ["Railgun"],
  Shotgun: ["Boomstick"],
  Pistol: ["Gatling Gun"],
  Shurikenier: ["Boomeranger", "Knife Thrower"],
  Boomeranger: ["Solar Flare"],
  "Knife Thrower": ["Assassin"],
  Magician: ["Charge Blaster", "Sorcerer", "Aura Shield"],
  "Charge Blaster": ["Star Blaster", "Alchemist"],
  "Star Blaster": ["Pulse Gun", "Spanomancer", "Meteor Staff"],
  Alchemist: ["Flower Mage"],
  Sorcerer: ["Fire Caster", "Frost Staff", "Spitter"],
  "Fire Caster": ["Infernal Mage", "Flamethrower"],
  "Frost Staff": ["Blizzard Staff", "Whirlpooler"],
  Spitter: ["Fume Breather", "Clipper"],
  "Aura Shield": ["Aura Monk", "Rune Wizard", "Zen Monk", "Plasma Dagger"],
  "Aura Monk": ["Aura Master"],
  "Rune Wizard": ["Cyber Blaster"],
  "Zen Monk": ["Orb Sage"],
  "Plasma Dagger": ["Plasma Spear", "Executor"],
};

const WEAPON_INFO = new Map<string, { root: string; tier: number }>();
function indexWeaponTree(weapon: string, root: string, tier: number) {
  WEAPON_INFO.set(weapon, { root, tier });
  for (const next of WEAPON_EVOLUTIONS[weapon] ?? []) {
    indexWeaponTree(next, root, tier + 1);
  }
}
for (const starter of STARTER_WEAPONS) indexWeaponTree(starter, starter, 0);

export function getWeaponOptions(names: readonly string[]) {
  return names.map((name) => {
    const next = WEAPON_EVOLUTIONS[name] ?? [];
    return { name, next, evolutionCount: next.length };
  });
}

export function getNextWeaponNames(weapon: string) {
  return WEAPON_EVOLUTIONS[weapon] ?? [];
}

export function getWeaponInfo(weapon: string) {
  return WEAPON_INFO.get(weapon);
}

export type UpgradeChoice = { id: string; name: string };

const UPGRADE_LEVELS: Record<number, string[]> = {
  2: ["s", "jump", "dash"],
  5: ["armor", "regen", "hp"],
  8: ["s", "jump", "dash"],
  11: ["extrajump"],
  14: ["wisdom", "mobdmg"],
  17: ["s", "jump", "dash"],
  20: ["wisdom", "mobdmg", "mobresistance"],
  24: ["extrajump", "small", "big", "swim"],
  27: ["s", "jump", "dash"],
  30: ["armor", "regen", "hp"],
  32: ["wisdom", "mobdmg", "mobresistance"],
  34: ["rocketdash", "rocketjump"],
  37: ["s", "jump", "dash"],
  39: ["chaindash", "mobblock", "hydration"],
  42: ["wisdom", "mobdmg", "mobresistance"],
  45: ["armor", "regen", "hp"],
  49: ["extrajump", "unstop", "tidal", "pullback"],
  52: ["ninjamode", "longdash", "pressure", "teleport_dash"],
  55: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  58: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  61: ["armor", "regen", "hp"],
  64: ["airplat"],
  67: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  71: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  75: ["armor", "regen", "hp"],
  79: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  83: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  87: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  91: ["armor", "regen", "hp"],
  95: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  99: ["s", "jump", "dash", "wisdom", "mobdmg", "mobresistance"],
  100: ["brute", "feather", "wings", "heavy", "none"],
};

const UPGRADE_NAMES: Record<string, string[]> = {
  s: ["Basic Speed I", "Basic Speed II", "Basic Speed III", "Medium Speed I", "Medium Speed II", "Advanced Speed"],
  jump: ["Basic Jump I", "Basic Jump II", "Basic Jump III", "Medium Jump I", "Medium Jump II", "Advanced Jump"],
  dash: ["Basic Dash I", "Basic Dash II", "Basic Dash III", "Medium Dash I", "Medium Dash II", "Advanced Dash"],
  hp: ["Extra Health I", "Extra Health II", "Extra Health III"],
  wisdom: ["Wisdom I", "Wisdom II", "Wisdom III"],
  mobdmg: ["Monster Slayer I", "Monster Slayer II", "Monster Slayer III", "Monster Slayer IV"],
  chaindash: ["Chain Dash"],
  extrajump: ["Extra Jump I", "Extra Jump II", "Extra Jump III"],
  regen: ["Regen I", "Regen II", "Regen III"],
  airplat: ["Air Platform"],
  ninjamode: ["Ninja Mode"],
  mobblock: ["Mob Blocker"],
  unstop: ["Unstoppable"],
  rocketjump: ["Rocket Jump"],
  rocketdash: ["Rocket Dash"],
  shadowdodge: ["Shadow Dodge"],
  big: ["Big"],
  small: ["Small"],
  heavy: ["Heavy"],
  lava: ["Lava Gear"],
  brute: ["Brute"],
  feather: ["Feather"],
  wings: ["Wings"],
  none: ["None"],
  swim: ["Fins"],
  hydration: ["Hydration"],
  tidal: ["Tidal Jump"],
  armor: ["Basic Armor", "Medium Armor", "Advanced Armor"],
  pullback: ["Pullback"],
  longdash: ["Long Dash"],
  pressure: ["Pressure Armor"],
  mobresistance: ["Mob Resistance"],
  teleport_dash: ["Quantum Boots"],
};

export function getUpgradeChoices(level: number, ranks: Map<string, number>): UpgradeChoice[] {
  return (UPGRADE_LEVELS[level] ?? []).flatMap((id) => {
    const name = UPGRADE_NAMES[id]?.[ranks.get(id) ?? 0];
    return name ? [{ id, name }] : [];
  });
}
