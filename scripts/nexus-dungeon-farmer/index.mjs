import { Dank } from "@dankrealm/sdk";
import helpers from "./dungeon-intelligence.mjs";

export default class NexusDungeonFarmer {
  constructor() {
    this.cfg = {};
    this.state = "INIT";
    this.nexusAnchor = null;
    this.lastMap = "";
    this.ghallState = {
      saidPotsAt: 0,
      lastCooldownAt: 0,
      enteredAt: 0,
    };
    this.dungeonState = {
      enteredAt: 0,
      sawBossOrChest: false,
      bossClearedAt: 0,
      bagHoldUntil: 0,
      noAllySince: 0,
    };
    this.runtimeState = {
      lastAutoFire: null,
      lastLockId: null,
      lastHitScale: null,
      lastStandoff: null,
    };
  }

  readConfig() {
    const g = (k, d) => Dank.config.get(k, d);
    return {
      filterMode: g("filterMode", "All Dungeons"),
      dg_o3: g("dg_o3", true),
      dg_shatters: g("dg_shatters", true),
      dg_halls: g("dg_halls", true),
      dg_moonlight: g("dg_moonlight", true),
      dg_cavern: g("dg_cavern", true),
      dg_nest: g("dg_nest", true),
      dg_kogbold: g("dg_kogbold", true),
      dg_tomb_ot: g("dg_tomb_ot", false),
      dg_godlands: g("dg_godlands", false),
      dg_event: g("dg_event", true),
      targetPortals: g("targetPortals", "all"),
      ignoreRealmPortals: g("ignoreRealmPortals", true),
      portalMinPlayers: Number(g("portalMinPlayers", 0)),
      followGroupInDungeon: g("followGroupInDungeon", true),
      followLeaderIgn: g("followLeaderIgn", ""),
      chainStrategy: g("chainStrategy", "Follow Group"),
      returnToCenterInNexus: g("returnToCenterInNexus", true),
      enableGhallRestock: g("enableGhallRestock", true),
      minHpPots: Number(g("minHpPots", 4)),
      minMpPots: Number(g("minMpPots", 2)),
      targetHpPots: Number(g("targetHpPots", 6)),
      targetMpPots: Number(g("targetMpPots", 6)),
      ghallChatTrigger: g("ghallChatTrigger", "pots"),
      ghallRestockCooldownSec: Number(g("ghallRestockCooldownSec", 60)),
      usePhasePrediction: g("usePhasePrediction", true),
      maxBagWaitMs: Number(g("maxBagWaitMs", 3500)),
      autoDepositVault: g("autoDepositVault", true),
      minFreeSlotsToVault: Number(g("minFreeSlotsToVault", 2)),
    };
  }

  onStart() {
    this.cfg = this.readConfig();
    Dank.config.setSafeWalk(true);
    Dank.config.setDodgeMode("unified");
    Dank.config.setPlugin("auto-aim", "autoAimEnabled", true);
    Dank.config.setAutoFire(true);
    Dank.config.setPlugin("auto-loot", "enabled", true);
    Dank.config.setPlugin("auto-loot", "stackConsumables", true);
    Dank.config.setPlugin("auto-loot", "walkToBagLoot", true);
    Dank.ui.log("[farmer] Nexus Dungeon Farmer started (Guild Hall pot loop + boss phase autopilot ON)");
    Dank.ui.status("Nexus Dungeon Farmer Ready");
  }

  resetCombatOverrides() {
    if (this.runtimeState.lastLockId) {
      this.runtimeState.lastLockId = 0;
      Dank.config.setPlugin("auto-dodge", "scriptEnemyLockId", 0);
    }
    if (this.runtimeState.lastAutoFire === false) {
      this.runtimeState.lastAutoFire = true;
      Dank.config.setAutoFire(true);
    }
  }

  onMapTransition(mapName) {
    this.lastMap = mapName;
    this.resetCombatOverrides();
    Dank.nav.stopFollow();
    const now = Date.now();
    if (Dank.world.isGuildHall()) {
      this.ghallState.enteredAt = now;
      this.ghallState.saidPotsAt = 0;
    } else if (Dank.world.isVault()) {
      this.vaultState = { enteredAt: now, lastCooldownAt: this.vaultState?.lastCooldownAt ?? 0 };
    } else if (!Dank.world.inSafeZone()) {
      this.dungeonState = {
        enteredAt: now,
        sawBossOrChest: false,
        bossClearedAt: 0,
        bagHoldUntil: 0,
        noAllySince: 0,
      };
    } else if (Dank.world.isNexus()) {
      this.nexusAnchor = { x: Dank.self.x, y: Dank.self.y };
    }
    Dank.ui.log(`[map] Entered ${mapName}`);
  }

  needsPotRestock() {
    if (!this.cfg.enableGhallRestock) return false;
    const hp = Dank.self.hpPotCount(true);
    const mp = Dank.self.mpPotCount(true);
    return hp < this.cfg.minHpPots || mp < this.cfg.minMpPots;
  }

  hasReachedPotTarget() {
    const hp = Dank.self.hpPotCount(true);
    const mp = Dank.self.mpPotCount(true);
    return hp >= this.cfg.targetHpPots && mp >= this.cfg.targetMpPots;
  }

  handleNexus() {
    const now = Date.now();
    if (!this.nexusAnchor && Dank.self.x > 0 && Dank.self.y > 0) {
      this.nexusAnchor = { x: Dank.self.x, y: Dank.self.y };
    }

    // 1. Check Vault deposit loop if inventory is low on free space
    const vaultCdMs = 30_000;
    const vaultLast = this.vaultState?.lastCooldownAt ?? 0;
    if (this.cfg.autoDepositVault && Dank.self.freeInvSlots() <= this.cfg.minFreeSlotsToVault && Dank.vault.hasDepositableItems(true) && now - vaultLast >= vaultCdMs) {
      const vaultPortal = Dank.world.portals().find((p) => /\bvault\b|s\.vault/i.test(p.name));
      if (vaultPortal) {
        this.state = "VAULT_ENTERING";
        Dank.ui.status(`Inventory low (${Dank.self.freeInvSlots()} free) -> Vault`);
        Dank.nav.walkAndEnter(vaultPortal);
        return 250;
      }
    }

    // 2. Check Guild Hall pot restock loop
    const cdMs = Math.max(15, this.cfg.ghallRestockCooldownSec) * 1000;
    if (this.needsPotRestock() && now - this.ghallState.lastCooldownAt >= cdMs) {
      const ghallPortal = Dank.world.portals().find((p) => /guild[\s_]?hall/i.test(p.name));
      if (ghallPortal) {
        this.state = "GHALL_ENTERING";
        Dank.ui.status(
          `Restocking pots (HP=${Dank.self.hpPotCount()}/${this.cfg.targetHpPots} MP=${Dank.self.mpPotCount()}/${this.cfg.targetMpPots}) -> Guild Hall`,
        );
        Dank.nav.walkAndEnter(ghallPortal);
        return 250;
      }
    }

    // 2. Look for popped key / dungeon portal matching filters
    const portal = helpers.selectNexusPortal(Dank.world.portals(), this.cfg);
    if (portal) {
      this.state = "NEXUS_ENTERING";
      Dank.ui.status(`Entering ${portal.name} (${portal.playerCount ?? 0} nearby)`);
      Dank.nav.walkAndEnter(portal);
      return 250;
    }

    // 3. Otherwise anchor cleanly near wait point
    this.state = "NEXUS_WAIT";
    if (this.cfg.returnToCenterInNexus && this.nexusAnchor) {
      if (Dank.self.distanceTo(this.nexusAnchor) > 4.5) {
        Dank.nav.walkTo(this.nexusAnchor);
      }
    }
    Dank.ui.status(
      `Nexus standby | Pots HP=${Dank.self.hpPotCount()} MP=${Dank.self.mpPotCount()} | Scanning portals`,
    );
    return 300;
  }

  handleGuildHall() {
    const now = Date.now();
    this.state = "GHALL_RESTOCK";
    this.resetCombatOverrides();

    if (now - this.ghallState.enteredAt > 22000 || this.hasReachedPotTarget()) {
      this.ghallState.lastCooldownAt = now;
      Dank.ui.log(
        `[ghall] Restock finished (HP=${Dank.self.hpPotCount()}, MP=${Dank.self.mpPotCount()}) -> returning to Nexus`,
      );
      Dank.chat.command("/nexus");
      return 450;
    }

    // Ensure HP + MP pot looting are enabled while in Guild Hall
    Dank.config.setPlugin("auto-loot", "enabled", true);
    Dank.config.setPlugin("auto-loot", "lootHpPots", true);
    Dank.config.setPlugin("auto-loot", "lootMpPots", true);
    Dank.config.setPlugin("auto-loot", "stackConsumables", true);

    // 1. Walk to pot bag drops first so Auto-Loot picks up & stacks directly into quickslots
    const potBag = helpers.findPendingBag(Dank, 24);
    if (potBag) {
      Dank.ui.status(`Guild Hall: picking up pots (${potBag.distance.toFixed(1)}t)`);
      if (potBag.distance > 0.65) {
        Dank.nav.walkTo(potBag.x, potBag.y);
      }
      return 120;
    }

    // 2. If Potion Chest or Guill NPC is visible, walk close before/while spawning pots
    const chest = Dank.world.chests().find((c) => /potion/i.test(c.name));
    const guill = Dank.world.findEntity(/guill/i);
    const ghallAnchor = chest || guill;
    if (ghallAnchor && ghallAnchor.distance > 3.5) {
      Dank.nav.walkTo(ghallAnchor.x, ghallAnchor.y);
      if (guill && !chest && guill.distance > 6.5) {
        Dank.ui.status(`Guild Hall: walking to Guill (${guill.distance.toFixed(1)}t)`);
        return 140;
      }
    }

    // 3. Say 'pots' once arrived and after a short settle (retry once after 4s if needed)
    if (now - this.ghallState.enteredAt >= 700) {
      if (this.ghallState.saidPotsAt === 0 || (!chest && now - this.ghallState.saidPotsAt >= 4500)) {
        this.ghallState.saidPotsAt = now;
        Dank.ui.log(`[ghall] Saying '${this.cfg.ghallChatTrigger}' to spawn Potion Chest`);
        Dank.chat.say(this.cfg.ghallChatTrigger || "pots");
      }
    }

    Dank.ui.status(
      `Guild Hall restock: HP=${Dank.self.hpPotCount()}/${this.cfg.targetHpPots} MP=${Dank.self.mpPotCount()}/${this.cfg.targetMpPots}`,
    );
    return 180;
  }

  handleVault() {
    const now = Date.now();
    this.state = "VAULT_DEPOSIT";
    this.resetCombatOverrides();
    if (!this.vaultState) this.vaultState = { enteredAt: now, lastCooldownAt: 0 };

    if (now - this.vaultState.enteredAt > 25000) {
      this.vaultState.lastCooldownAt = now;
      Dank.ui.log("[vault] Deposit timeout -> returning to Nexus");
      Dank.chat.command("/nexus");
      return 450;
    }

    const res = Dank.vault.depositOne(true);
    if (res.status === "done" || res.status === "full") {
      this.vaultState.lastCooldownAt = now;
      Dank.ui.log(res.status === "full" ? "[vault] Vault chests full -> returning to Nexus" : "[vault] Finished depositing loot -> returning to Nexus");
      Dank.chat.command("/nexus");
      return 450;
    }
    if (res.status === "walk") {
      Dank.ui.status(`Vault: walking to chest (${Number(res.dist ?? 0).toFixed(1)}t)`);
      return 140;
    }
    if (res.status === "swapped") {
      Dank.ui.status(`Vault: storing item #${res.itemId}...`);
      return 550;
    }
    Dank.ui.status("Vault: waiting for chest data...");
    return 200;
  }

  handleDungeon() {
    const now = Date.now();
    const intel = Dank.tactical.bossIntel();
    helpers.applyPhaseChoreography(Dank, intel, this.cfg, this.runtimeState);

    if (intel.quest || intel.chest) {
      this.dungeonState.sawBossOrChest = true;
    }
    if (intel.chest && !this.dungeonState.bossClearedAt) {
      this.dungeonState.bossClearedAt = now;
    }

    // 1. PRIORITY LOOT: Never abandon unlooted bags (especially after boss/chest dies!)
    const pendingBag = helpers.findPendingBag(Dank, 14);
    const inImmediateDanger = Dank.self.hpPct < 45;
    if (pendingBag && !inImmediateDanger) {
      if (this.dungeonState.bagHoldUntil === 0) {
        this.dungeonState.bagHoldUntil = now + this.cfg.maxBagWaitMs;
      }
      if (now <= this.dungeonState.bagHoldUntil) {
        this.state = "LOOTING";
        Dank.ui.status(`Looting bag (${pendingBag.distance.toFixed(1)}t) before advancing`);
        if (pendingBag.distance > 0.75) {
          Dank.nav.walkTo(pendingBag.x, pendingBag.y);
        }
        return 110;
      }
    } else {
      this.dungeonState.bagHoldUntil = 0;
    }

    // 2. CHAINED / BRANCHING PORTALS: Follow group into next stage once boss/loot done
    const noActiveQuestOrChest = (!intel.quest || intel.quest.hp <= 0) && !intel.chest;
    if (this.dungeonState.sawBossOrChest && noActiveQuestOrChest && !this.dungeonState.bossClearedAt) {
      this.dungeonState.bossClearedAt = now;
    }
    if (noActiveQuestOrChest && intel.nextPortals.length > 0 && now - this.dungeonState.enteredAt > 3000) {
      const nextPortal = helpers.selectChainPortal(intel, this.cfg);
      if (nextPortal) {
        this.state = "CHAIN_PORTAL";
        Dank.ui.status(`Chaining -> ${nextPortal.name} (${nextPortal.playerCount ?? 0} nearby)`);
        Dank.nav.walkAndEnter(nextPortal);
        return 220;
      }
    }

    // 3. BOSS / PHASE CHOREOGRAPHY
    if (intel.chest) {
      this.state = "CHEST_PHASE";
      Dank.ui.status(`Attacking ${intel.chest.name} (${intel.chest.hp}/${intel.chest.maxHp})`);
      if (intel.chest.distance > 4.2) {
        Dank.nav.walkTo(intel.chest.x, intel.chest.y);
      }
      return 120;
    }

    if (intel.quest && intel.quest.hp > 0) {
      this.state = `BOSS_${intel.phase}`;
      Dank.ui.status(
        `${intel.dungeonKind.toUpperCase()} | ${intel.quest.name} ${intel.quest.hpPct.toFixed(0)}% | ${intel.phase} | HP=${Dank.self.hpPotCount()} MP=${Dank.self.mpPotCount()}`,
      );
      if (intel.quest.distance > 20.0 && Dank.nav.canTp() && intel.allyCount > 0) {
        if (!Dank.nav.tpNear(intel.quest.x, intel.quest.y, 18)) {
          Dank.nav.tpQuest();
        }
      } else if (intel.preferredSpot && distToSpot(intel.preferredSpot) > 3.5) {
        Dank.nav.walkTo(intel.preferredSpot);
      } else if (this.cfg.followGroupInDungeon && intel.groupCenter && distToSpot(intel.groupCenter) > 7.5 && intel.quest.distance > 9.0) {
        Dank.nav.walkTo(intel.groupCenter);
      } else if (intel.quest.distance > 6.5) {
        Dank.nav.walkTo(intel.quest.x, intel.quest.y);
      }
      return 100;
    }

    // 4. FOLLOW GROUP WHILE CLEARING / RUSHING (teleport if far, walk if close)
    if (this.cfg.followGroupInDungeon) {
      const anchor = helpers.findGroupAnchor(Dank, this.cfg);
      if (anchor) {
        this.dungeonState.noAllySince = 0;
        this.state = "FOLLOW_GROUP";
        Dank.ui.status(`Following group (${anchor.name} @ ${anchor.distance.toFixed(1)}t, ${anchor.count} allies)`);
        if (anchor.distance > 16.0 && Dank.nav.canTp()) {
          Dank.nav.tp(anchor.name);
          return 300;
        }
        if (anchor.distance > 3.5) {
          Dank.nav.walkTo(anchor.x, anchor.y);
        }
        return 140;
      }
    }

    // 5. COMPLETION CHECK: Boss & chest cleared + bags looted + no chain portal -> Nexus
    if (this.dungeonState.bossClearedAt > 0 && noActiveQuestOrChest && !pendingBag && intel.nextPortals.length === 0) {
      if (now - this.dungeonState.bossClearedAt >= 3500) {
        Dank.ui.log("[farmer] Boss cleared & looted -> returning to Nexus");
        Dank.chat.command("/nexus");
        return 500;
      }
      Dank.ui.status("Dungeon cleared — checking for delayed loot/portals...");
      return 200;
    }

    const selfId = Dank.self.objectId;
    const allies = Dank.world.players().filter((p) => (selfId > 0 ? p.objectId !== selfId : (p.distance ?? 0) > 0.25)).length;
    if (allies <= 0 && this.dungeonState.sawBossOrChest && now - this.dungeonState.enteredAt > 12000) {
      if (!this.dungeonState.noAllySince) this.dungeonState.noAllySince = now;
      if (now - this.dungeonState.noAllySince >= 4000) {
        Dank.ui.log("[farmer] Dungeon complete and cleared -> returning to Nexus");
        Dank.chat.command("/nexus");
        return 500;
      }
    } else {
      this.dungeonState.noAllySince = 0;
    }

    this.state = "DUNGEON_CLEAR";
    Dank.ui.status(`Clearing ${Dank.world.map()}...`);
    return 180;
  }

  onLoop() {
    this.cfg = this.readConfig();
    const mapName = Dank.world.map();
    if (!mapName) return 200;

    if (mapName !== this.lastMap) {
      this.onMapTransition(mapName);
    }

    if (Dank.world.isNexus()) {
      return this.handleNexus();
    }
    if (Dank.world.isGuildHall()) {
      return this.handleGuildHall();
    }
    if (Dank.world.isVault()) {
      return this.handleVault();
    }
    if (Dank.world.inSafeZone()) {
      this.resetCombatOverrides();
      Dank.ui.status(`In safe zone (${mapName})`);
      return 300;
    }
    return this.handleDungeon();
  }

  onStop() {
    this.resetCombatOverrides();
    Dank.nav.stop();
    Dank.nav.stopFollow();
    Dank.ui.log("[farmer] Nexus Dungeon Farmer stopped.");
  }
}

function distToSpot(spot) {
  if (!spot) return 0;
  return Dank.self.distanceTo(spot.x, spot.y);
}
