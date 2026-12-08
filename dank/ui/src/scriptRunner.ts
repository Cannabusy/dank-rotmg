import { invoke } from "@tauri-apps/api/core";
import type { ScriptConfigState } from "./scriptConfig";

export interface ScriptChatMessage {
  tsMs: number;
  speaker: string;
  text: string;
}

export interface ScriptEntityInfo {
  objectId: number;
  objectType: number;
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  isPlayer: boolean;
  isPortal: boolean;
  effects: number;
  bagSlots: number[];
}

export interface ScriptPlayerInfo {
  objectId: number;
  name: string;
  className: string;
  level: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  mapName: string;
  x: number;
  y: number;
  effects?: number;
  effects2?: number;
  equipment?: number[];
  inventory?: number[];
  backpack?: number[];
  hasBackpack?: boolean;
  quickSlots?: Array<[number, number]>;
}

export interface ScriptWorldSnapshot {
  dllConnected: boolean;
  inSafeZone: boolean;
  player: ScriptPlayerInfo | null;
  questObjectId: number | null;
  mapWidth?: number;
  mapHeight?: number;
  entities: ScriptEntityInfo[];
  recentTexts: ScriptChatMessage[];
}

export interface ScriptSafetyConfig {
  guardHpPct: number;
  stopOnNexus: boolean;
  enforceSafeWalk: boolean;
}

export const DEFAULT_SCRIPT_SAFETY: ScriptSafetyConfig = {
  guardHpPct: 35,
  stopOnNexus: true,
  enforceSafeWalk: true,
};

export interface ScriptRunCallbacks {
  onLog: (line: string) => void;
  onStatus: (msg: string) => void;
  onDone: () => void;
}

const HP_CONSUMABLE_IDS = new Set<number>([
  2594, 2736, 2795, 1799, 3090, 2623, 3105,
  2836, 2837, 2838, 2839, 2632, 2633, 2689,
  3171, 3174, 3268, 3269, 3270, 3271, 3272, 3273, 3274, 3275,
  16874, 2868, 2870, 2872, 2874, 2876, 3163, 3164, 3265, 3267,
  9077, 10243, 10244, 48156, 48157, 48158, 48159, 28901, 48095, 23863, 44495,
]);

const MP_CONSUMABLE_IDS = new Set<number>([
  2595, 2781, 2796, 2640, 3109,
  2840, 2841, 2842, 2843, 2634, 2797, 2798, 3172, 3173,
]);

function normalizeQuickSlots(p: ScriptPlayerInfo | null): Array<{ itemId: number; qty: number }> {
  if (!p?.quickSlots) return [];
  return p.quickSlots.map((entry: any) =>
    Array.isArray(entry)
      ? { itemId: Number(entry[0] ?? -1), qty: Number(entry[1] ?? 0) }
      : { itemId: Number(entry?.itemId ?? -1), qty: Number(entry?.qty ?? 0) },
  );
}

function countConsumables(p: ScriptPlayerInfo | null, idSet: Set<number>, includeInv = true): number {
  if (!p) return 0;
  let total = 0;
  for (const qs of normalizeQuickSlots(p)) {
    if (qs.itemId > 0 && idSet.has(qs.itemId)) total += Math.max(0, qs.qty);
  }
  if (includeInv) {
    for (const id of p.inventory ?? []) {
      if (id > 0 && idSet.has(id)) total += 1;
    }
    if (p.hasBackpack) {
      for (const id of p.backpack ?? []) {
        if (id > 0 && idSet.has(id)) total += 1;
      }
    }
  }
  return total;
}

function countConsumableQuickslotSpace(p: ScriptPlayerInfo | null, idSet: Set<number>): number {
  if (!p) return 0;
  const slots = normalizeQuickSlots(p);
  let space = 0;
  let hasTyped = false;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.itemId > 0 && idSet.has(s.itemId)) {
      hasTyped = true;
      space += Math.max(0, 6 - s.qty);
    }
  }
  if (!hasTyped) {
    for (let i = 0; i < Math.min(2, slots.length); i++) {
      if (slots[i].itemId <= 0) space += 6;
    }
  }
  return space;
}

function dist2d(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function bagRarityFromType(t: number): string {
  if (t === 0x50c || t === 0x510) return "white";
  if (t === 0x6ac || t === 0x6c0) return "red";
  if (t === 0x50f || t === 0x6bf) return "orange";
  if (t === 0x50e || t === 0x6bc) return "gold";
  if (t === 0x50b || t === 0x6be) return "blue";
  if (t === 1289 || t === 1725) return "cyan";
  if (t === 1283 || t === 1722) return "purple";
  return "brown";
}

function wrapEntity(e: ScriptEntityInfo, px: number, py: number, questObjectId?: number | null) {
  const slots = Array.isArray(e.bagSlots) ? e.bagSlots : [];
  const items = slots
    .map((id, idx) => ({ slotIndex: idx, objectType: id, id }))
    .filter((it) => it.objectType > 0);
  const name = e.name || `0x${e.objectType.toString(16)}`;
  const isRealm = e.isPortal && (
    /realm of the mad god|glowing realm|\brealm\b|\(\d+\/85\)/i.test(name)
    || e.objectType === 0x0704
    || e.objectType === 0x070e
    || /^(medusa|beholder|djinn|cyclops|ogre|spider|scorpion|lizard|blob|flayer|siren|leviathan|ent|lich|phoenix|sphinx|hermit|cube|skull|ghost|kraken|oryx)\b/i.test(name)
  );
  const isBeacon = !e.isPlayer && !e.isPortal && /beacon/i.test(name);
  const isEventBoss = !e.isPlayer && !e.isPortal && e.maxHp > 0 && (
    (questObjectId != null && e.objectId === questObjectId)
    || e.maxHp >= 15000
  );
  const invulnOrStasis = (e.effects & (0x0180_0000 | 0x0020_0000)) !== 0;
  return {
    id: e.objectId,
    objectId: e.objectId,
    type: e.objectType,
    objectType: e.objectType,
    name,
    x: e.x,
    y: e.y,
    position: { x: e.x, y: e.y },
    hp: e.hp,
    maxHp: e.maxHp,
    isPlayer: e.isPlayer,
    isPortal: e.isPortal,
    isRealm,
    isEventBoss,
    objectClass: isBeacon ? "Beacon" : undefined,
    playerCount: 0,
    isTargetable: !e.isPlayer && !e.isPortal && e.maxHp > 0 && e.hp > 0 && !invulnOrStasis,
    effects: e.effects,
    bagSlots: slots,
    items,
    rarity: bagRarityFromType(e.objectType),
    distance: dist2d(px, py, e.x, e.y),
  };
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, Math.max(0, ms));
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Create the native DankRealm Script SDK (`Dank`) AND a backwards-compatible
 * `RealmEngine` shim, both protected by rate-limits and safety guards.
 */
export function createDankRuntime(
  getSnap: () => ScriptWorldSnapshot,
  cb: ScriptRunCallbacks,
  signal: AbortSignal,
  scriptConfig?: ScriptConfigState,
) {
  let lastMap = "";
  let lastWalkAt = 0;
  let lastWalkTarget: { x: number; y: number } | null = null;
  let lastTpAt = 0;
  let lastEnterAt = 0;
  let lastCmdAt = 0;
  const mapHandlers: Array<(name: string) => void> = [];
  const bagHandlers: Array<(bag: any) => void> = [];
  const portalHandlers: Array<(portal: any) => void> = [];
  const questHandlers: Array<(quest: any) => void> = [];
  const navHandlers: Array<(status: any) => void> = [];
  const seenBags = new Set<number>();
  const seenPortals = new Set<number>();
  let lastQuestId: number | null = null;

  const safeWalkTo = (x: number, y: number) => {
    if (signal.aborted || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now();
    if (now - lastWalkAt < 250) return;
    if (lastWalkTarget && dist2d(lastWalkTarget.x, lastWalkTarget.y, x, y) < 0.35 && now - lastWalkAt < 1000) return;
    lastWalkAt = now;
    lastWalkTarget = { x, y };
    invoke("walk_to_portal", { x, y }).catch(() => {});
  };

  const safeCommand = (cmd: string) => {
    if (signal.aborted || !cmd) return;
    const now = Date.now();
    if (now - lastCmdAt < 500) return;
    lastCmdAt = now;
    invoke("send_chat_command", { command: cmd }).catch(() => {});
  };

  const emitMapIfChanged = (snap: ScriptWorldSnapshot) => {
    const map = snap.player?.mapName ?? "";
    if (map && map !== lastMap) {
      lastMap = map;
      lastWalkTarget = null;
      seenBags.clear();
      seenPortals.clear();
      lastQuestId = null;
      for (const fn of mapHandlers) {
        try { fn(map); } catch {}
      }
    }
    const px = snap.player?.x ?? 0, py = snap.player?.y ?? 0;
    if (bagHandlers.length > 0) {
      for (const e of snap.entities) {
        if (!e.isPlayer && !e.isPortal && e.bagSlots.some((id) => id > 0) && !seenBags.has(e.objectId)) {
          seenBags.add(e.objectId);
          const wrapped = wrapEntity(e, px, py);
          for (const fn of bagHandlers) { try { fn(wrapped); } catch {} }
        }
      }
    }
    if (portalHandlers.length > 0) {
      for (const e of snap.entities) {
        if (e.isPortal && !seenPortals.has(e.objectId)) {
          seenPortals.add(e.objectId);
          const wrapped = wrapEntity(e, px, py);
          for (const fn of portalHandlers) { try { fn(wrapped); } catch {} }
        }
      }
    }
    if (questHandlers.length > 0 && snap.questObjectId !== lastQuestId) {
      lastQuestId = snap.questObjectId;
      const q = snap.questObjectId != null ? snap.entities.find((x) => x.objectId === snap.questObjectId) : null;
      const wrapped = q ? wrapEntity(q, px, py) : null;
      for (const fn of questHandlers) { try { fn(wrapped); } catch {} }
    }
  };

  const Dank = {
    signal,
    self: {
      get id() { return getSnap().player?.objectId ?? -1; },
      get objectId() { return getSnap().player?.objectId ?? -1; },
      get x() { return getSnap().player?.x ?? 0; },
      get y() { return getSnap().player?.y ?? 0; },
      get hp() { return getSnap().player?.hp ?? 0; },
      get maxHp() { return getSnap().player?.maxHp ?? 0; },
      get hpPct() {
        const p = getSnap().player;
        return p && p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
      },
      get mp() { return getSnap().player?.mp ?? 0; },
      get maxMp() { return getSnap().player?.maxMp ?? 0; },
      get level() { return getSnap().player?.level ?? 1; },
      get map() { return getSnap().player?.mapName ?? ""; },
      get effects() { return getSnap().player?.effects ?? 0; },
      get effects2() { return getSnap().player?.effects2 ?? 0; },
      get equipment() { return getSnap().player?.equipment ?? [-1, -1, -1, -1]; },
      get inventory() { return getSnap().player?.inventory ?? [-1, -1, -1, -1, -1, -1, -1, -1]; },
      get backpack() { return getSnap().player?.backpack ?? []; },
      get hasBackpack() { return !!getSnap().player?.hasBackpack; },
      get quickSlots() { return normalizeQuickSlots(getSnap().player); },
      hpPotCount: (includeInv = true) => countConsumables(getSnap().player, HP_CONSUMABLE_IDS, includeInv),
      mpPotCount: (includeInv = true) => countConsumables(getSnap().player, MP_CONSUMABLE_IDS, includeInv),
      hpPotSpace: () => countConsumableQuickslotSpace(getSnap().player, HP_CONSUMABLE_IDS),
      mpPotSpace: () => countConsumableQuickslotSpace(getSnap().player, MP_CONSUMABLE_IDS),
      freeInvSlots: () => {
        const p = getSnap().player;
        if (!p) return 8;
        let free = (p.inventory ?? []).filter((id) => id <= 0).length;
        if (p.hasBackpack) {
          free += (p.backpack ?? []).slice(0, 8).filter((id) => id <= 0).length;
        }
        return free;
      },
      isQuiet: () => ((getSnap().player?.effects ?? 0) & 0x0000_0002) !== 0,
      isSlowed: () => ((getSnap().player?.effects ?? 0) & 0x0000_0008) !== 0,
      isSick: () => ((getSnap().player?.effects ?? 0) & 0x0000_0010) !== 0,
      isStunned: () => ((getSnap().player?.effects ?? 0) & 0x0000_0040) !== 0,
      isParalyzed: () => ((getSnap().player?.effects ?? 0) & 0x0000_2000) !== 0,
      isArmorBroken: () => ((getSnap().player?.effects ?? 0) & 0x0400_0000) !== 0,
      isInvulnerable: () => ((getSnap().player?.effects ?? 0) & 0x0180_0000) !== 0,
      isSilenced: () => ((getSnap().player?.effects2 ?? 0) & 0x0001_0000) !== 0,
      isWeak: () => ((getSnap().player?.effects ?? 0) & 0x0000_0004) !== 0,
      isDamaging: () => ((getSnap().player?.effects ?? 0) & 0x0004_0000) !== 0,
      isBerserk: () => ((getSnap().player?.effects ?? 0) & 0x0008_0000) !== 0,
      survivalBudget: () => {
        const p = getSnap().player;
        const hpPct = p && p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 100;
        const sick = ((p?.effects ?? 0) & 0x0000_0010) !== 0;
        const lowResources = hpPct < 55 || sick;
        const cls = (p?.className ?? "").toLowerCase();
        const isMelee = /knight|warrior|paladin/.test(cls);
        const isMid = /rogue|assassin|trickster|ninja|samurai|kensei/.test(cls);
        const rangeClass = isMelee ? "melee" : isMid ? "mid" : "ranged";
        const baseStandoff = isMelee ? 2.8 : isMid ? 4.6 : 6.2;
        const recommendedStandoff = lowResources ? baseStandoff + 0.8 : baseStandoff;
        return { hpPct, sick, lowResources, rangeClass, recommendedStandoff, recommendedHitScale: lowResources ? 1.15 : 1.0 };
      },
      distanceTo: (xOrPos: number | { x: number; y: number }, y?: number) => {
        const p = getSnap().player;
        if (!p) return Infinity;
        if (typeof xOrPos === "object" && xOrPos !== null) {
          return dist2d(p.x, p.y, Number(xOrPos.x), Number(xOrPos.y));
        }
        return dist2d(p.x, p.y, Number(xOrPos), Number(y ?? 0));
      },
    },
    world: {
      map: () => getSnap().player?.mapName ?? "",
      inSafeZone: () => {
        const s = getSnap();
        if (s.inSafeZone) return true;
        const m = (s.player?.mapName ?? "").toLowerCase().replace(/[._]/g, " ");
        return m.includes("nexus") || m.includes("vault") || m.includes("guild hall") || m.includes("pet yard") || m.includes("bazaar") || m.includes("daily quest");
      },
      isNexus: () => (getSnap().player?.mapName ?? "").toLowerCase() === "nexus",
      isVault: () => (getSnap().player?.mapName ?? "").toLowerCase() === "vault",
      isGuildHall: () => (getSnap().player?.mapName ?? "").toLowerCase().replace(/[._]/g, " ").includes("guild hall"),
      isRealm: () => {
        const s = getSnap();
        const m = (s.player?.mapName ?? "").toLowerCase();
        if (m.includes("realm") || m === "oryx's castle") return true;
        return !s.inSafeZone && (s.mapWidth ?? 0) >= 1024 && (s.mapHeight ?? 0) >= 1024;
      },
      portals: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        const players = s.entities.filter((e) => e.isPlayer);
        return s.entities.filter((e) => e.isPortal).map((e) => {
          const nearbyPlayers = players.filter((pl) => dist2d(pl.x, pl.y, e.x, e.y) <= 4.5).length;
          return { ...wrapEntity(e, px, py), playerCount: nearbyPlayers };
        });
      },
      chests: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities
          .filter((e) => !e.isPlayer && !e.isPortal && /chest|gift/i.test(e.name))
          .map((e) => wrapEntity(e, px, py));
      },
      beacons: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities.filter((e) => !e.isPlayer && /beacon/i.test(e.name)).map((e) => wrapEntity(e, px, py));
      },
      enemies: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities.filter((e) => !e.isPlayer && !e.isPortal && e.maxHp > 0).map((e) => wrapEntity(e, px, py));
      },
      players: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities.filter((e) => e.isPlayer).map((e) => wrapEntity(e, px, py));
      },
      bags: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities
          .filter((e) => !e.isPlayer && !e.isPortal && e.bagSlots.some((id) => id > 0))
          .map((e) => wrapEntity(e, px, py));
      },
      findEntity: (pattern: string | RegExp) => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern), "i");
        const e = s.entities.find((x) => !x.isPlayer && re.test(x.name));
        return e ? wrapEntity(e, px, py) : null;
      },
      quest: () => {
        const s = getSnap();
        if (s.questObjectId == null) return null;
        const e = s.entities.find((x) => x.objectId === s.questObjectId);
        return e ? wrapEntity(e, s.player?.x ?? 0, s.player?.y ?? 0) : null;
      },
      questBossState: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        const q = s.questObjectId != null ? s.entities.find((x) => x.objectId === s.questObjectId) : null;
        if (!q) return null;
        const hpPct = q.maxHp > 0 ? (q.hp / q.maxHp) * 100 : 100;
        const counterPresent = s.entities.some(
          (e) => (e.objectType === 0x660d || e.objectType === 0x660e) && dist2d(px, py, e.x, e.y) <= 20,
        );
        const phase = counterPresent ? "COUNTER_HOLD" : hpPct <= 30 ? "SURVIVE" : "DPS";
        return { ...wrapEntity(q, px, py), hpPct, counterPresent, phase };
      },
      isDead: (idOrObj: any) => {
        const id = typeof idOrObj === "object" && idOrObj !== null ? (idOrObj.objectId ?? idOrObj.id) : idOrObj;
        const e = getSnap().entities.find((x) => x.objectId === id);
        return !e || (e.maxHp > 0 && e.hp <= 0);
      },
    },
    nav: {
      walkTo: (xOrPos: number | { x: number; y: number }, y?: number) => {
        const tx = typeof xOrPos === "object" && xOrPos !== null ? Number(xOrPos.x) : Number(xOrPos);
        const ty = typeof xOrPos === "object" && xOrPos !== null ? Number(xOrPos.y) : Number(y ?? 0);
        safeWalkTo(tx, ty);
      },
      stop: () => {
        lastWalkTarget = null;
        invoke("clear_walk_target").catch(() => {});
      },
      follow: (name: string) => safeCommand(name ? `/follow ${name}` : "/follow"),
      stopFollow: () => safeCommand("/follow"),
      enterPortal: (nameOrId: string | number) => {
        if (signal.aborted) return false;
        const now = Date.now();
        if (now - lastEnterAt < 1200) return false;
        lastEnterAt = now;
        invoke("send_chat_command", {
          command: typeof nameOrId === "number" ? `/enterid ${nameOrId}` : `/enter ${nameOrId}`,
        }).catch(() => {});
        return true;
      },
      walkAndEnter: (portal: { objectId: number; x: number; y: number }) => {
        if (signal.aborted || !portal) return false;
        const now = Date.now();
        if (now - lastEnterAt < 1500) return false;
        lastEnterAt = now;
        invoke("walk_and_enter_portal", { objectId: portal.objectId, x: portal.x, y: portal.y }).catch(() => {});
        return true;
      },
      hopBeacon: (targetX: number, targetY: number) => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        const directDist = dist2d(px, py, targetX, targetY);
        const beacons = s.entities
          .filter((e) => !e.isPlayer && /beacon/i.test(e.name))
          .map((e) => ({ e, toTarget: dist2d(e.x, e.y, targetX, targetY), fromSelf: dist2d(px, py, e.x, e.y) }))
          .filter((b) => b.toTarget + 8 < directDist && b.fromSelf <= 24)
          .sort((a, b) => a.toTarget - b.toTarget);
        if (beacons.length === 0) return null;
        safeWalkTo(beacons[0].e.x, beacons[0].e.y);
        return wrapEntity(beacons[0].e, px, py);
      },
      tp: (name: string) => {
        if (!name || signal.aborted || Date.now() - lastTpAt < 10_000) return false;
        lastTpAt = Date.now();
        invoke("send_chat_command", { command: `/tp ${name}` }).catch(() => {});
        return true;
      },
      tpQuest: () => {
        if (signal.aborted || Date.now() - lastTpAt < 10_000) return false;
        lastTpAt = Date.now();
        invoke("send_chat_command", { command: "/pq" }).catch(() => {});
        return true;
      },
      tpNear: (targetX: number, targetY: number, minSavingTiles = 18) => {
        if (signal.aborted || Date.now() - lastTpAt < 10_000) return false;
        const s = getSnap();
        if (!s.player) return false;
        const selfDist = dist2d(s.player.x, s.player.y, targetX, targetY);
        const candidates = s.entities
          .filter((e) => {
            if (!e.isPlayer || e.objectId === s.player!.objectId || !e.name) return false;
            if (e.maxHp > 0 && (e.hp / e.maxHp) < 0.35) return false;
            const d = dist2d(e.x, e.y, targetX, targetY);
            return d + minSavingTiles < selfDist;
          })
          .sort((a, b) => dist2d(a.x, a.y, targetX, targetY) - dist2d(b.x, b.y, targetX, targetY));
        if (candidates.length === 0) return false;
        lastTpAt = Date.now();
        invoke("send_chat_command", { command: `/tp ${candidates[0].name}` }).catch(() => {});
        return true;
      },
      recon: () => safeCommand("/recon"),
      connect: (server: string) => safeCommand(`/con ${server}`),
      canTp: () => Date.now() - lastTpAt >= 10_000,
    },
    config: {
      setPlugin: (plugin: string, key: string, value: any) =>
        invoke("set_plugin_setting", { plugin, key, value }).catch(() => {}),
      setDodgeMode: (mode: number | string) => {
        const modeMap: Record<string, number> = {
          off: 0, "re-plus": 1, replus: 1, "re-sim": 2, quadtree: 3,
          zdodge: 4, "re++": 5, repp: 5, pjdodge: 6, unified: 7,
        };
        const resolved = typeof mode === "string"
          ? (modeMap[mode.toLowerCase()] ?? Number(mode))
          : Number(mode);
        invoke("set_plugin_setting", {
          plugin: "auto-dodge",
          key: "autoDodgeMode",
          value: Number.isFinite(resolved) ? resolved : 0,
        }).catch(() => {});
      },
      setSafeWalk: (enabled: boolean) =>
        invoke("set_plugin_setting", { plugin: "safe-walk", key: "enabled", value: !!enabled }).catch(() => {}),
      setAutoFire: (enabled: boolean) =>
        invoke("set_plugin_setting", { plugin: "auto-aim", key: "autoFireEnabled", value: !!enabled }).catch(() => {}),
      values: scriptConfig?.values ?? {},
      get: <T = any>(key: string, fallback?: T): T =>
        scriptConfig && key in scriptConfig.values ? (scriptConfig.values[key] as T) : (fallback as T),
      runOrder: scriptConfig?.runOrder ?? [],
      equipment: scriptConfig?.equipment ?? [-1, -1, -1, -1],
      swapouts: scriptConfig?.swapouts ?? [-1, -1, -1, -1],
      stopBreak: scriptConfig?.stopBreak ?? null,
    },
    chat: {
      say: (text: string) => safeCommand(String(text || "").trim()),
      command: (cmd: string) => safeCommand(String(cmd || "").trim()),
      recentTexts: (windowMs = 15000) => {
        const cutoff = Date.now() - Math.max(500, windowMs);
        return (getSnap().recentTexts ?? []).filter((m) => m.tsMs >= cutoff);
      },
    },
    tactical: {
      autoScaleDodge: () => {
        const b = Dank.self.survivalBudget();
        invoke("set_plugin_setting", { plugin: "auto-dodge", key: "udodgeHitScale", value: b.recommendedHitScale }).catch(() => {});
        invoke("set_plugin_setting", { plugin: "auto-dodge", key: "udodgeEnemyStandoff", value: b.recommendedStandoff }).catch(() => {});
        return b;
      },
      bossIntel: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        const map = (s.player?.mapName ?? "").toLowerCase();
        const budget = Dank.self.survivalBudget();
        const q = s.questObjectId != null ? s.entities.find((x) => x.objectId === s.questObjectId) : null;
        const recent = (s.recentTexts ?? []).filter((m) => Date.now() - m.tsMs <= 10000);
        const joinedText = recent.map((m) => m.text.toLowerCase()).join(" | ");
        const counterEntity = s.entities.some(
          (e) => (e.objectType === 0x660d || e.objectType === 0x660e) && dist2d(px, py, e.x, e.y) <= 24,
        );
        const chest = s.entities.find(
          (e) => !e.isPlayer && !e.isPortal && e.hp > 0 && /test chest|event chest|potion chest|chest/i.test(e.name),
        );
        const qHpPct = q && q.maxHp > 0 ? (q.hp / q.maxHp) * 100 : 100;
        const qInvuln = q ? (q.effects & 0x01a0_0000) !== 0 : false;

        let phase: string = "DPS";
        let pauseAutoFire = false;
        let orbitHint: string = "standoff";
        let standoff = budget.recommendedStandoff;
        let hitScale = budget.recommendedHitScale;
        let lockId: number | null = q && q.hp > 0 ? q.objectId : null;
        let preferredSpot: { x: number; y: number } | null = null;
        let dungeonKind = "generic";

        if (map.includes("sanctuary")) dungeonKind = "o3";
        else if (map.includes("shatters")) dungeonKind = "shatters";
        else if (map.includes("moonlight")) dungeonKind = "moonlight";
        else if (map.includes("void") || map.includes("cultist") || map.includes("lost halls")) dungeonKind = "halls";
        else if (map.includes("fungal") || map.includes("crystal")) dungeonKind = "cavern";
        else if (map.includes("nest")) dungeonKind = "nest";
        else if (map.includes("kogbold")) dungeonKind = "kogbold";
        else if (map.includes("wine cellar") || map.includes("oryx")) dungeonKind = "oryx";
        else if (map.includes("sprite")) dungeonKind = "sprite";

        const orbitSpotAround = (boss: { x: number; y: number }, radius: number, dir = 1) => {
          const curAng = Math.atan2(py - boss.y, px - boss.x);
          const nextAng = curAng + dir * 0.52;
          return { x: boss.x + Math.cos(nextAng) * radius, y: boss.y + Math.sin(nextAng) * radius };
        };

        if (chest) {
          phase = "CHEST_PHASE";
          pauseAutoFire = false;
          standoff = 3.5;
          lockId = chest.objectId;
          preferredSpot = { x: chest.x, y: chest.y };
        } else if (counterEntity || /counter|patience|hold fire|do not attack|do not shoot/i.test(joinedText)) {
          phase = "COUNTER_HOLD";
          pauseAutoFire = true;
          standoff = Math.max(standoff, 7.5);
          hitScale = Math.max(hitScale, 1.18);
          orbitHint = "group-safe";
        } else if (qInvuln) {
          phase = "HOLD_FIRE";
          pauseAutoFire = true;
          standoff = Math.max(standoff, 6.2);
          hitScale = Math.max(hitScale, 1.12);
        }

        if (!chest && dungeonKind === "o3") {
          if (/celestial|behold|heaven|exalt/i.test(joinedText) && phase !== "COUNTER_HOLD") {
            phase = "ROTATE";
            orbitHint = "celestial-rotate";
            standoff = 6.8;
            hitScale = Math.max(hitScale, 1.18);
            if (qInvuln) pauseAutoFire = true;
          } else if (/miasma|disintegrate/i.test(joinedText)) {
            phase = "ROTATE";
            orbitHint = "miasma-clockwise";
            standoff = 5.6;
            hitScale = Math.max(hitScale, 1.18);
          } else if (qHpPct <= 30 && phase === "DPS") {
            phase = "SURVIVE";
            standoff = Math.max(standoff, 6.5);
            hitScale = Math.max(hitScale, 1.16);
          }
        } else if (!chest && dungeonKind === "shatters") {
          if (/accuse|crown|royal|patience|inferno/i.test(joinedText)) {
            phase = phase === "COUNTER_HOLD" ? "COUNTER_HOLD" : "SURVIVE";
            standoff = Math.max(standoff, 7.2);
            hitScale = Math.max(hitScale, 1.18);
          }
        } else if (!chest && dungeonKind === "moonlight") {
          // Moonlight Village: prioritize lantern / safe-zone followers during invuln phases
          const lantern = s.entities.find((e) => !e.isPlayer && !e.isPortal && /lantern|flame|spirit/i.test(e.name));
          if (lantern) {
            preferredSpot = { x: lantern.x, y: lantern.y };
            orbitHint = "follow-lantern";
          }
          if (qInvuln) {
            phase = "ROTATE";
            pauseAutoFire = true;
            standoff = Math.max(standoff, 5.2);
            hitScale = Math.max(hitScale, 1.18);
          }
        } else if (!chest && dungeonKind === "nest" && q) {
          // Killer Bee Queen: circle smoothly with the rotating stinger spray instead of cutting through it
          if (qInvuln || qHpPct <= 85 || /stinger|swarm|sting|bee|circle|spin/i.test(joinedText)) {
            phase = "ROTATE";
            orbitHint = "nest-stinger-orbit";
            standoff = Math.max(standoff, budget.rangeClass === "melee" ? 4.0 : 6.4);
            hitScale = Math.max(hitScale, 1.15);
            preferredSpot = orbitSpotAround(q, standoff, 1);
          }
        } else if (!chest && (dungeonKind === "oryx" || dungeonKind === "sprite") && q && qHpPct <= 75) {
          phase = "ROTATE";
          orbitHint = `${dungeonKind}-orbit`;
          standoff = Math.max(standoff, budget.rangeClass === "melee" ? 3.8 : 6.0);
          preferredSpot = orbitSpotAround(q, standoff, 1);
        }

        if (!chest && phase === "ROTATE" && q && !preferredSpot) {
          preferredSpot = orbitSpotAround(q, standoff, 1);
        }

        // Compute nearby group centroid as default rally anchor for chaining / group safety
        const allies = s.entities.filter((e) => e.isPlayer && s.player && e.objectId !== s.player.objectId);
        let groupCenter: { x: number; y: number } | null = null;
        if (allies.length > 0) {
          let sx = 0, sy = 0;
          for (const a of allies) { sx += a.x; sy += a.y; }
          groupCenter = { x: sx / allies.length, y: sy / allies.length };
          if (!preferredSpot && orbitHint === "group-safe") {
            preferredSpot = groupCenter;
          }
        }

        // Identify chained continuation portals (excluding Realm/Nexus return gates)
        const nextPortals = Dank.world.portals()
          .filter((p) => !/^(nexus|realm of the mad god|glowing realm|guild hall|vault|bazaar)/i.test(p.name))
          .sort((a, b) => (b.playerCount - a.playerCount) || (a.distance - b.distance));

        return {
          dungeonKind,
          phase,
          pauseAutoFire,
          orbitHint,
          standoffTiles: standoff,
          hitScale,
          lockId,
          preferredSpot,
          groupCenter,
          allyCount: allies.length,
          quest: q ? { ...wrapEntity(q, px, py), hpPct: qHpPct, isInvulnerable: qInvuln } : null,
          chest: chest ? wrapEntity(chest, px, py) : null,
          nextPortals,
        };
      },
    },
    loot: {
      rareBags: () => {
        const s = getSnap();
        const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
        return s.entities
          .filter((e) => !e.isPlayer && !e.isPortal && [0x50b, 0x6be, 0x50c, 0x510, 0x50e, 0x6bc, 0x50f, 0x6bf, 0x6ac, 0x6c0].includes(e.objectType))
          .map((e) => wrapEntity(e, px, py));
      },
    },
    vault: {
      hasDepositableItems: (keepPotions = true) => {
        const p = getSnap().player;
        if (!p) return false;
        const isKeep = (id: number) => keepPotions && (HP_CONSUMABLE_IDS.has(id) || MP_CONSUMABLE_IDS.has(id));
        const inv = p.inventory ?? [];
        if (inv.some((id) => id > 0 && !isKeep(id))) return true;
        if (p.hasBackpack && (p.backpack ?? []).some((id) => id > 0 && !isKeep(id))) return true;
        return false;
      },
      depositOne: (keepPotions = true) => {
        const s = getSnap();
        const p = s.player;
        if (!p) return { status: "wait" };
        const isKeep = (id: number) => keepPotions && (HP_CONSUMABLE_IDS.has(id) || MP_CONSUMABLE_IDS.has(id));
        let srcSlot = -1;
        let itemId = -1;
        const inv = p.inventory ?? [];
        for (let i = 0; i < inv.length; i++) {
          if (inv[i] > 0 && !isKeep(inv[i])) { srcSlot = 4 + i; itemId = inv[i]; break; }
        }
        if (srcSlot < 0 && p.hasBackpack) {
          const bp = p.backpack ?? [];
          for (let i = 0; i < bp.length; i++) {
            if (bp[i] > 0 && !isKeep(bp[i])) { srcSlot = 12 + i; itemId = bp[i]; break; }
          }
        }
        if (srcSlot < 0 || itemId <= 0) return { status: "done" };
        const chests = s.entities
          .filter((e) => !e.isPlayer && !e.isPortal && (e.objectType === 0x0504 || /vault/i.test(e.name)) && e.bagSlots.some((id) => id <= 0))
          .map((e) => ({ e, dist: dist2d(p.x, p.y, e.x, e.y), slot: e.bagSlots.findIndex((id) => id <= 0) }))
          .filter((c) => c.slot >= 0)
          .sort((a, b) => a.dist - b.dist);
        if (chests.length === 0) return { status: "full" };
        const target = chests[0];
        if (target.dist > 1.2) {
          safeWalkTo(target.e.x, target.e.y);
          return { status: "walk", dist: target.dist };
        }
        safeCommand(`/vaultswap ${srcSlot} ${itemId} ${target.e.objectId} ${target.slot}`);
        return { status: "swapped", itemId, srcSlot };
      },
    },
    missions: {
      getAll: () => {
        try {
          const raw = localStorage.getItem("dank_mission_tracker_v1");
          const parsed = raw ? JSON.parse(raw) : [];
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      },
      getActive: (branchFilter = "All") => {
        const list = Dank.missions.getAll();
        return list.filter((m: any) => {
          if (m.claimedAtMs != null) return false;
          if ((m.progress ?? 0) >= (m.target ?? 1)) return false;
          if (branchFilter && branchFilter !== "All" && m.branch !== branchFilter) return false;
          return true;
        });
      },
      getKeywords: (branchFilter = "All") => {
        const active = Dank.missions.getActive(branchFilter);
        const tokens: string[] = [];
        for (const m of active) {
          for (const tok of String(m.matchKeyword || "").split("|")) {
            const t = tok.trim().toLowerCase();
            if (t && !tokens.includes(t)) tokens.push(t);
          }
        }
        return tokens;
      },
      matches: (text: string, branchFilter = "All") => {
        const lower = String(text || "").trim().toLowerCase();
        if (!lower) return false;
        const active = Dank.missions.getActive(branchFilter);
        return active.some((m: any) =>
          String(m.matchKeyword || "")
            .split("|")
            .some((tok) => {
              const t = tok.trim().toLowerCase();
              return t && lower.includes(t);
            }),
        );
      },
      prioritizePortals: (portals: any[], branchFilter = "All") => {
        const active = Dank.missions.getActive(branchFilter);
        return [...(portals || [])]
          .map((p) => {
            const lower = String(p?.name || "").toLowerCase();
            let score = 0;
            for (const m of active) {
              const hit = String(m.matchKeyword || "")
                .split("|")
                .some((tok) => {
                  const t = tok.trim().toLowerCase();
                  return t && lower.includes(t);
                });
              if (hit) {
                const rem = Math.max(1, (m.target ?? 1) - (m.progress ?? 0));
                score += 100 + Math.round(50 / rem);
              }
            }
            return { portal: p, score };
          })
          .filter((x) => x.score > 0 || active.length === 0)
          .sort((a, b) => (b.score - a.score) || ((b.portal.playerCount ?? 0) - (a.portal.playerCount ?? 0)) || ((a.portal.distance ?? 999) - (b.portal.distance ?? 999)))
          .map((x) => x.portal);
      },
    },
    ui: {
      status: (msg: string) => cb.onStatus(String(msg)),
      log: (msg: string) => cb.onLog(String(msg)),
      warn: (msg: string) => cb.onLog(`[WARN] ${String(msg)}`),
      error: (msg: string) => cb.onLog(`[ERR] ${String(msg)}`),
    },
    sleep: (ms: number) => sleepAbortable(ms, signal),
    onMapChanged: (fn: (name: string) => void) => {
      mapHandlers.push(fn);
      return () => {
        const idx = mapHandlers.indexOf(fn);
        if (idx >= 0) mapHandlers.splice(idx, 1);
      };
    },
    events: {
      onMapChanged: (fn: (name: string) => void) => Dank.onMapChanged(fn),
      onBagDropped: (fn: (bag: any) => void) => {
        bagHandlers.push(fn);
        return () => { const i = bagHandlers.indexOf(fn); if (i >= 0) bagHandlers.splice(i, 1); };
      },
      onPortalSpawned: (fn: (portal: any) => void) => {
        portalHandlers.push(fn);
        return () => { const i = portalHandlers.indexOf(fn); if (i >= 0) portalHandlers.splice(i, 1); };
      },
      onQuestChanged: (fn: (quest: any) => void) => {
        questHandlers.push(fn);
        return () => { const i = questHandlers.indexOf(fn); if (i >= 0) questHandlers.splice(i, 1); };
      },
    },
  };

  // Backwards-compatible @realmengine/sdk adapter backed by Dank
  const RealmEngine = {
    self: {
      getX: () => Dank.self.x,
      getY: () => Dank.self.y,
      getHP: () => Dank.self.hp,
      getMaxHP: () => Dank.self.maxHp,
      getMP: () => Dank.self.mp,
      getLevel: () => Dank.self.level,
      distanceTo: Dank.self.distanceTo,
    },
    world: {
      getName: Dank.world.map,
      getSize: () => {
        const s = getSnap();
        return { width: s.mapWidth && s.mapWidth > 0 ? s.mapWidth : 2048, height: s.mapHeight && s.mapHeight > 0 ? s.mapHeight : 2048 };
      },
      isNexus: Dank.world.isNexus,
      isRealm: Dank.world.isRealm,
      objects: {
        getAll: () => {
          const s = getSnap();
          const px = s.player?.x ?? 0, py = s.player?.y ?? 0;
          return s.entities.map((e) => wrapEntity(e, px, py, s.questObjectId));
        },
        getById: (id: number) => {
          const s = getSnap();
          const e = s.entities.find((x) => x.objectId === id);
          return e ? wrapEntity(e, s.player?.x ?? 0, s.player?.y ?? 0, s.questObjectId) : null;
        },
        getOpenPortals: Dank.world.portals,
        getBeacons: Dank.world.beacons,
        getQuestTargetId: () => getSnap().questObjectId ?? null,
        getQuestObject: Dank.world.quest,
        getTypeName: (typeId: number) => `0x${Number(typeId || 0).toString(16)}`,
        isDead: Dank.world.isDead,
      },
      tiles: { getAll: () => [], getNearby: () => [] },
    },
    enemies: { getAll: Dank.world.enemies },
    players: { getAll: Dank.world.players },
    dodge: {
      navigateToPosition: Dank.nav.walkTo,
      clearWaypoint: Dank.nav.stop,
      onNavigationStatus: (fn: (s: any) => void) => {
        navHandlers.push(fn);
        return () => {
          const idx = navHandlers.indexOf(fn);
          if (idx >= 0) navHandlers.splice(idx, 1);
        };
      },
      setMode: Dank.config.setDodgeMode,
      setSafeWalk: Dank.config.setSafeWalk,
      setAutopilot: (on: boolean) => Dank.config.setPlugin("auto-dodge", "udodgeAutopilot", !!on),
      lockEnemy: () => {},
      clearEnemyLock: () => {},
      setLockFollow: (on: boolean) => Dank.config.setPlugin("auto-dodge", "udodgeLockFollow", !!on),
    },
    combat: {
      setAutoFire: Dank.config.setAutoFire,
      aimAt: () => {},
      stopAiming: () => {},
      setKillAura: () => {},
    },
    walking: {
      canTeleport: Dank.nav.canTp,
      teleportCooldownRemainingMs: () => Math.max(0, 10_000 - (Date.now() - lastTpAt)),
      teleportToPlayer: Dank.nav.tp,
      teleportToBeacon: (b: any) => {
        if (!b) return false;
        Dank.nav.walkTo(Number(b.x), Number(b.y));
        return true;
      },
    },
    loot: {
      getBags: Dank.world.bags,
      getNearbyBags: (r = 24) => Dank.world.bags().filter((b) => b.distance <= r),
      getEquipmentSlot: () => -1,
      isEquipmentUpgrade: () => false,
      isST: () => false,
      isUT: () => false,
      isUsefulStatPot: () => false,
      pickup: () => false,
      pickupId: () => false,
      equipFromBag: () => false,
      useFromBag: () => false,
    },
    inventory: { getAll: () => [], swapSlots: () => false, useItem: () => false },
    chat: { send: safeCommand },
    events: { onMapChanged: Dank.onMapChanged },
    ui: { status: Dank.ui.status },
    log: { info: Dank.ui.log, warn: Dank.ui.warn, error: Dank.ui.error },
    config: Dank.config,
    dank: Dank,
  };

  return { Dank, RealmEngine, _emitTickHooks: emitMapIfChanged };
}

function resolveRelPath(baseRel: string, relImport: string): string {
  const baseParts = baseRel.replace(/\\/g, "/").split("/");
  baseParts.pop();
  for (const part of relImport.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join("/");
}

async function loadModuleTree(
  relPath: string,
  scriptsDir: string | null,
  Dank: any,
  RealmEngine: any,
  cache: Map<string, any>,
  overrideSource?: string,
): Promise<any> {
  const norm = relPath.replace(/\\/g, "/");
  if (!overrideSource && cache.has(norm)) return cache.get(norm);

  const source = overrideSource ?? (await invoke<string>("read_local_script", { name: norm, dir: scriptsDir }));
  const importDecls: Array<{ binding: string; spec: string }> = [];

  let transformed = source
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]@dankrealm\/sdk['"];?/g, "const {$1} = __DANK_SDK__;")
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"]@realmengine\/sdk['"];?/g, "const {$1} = __RE_SDK__;")
    .replace(/import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"](\.[^'"]+)['"];?/g, (_m, binding, spec) => {
      importDecls.push({ binding, spec });
      return `const ${binding} = __IMPORTS__[${JSON.stringify(spec)}];`;
    })
    .replace(/import\s+\{([^}]+)\}\s+from\s+['"](\.[^'"]+)['"];?/g, (_m, bindings, spec) => {
      importDecls.push({ binding: bindings, spec });
      return `const {${bindings}} = __IMPORTS__[${JSON.stringify(spec)}];`;
    })
    .replace(/import\s+([A-Za-z_$][\w$]*)\s+from\s+['"](\.[^'"]+)['"];?/g, (_m, binding, spec) => {
      importDecls.push({ binding, spec });
      return `const ${binding} = (__IMPORTS__[${JSON.stringify(spec)}]?.default ?? __IMPORTS__[${JSON.stringify(spec)}]);`;
    })
    .replace(/export\s+default\s+(?:async\s+)?class\s+([A-Za-z_$][\w$]*)/g, "class $1")
    .replace(/export\s+default\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)/g, "$1function $2")
    .replace(/export\s+default\s+/g, "__EXPORTS__.default = ");

  const defaultNamedMatch = source.match(/export\s+default\s+(?:async\s+)?(?:class|function)\s+([A-Za-z_$][\w$]*)/);
  if (defaultNamedMatch) {
    transformed += `\n__EXPORTS__.default = ${defaultNamedMatch[1]};`;
  }
  transformed = transformed
    .replace(/export\s+async\s+function\s+([A-Za-z_$][\w$]*)/g, "async function $1; __EXPORTS__.$1 = $1;")
    .replace(/export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g, "$1 $2; __EXPORTS__.$2 = $2;");

  const importsObj: Record<string, any> = {};
  for (const dep of importDecls) {
    const depPath = resolveRelPath(norm, dep.spec);
    const depExports = await loadModuleTree(depPath, scriptsDir, Dank, RealmEngine, cache);
    importsObj[dep.spec] = depExports;
  }

  const exportsObj: Record<string, any> = {};
  const fn = new Function("__DANK_SDK__", "__RE_SDK__", "__IMPORTS__", "__EXPORTS__", transformed);
  fn({ Dank }, { RealmEngine }, importsObj, exportsObj);
  cache.set(norm, exportsObj);
  return exportsObj;
}

export async function runDankScript(
  entryPath: string,
  scriptsDir: string | null,
  signal: AbortSignal,
  cb: ScriptRunCallbacks,
  safety: ScriptSafetyConfig = DEFAULT_SCRIPT_SAFETY,
  inlineContent?: string,
  scriptConfig?: ScriptConfigState,
): Promise<void> {
  const sb = scriptConfig?.stopBreak;
  const allowNexusLoop = Boolean(scriptConfig?.values?.allowNexusLoop);
  const effSafety: ScriptSafetyConfig = sb
    ? {
        guardHpPct: sb.stopOnLowHp ? sb.lowHpPct : 0,
        stopOnNexus: allowNexusLoop ? false : sb.stopOnNexus,
        enforceSafeWalk: Boolean(scriptConfig?.values?.enforceSafeWalk ?? safety.enforceSafeWalk),
      }
    : { ...safety, stopOnNexus: allowNexusLoop ? false : safety.stopOnNexus };
  const startedAtMs = Date.now();
  await invoke("set_script_active", { active: true }).catch(() => {});
  cb.onLog(
    `[guards] lowHpStop=${effSafety.guardHpPct}% stopOnNexus=${effSafety.stopOnNexus} enforceSafeWalk=${effSafety.enforceSafeWalk}`
  );
  if (effSafety.enforceSafeWalk) {
    invoke("set_plugin_setting", { plugin: "safe-walk", key: "enabled", value: true }).catch(() => {});
  }

  let snap: ScriptWorldSnapshot = { dllConnected: false, inSafeZone: true, player: null, questObjectId: null, entities: [], recentTexts: [] };
  let wasOutsideNexus = false;

  const checkSafetyGuards = (): string | null => {
    if (sb?.stopAfterEnabled && sb.stopAfterUnit === "Minutes" && sb.stopAfterAmount > 0) {
      const elapsedMin = (Date.now() - startedAtMs) / 60000;
      if (elapsedMin >= sb.stopAfterAmount) {
        return `Stop Condition: Reached ${sb.stopAfterAmount} minute(s) — halting script.`;
      }
    }
    const p = snap.player;
    if (!p) return null;
    const isNexus = p.mapName.toLowerCase() === "nexus";
    const inSafe = snap.inSafeZone || isNexus;
    if (!isNexus && p.mapName) wasOutsideNexus = true;
    if (effSafety.stopOnNexus && wasOutsideNexus && isNexus) {
      return `Safety Guard: Returned to Nexus — halting script.`;
    }
    if (effSafety.guardHpPct > 0 && p.maxHp > 0 && !inSafe) {
      const pct = (p.hp / p.maxHp) * 100;
      if (pct < effSafety.guardHpPct) {
        return `Safety Guard: HP ${pct.toFixed(0)}% < ${effSafety.guardHpPct}% — halting script.`;
      }
    }
    return null;
  };

  const refreshSnap = async () => {
    try {
      snap = await invoke<ScriptWorldSnapshot>("get_script_snapshot");
    } catch {}
    return snap;
  };

  const { Dank, RealmEngine, _emitTickHooks } = createDankRuntime(() => snap, cb, signal, scriptConfig);

  try {
    await refreshSnap();
    const isJs = /\.(mjs|js)$/i.test(entryPath);

    if (!isJs) {
      const txt = inlineContent ?? (await invoke<string>("read_local_script", { name: entryPath, dir: scriptsDir }));
      const rawLines = txt.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("//") && !l.startsWith("#"));
      cb.onLog(`Running ${entryPath} (${rawLines.length} commands)`);
      for (const line of rawLines) {
        if (signal.aborted) break;
        await refreshSnap();
        const guardMsg = checkSafetyGuards();
        if (guardMsg) { cb.onLog(guardMsg); cb.onStatus(guardMsg); break; }

        const lower = line.toLowerCase();
        if (line.startsWith("/")) {
          cb.onLog(`> ${line}`);
          await invoke("send_chat_command", { command: line }).catch(() => {});
        } else if (lower.startsWith("walk ")) {
          const [, sx, sy] = line.split(/\s+/);
          const x = Number(sx), y = Number(sy);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            cb.onLog(`Walk A* -> (${x}, ${y})`);
            await invoke("walk_to_portal", { x, y }).catch(() => {});
          }
        } else if (lower.startsWith("wait_arrive ")) {
          const [, sx, sy, st] = line.split(/\s+/);
          const x = Number(sx), y = Number(sy), timeoutMs = Number(st) || 15000;
          const deadline = Date.now() + timeoutMs;
          cb.onLog(`Waiting for arrival near (${x}, ${y})...`);
          while (!signal.aborted && Date.now() < deadline) {
            await refreshSnap();
            const g = checkSafetyGuards();
            if (g) { cb.onLog(g); cb.onStatus(g); return; }
            if (snap.player && dist2d(snap.player.x, snap.player.y, x, y) <= 1.2) {
              cb.onLog(`Arrived at (${x}, ${y})`);
              break;
            }
            await sleepAbortable(150, signal);
          }
        } else if (lower.startsWith("wait ")) {
          await sleepAbortable(Number(line.split(/\s+/)[1]) || 500, signal);
        } else if (lower.startsWith("follow ")) {
          await invoke("send_chat_command", { command: `/follow ${line.slice(7).trim()}` }).catch(() => {});
        } else if (lower === "stopfollow" || lower === "stop") {
          await invoke("clear_walk_target").catch(() => {});
          await invoke("send_chat_command", { command: "/follow" }).catch(() => {});
        } else if (lower.startsWith("log ")) {
          cb.onLog(line.slice(4));
        }
      }
      return;
    }

    const cache = new Map<string, any>();
    const mod = await loadModuleTree(entryPath, scriptsDir, Dank, RealmEngine, cache, inlineContent);
    const Entry = mod.default;

    if (typeof Entry === "function" && Entry.prototype && (typeof Entry.prototype.onLoop === "function" || typeof Entry.prototype.onTick === "function")) {
      const instance = new Entry();
      const tickFn = typeof instance.onLoop === "function" ? instance.onLoop.bind(instance) : instance.onTick.bind(instance);
      cb.onLog(`Started ${entryPath}`);
      if (typeof instance.onStart === "function") {
        await instance.onStart(Dank);
      }
      let consecutiveErrors = 0;
      let offlineSince = 0;
      let offlineWarned = false;
      while (!signal.aborted) {
        await refreshSnap();
        if (!snap.player || !snap.dllConnected) {
          if (!offlineSince) offlineSince = Date.now();
          if (!offlineWarned && Date.now() - offlineSince >= 6000) {
            offlineWarned = true;
            const reason = !snap.dllConnected ? "DLL bridge offline" : "Waiting for character snapshot";
            cb.onLog(`[recovery] ${reason} — pausing ticks until reconnected...`);
            cb.onStatus(`Paused: ${reason}...`);
          }
          await sleepAbortable(400, signal);
          continue;
        }
        if (offlineWarned) {
          cb.onLog("[recovery] Connection restored — resuming script.");
        }
        offlineSince = 0;
        offlineWarned = false;

        const guardMsg = checkSafetyGuards();
        if (guardMsg) { cb.onLog(guardMsg); cb.onStatus(guardMsg); break; }
        _emitTickHooks(snap);
        let nextDelay = 100;
        try {
          const res = await tickFn(Dank, snap);
          consecutiveErrors = 0;
          if (res === false) break;
          if (typeof res === "number" && res > 0) nextDelay = Math.max(50, res);
        } catch (err: any) {
          consecutiveErrors += 1;
          cb.onLog(`[WARN] tick error (${consecutiveErrors}/5): ${err?.message ?? err}`);
          if (consecutiveErrors >= 5) {
            cb.onLog("[ERR] Too many consecutive tick errors — halting script.");
            break;
          }
          nextDelay = 350;
        }
        await sleepAbortable(nextDelay, signal);
      }
      if (typeof instance.onStop === "function") {
        try { await instance.onStop(Dank); } catch {}
      }
    } else if (typeof Entry === "function") {
      cb.onLog(`Running ${entryPath}()`);
      await Entry(Dank, signal);
    } else {
      cb.onLog(`Loaded ${entryPath} (export a default function(Dank) or class with onLoop(Dank))`);
    }
  } catch (err: any) {
    cb.onLog(`[ERR] ${err?.message ?? err}`);
  } finally {
    await invoke("clear_walk_target").catch(() => {});
    await invoke("set_script_active", { active: false }).catch(() => {});
    cb.onDone();
  }
}
