import { Dank } from "@dankrealm/sdk";

const SAFE_SKIP = ["vault", "guild hall", "cloth bazaar", "grand bazaar", "bazaar", "daily quest", "daily login", "pet yard", "petyard", "tinkerer", "wardrobe", "arena", "tutorial", "training", "nexus"];

function isServicePortal(name) {
  const norm = String(name || "").toLowerCase().replace(/[._]/g, " ");
  return SAFE_SKIP.some((k) => norm.includes(k));
}

function isRealmPortal(p) {
  if (!p) return false;
  if (p.isRealm) return true;
  const lower = String(p.name || "").toLowerCase();
  return /nexusportal\.|realm of the mad god|glowing realm|\brealm\b|\(\d+\/85\)/i.test(lower);
}

function findMatchingPortal(portals, keywords, minPlayers = 0, branchFilter = "All") {
  const candidates = portals.filter((p) => {
    if (!p?.name || isServicePortal(p.name) || isRealmPortal(p)) return false;
    if ((p.playerCount ?? 0) < minPlayers) return false;
    if (keywords.length === 0) return true;
    const lower = p.name.toLowerCase();
    return keywords.some((k) => lower.includes(k));
  });
  if (candidates.length === 0) return null;
  if (typeof Dank.missions?.prioritizePortals === "function") {
    const ranked = Dank.missions.prioritizePortals(candidates, branchFilter);
    if (ranked.length > 0) return ranked[0];
  }
  candidates.sort((a, b) => ((b.playerCount ?? 0) - (a.playerCount ?? 0)) || ((a.distance ?? 999) - (b.distance ?? 999)));
  return candidates[0];
}

function findBestBag(maxDist = 14) {
  const bags = Dank.world.bags().filter((b) => (b.distance ?? 999) <= maxDist && Array.isArray(b.bagSlots) && b.bagSlots.some((id) => id > 0));
  if (bags.length === 0) return null;
  const weight = (t) => ([0x50c, 0x510, 0x6ac, 0x6c0, 0x50f, 0x6bf].includes(t) ? 100 : [0x50e, 0x6bc, 0x50b, 0x6be].includes(t) ? 60 : 10);
  bags.sort((a, b) => (weight(b.objectType) - weight(a.objectType)) || ((a.distance ?? 999) - (b.distance ?? 999)));
  return bags[0];
}

export default class BattlepassFarmer {
  constructor() {
    this.lastMap = "";
    this.nexusAnchor = null;
    this.ghallState = { enteredAt: 0, saidPotsAt: 0, lastCooldownAt: 0 };
    this.vaultState = { enteredAt: 0, lastCooldownAt: 0 };
    this.dungeonState = {
      enteredAt: 0,
      sawBossOrChest: false,
      bossClearedAt: 0,
      bagHoldUntil: 0,
      noAllySince: 0,
      exploreTarget: null,
      exploreUntil: 0,
      exploreStep: 0,
    };
    this.lastAutoFire = null;
    this.lastLockId = null;
  }

  readConfig() {
    const g = (k, d) => Dank.config.get(k, d);
    return {
      branchFilter: g("branchFilter", "All"),
      enterRealmIfNoPortal: g("enterRealmIfNoPortal", true),
      portalMinPlayers: Number(g("portalMinPlayers", 0)),
      followGroupInDungeon: g("followGroupInDungeon", true),
      autoDepositVault: g("autoDepositVault", true),
      minFreeSlotsToVault: Number(g("minFreeSlotsToVault", 2)),
      enableGhallRestock: g("enableGhallRestock", true),
      minHpPots: Number(g("minHpPots", 4)),
      minMpPots: Number(g("minMpPots", 2)),
      targetHpPots: Number(g("targetHpPots", 6)),
      targetMpPots: Number(g("targetMpPots", 6)),
      ghallChatTrigger: g("ghallChatTrigger", "pots"),
      ghallRestockCooldownSec: Number(g("ghallRestockCooldownSec", 60)),
      usePhasePrediction: g("usePhasePrediction", true),
      maxBagWaitMs: Number(g("maxBagWaitMs", 3500)),
    };
  }

  onStart() {
    this.cfg = this.readConfig();
    Dank.config.setSafeWalk(true);
    Dank.config.setDodgeMode("unified");
    Dank.config.setPlugin("auto-aim", "autoAimEnabled", true);
    Dank.config.setPlugin("auto-loot", "enabled", true);
    Dank.config.setPlugin("auto-loot", "stackConsumables", true);
    Dank.config.setPlugin("auto-loot", "walkToBagLoot", true);
    Dank.config.setAutoFire(true);
    const active = Dank.missions.getActive(this.cfg.branchFilter);
    Dank.ui.log(`[battlepass] Started — tracking ${active.length} active mission(s)`);
    Dank.ui.status("Battlepass Farmer Ready");
  }

  resetCombatOverrides() {
    if (this.lastLockId) {
      this.lastLockId = 0;
      Dank.config.setPlugin("auto-dodge", "scriptEnemyLockId", 0);
    }
    if (this.lastAutoFire === false) {
      this.lastAutoFire = true;
      Dank.config.setAutoFire(true);
    }
  }

  onMapTransition(mapName) {
    this.lastMap = mapName;
    this.resetCombatOverrides();
    Dank.nav.stop();
    Dank.nav.stopFollow();
    const now = Date.now();
    if (Dank.world.isGuildHall()) {
      this.ghallState.enteredAt = now;
      this.ghallState.saidPotsAt = 0;
    } else if (Dank.world.isVault()) {
      this.vaultState.enteredAt = now;
    } else if (Dank.world.isNexus()) {
      this.nexusAnchor = { x: Dank.self.x, y: Dank.self.y };
    } else if (!Dank.world.inSafeZone()) {
      this.dungeonState = {
        enteredAt: now,
        sawBossOrChest: false,
        bossClearedAt: 0,
        bagHoldUntil: 0,
        noAllySince: 0,
        exploreTarget: null,
        exploreUntil: 0,
        exploreStep: 0,
      };
    }
    Dank.ui.log(`[battlepass] Entered ${mapName}`);
  }

  handleNexus(keywords, activeMissions) {
    const now = Date.now();
    if (!this.nexusAnchor && Dank.self.x > 0 && Dank.self.y > 0) {
      this.nexusAnchor = { x: Dank.self.x, y: Dank.self.y };
    }

    if (this.cfg.autoDepositVault && Dank.self.freeInvSlots() <= this.cfg.minFreeSlotsToVault && Dank.vault.hasDepositableItems(true) && now - this.vaultState.lastCooldownAt >= 30_000) {
      const vp = Dank.world.portals().find((p) => /\bvault\b|s\.vault/i.test(p.name));
      if (vp) {
        Dank.ui.status(`Battlepass: inventory low (${Dank.self.freeInvSlots()} free) -> Vault`);
        Dank.nav.walkAndEnter(vp);
        return 250;
      }
    }

    const cdMs = Math.max(15, this.cfg.ghallRestockCooldownSec) * 1000;
    if (this.cfg.enableGhallRestock && (Dank.self.hpPotCount(true) < this.cfg.minHpPots || Dank.self.mpPotCount(true) < this.cfg.minMpPots) && now - this.ghallState.lastCooldownAt >= cdMs) {
      const gp = Dank.world.portals().find((p) => /guild[\s_]?hall/i.test(p.name));
      if (gp) {
        Dank.ui.status("Battlepass: restocking pots -> Guild Hall");
        Dank.nav.walkAndEnter(gp);
        return 250;
      }
    }

    const missionPortal = findMatchingPortal(Dank.world.portals(), keywords, this.cfg.portalMinPlayers, this.cfg.branchFilter);
    if (missionPortal) {
      const label = activeMissions.length > 0 ? `Mission Portal -> ${missionPortal.name}` : `All Missions Done -> ${missionPortal.name}`;
      Dank.ui.status(label);
      Dank.nav.walkAndEnter(missionPortal);
      return 250;
    }

    if (this.cfg.enterRealmIfNoPortal) {
      const realmPortals = Dank.world.portals().filter((p) => isRealmPortal(p)).sort((a, b) => (a.distance ?? 999) - (b.distance ?? 999));
      if (realmPortals.length > 0) {
        Dank.ui.status(`Entering Realm (${realmPortals[0].name}) for missions`);
        Dank.nav.walkAndEnter(realmPortals[0]);
        return 250;
      }
    }

    if (this.nexusAnchor && Dank.self.distanceTo(this.nexusAnchor) > 4.5) {
      Dank.nav.walkTo(this.nexusAnchor);
    }
    const nextTitle = activeMissions[0]?.title ?? "All Missions Complete";
    Dank.ui.status(`Nexus standby | Next: ${nextTitle}`);
    return 300;
  }

  handleGuildHall() {
    const now = Date.now();
    if (now - this.ghallState.enteredAt > 22000 || (Dank.self.hpPotCount(true) >= this.cfg.targetHpPots && Dank.self.mpPotCount(true) >= this.cfg.targetMpPots)) {
      this.ghallState.lastCooldownAt = now;
      Dank.chat.command("/nexus");
      return 450;
    }
    const bag = findBestBag(24);
    if (bag) {
      if (bag.distance > 0.65) Dank.nav.walkTo(bag.x, bag.y);
      return 120;
    }
    const guill = Dank.world.findEntity(/guill/i);
    if (guill && guill.distance > 3.5) {
      Dank.nav.walkTo(guill.x, guill.y);
      return 140;
    }
    if (now - this.ghallState.enteredAt >= 700 && (this.ghallState.saidPotsAt === 0 || now - this.ghallState.saidPotsAt >= 4500)) {
      this.ghallState.saidPotsAt = now;
      Dank.chat.say(this.cfg.ghallChatTrigger || "pots");
    }
    Dank.ui.status(`Guild Hall restock: HP=${Dank.self.hpPotCount()}/${this.cfg.targetHpPots}`);
    return 180;
  }

  handleVault() {
    const now = Date.now();
    if (now - this.vaultState.enteredAt > 25000) {
      this.vaultState.lastCooldownAt = now;
      Dank.chat.command("/nexus");
      return 450;
    }
    const res = Dank.vault.depositOne(true);
    if (res.status === "done" || res.status === "full") {
      this.vaultState.lastCooldownAt = now;
      Dank.chat.command("/nexus");
      return 450;
    }
    if (res.status === "swapped") return 550;
    return 160;
  }

  handleRealmOrDungeon(keywords, activeMissions) {
    const now = Date.now();
    const intel = Dank.tactical.bossIntel();
    if (this.cfg.usePhasePrediction) {
      const wantFire = !intel.pauseAutoFire;
      if (this.lastAutoFire !== wantFire) {
        this.lastAutoFire = wantFire;
        Dank.config.setAutoFire(wantFire);
      }
      if (this.lastLockId !== (intel.lockId ?? 0)) {
        this.lastLockId = intel.lockId ?? 0;
        Dank.config.setPlugin("auto-dodge", "scriptEnemyLockId", this.lastLockId);
      }
    }

    if (intel.quest || intel.chest) this.dungeonState.sawBossOrChest = true;
    const noActiveQuestOrChest = (!intel.quest || intel.quest.hp <= 0) && !intel.chest;
    if (!Dank.world.isRealm() && this.dungeonState.sawBossOrChest && noActiveQuestOrChest && !this.dungeonState.bossClearedAt) {
      this.dungeonState.bossClearedAt = now;
    }

    const bag = findBestBag(14);
    if (bag && Dank.self.hpPct >= 45) {
      if (this.dungeonState.bagHoldUntil === 0) this.dungeonState.bagHoldUntil = now + this.cfg.maxBagWaitMs;
      if (now <= this.dungeonState.bagHoldUntil) {
        if (bag.distance > 0.75) Dank.nav.walkTo(bag.x, bag.y);
        Dank.ui.status(`Battlepass: looting bag (${bag.distance.toFixed(1)}t)`);
        return 110;
      }
    } else {
      this.dungeonState.bagHoldUntil = 0;
    }

    // Enter any dropped dungeon portal matching an active mission!
    // In Realm, enter immediately regardless of active Realm quest; in dungeons, wait until boss/chest done.
    const matchingPortal = findMatchingPortal(Dank.world.portals(), keywords, 0, this.cfg.branchFilter);
    if (matchingPortal && (Dank.world.isRealm() || noActiveQuestOrChest)) {
      Dank.ui.status(`Mission Dungeon -> ${matchingPortal.name}`);
      Dank.nav.walkAndEnter(matchingPortal);
      return 220;
    }

    if (intel.chest) {
      if (intel.chest.distance > 4.2) Dank.nav.walkTo(intel.chest.x, intel.chest.y);
      Dank.ui.status(`Battlepass: ${intel.chest.name}`);
      return 120;
    }

    if (intel.quest && intel.quest.hp > 0) {
      if (intel.quest.distance > 22.0 && Dank.nav.canTp()) {
        if (Dank.nav.tpNear(intel.quest.x, intel.quest.y, 18) || (intel.allyCount > 0 && Dank.nav.tpQuest())) {
          Dank.ui.status(`TP -> ${intel.quest.name}`);
          return 350;
        }
      }
      if (intel.preferredSpot && Dank.self.distanceTo(intel.preferredSpot) > (intel.phase === "ROTATE" ? 1.2 : 3.5)) {
        Dank.nav.walkTo(intel.preferredSpot);
      } else if (intel.quest.distance > 18.0) {
        const beacon = Dank.nav.hopBeacon(intel.quest.x, intel.quest.y);
        if (!beacon) Dank.nav.walkTo(intel.quest.x, intel.quest.y);
      } else if (intel.quest.distance > 6.5) {
        Dank.nav.walkTo(intel.quest.x, intel.quest.y);
      }
      const nextTitle = activeMissions[0]?.title ?? "Battlepass";
      Dank.ui.status(`${nextTitle} | ${intel.quest.name} ${intel.quest.hpPct.toFixed(0)}%`);
      return 100;
    }

    if (Dank.world.isRealm()) {
      const q = Dank.world.quest();
      if (q) {
        if (q.distance > 22.0 && Dank.nav.canTp() && Dank.nav.tpNear(q.x, q.y, 18)) {
          Dank.ui.status(`Realm TP -> ${q.name}`);
          return 350;
        }
        if (q.distance > 18.0) {
          const beacon = Dank.nav.hopBeacon(q.x, q.y);
          if (!beacon) Dank.nav.walkTo(q.x, q.y);
        } else if (q.distance > 6.0) {
          Dank.nav.walkTo(q.x, q.y);
        }
        Dank.ui.status(`Realm Mission -> ${q.name} (${q.distance.toFixed(0)}t)`);
        return 120;
      }
      const sz = Dank.world.size();
      const cx = (sz.width || 2048) * 0.5;
      const cy = (sz.height || 2048) * 0.5;
      if (Dank.self.distanceTo(cx, cy) > 40) {
        if (Dank.nav.canTp() && Dank.nav.tpNear(cx, cy, 24)) {
          Dank.ui.status("Realm Mission: TP toward center...");
          return 350;
        }
        Dank.nav.walkTo(cx, cy);
        Dank.ui.status("Realm Mission: patrolling toward center...");
        return 250;
      }
    } else {
      // Dungeon: follow group (or TP if far), chase nearby enemies, or explore rooms for boss
      if (this.cfg.followGroupInDungeon) {
        const players = Dank.world.players().filter((p) => p.objectId !== Dank.self.objectId);
        if (players.length > 0) {
          players.sort((a, b) => a.distance - b.distance);
          if (players[0].distance > 16.0 && Dank.nav.canTp()) {
            Dank.nav.tp(players[0].name);
            return 300;
          }
          if (players[0].distance > 3.5) Dank.nav.walkTo(players[0].x, players[0].y);
          Dank.ui.status(`Following group -> ${players[0].name}`);
          return 140;
        }
      }

      if (this.dungeonState.bossClearedAt > 0 && noActiveQuestOrChest && !bag && intel.nextPortals.length === 0) {
        if (now - this.dungeonState.bossClearedAt >= 3500) {
          Dank.ui.log("[battlepass] Boss cleared & looted -> returning to Nexus");
          Dank.chat.command("/nexus");
          return 500;
        }
        Dank.ui.status("Dungeon cleared — checking for delayed loot/portals...");
        return 200;
      }

      const enemies = Dank.world.enemies().filter((e) => e.hp > 0 && e.distance <= 16).sort((a, b) => a.distance - b.distance);
      if (enemies.length > 0) {
        if (enemies[0].distance > 5.0) Dank.nav.walkTo(enemies[0].x, enemies[0].y);
        Dank.ui.status(`Battlepass: clearing ${enemies[0].name} (${enemies[0].distance.toFixed(1)}t)`);
        return 140;
      }

      if (!this.dungeonState.exploreTarget || now >= this.dungeonState.exploreUntil || Dank.self.distanceTo(this.dungeonState.exploreTarget) <= 2.5) {
        const dirs = [
          [1, 0], [0, 1], [-1, 0], [0, -1],
          [0.707, 0.707], [-0.707, 0.707], [-0.707, -0.707], [0.707, -0.707],
        ];
        const idx = this.dungeonState.exploreStep % dirs.length;
        this.dungeonState.exploreStep += 1;
        this.dungeonState.exploreTarget = {
          x: Dank.self.x + dirs[idx][0] * 18,
          y: Dank.self.y + dirs[idx][1] * 18,
        };
        this.dungeonState.exploreUntil = now + 3500;
      }
      Dank.nav.walkTo(this.dungeonState.exploreTarget);
      Dank.ui.status(`Exploring ${Dank.world.map()} for boss...`);
      return 180;
    }

    Dank.ui.status(`Battlepass: ${Dank.world.map()} (${activeMissions.length} active)`);
    return 180;
  }

  onLoop() {
    this.cfg = this.readConfig();
    const mapName = Dank.world.map();
    if (!mapName) return 200;
    if (mapName !== this.lastMap) this.onMapTransition(mapName);

    const activeMissions = Dank.missions.getActive(this.cfg.branchFilter);
    const keywords = Dank.missions.getKeywords(this.cfg.branchFilter);

    if (Dank.world.isNexus()) return this.handleNexus(keywords, activeMissions);
    if (Dank.world.isGuildHall()) return this.handleGuildHall();
    if (Dank.world.isVault()) return this.handleVault();
    if (Dank.world.inSafeZone()) {
      this.resetCombatOverrides();
      Dank.ui.status(`In safe zone (${mapName})`);
      return 300;
    }
    return this.handleRealmOrDungeon(keywords, activeMissions);
  }

  onStop() {
    this.resetCombatOverrides();
    Dank.nav.stop();
    Dank.nav.stopFollow();
    Dank.ui.log("[battlepass] Battlepass Farmer stopped.");
  }
}
