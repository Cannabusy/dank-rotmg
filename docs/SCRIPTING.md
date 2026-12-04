# DankRealm Scripting & SDK Guide (`@dankrealm/sdk`)

DankRealm's **Scripts** tab supports three ways to automate gameplay:

1. **`.txt` Command Scripts** — simple line-by-line proxy & movement commands.
2. **Visual Flow Builder** — no-code step blocks (`walk`, `portal`, `follow`, `tpquest`, `wait`, `connect`, `onMapChanged`, `onHpBelow`, `onBagDropped`) that compile to `@dankrealm/sdk` JavaScript.
3. **ES Module Script Packages (`.mjs` / `.js`)** — full programmatic control via the `@dankrealm/sdk` (`Dank`) runtime (with `@realmengine/sdk` alias compatibility).

Scripts are stored in `%USERPROFILE%\Documents\dankrealm\scripts\` (or the repo's `scripts/` folder).

---

## 1. Script Package Structure

A packaged script lives in its own folder with a `realmengine.script.json` manifest and an entry `.mjs` file:

```
scripts/
  my-farmer/
    realmengine.script.json
    index.mjs
```

### `realmengine.script.json`

```json
{
  "id": "my-farmer",
  "name": "My Realm Farmer",
  "version": "1.0.0",
  "developer": "You",
  "description": "Farms realm quests with Unified Dodge and Beacon retreat.",
  "entry": "index.mjs",
  "files": ["index.mjs"]
}
```

---

## 2. Built-In Safety Guards & Rate Limits

Configured in the **Scripts** tab UI and enforced automatically by the runtime:

| Guard / Limit | Default | Behavior |
| --- | --- | --- |
| **Low-HP Stop % (`guardHpPct`)** | `35%` | Immediately aborts the running script and clears `walkTargetActive` if player HP drops below threshold outside Nexus. |
| **Stop on Nexus (`stopOnNexus`)** | `true` | Halts the script if the player transitions back to `Nexus` from a Realm/Dungeon (e.g. after Auto-Nexus). |
| **Enforce SafeWalk (`enforceSafeWalk`)** | `true` | Automatically enables `safe-walk` while a script is running so A* paths avoid damaging tiles. |
| **Rate Limits** | — | `walkTo` (`250ms`), `enterPortal` / `walkAndEnter` (`1200–1500ms`), `tp` / `tpQuest` (`10,000ms`), `command` (`500ms`). |

---

## 3. Script Lifecycle Patterns

### Option A: Async Function

```js
import { Dank } from '@dankrealm/sdk';

export default async function (dank) {
  dank.ui.log('Script started in ' + dank.self.map);

  while (!dank.signal.aborted) {
    const quest = dank.world.quest();
    if (quest && quest.distance > 6) {
      await dank.nav.walkTo(quest);
    }
    await dank.sleep(250);
  }
}
```

### Option B: Class Lifecycle (`onStart`, `onLoop`, `onStop`)

Return a millisecond delay from `onLoop(dank)` (defaults to ~150ms if omitted):

```js
import { Dank } from '@dankrealm/sdk';

export default class MyFarmer {
  onStart(dank) {
    dank.config.setDodgeMode('unified');
    dank.config.setSafeWalk(true);
    dank.config.setAutoFire(true);
    dank.ui.status('Running');
  }

  onLoop(dank) {
    if (dank.world.isNexus()) {
      const realm = dank.world.portals().find((p) => /realm|oryx/i.test(p.name));
      if (realm) dank.nav.walkAndEnter(realm);
      return 500;
    }

    dank.tactical.autoScaleDodge();
    const quest = dank.world.quest();
    if (quest && quest.distance > 5) {
      dank.nav.walkTo(quest);
    }
    return 150;
  }

  onStop(dank) {
    dank.nav.stop();
    dank.ui.status('Stopped');
  }
}
```

---

## 4. `@dankrealm/sdk` API Reference

### `Dank.self` (Local Player State)
- **Properties:** `x`, `y`, `hp`, `maxHp`, `hpPct`, `mp`, `maxMp`, `level`, `map`, `effects`
- **Debuff helpers:** `isQuiet()`, `isSlowed()`, `isSick()`, `isParalyzed()`
- **`distanceTo(x, y)` / `distanceTo({ x, y })`** — Euclidean distance in tiles from the player.
- **`survivalBudget()`** — returns `{ hpPct, sick, lowResources, recommendedStandoff, recommendedHitScale }`.

### `Dank.world` (Map & Entities)
- **Zone checks:** `map()`, `isNexus()`, `isVault()`, `isRealm()`
- **Entity queries:** `portals()`, `beacons()`, `enemies()`, `players()`, `bags()`
- **`quest()`** — returns the active quest entity or `null`.
- **`questBossState()`** — returns `{ ...quest, hpPct, counterPresent, phase: 'DPS' | 'COUNTER_HOLD' | 'SURVIVE' }`.
- **`isDead(idOrObj)`** — checks whether an entity is dead or despawned.

### `Dank.loot`
- **`rareBags()`** — returns nearby Blue, Gold, Orange, Red, and White loot bags.

### `Dank.nav` / `Dank.move` (Navigation & World Actions)
- **`walkTo(x, y)` / `walkTo({ x, y })`** — drives the DLL A* navigator (`walk_to_portal`). Runs in parallel with **Unified Auto-Dodge** so the bot dodges projectiles while still progressing toward the goal.
- **`stop()`** — clears `walkTargetActive`.
- **`walkAndEnter(portal)`** — A* walks to the portal and enters it via `/enterid`.
- **`enterPortal(nameOrId)`** — sends `/enter` or `/enterid`.
- **`hopBeacon(targetX, targetY)`** — walks to the closest Teleport Beacon that saves `>8` tiles.
- **`follow(name)` / `stopFollow()`** — starts or stops Auto-Follow.
- **`tp(name)` / `tpQuest()` / `canTp()`** — teleports to a player or quest (subject to `/tp` cooldown).
- **`recon()` / `connect(server)`** — reconnects to last dungeon or switches server.

### `Dank.config` & `Dank.tactical`
- **`setPlugin(pluginId, key, value)`** — updates any plugin toggle or setting live.
- **`setDodgeMode(mode)`** — sets `autoDodgeMode` (`'unified'` -> `7`, `'re-plus'` -> `1`, etc.).
- **`setSafeWalk(enabled)`** — toggles `safe-walk`.
- **`setAutoFire(enabled)`** — toggles `auto-shoot`.
- **`Dank.tactical.autoScaleDodge()`** — dynamically scales `udodgeHitScale` and `udodgeEnemyStandoff` based on `Dank.self.survivalBudget()`.

### `Dank.ui`, `Dank.events`, & Utilities
- **Logging:** `Dank.ui.status(msg)`, `Dank.ui.log(msg)`, `Dank.ui.warn(msg)`, `Dank.ui.error(msg)`
- **Events** (each returns an `unsubscribe()` function):
  - `Dank.events.onMapChanged(cb)`
  - `Dank.events.onBagDropped(cb)`
  - `Dank.events.onPortalSpawned(cb)`
  - `Dank.events.onQuestChanged(cb)`
- **Commands & Timing:** `Dank.command(cmd)` (e.g. `"/pq"`, `"/con USEast"`), `Dank.sleep(ms)` (abort-aware), `Dank.signal` (`AbortSignal`).

---

## 5. `.txt` Command Scripts

For quick one-off routines, `.txt` scripts execute one command per line:

```text
/con USEast
/pq
walk 125 140
/loc
/recon
```

See the `scripts/` directory (such as `scripts/adept-biome-farmer/` and `scripts/farmer/`) for full production examples.
