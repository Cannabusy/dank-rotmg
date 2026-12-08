#include "pch-il2cpp.h"

#include "features/combat/autoaim/core/WeaponProfile.h"
#include "features/combat/autoaim/core/AimMath.h"
#include "RuntimeOffsets.h"
#include "core/runtime/MemRead.h"
#include "game/objects/GameObjects.h"
#include "ProjectileTracking.h"

#include <atomic>
#include <cmath>
#include <cstdint>

namespace {

static std::atomic<void*>    s_projProps{ nullptr };
static WeaponProfile         s_profile;
static std::atomic<uint64_t> s_lastSpawnMs{ 0 };
static std::atomic<float>    s_estPeriodMs{ 0.f };

static bool ReadPlayerTuners(void* local, float& outSpeedMul, float& outLifetimeMul, float& outRangeMul)
{
    if (!Mem::AddrOk(local)) return false;
    __try {
        uint8_t* p = reinterpret_cast<uint8_t*>(local);
        outSpeedMul    = *reinterpret_cast<float*>(p + RuntimeOffsets::Char_ProjSpeedMul);  // raw-access-ok: hot-loop __try field sweep, per-field fallback would defeat the shared-SEH abort (plan 16)
        outLifetimeMul = *reinterpret_cast<float*>(p + RuntimeOffsets::Char_ProjLifetimeMul);  // raw-access-ok: hot-loop __try field sweep, per-field fallback would defeat the shared-SEH abort (plan 16)
    } __except (EXCEPTION_EXECUTE_HANDLER) { return false; }

    outRangeMul = 1.f;
    __try {
        outRangeMul = *reinterpret_cast<float*>(reinterpret_cast<uint8_t*>(local) + RuntimeOffsets::Char_RangeMul);  // raw-access-ok: hot-loop __try field sweep, per-field fallback would defeat the shared-SEH abort (plan 16)
    } __except (EXCEPTION_EXECUTE_HANDLER) {}

    auto clamp1 = [](float v) { return (std::isfinite(v) && v > 0.f && v < 100.f) ? v : 1.f; };
    outSpeedMul    = clamp1(outSpeedMul);
    outLifetimeMul = clamp1(outLifetimeMul);
    outRangeMul    = clamp1(outRangeMul);
    return true;
}

static void Recalculate(void* local)
{
    void* pp = s_projProps.load(std::memory_order_relaxed);
    if (!Mem::AddrOk(pp) || !Mem::AddrOk(local))
        return;

    float speedMul = 1.f, lifetimeMul = 1.f, rangeMul = 1.f;
    if (!ReadPlayerTuners(local, speedMul, lifetimeMul, rangeMul))
        return;

    __try {
        Game::ProjProps props(pp);

        const bool isParam      = props.IsParametric();
        const bool isWavy       = props.IsWavy();
        const bool isBoomerang  = Mem::ReadOr<bool>(pp, RuntimeOffsets::PP_IsBoomerang, false);
        const float amp         = Mem::ReadOr<float>(pp, RuntimeOffsets::PP_Amplitude, 0.f);
        const float freq        = Mem::ReadOr<float>(pp, RuntimeOffsets::PP_Frequency, 0.f);
        const int32_t rawSpeedI = props.Speed();
        const float rawLife     = props.Lifetime();
        const float mag         = props.Magnitude();

        s_profile.isWavy       = isWavy;
        s_profile.isBoomerang  = isBoomerang;
        s_profile.isParametric = isParam;
        s_profile.amplitude    = (std::isfinite(amp) && amp >= 0.f && amp < 20.f) ? amp : 0.f;
        s_profile.frequency    = (std::isfinite(freq) && freq >= 0.f && freq < 50.f) ? freq : 0.f;

        // Check parametric FIRST — swords/daggers/other fixed-arc weapons store
        // PP_Speed = 0 (unused), which would fail the speed validation below.
        if (isParam) {
            if (!(std::isfinite(mag) && mag > 0.f)) return;
            float rangeTiles = mag * speedMul;
            if (rangeMul >= 0.5f && rangeMul <= 10.f)
                rangeTiles *= rangeMul;
            s_profile.speedRaw    = 0.f;
            s_profile.lifetimeMs  = 0.f;
            s_profile.rangeTiles  = rangeTiles;
            s_profile.avgSpeedTps = 200.f;
            s_profile.isResolved  = true;
            return;
        }

        // Standard speed+lifetime projectile path.
        // Lower bound is 0 (not 100) — melee weapons like swords store speed == 100
        // (0.01 tiles/ms), which a <=100 guard would wrongly reject.
        if (rawSpeedI <= 0 || rawSpeedI >= 500000) return;

        const float rawSpeed   = static_cast<float>(rawSpeedI);
        const float lifetimeMs = ProjectileTracking::NormalizeProjectileLifetimeMs(rawLife) * lifetimeMul;
        if (!(lifetimeMs > 1.f) || !std::isfinite(lifetimeMs)) return;

        float rangeTiles = AimMath::IntegratedProjectileDistance(
            reinterpret_cast<uint8_t*>(pp), lifetimeMs, speedMul, rawSpeed);
        if (!(rangeTiles > 0.f) || !std::isfinite(rangeTiles)) return;
        if (isBoomerang)
            rangeTiles *= 0.5f;
        if (rangeMul >= 0.5f && rangeMul <= 10.f)
            rangeTiles *= rangeMul;

        float avgSpeedTps = (rangeTiles / lifetimeMs) * 1000.f;
        if (!(avgSpeedTps > 0.01f) || !std::isfinite(avgSpeedTps))
            avgSpeedTps = (rawSpeed / 10000.f) * speedMul * 1000.f;

        s_profile.speedRaw    = rawSpeed;
        s_profile.lifetimeMs  = lifetimeMs;
        s_profile.rangeTiles  = rangeTiles;
        s_profile.avgSpeedTps = avgSpeedTps;
        s_profile.isResolved  = true;
    } __except (EXCEPTION_EXECUTE_HANDLER) {
    }
}

} // namespace

namespace WeaponCalibrator {

void OnProjectileSpawn(void* projProps, void* localPlayer)
{
    if (!projProps) return;
    s_projProps.store(projProps, std::memory_order_relaxed);

    const uint64_t nowMs = GetTickCount64();
    const uint64_t prevMs = s_lastSpawnMs.exchange(nowMs, std::memory_order_relaxed);
    if (prevMs > 0 && nowMs > prevMs) {
        const uint64_t dt = nowMs - prevMs;
        if (dt >= 60ULL && dt <= 1600ULL) {
            const float dtF = static_cast<float>(dt);
            const float cur = s_estPeriodMs.load(std::memory_order_relaxed);
            const float next = (cur > 0.f) ? (cur * 0.7f + dtF * 0.3f) : dtF;
            s_estPeriodMs.store(next, std::memory_order_relaxed);
        }
    }

    // Read projId immediately while the pointer is hot; reset learned period on weapon switch.
    const int32_t prevProjId = s_profile.projId;
    __try {
        s_profile.projId = *reinterpret_cast<int32_t*>(
            reinterpret_cast<uint8_t*>(projProps) + RuntimeOffsets::PP_ProjId);  // raw-access-ok: hot-loop __try field sweep, per-field fallback would defeat the shared-SEH abort (plan 16)
    } __except (EXCEPTION_EXECUTE_HANDLER) {
        s_profile.projId = 0;
    }
    if (prevProjId != 0 && s_profile.projId != 0 && prevProjId != s_profile.projId) {
        s_estPeriodMs.store(0.f, std::memory_order_relaxed);
    }

    // Calibrate immediately — projProps is a managed IL2CPP object that may be
    // collected or reused before the next render tick, so we must read it now.
    Recalculate(localPlayer);
}

void Tick(void* localPlayer)
{
    // Re-read player multipliers each frame (speed/lifetime buffs can change).
    // projProps is already cached; only re-runs Recalculate, which is fast.
    Recalculate(localPlayer);
}

const WeaponProfile& GetProfile()
{
    return s_profile;
}

uint64_t GetLastSpawnMs()
{
    return s_lastSpawnMs.load(std::memory_order_relaxed);
}

float GetEstimatedPeriodMs()
{
    return s_estPeriodMs.load(std::memory_order_relaxed);
}

void Reset()
{
    s_projProps.store(nullptr, std::memory_order_relaxed);
    s_lastSpawnMs.store(0, std::memory_order_relaxed);
    s_estPeriodMs.store(0.f, std::memory_order_relaxed);
    s_profile = WeaponProfile{};
}

} // namespace WeaponCalibrator
