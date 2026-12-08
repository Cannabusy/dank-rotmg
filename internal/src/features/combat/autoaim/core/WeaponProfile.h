#pragma once

#include <cstdint>

// Calibrated weapon profile derived from the last fired projectile.
// Populated by WeaponCalibrator::OnProjectileSpawn and refreshed each tick
// to pick up current player speed/lifetime multipliers.
struct WeaponProfile {
    float   speedRaw    = 0.f;   // raw int as float (divide by 10000 for tiles/ms)
    float   lifetimeMs  = 0.f;   // post-multiplier lifetime
    float   rangeTiles  = 15.f;  // effective range (placeholder until resolved)
    float   avgSpeedTps = 10.f;  // average speed tiles/sec, used for QuadraticIntercept
    int32_t projId       = 0;     // projProps objectType id (for weapon-specific tweaks)
    bool    isResolved   = false; // true once calibrated from real projProps data
    bool    isWavy       = false; // true for wavy/sine-oscillating shots
    bool    isBoomerang  = false; // true for boomerang shots (reverse at half-life)
    bool    isParametric = false; // true for parametric arc shots
    float   amplitude    = 0.f;   // wave amplitude
    float   frequency    = 0.f;   // wave frequency
};

namespace WeaponCalibrator {

// Call when the local player fires a non-ability shot.
// localPlayer must be supplied so calibration can run immediately while projProps
// is still valid (the managed object may be GC'd before the next render tick).
void OnProjectileSpawn(void* projProps, void* localPlayer);

// Call once per frame with the current local player pointer.
// Re-reads player speed/lifetime/range multipliers for the cached projProps.
void Tick(void* localPlayer);

const WeaponProfile& GetProfile();

// Timestamp (GetTickCount64) of the last local non-ability projectile spawn,
// and the estimated fire period (ms) between consecutive spawns (0 if unknown).
uint64_t GetLastSpawnMs();
float    GetEstimatedPeriodMs();

// Reset on realm transition so stale range data doesn't carry forward.
void Reset();

} // namespace WeaponCalibrator
