const PORTAL_ALIASES = {
  o3: ["oryx's sanctuary", "sanctuary", "o3"],
  wc: ["wine cellar", "oryx"],
  shatts: ["the shatters", "shatters"],
  lh: ["lost halls", "marble", "void", "cultist"],
  void: ["the void", "void"],
  cult: ["cultist hideout", "cult"],
  mv: ["moonlight village", "moonlight"],
  fungal: ["fungal cavern"],
  crystal: ["crystal cavern"],
  kog: ["kogbold steamworks", "kogbold"],
  nest: ["the nest", "nest"],
};

const SKIP_SAFE_PORTALS = [
  "vault",
  "guild hall",
  "cloth bazaar",
  "grand bazaar",
  "left bazaar",
  "right bazaar",
  "bazaar",
  "daily quest",
  "daily login",
  "pet yard",
  "petyard",
  "tinkerer",
  "wardrobe",
  "arena",
  "tutorial",
  "training",
  "nexus",
];

function parseFilterTokens(csv) {
  const raw = String(csv || "all").trim().toLowerCase();
  if (!raw || raw === "all" || raw === "*") return [];
  const tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const expanded = [];
  for (const tok of tokens) {
    expanded.push(tok);
    if (PORTAL_ALIASES[tok]) {
      for (const a of PORTAL_ALIASES[tok]) expanded.push(a);
    }
  }
  return expanded;
}

function isServicePortal(name) {
  const norm = String(name || "").toLowerCase().replace(/[._]/g, " ");
  return SKIP_SAFE_PORTALS.some((k) => norm.includes(k));
}

function isRealmPortal(name) {
  const lower = String(name || "").toLowerCase();
  return (
    lower.includes("nexusportal.") ||
    /\(\d+\/85\)/.test(lower) ||
    lower.includes("realm of the mad god") ||
    lower.startsWith("realm portal") ||
    /\brealm\b/.test(lower)
  );
}

const TOGGLE_KEYWORDS = {
  dg_pirate_cave: ["pirate cave"],
  dg_forest_maze: ["forest maze"],
  dg_spider_den: ["spider den"],
  dg_forbidden_jungle: ["forbidden jungle"],
  dg_hive: ["the hive"],
  dg_ancient_ruins: ["ancient ruins"],
  dg_magic_woods: ["magic woods"],
  dg_sprite_world: ["sprite world"],
  dg_snake_pit: ["snake pit"],
  dg_undead_lair: ["undead lair"],
  dg_abyss: ["abyss of demons"],
  dg_sewers: ["toxic sewers"],
  dg_puppet: ["puppet master's theatre"],
  dg_mad_lab: ["mad lab"],
  dg_library: ["cursed library"],
  dg_candyland: ["candyland"],
  dg_cemetery: ["haunted cemetery"],
  dg_docks: ["deadwater docks"],
  dg_wlab: ["woodland labyrinth"],
  dg_cdepths: ["crawling depths"],
  dg_davy: ["davy jones"],
  dg_ice_cave: ["ice cave"],
  dg_ice_citadel: ["ice citadel"],
  dg_parasite: ["parasite chambers"],
  dg_mtemple: ["mountain temple"],
  dg_3d: ["third dimension"],
  dg_thicket: ["secluded thicket"],
  dg_htt: ["high tech terror"],
  dg_reef: ["cnidarian reef"],
  dg_encore: ["puppet master's encore"],
  dg_shaitan: ["lair of shaitan"],
  dg_lod: ["lair of draconis"],
  dg_tomb: ["tomb of the ancients"],
  dg_ot: ["ocean trench"],
  dg_wetlands: ["sulfurous wetlands"],
  dg_tavern: ["tavern"],
  dg_spectral: ["spectral penitentiary"],
  dg_primordial: ["primordial cavern"],
  dg_belladonna: ["belladonna"],
  dg_battle_nexus: ["battle for the nexus"],
  dg_workshop: ["santa's workshop"],
  dg_machine: ["the machine"],
  dg_nest: ["the nest", "nest"],
  dg_fungal: ["fungal cavern"],
  dg_crystal: ["crystal cavern"],
  dg_lost_halls: ["lost halls"],
  dg_cult: ["cultist hideout"],
  dg_void: ["the void"],
  dg_kogbold: ["kogbold steamworks", "kogbold"],
  dg_moonlight: ["moonlight village"],
  dg_shatters: ["the shatters", "shatters"],
  dg_wc: ["wine cellar"],
  dg_o3: ["oryx's sanctuary", "sanctuary"],
};

function selectNexusPortal(portals, cfg) {
  const filters = parseFilterTokens(cfg.targetPortals);
  const toggleOnly = String(cfg.filterMode || "All Dungeons") === "Selected Toggles Only";
  const toggleTokens = [];
  if (toggleOnly) {
    for (const [k, kws] of Object.entries(TOGGLE_KEYWORDS)) {
      if (cfg[k]) toggleTokens.push(...kws);
    }
    for (const f of filters) toggleTokens.push(f);
  }
  const activeTokens = toggleOnly ? toggleTokens : filters;
  const minPlayers = Math.max(0, Number(cfg.portalMinPlayers ?? 0));
  const ignoreRealm = cfg.ignoreRealmPortals !== false;

  const eligible = portals.filter((p) => {
    const name = String(p.name || "");
    if (!name || isServicePortal(name)) return false;
    if (ignoreRealm && isRealmPortal(name)) return false;
    if ((p.playerCount ?? 0) < minPlayers) return false;
    if (toggleOnly && activeTokens.length === 0) return false;
    if (activeTokens.length > 0) {
      const lower = name.toLowerCase();
      if (!activeTokens.some((f) => lower.includes(f))) return false;
    }
    return true;
  });

  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    const pd = (b.playerCount ?? 0) - (a.playerCount ?? 0);
    if (pd !== 0) return pd;
    return (a.distance ?? 999) - (b.distance ?? 999);
  });
  return eligible[0];
}

function selectChainPortal(intel, cfg) {
  const candidates = (intel?.nextPortals ?? []).filter((p) => !isServicePortal(p.name) && !isRealmPortal(p.name));
  if (candidates.length === 0) return null;

  const strategy = String(cfg.chainStrategy || "Follow Group");
  if (strategy === "Void > Cult") {
    const v = candidates.find((p) => /void/i.test(p.name));
    if (v) return v;
    const c = candidates.find((p) => /cultist/i.test(p.name));
    if (c) return c;
  } else if (strategy === "Cult > Void") {
    const c = candidates.find((p) => /cultist/i.test(p.name));
    if (c) return c;
    const v = candidates.find((p) => /void/i.test(p.name));
    if (v) return v;
  } else if (strategy === "Closest Portal") {
    return [...candidates].sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999))[0];
  }

  // Default / "Follow Group": follow majority cluster standing at portal, else Sanctuary/Crystal/Void chain
  return [...candidates].sort((a, b) => {
    const pd = (b.playerCount ?? 0) - (a.playerCount ?? 0);
    if (pd !== 0) return pd;
    return (a.distance ?? 999) - (b.distance ?? 999);
  })[0];
}

function findPendingBag(Dank, maxDist = 14) {
  const bags = Dank.world.bags().filter((b) => {
    if ((b.distance ?? 999) > maxDist) return false;
    return Array.isArray(b.bagSlots) && b.bagSlots.some((id) => id > 0);
  });
  if (bags.length === 0) return null;

  // Prefer rarer bags (White/Orange/Red/Blue/Gold/Cyan/Soulbound) and closer distance
  const rarityWeight = (type) => {
    if ([0x50e, 0x6bc, 0x50f, 0x6bf, 0x6ac, 0x6c0].includes(type)) return 100; // White/Red/Orange
    if ([0x50b, 0x6be, 0x50c, 0x510].includes(type)) return 60; // Blue/Gold/Soulbound
    if ([0x509, 0x508].includes(type)) return 30; // Cyan/Egg
    return 10;
  };
  bags.sort((a, b) => {
    const rd = rarityWeight(b.objectType) - rarityWeight(a.objectType);
    if (rd !== 0) return rd;
    return (a.distance ?? 999) - (b.distance ?? 999);
  });
  return bags[0];
}

function findGroupAnchor(Dank, cfg) {
  const players = Dank.world.players();
  const selfId = Dank.self.objectId;
  const allies = players.filter((p) => (selfId > 0 ? p.objectId !== selfId : (p.distance ?? 0) > 0.25));
  if (allies.length === 0) return null;

  const leaderIgn = String(cfg.followLeaderIgn || "").trim().toLowerCase();
  if (leaderIgn) {
    const leader = allies.find((p) => String(p.name || "").toLowerCase() === leaderIgn);
    if (leader) return { x: leader.x, y: leader.y, name: leader.name, distance: leader.distance, count: allies.length };
  }

  // Pick player with the highest nearby ally density (follows main RL/crowd instead of a solo rusher/leech)
  let best = allies[0];
  let bestNeighbors = -1;
  for (const cand of allies) {
    let neighbors = 0;
    for (const other of allies) {
      const dx = cand.x - other.x, dy = cand.y - other.y;
      if (dx * dx + dy * dy <= 36) neighbors += 1;
    }
    if (neighbors > bestNeighbors || (neighbors === bestNeighbors && cand.distance < best.distance)) {
      bestNeighbors = neighbors;
      best = cand;
    }
  }
  return { x: best.x, y: best.y, name: best.name, distance: best.distance, count: allies.length };
}

function applyPhaseChoreography(Dank, intel, cfg, runtimeState) {
  if (cfg.usePhasePrediction === false) return;

  const wantAutoFire = !intel.pauseAutoFire;
  if (runtimeState.lastAutoFire !== wantAutoFire) {
    runtimeState.lastAutoFire = wantAutoFire;
    Dank.config.setAutoFire(wantAutoFire);
    if (!wantAutoFire) {
      Dank.ui.log(`[phase] ${intel.dungeonKind.toUpperCase()} ${intel.phase} -> pausing Auto-Fire`);
    }
  }

  const desiredLock = intel.lockId ?? 0;
  if (runtimeState.lastLockId !== desiredLock) {
    runtimeState.lastLockId = desiredLock;
    Dank.config.setPlugin("auto-dodge", "scriptEnemyLockId", desiredLock);
  }

  const nextScale = Number(intel.hitScale.toFixed(2));
  if (runtimeState.lastHitScale !== nextScale) {
    runtimeState.lastHitScale = nextScale;
    Dank.config.setPlugin("auto-dodge", "udodgeHitScale", nextScale);
  }

  const nextStandoff = Number(intel.standoffTiles.toFixed(1));
  if (runtimeState.lastStandoff !== nextStandoff) {
    runtimeState.lastStandoff = nextStandoff;
    Dank.config.setPlugin("auto-dodge", "udodgeEnemyStandoff", nextStandoff);
  }
}

export default {
  selectNexusPortal,
  selectChainPortal,
  findPendingBag,
  findGroupAnchor,
  applyPhaseChoreography,
};
