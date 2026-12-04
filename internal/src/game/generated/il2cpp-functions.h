// Game function stubs — resolved at runtime via RuntimeOffsets
// RVA 0x0 = placeholder; actual addresses set by the offsets table at init.

// System.Object
DO_APP_FUNC(0x0, String*, Object_ToString, (Object* __this, MethodInfo* method));

// UnityEngine.Object
DO_APP_FUNC(0x0, String*, Object_1_GetName, (Object_1* __this, MethodInfo* method));

// UnityEngine.Application
DO_APP_FUNC(0x0, void, Application_set_targetFrameRate, (int32_t value, MethodInfo* method));
DO_APP_FUNC(0x0, void, Application_set_runInBackground, (bool value, MethodInfo* method));

// UnityEngine.Time
DO_APP_FUNC(0x0, float, Time_1_get_deltaTime, (MethodInfo* method));
DO_APP_FUNC(0x0, float, Time_1_get_fixedDeltaTime, (MethodInfo* method));
DO_APP_FUNC(0x0, float, Time_1_get_unscaledDeltaTime, (MethodInfo* method));
DO_APP_FUNC(0x0, float, Time_1_get_realtimeSinceStartup, (MethodInfo* method));
DO_APP_FUNC(0x0, double, Time_1_get_realtimeSinceStartupAsDouble, (MethodInfo* method));

// SpeedHack anti-cheat
DO_APP_FUNC(0x0, void, SpeedHackProofTime_Update, (SpeedHackProofTime* __this, MethodInfo* method));
DO_APP_FUNC(0x0, void, SpeedHackDetector_Update, (SpeedHackDetector* __this, MethodInfo* method));

// Projectile (HBEAKBIHANL) — PositionAt method
DO_APP_FUNC(0x0, Vector2, HBEAKBIHANL_GIBLKPDHLBG, (HBEAKBIHANL* __this, float time, float* outX, float* outY, MethodInfo* method));
