# dank-rotmg

A Windows desktop companion, MITM packet proxy, and internal DX11/IL2CPP overlay for **Realm of the Mad God Exalt**.

> **Disclaimer:** Provided for educational and research purposes only. Using third-party tools or automation on live servers violates the game's Terms of Service and may result in account bans.

---

## Documentation

- **[Plugin Reference & Configs](docs/PLUGINS.md)** — Full breakdown of all 37 plugins, their execution layer (`DLL` / `PROXY` / `HYBRID`), intent, and every configuration key/default.
- **[Scripting & SDK Guide (`@dankrealm/sdk`)](docs/SCRIPTING.md)** — How to write `.mjs` script packages, `.txt` command scripts, or Visual Flow Builder routines, plus safety guards and API reference.
- **[Architecture](docs/architecture.md)** — Proxy, IPC bridge, and IL2CPP DLL design.

---

## Overview

### Proxy & Packet Engine (`dank/`)
- Local RC4-encrypted TCP proxy with live `UPDATE` / `NEWTICK` / `ENEMYSHOOT` / `AOE` parsing.
- **Survival & Combat:** Predictive **Auto-Nexus**, Conditional JIT **Auto-Eat**, **Auto-Ability**, **Anti-Debuffs**, and **Hitless**.
- **Automation & QoL:** Priority **Auto-Loot**, **Portal Tools**, **Dungeon TP**, **Auto-Recon**, **Trade Guard**, **Chat Filter**, and **Anti-Lag** (including teleport/Nexus FX & sound suppression).
- **Diagnostics:** **DPS Meter**, **Packet Logger**, **Ping Watcher**, and **Reconnect/Connect Tools** (`/con`, `/goto`, `/recon`, `/tp`, `/pq`).

### Internal Overlay & Combat (`internal/`)
- DirectX 11 ImGui menu + IL2CPP runtime hooks (`dank-realm.dll`).
- **Unified Auto-Dodge** (`RE++ x PJDodge`) running in parallel with A* navigation, plus **Auto-Aim**, **Auto-Shoot**, **Safe Walk**, **Collider Scaling**, **Wall NoClip**, **Big Loot Bags**, **Endgame Callouts**, **AoE Danger**, and **Camera Controls**.

### Desktop UI & Account Tools (`dank/ui/`)
- Tauri + React + TypeScript dashboard with live character stats, equipped skin portraits, pots-to-max tracking, plugin toggles, and proxy commands.
- **Account Manager & Vault Peeker:** Multi-account DPAPI-encrypted storage, `/char/list` sync (characters, skins, pets, vaults, seasonal vaults, gifts, potion rack), item search, and daily login automation.

### Script System (`@dankrealm/sdk`)
Run `.txt` command lists, no-code Visual Flows, or full ES Module `.mjs` scripts from the **Scripts** tab with built-in Low-HP abort (`guardHpPct`), Nexus-escape stop, and `SafeWalk` enforcement:

```js
import { Dank } from '@dankrealm/sdk';

export default async function (dank) {
  dank.config.setDodgeMode('unified');
  dank.config.setSafeWalk(true);
  while (!dank.signal.aborted) {
    const quest = dank.world.quest();
    if (quest && quest.distance > 5) await dank.nav.walkTo(quest);
    await dank.sleep(200);
  }
}
```

See [docs/SCRIPTING.md](docs/SCRIPTING.md) for the full SDK reference and `scripts/` for complete examples.

---

## Project Layout

| Directory | Description |
| --- | --- |
| `dank/` | Rust/Tauri desktop app, MITM proxy, packet parser, account store, and IPC bridge |
| `dank/ui/` | React + TypeScript + Vite frontend (`game-data.json`, item/skin sprite sheets) |
| `internal/` | C++20 IL2CPP DLL (`dank-realm.dll`) with DX11 ImGui menu and movement/aim hooks |
| `scripts/` | Built-in `.mjs` automation script packages (`realmengine.script.json` + entry) |
| `docs/` | Plugin reference, `@dankrealm/sdk` guide, and architecture docs |
| `assets/` | Built DLL artifacts (`dank-realm.dll`, `winhttp.dll`) |
| `schemas/` | JSON schemas for configuration and telemetry |

---

## Prerequisites (Windows x64)

- [Rust](https://rustup.rs/) (`cargo`)
- [Node.js](https://nodejs.org/) (`npm`)
- [Visual Studio 2022](https://visualstudio.microsoft.com/) (or Build Tools) with **Desktop development with C++** (`MSBuild.exe`)

---

## Build & Test

```bat
:: Full release build (C++ DLL + React UI + Rust/Tauri executable)
build.bat release

:: Debug build
build.bat debug

:: Build and launch immediately
build.bat release run
```

Outputs:
- **DLL:** `assets\dank-realm.dll`
- **Executable:** `dank\target\release\DankRealm.exe`

```bat
:: Rust unit tests
cd dank && cargo test

:: UI tests
cd dank\ui && npm test
```

---

## License

[MIT](LICENSE)
