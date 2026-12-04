# dank-rotmg

A Windows desktop companion, MITM packet proxy, and internal DX11/IL2CPP overlay for **Realm of the Mad God Exalt**.

> **Disclaimer:** Provided for educational and research purposes only. Using third-party tools or automation on live servers violates the game's Terms of Service and may result in account bans.

---

## Features

- **Proxy & Packet Engine (`dank/`)**
  - Local RC4-encrypted TCP proxy with live `UPDATE` / `NEWTICK` / `ENEMYSHOOT` / `AOE` parsing.
  - **Auto-Nexus** (HP threshold, burst guard, and projectile prediction), **Auto-Eat** (JIT & pre-eat), **Auto-Ability**, **Auto-Loot**, **Anti-Debuffs**, **Anti-Lag**, **Chat Filter**, and **Trade Guard**.
  - **Dungeon Callouts**, **Damage Sniffer**, **Ping Watcher**, **Reconnect Tools**, and **Packet Logger** (`%USERPROFILE%\Documents\dankrealm\dankrealm.log`).
- **Internal Overlay & Combat (`internal/`)**
  - DirectX 11 ImGui overlay + IL2CPP runtime hooks.
  - **Auto-Dodge** (parallel goal & projectile avoidance), **Auto-Aim / KillAura**, **Auto-Shoot**, **Safe Walk**, **Collider Scaling**, **Big Loot Bags / Portals**, **Camera Controls**, and **Skin/Title Spoofing**.
- **Desktop UI (`dank/ui/`)**
  - Tauri + React + TypeScript dashboard with live character stats, equipped skin portraits, pots-to-max tracking, plugin toggles, and proxy commands.
  - **Account Manager & Vault Peeker**: multi-account DPAPI-encrypted storage, `/char/list` sync (characters, skins, pets, vaults, seasonal vaults, gifts, potion rack), item search, and daily login automation.

---

## Project Layout

| Directory | Description |
| --- | --- |
| `dank/` | Rust/Tauri desktop app, MITM proxy, packet parser, account store, and IPC bridge |
| `dank/ui/` | React + TypeScript + Vite frontend (`game-data.json`, item/skin sprite sheets) |
| `internal/` | C++20 IL2CPP DLL (`dank-realm.dll`) with DX11 ImGui menu and movement/aim hooks |
| `assets/` | Built DLL artifacts (`dank-realm.dll`, `winhttp.dll`) |
| `schemas/` | JSON schemas for configuration and telemetry |
| `tools/` | Node maintenance & audit scripts |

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

### Running Tests

```bat
:: Rust unit tests
cd dank && cargo test

:: UI tests
cd dank\ui && npm test
```

---

## License

[MIT](LICENSE)
