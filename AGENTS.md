# AGENTS.md — DankRealm (`dank-rotmg`)

Guidance for AI coding agents and developers working in `C:\Users\canna\Desktop\Workspace\dank-rotmg`.

---

## 1. Repository Layout

| Path | Language / Stack | Purpose |
| --- | --- | --- |
| `dank/` | Rust / Tauri 2 + Tokio | Desktop host, RC4 MITM proxy, packet parser, account store, IPC named-pipe server |
| `dank/ui/` | React + TypeScript + Vite | Tauri frontend, Home dashboard, Accounts/Vault Peeker, ScriptsTab, plugin configs |
| `internal/` | C++20 / MSBuild (x64 DLL) | Injected IL2CPP + DX11 ImGui DLL (`assets/dank-realm.dll`) |
| `assets/` | Binaries | Built `dank-realm.dll` and `winhttp.dll` |
| `scripts/` | ES Modules (`.mjs`) | Built-in `@dankrealm/sdk` automation packages (`realmengine.script.json` + entry) |
| `docs/` | Markdown | `PLUGINS.md`, `SCRIPTING.md`, `sdk.md`, `architecture.md` |

---

## 2. Build & Test Commands

```bat
:: Full release build (C++ DLL + React UI + Rust DankRealm.exe)
build.bat release --no-pause

:: Fast Rust/UI-only release build (skips MSBuild DLL step when internal/ is unchanged)
build.bat release --skip-dll --no-pause

:: Debug build
build.bat debug --no-pause
```

```bat
:: Rust unit tests (27 tests)
cd dank && cargo test

:: UI tests (Vitest, 7 tests)
cd dank\ui && npm test
```

**Build speed notes:**
- `dank/Cargo.toml` uses `lto = "thin"` and `codegen-units = 16` in `[profile.release]` so linking `DankRealm.exe` parallelizes instead of stalling at `498/499` under single-threaded fat LTO.
- `internal/il2cpp-dll-injection.vcxproj` uses `<MultiProcessorCompilation>true</MultiProcessorCompilation>` and `<WholeProgramOptimization>true</WholeProgramOptimization>`. Avoid editing widely-included headers (`RuntimeOffsets.h`, `DbgFileLog.h`) unnecessarily to keep incremental LTCG fast; use `--skip-dll` when only Rust/UI changed.

---

## 3. Runtime Logs & Diagnostics

All runtime files live under `%USERPROFILE%\Documents\dankrealm\` (and DLL trace under `%LOCALAPPDATA%\`):

| File | Contents |
| --- | --- |
| `%USERPROFILE%\Documents\dankrealm\dankrealm.log` | Real-time flushed Rust proxy/parser/bridge log (`logger.rs`). Includes `[pkt-log S→C]`, `[pkt-log C→S]`, `[pkt-log C→S (proxy)]` (injected/dropped/rewritten packets), `[parser] S→C FAILURE`, `[proxy] s2c/c2s EOF/error`, `[bridge]`, `[auto-*]`. |
| `%LOCALAPPDATA%\RotMG Exalt DLL Trace.log` | C++ DLL trace (`DbgFileLog.h`). Automatically enabled in **real-time immediate-flush mode** whenever **Packet Log** (`_ui_packetLoggerEnabled`) is toggled on (`dllTraceLogEnabled` IPC command), or via `RE_TRACE_LOG=1`. |
| `%USERPROFILE%\Documents\dankrealm\unknown_packets.log` | Newly discovered unmapped packet IDs with hex/ASCII previews. |
| `%USERPROFILE%\Documents\dankrealm\dankrealm_diag_bundle.json` | Exported diagnostic snapshot (health, flightRecorder, pluginConfig, recentLogs). |
| `%USERPROFILE%\Documents\dankrealm\plugin-config.json` | Persisted plugin toggles, UI prefs, and setting values. |

---

## 4. Key Architecture & Conventions

- **Plugin Registry Parity:**
  - UI definitions live in `dank/ui/src/plugins.ts`.
  - Rust canonical registry lives in `dank/src/feature_registry.rs`.
  - Rust IPC/proxy mapping lives in `dank/src/main.rs` (`apply_proxy_plugin_kv`, `set_plugin_setting`, `set_proxy_plugin`).
  - C++ DLL handlers live in `internal/src/features/control/FeatureCommandRegistry.cpp`.
- **Auto-Aim Targeting (`internal/src/features/combat/autoaim/`):**
  - `Invincible` / `Invulnerable` (`autoAimShootInvulnerable`, default `false`) is tracked separately from `Stasis` (`autoAimShootStasis`, default `true`) across `RuntimeOffsets`, `EnemyTracker`, `LockLiveness`, `LockPolicy`, `TargetSelector`, and `AutoAim`.
- **Auto-Dodge + Navigation:**
  - Unified Auto-Dodge (`autoDodgeMode = 7`) runs in parallel with A* `walkTo` / `walkTargetActive` script goals (`Movement::Nav::Runtime`).
- **Character Skins & Sprites:**
  - Player equipped skin arrives in `STAT_TEXTURE` (`25`), stored in `PlayerState::skin`.
  - `dank/ui/public/game-data.json` includes `skins` (1,427 entries) referencing sprite sheets in `dank/ui/public/skins/` (`players.png`, `playerskins.png`, `playerskins16.png`, `playerskins32.png`, `theGoldenArcher.png`), rendered by `renderCharSprite()` in `dank/ui/src/App.tsx`.
- **Account Manager / Vault Peeker:**
  - Syncs `/char/list` with `muleDump=true` in `dank/src/account_store.rs` and renders characters, skins, pets, vaults, seasonal vaults, gifts, and potion rack.
- **Script SDK:**
  - `@dankrealm/sdk` (`Dank`) documented in `docs/SCRIPTING.md` and `docs/sdk.md`.
