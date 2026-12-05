# DankRealm Plugins & Configuration Reference

Every plugin runs in one of three layers:
- **DLL (`internal/`)**: In-process C++ hooks and DX11 ImGui rendering (`dank-realm.dll`).
- **PROXY (`dank/`)**: Out-of-process Rust RC4 MITM proxy inspecting/rewriting packets.
- **HYBRID**: Combines proxy packet telemetry with DLL execution/rendering.

All toggles and settings persist in `%USERPROFILE%\Documents\dankrealm\plugin-config.json`.

---

## Combat

### Auto Aim (`auto-aim`) — DLL (Default: `on`)
**Intent:** Acquires valid enemy targets and redirects weapon shots toward predicted positions.

| Key | Label | Default | Purpose |
| --- | --- | --- | --- |
| `autoAimMode` | Aim mode | `"2"` | Target selection rule (`Closest`, `Highest HP`, `Closest to Cursor`). |
| `autoAimPrioritizeBosses` | Boss priority | `true` | Locks onto quest/boss targets before trash mobs. |
| `autoAimIgnoreWalls` | Skip walls | `true` | Ignores walls/pillars without health bars. |
| `autoAimIgnoreScenery` | Skip breakables | `true` | Ignores non-shooting scenery and breakables. |
| `autoAimIgnoreCubes` | Skip Cubes | `false` | Skips Cube enemies to preserve the *Friend of the Cubes* fame bonus. |
| `autoAimShootInvulnerable` | Aim invuln | `false` | Allows targeting enemies while Invulnerable or Invincible. |
| `autoAimShootStasis` | Aim stasis | `true` | Allows targeting enemies while in Stasis (useful for bosses). |
| `autoAimShootWhileStealthed` | Shoot stealthed | `true` | Continues firing while invisible/stealthed. |
| `projectileNoclipEnabled` | Proj noclip | `false` | Client-side projectile obstacle bypass. |
| `autoAimShowTargetOverlay` | Target reticle | `true` | Draws a reticle and aim line on the locked target. |
| `autoAimMouseBoundingEnabled` | Mouse bounding | `true` | Restricts targeting to a radius around the cursor. |
| `autoAimMouseBoundingRange` | Mouse bounding range | `4` | Cursor search radius in tiles. |
| `autoAimRangeLeadBias` | Extra lead range | `1` | Extra tiles beyond weapon range when leading moving targets. |

### Auto Shoot (`auto-shoot`) — DLL (Default: `on`)
**Intent:** Automatically fires your weapon whenever Auto-Aim has an eligible target in range.

### Auto Dodge (`auto-dodge`) — DLL (Default: `off`)
**Intent:** Evaluates incoming projectiles, ground hazards, and enemy contact threats to steer your character safely. Supports multiple solvers via `autoDodgeMode`; **Unified (RE++ x PJDodge)** (`"7"`) is recommended and runs in parallel with A* `walkTo` script goals.

- **Global settings:**
  - `autoDodgeMode` (`"7"`): Active solver (`RE-Plus`, `RE-Sim (Grid)`, `zDodge`, `RE++`, `PJDodge`, `Unified`).
  - `_ui_capFps60` (`false`): Optional 60 FPS cap while dodging.
  - `dodgeHitScale` (`1`): Global projectile hitbox radius multiplier.
- **Unified (`mode: 7`) key settings:**
  - `udodgeLaneTiles` (`12`), `udodgeReactMargin` (`0.6`), `udodgeHitScale` (`1`), `udodgeStepTiles` (`0` = auto), `udodgeOrbitRange` (`0` = auto), `udodgeEnemyStandoff` (`1`)
  - `udodgeAoePacket` (`true`): Dodges server AoE blast zones parsed from packets.
  - `udodgePacketShot` (`true`): Uses proxy-parsed `ENEMYSHOOT` shots for early reaction.
  - `udodgeFieldEscape` (`true`), `udodgeFallbackSidestep` (`true`), `udodgeAutopilot` (`false`), `udodgeLockFollow` (`false`), `udodgeFollowLantern` (`false`)
  - `udodgeDrawPath` (`true`), `udodgeDebugOverlay` (`false`)
- **Solver-specific tuning:** `xdodge*` (`RE-Plus`), `rollout*` (`RE-Sim`), `zdodge*` (`zDodge`), `repp*` (`RE++`), `pjdodge*` (`PJDodge`) expose horizon/react windows, hit-scale, lateral/perp weights, enemy avoidance, WASD yield, and debug overlays.

### Auto Ability (`auto-ability`) — HYBRID (Default: `off`)
**Intent:** Automatically casts class abilities (heals, self-buffs, mystic orbs, or targeted spells/skulls/poisons) according to MP, HP, and target rules.

| Key | Label | Default | Purpose |
| --- | --- | --- | --- |
| `_ui_abilityClassPreset` | Class profile | `"0"` | Overrides automatic class behavior preset. |
| `autoAbilityMpPct` | Minimum MP Left (%) | `25` | Reserves at least this % MP before casting. |
| `_ui_customAbilityCooldownMs` | Custom Cooldown (ms) | `1000` | Minimum interval between casts. |
| `_ui_minAutohealHpPct` | Min Autoheal HP (%) | `80` | HP threshold for heal abilities (Priest, Necro, Paladin). |
| `_ui_healAllies` | Heal nearby allies | `true` | Triggers Priest heal when nearby allies drop below threshold. |
| `_ui_abilityBuffRefresh` | Refresh self-buffs | `true` | Re-casts Warrior/Paladin/etc. buffs on expiry. |
| `autoAbilityWizardMode` | Wizard spell-bomb | `false` | Places Wizard spells directly on target center. |
| `_ui_offsetPenetratingBlast` | Offset Penetrating Blast | `false` | Offsets spell placement for Penetrating Blast. |
| `_ui_mysticOrbTargetSelf` | Mystic Orb Target Self | `false` | Casts Mystic orb centered on self. |
| `_ui_abilityTargetMode` | Target priority | `"2"` | Target selection rule for offensive abilities. |
| `_ui_minEnemyHpPct` | Min Enemy HP (%) | `0` | Skips casting on nearly dead targets. |
| `_ui_minEnemyGroupSize` | Min Enemy Group Size | `0` | Requires at least N nearby enemies before casting. |
| `_ui_skipScenery` | Skip walls / breakables | `true` | Prevents wasting MP on scenery. |
| `_ui_ignoreCubes` | Friend of the Cubes | `false` | Avoids hitting Cubes with abilities. |
| `_ui_selfNeedsTarget` | Only with enemy in range | `true` | Requires a nearby enemy before casting self-buffs. |
| `_ui_autoDrinkMpAfterQuiet` | Auto drink MP after Quiet | `false` | Drinks MP pot after Quiet wears off. |
| `_ui_showAutoAbilityNotifs` | Activation Notifs | `false` | Shows HUD/log notifications on cast. |
| `_ui_abilityMundaneSafe` | Mundane guard | `false` | Blocks all ability casts to keep the *Mundane* fame bonus. |
| `_ui_safeZonePause` | Pause in safe zones | `true` | Disables Auto-Ability in Nexus, Vault, and Guild Hall. |

---

## Defense

### Auto Nexus (`auto-nexus`) — HYBRID (Default: `on`)
**Intent:** Sends `ESCAPE` (`PKT_ESCAPE`) before lethal damage lands using HP thresholds, burst detection, and projectile/tile prediction.

| Key | Label | Default | Purpose |
| --- | --- | --- | --- |
| `_ui_forceAutoNexusHealth` | HP threshold (%) | `35` | Escapes to Nexus when HP falls below this %. |
| `_ui_burstGuard` | Burst guard | `true` | Escapes early if imminent burst damage would breach threshold. |
| `autoNexusProjPredict` | Predictive (projectile) | `true` | Simulates incoming bullets over the horizon. |
| `autoNexusTilePredict` | Predictive (tile damage) | `true` | Factors damaging ground tiles into survival math. |
| `autoNexusPredictedTimeMs` | Prediction horizon (ms) | `250` | Lookahead window (ms) for incoming hits. |
| `autoNexusDebugDraw` | Debug draw | `false` | Renders lethal trajectory warnings on screen. |

### Hitless (`hitless`) — PROXY (Default: `off`)
**Intent:** Drops outbound `PLAYERHIT` packets so bullet hits are not reported (server-side AoE and ground tile damage still apply).

### Auto Eat (`auto-eat`) — PROXY (Default: `on`)
**Intent:** Consumes HP/MP potions from inventory, backpack, or quickslots using threshold rules and Conditional JIT burst prediction.

| Key | Label | Default | Purpose |
| --- | --- | --- | --- |
| `_ui_autoEatHpEnabled` | Auto drink HP | `true` | Drinks HP potions below HP threshold. |
| `_ui_autoEatPreEat` | Conditional JIT eat | `true` | Drinks just-in-time before imminent unavoidable damage (with overheal guard). |
| `_ui_autoEatHpPct` | HP threshold (%) | `60` | HP % trigger for drinking. |
| `_ui_autoEatMpEnabled` | Auto drink MP | `false` | Drinks MP potions below MP threshold. |
| `_ui_autoEatMpPct` | MP threshold (%) | `25` | MP % trigger for drinking. |
| `_ui_autoEatCooldownMs` | Drink cooldown (ms) | `500` | Minimum delay between drinks. |
| `_ui_autoEatFromInventory` | Use inventory & backpack | `true` | Allows consuming from main inventory and backpack. |
| `_ui_autoEatFromQuickSlots` | Use quickslots | `true` | Allows consuming from all 3 quickslots. |
| `_ui_autoEatSafeZonePause` | Pause in safe zones | `true` | Pauses in Nexus, Vault, and Guild Hall. |
| `_ui_autoEatThirstySafe` | Thirsty guard | `false` | Blocks inventory potion drinking to keep *Thirsty* fame bonus. |
| `_ui_jitTickMarginMs` | JIT tick margin (ms) | `25` | Extra server-tick margin added to RTT for JIT eat. |

### Anti-Debuffs (`anti-debuffs`) — PROXY (Default: `on`)
**Intent:** Strips selected status-effect bits from incoming `UPDATE`/`NEWTICK` packets client-side so debilitating visuals or movement penalties do not affect you.
- Visual/control debuffs default **`true`**: `_ui_ignoreBlind`, `_ui_ignoreHallucinating`, `_ui_ignoreDrunk`, `_ui_ignoreConfused`, `_ui_ignoreUnstable`, `_ui_ignoreDarkness`.
- Gameplay debuffs default **`false`** (toggle individually): `_ui_ignoreQuiet`, `_ui_ignoreWeak`, `_ui_ignoreSlowed`, `_ui_ignoreSick`, `_ui_ignoreDazed`, `_ui_ignoreStunned`, `_ui_ignoreCurse`, `_ui_ignoreParalyzed`, `_ui_ignoreBleeding`, `_ui_ignoreArmorBreak`, `_ui_ignorePetStasis`, `_ui_ignorePetrified`, `_ui_ignoreSilence`, `_ui_ignoreExposed`.

---

## Movement

### Collider (`collider`) — DLL (Default: `off`)
**Intent:** Scales your player collision radius (`colliderMultiplier`, default `0.5`) for tighter bullet-hell dodging.

### Wall NoClip (`noclip`) — DLL (Default: `off`)
**Intent:** Disables solid wall collisions (`playerNoclipActive`, default `true`) inside already-rendered map chunks (respects a 16s server grace window).

### Speed / Slow (`speed-hack`) — DLL (Default: `off`)
**Intent:** Scales movement speed (`speedHackMult`, default `1.0`; `>1.35x` risks rubberbanding/DC) or enables Shift-hold micro-dodge slow-walk (`_ui_holdSlowWalkEnabled` `false`, `_ui_holdSlowWalkMult` `0.6`).

### Safe Walk (`safe-walk`) — DLL (Default: `off`)
**Intent:** Treats damaging ground tiles (Lava, Evil Water, Quicksand, etc.) as impassable during Auto-Dodge and A* navigation.

### Auto Follow (`follow`) — HYBRID (Default: `off`)
**Intent:** Follows a target player (`followEntityName`, or `/follow <name>`) via the DLL A* navigator, with optional `_ui_crowdFollowFallback` (`false`) to switch to the nearest player if the target leaves.

### Teleport (`teleport`) — PROXY (Default: `on`)
**Intent:** Adds `/tp <name>`, `/tp! <name>`, and `/pq` commands with `_ui_safeTpGuard` (`true`, blocks `/tp` onto players below 35% HP) and `_ui_bootsOnGroundGuard` (`false`, preserves *Boots on the Ground*).

---

## Utility

### Auto Loot (`auto-loot`) — PROXY (Default: `off`)
**Intent:** Scans nearby loot bags and swaps matching items into open inventory/backpack/quickslots, optionally walking to rare bags.

| Key | Default | Purpose |
| --- | --- | --- |
| `_ui_minWeaponTier` / `Ability` / `Armor` / `Ring` | `14` / `7` / `14` / `7` | Minimum tiered gear to loot. |
| `_ui_lootHpPots` / `_ui_lootMpPots` | `true` / `false` | Loot HP/MP potions. |
| `_ui_overfillHpPots` / `_ui_overfillMpPots` | `false` / `false` | Continue looting HP/MP pots into inventory when quickslots are full. |
| `_ui_lootMarks` / `Uts` / `Sts` / `StatPots` / `Eggs` | `false` / `true` / `true` / `true` / `false` | Category toggles. |
| `_ui_onlyNeededStatPots` | `false` | Skips stat pots for stats already maxed on the active character. |
| `_ui_stackConsumables` | `true` | Stacks consumables into matching quickslots. |
| `_ui_publicDelay` | `false` | Waits briefly before looting public bags. |
| `_ui_lootWishlist` / `_ui_lootBlacklist` | `""` | Comma-separated item names or IDs to always loot or always skip. |
| `_ui_walkToBagLoot` / `_ui_walkToBagMaxDist` | `false` / `12` | Walks to bags containing matching loot within max tile distance. |

### Portal Tools (`portal-tools`) — PROXY (Default: `off`)
**Intent:** Enlarges portal sprites (`_ui_bigPortals` `true`, `_ui_portalScale` `200%`), shows despawn timers, and optionally calls rare portals (`_ui_autoCallPortals` `false`).

### Dungeon TP (`dungeon-tp`) — PROXY (Default: `off`)
**Intent:** Auto-teleports to players calling matching dungeon keywords (`_ui_autoTpFilter`, default `"shatters,o3,cult,void,fungal,nest"`).

### Auto Recon (`auto-recon`) — PROXY (Default: `off`)
**Intent:** Automatically rejoins your last dungeon after Auto-Nexus (also available manually via `/recon`).

### Trade Guard (`trade-guard`) — PROXY (Default: `on`)
**Intent:** Blocks accidental trade-accept clicks for `_ui_tradeGuardMs` (`1500ms`) after the other player modifies their offer.

### Chat Filter (`chat-filter`) — PROXY (Default: `on`)
**Intent:** Suppresses noisy `TEXT` packets (`_ui_blockAds` `true`, `_ui_blockOryx` `false`, `_ui_blockServerMsg` `false`).

### Anti-AFK (`anti-afk`) — PROXY (Default: `off`)
**Intent:** Nudges movement slightly after `_ui_antiAfkIntervalSec` (`240s`) of inactivity to prevent idle disconnects.

### Character Tracker (`character-tracker`) — PROXY (Default: `on`)
**Intent:** Displays live character portrait, stats, pots-to-max, and equipment/inventory on the Home dashboard.

### Account Manager (`account-manager`) — PROXY (Default: `on`)
**Intent:** Enables the **Accounts & Vault Peeker** sidebar tab (multi-account DPAPI storage, `/char/list` sync, item search, and daily login runner).

### Auto Scripts (`auto-scripts`) — HYBRID (Default: `on`)
**Intent:** Enables the **Scripts** sidebar tab and Home script runner card.

---

## Visual

### Camera (`camera-controls`) — DLL (Default: `off`)
**Intent:** Overrides camera zoom (`cameraZoomActive` `false`, `cameraZoomValue` `8`), rotation angle (`cameraAngleActive` `false`, `cameraAngleValue` `0`), and player centering (`cameraCenteringActive` `false`, `cameraCentered` `true`).

### FPS Cap (`fps-setter`) — DLL (Default: `off`)
**Intent:** Overrides the game's target framerate (`targetFrameRate`, `-1` = uncapped).

### Glow (`glow`) — PROXY (Default: `off`)
**Intent:** Rewrites your character's glow stat color (`_ui_glowColor`, default `"0"`).

### Big Bags (`big-loot-bags`) — PROXY (Default: `off`)
**Intent:** Scales loot bag sprites (`_ui_bagScale` `175%`) filtered by tier (`_ui_bagScaleFilter` `"0"` = All, Soulbound+, Rare+, or White & Red).

### Callouts (`endgame-callouts`) — DLL (Default: `off`)
**Intent:** Highlights Oryx's Sanctuary Monuments, Leucoryx Counters, and Treasurer Gemsbok on screen and in the dashboard.

### AoE Danger (`aoe-danger`) — DLL (Default: `off`)
**Intent:** Highlights damaging ground tiles and enemy/boss AoE blast zones with countdown rings.

### Spoofing (`spoofing`) — PROXY (Default: `off`)
**Intent:** Client-side visual overrides for name (`_ui_spoofName`, `_ui_displayedName`), stars (`_ui_spoofStars`, `_ui_displayedStars`), guild (`_ui_spoofGuild`, `_ui_displayedGuild`), skin (`skinOverrideEnabled`, `skinOverrideId`), pet (`petSkinOverrideEnabled`, `petSkinOverrideId`), title (`titleOverrideEnabled`, `titleOverrideId`), and entrance (`entranceOverrideEnabled`, `entranceOverrideId`).

---

## Network

### Connect Tools (`connect-tools`) — PROXY (Default: `on`)
**Intent:** Enables `/con <server>`, `/goto <ip>`, default server selection (`_ui_defaultServer`), and IP-leak protection (`_ui_blockIpLeak` `true`).

### Lag Switch (`socket`) — DLL (Default: `off`)
**Intent:** Holds outbound packets while holding `socketHotkey` (`"V"`, gated by `socketHotkeyActive` `false`). Prolonged holds cause disconnects.

### Anti-Lag (`anti-lag`) — PROXY (Default: `off`)
**Intent:** Strips non-essential entities, particles, and sounds to maximize FPS in large raids.

| Key | Default | Purpose |
| --- | --- | --- |
| `_ui_hideOtherPlayers` | `false` | Hides other player sprites (`_ui_showGuildPlayers` `true`, `_ui_minStarsToShow` `0` override). |
| `_ui_allyPlayerSize` / `_ui_localPlayerSize` | `100` / `100` | Resizes ally (`0` = hide) and local player sprites. |
| `_ui_petVisibility` | `"0"` | Controls ally pet visibility. |
| `_ui_stripParticles` | `true` | Drops cosmetic particle `SHOWEFFECT` packets. |
| `_ui_stripTeleportFx` | `true` | Blocks teleport, Nexus escape, and cosmetic ring/notification FX. |
| `_ui_muteOtherSounds` | `false` | Blocks non-critical `PLAYSOUND` packets. |
| `_ui_keepTelegraphEffects` | `true` | Preserves dangerous boss/enemy AoE telegraph effects. |
| `_ui_stripExpPopups` | `false` | Hides `+EXP` floating text popups. |
| `_ui_stripProjectileVisuals` | `true` | Strips other players' `ALLYSHOOT` projectiles. |

---

## Debug

### Admin (`admin`) — DLL (Default: `off`)
**Intent:** Exposes diagnostic overlays (`xdodgeDrawProjPred` `false`, `xdodgeDebugPredLongMs` `250`, `showPluginFloatingText` `true`), IL2CPP metadata dumping, and DLL controls.

### DPS Meter (`damage-sniffer`) — PROXY (Default: `off`)
**Intent:** Tracks rolling DPS (`_ui_dpsWindow` `10s`), Soulbound progress, hit logs (`_ui_logHits` `false`), and boss HP% phase alerts (`_ui_bossPhaseAlerts` `true`).

### Packet Log (`packet-logger`) — PROXY (Default: `off`)
**Intent:** Logs packet traffic and unknown packet IDs to `%USERPROFILE%\Documents\dankrealm\dankrealm.log` and `unknown_packets.log` (`_ui_logServer` `true`, `_ui_logClient` `false`, `_ui_packetDumpHex` `false`, `_ui_recordBehavior` `false` JSONL behavior corpus).

### Ping Watcher (`ping-watcher`) — PROXY (Default: `on`)
**Intent:** Monitors live packet throughput, RTT, connection phase, and IL2CPP bridge health.
