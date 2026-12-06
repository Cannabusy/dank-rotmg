#pragma once

// XRebuild-style client time scale:
// - hooks UnityEngine.Time delta/realtime getters
// - scales ACTk SpeedHackProofTime static values after Update
// - skips SpeedHackDetector::Update only while active

namespace SpeedHack {

    void  Tick();                    // lazily resolves and installs hooks
    void  Uninstall();               // removes hooks and resets multiplier
    void  SetMultiplier(float mult); // 0.25..2.0 (1.0 = normal)
    float GetMultiplier();
    void  SetHoldSlowWalkEnabled(bool on);
    void  SetHoldSlowWalkMult(float mult);
    float GetMoveScale();            // movement-only scale (Shift slow-walk or <1.0 mult)
    bool  IsActive();
    bool  IsHookInstalled();

    // Back-compat helpers for older call sites.
    bool  IsResolved();
    float GetActualTimeScale();
    void  LogTimingProbe(const char* phase);

} // namespace SpeedHack
