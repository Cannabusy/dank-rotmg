// IL2CPP internal type definitions — standard Unity IL2CPP structures + game stubs
#pragma once
#include <cstdint>
#include <cstddef>

// ============================================================
// IL2CPP type enum
// ============================================================
enum Il2CppTypeEnum {
    IL2CPP_TYPE_END        = 0x00, IL2CPP_TYPE_VOID       = 0x01,
    IL2CPP_TYPE_BOOLEAN    = 0x02, IL2CPP_TYPE_CHAR       = 0x03,
    IL2CPP_TYPE_I1         = 0x04, IL2CPP_TYPE_U1         = 0x05,
    IL2CPP_TYPE_I2         = 0x06, IL2CPP_TYPE_U2         = 0x07,
    IL2CPP_TYPE_I4         = 0x08, IL2CPP_TYPE_U4         = 0x09,
    IL2CPP_TYPE_I8         = 0x0a, IL2CPP_TYPE_U8         = 0x0b,
    IL2CPP_TYPE_R4         = 0x0c, IL2CPP_TYPE_R8         = 0x0d,
    IL2CPP_TYPE_STRING     = 0x0e, IL2CPP_TYPE_PTR        = 0x0f,
    IL2CPP_TYPE_BYREF      = 0x10, IL2CPP_TYPE_VALUETYPE  = 0x11,
    IL2CPP_TYPE_CLASS      = 0x12, IL2CPP_TYPE_VAR        = 0x13,
    IL2CPP_TYPE_ARRAY      = 0x14, IL2CPP_TYPE_GENERICINST= 0x15,
    IL2CPP_TYPE_TYPEDBYREF = 0x16, IL2CPP_TYPE_I          = 0x18,
    IL2CPP_TYPE_U          = 0x19, IL2CPP_TYPE_FNPTR      = 0x1b,
    IL2CPP_TYPE_OBJECT     = 0x1c, IL2CPP_TYPE_SZARRAY    = 0x1d,
    IL2CPP_TYPE_MVAR       = 0x1e, IL2CPP_TYPE_CMOD_REQD  = 0x1f,
    IL2CPP_TYPE_CMOD_OPT   = 0x20, IL2CPP_TYPE_INTERNAL   = 0x21,
    IL2CPP_TYPE_MODIFIER   = 0x40, IL2CPP_TYPE_SENTINEL   = 0x41,
    IL2CPP_TYPE_PINNED     = 0x45, IL2CPP_TYPE_ENUM       = 0x55,
};

// ============================================================
// Fundamental typedefs
// ============================================================
typedef void (*Il2CppMethodPointer)();
typedef void* Il2CppGCHandle;
typedef size_t il2cpp_array_size_t;

// Forward declarations
struct Il2CppClass;
struct Il2CppImage;
struct Il2CppAssembly;
struct Il2CppDomain;
struct Il2CppThread;
struct Il2CppException;
struct Il2CppReflectionType;
struct MethodInfo;

// ============================================================
// Il2CppType
// ============================================================
struct Il2CppType {
    union {
        void* dummy;
        int32_t klassIndex;
        const Il2CppType* type;
        void* generic_class;
        uint32_t generic_parameter_index;
    } data;
    unsigned int attrs    : 16;
    unsigned int type     : 8;
    unsigned int num_mods : 5;
    unsigned int byref    : 1;
    unsigned int pinned   : 1;
    unsigned int valuetype: 1;
};

// ============================================================
// Core runtime structures
// ============================================================
struct Il2CppObject {
    Il2CppClass* klass;
    void* monitor;
};

struct Il2CppString {
    Il2CppObject object;
    int32_t length;
    uint16_t chars[1];
};

struct Il2CppArray {
    Il2CppObject obj;
    void* bounds;
    il2cpp_array_size_t max_length;
};

struct Il2CppArraySize : Il2CppArray {
    alignas(8) void* vector[1];
};

struct FieldInfo {
    const char* name;
    const Il2CppType* type;
    Il2CppClass* parent;
    int32_t offset;
    uint32_t token;
};

struct PropertyInfo {
    const char* name;
    const MethodInfo* get;
    const MethodInfo* set;
    uint32_t attrs;
    uint32_t token;
};

struct ParameterInfo {
    const char* name;
    int32_t position;
    uint32_t token;
    const Il2CppType* parameter_type;
};

struct MethodInfo {
    Il2CppMethodPointer methodPointer;
    Il2CppMethodPointer virtualMethodPointer;
    void* invoker_method;
    const char* name;
    Il2CppClass* klass;
    const Il2CppType* return_type;
    const ParameterInfo* parameters;
    union { void* rgctx_data; void* methodMetadataHandle; };
    union { void* genericMethod; void* genericContainerHandle; };
    uint32_t token;
    uint16_t flags;
    uint16_t iflags;
    uint16_t slot;
    uint8_t parameters_count;
    uint8_t extra_flags;
};

// ============================================================
// Il2CppClass — full definition for member access
// ============================================================
struct Il2CppClass {
    const Il2CppImage* image;
    void* gc_desc;
    const char* name;
    const char* namespaze;
    Il2CppType byval_arg;
    Il2CppType this_arg;
    Il2CppClass* element_class;
    Il2CppClass* castClass;
    Il2CppClass* declaringType;
    Il2CppClass* parent;
    void* generic_class;
    void* typeMetadataHandle;
    void* interopData;
    Il2CppClass* klass;
    FieldInfo* fields;
    void* events;
    const PropertyInfo* properties;
    const MethodInfo** methods;
    Il2CppClass** nestedTypes;
    Il2CppClass** implementedInterfaces;
    void* interfaceOffsets;
    void* static_fields;
    void* rgctx_data;
    Il2CppClass** typeHierarchy;
    uint32_t initializationExceptionGCHandle;
    uint32_t cctor_started;
    uint32_t cctor_finished_or_no_cctor;
    uint32_t cctor_thread;
    uint32_t genericContainerHandle;
    uint32_t instance_size;
    uint32_t actualSize;
    uint32_t element_size;
    int32_t native_size;
    uint32_t static_fields_size;
    uint32_t thread_static_fields_size;
    int32_t thread_static_fields_offset;
    uint32_t flags;
    uint32_t token;
    uint16_t method_count;
    uint16_t property_count;
    uint16_t field_count;
    uint16_t event_count;
    uint16_t nested_type_count;
    uint16_t vtable_count;
    uint16_t interfaces_count;
    uint16_t interface_offsets_count;
    uint8_t typeHierarchyDepth;
    uint8_t genericRecursionDepth;
    uint8_t rank;
    uint8_t minimumAlignment;
    uint8_t naturalAligment;
    uint8_t packingSize;
    uint8_t initialized_and_no_error : 1;
    uint8_t initialized : 1;
    uint8_t enumtype : 1;
    uint8_t nullabletype : 1;
    uint8_t is_generic : 1;
    uint8_t has_references : 1;
    uint8_t init_pending : 1;
    uint8_t size_init_pending : 1;
    uint8_t size_inited : 1;
    uint8_t has_finalize : 1;
    uint8_t has_cctor : 1;
    uint8_t is_blittable : 1;
    uint8_t is_import_or_windows_runtime : 1;
    uint8_t is_vtable_initialized : 1;
    uint8_t is_byref_like : 1;
};

// ============================================================
// Game-specific types — namespace app
// ============================================================
namespace app {

// --- Unity value types ---
struct Vector2 { float x, y; };
struct Vector3 { float x, y, z; };
struct Vector4 { float x, y, z, w; };
struct Quaternion { float x, y, z, w; };
struct Color { float r, g, b, a; };
struct Rect { float m_XMin, m_YMin, m_Width, m_Height; };
struct Bounds { Vector3 center; Vector3 extents; };

// --- System types ---
struct String {
    Il2CppObject __base;
    int32_t length;
    uint16_t chars[1];
};

struct Object {
    Il2CppObject __base;
};

struct Object_1 {
    Il2CppObject __base;
};

// --- Projectile (BeeByte: HBEAKBIHANL) ---
struct HBEAKBIHANL {
    Il2CppObject __base;
};

// --- MiniMapManager ---
struct MiniMapManager__Fields {
    void* _padding[8];        // unknown early fields
    Il2CppObject* miniMapCamera;
    Il2CppObject* miniMapRawImage;
    Il2CppObject* miniMapContentRenderer;
    bool rotationActive;
    char _pad2[3];
    Rect MHDLIMLMABN;
};

struct MiniMapManager {
    Il2CppObject __base;
    MiniMapManager__Fields fields;
};

// --- ViewHandler ---
struct MapObjectUIManager;
struct ViewHandler__Fields {
    void* _padding[4];
    MapObjectUIManager* GUIManager;
};

struct ViewHandler {
    Il2CppObject __base;
    ViewHandler__Fields fields;
};

// --- MapObjectUIManager ---
struct MapObjectUIManager {
    Il2CppObject __base;
};

// --- Enum: floating text type (BeeByte: DGKAANOAENH) ---
enum class DGKAANOAENH__Enum : int32_t { None = 0, Damage = 1, Xp = 2 };

// --- SpeedHackProofTime ---
struct SpeedHackProofTime {
    Il2CppObject __base;
};

struct SpeedHackProofTime__StaticFields {
    float reliableDeltaTime;
    float reliableUnscaledDeltaTime;
    float reliableTime;
    float reliableUnscaledTime;
    float reliableRealtimeSinceStartup;
    float reliableTimeSinceLevelLoad;
};

// SpeedHackProofTime__Class — mirrors Il2CppClass with typed static_fields
struct SpeedHackProofTime__Class {
    const Il2CppImage* image;
    void* gc_desc;
    const char* name;
    const char* namespaze;
    Il2CppType byval_arg;
    Il2CppType this_arg;
    Il2CppClass* element_class;
    Il2CppClass* castClass;
    Il2CppClass* declaringType;
    Il2CppClass* parent;
    void* generic_class;
    void* typeMetadataHandle;
    void* interopData;
    Il2CppClass* klass;
    FieldInfo* fields;
    void* events;
    const PropertyInfo* properties;
    const MethodInfo** methods;
    Il2CppClass** nestedTypes;
    Il2CppClass** implementedInterfaces;
    void* interfaceOffsets;
    SpeedHackProofTime__StaticFields* static_fields; // typed
    // rest not accessed
};

struct SpeedHackDetector {
    Il2CppObject __base;
};

struct SpeedHackDetector__Class;

// --- Other forward declarations for DO_TYPEDEF ---
struct String__Class;
struct Object__Class;
struct Object_1__Class;
struct HBEAKBIHANL__Class;

// --- Other opaque types referenced by the codebase ---
struct HJMBOMEHGDJ { Il2CppObject __base; };   // WorldManager
struct BGAIOPJMHLO { Il2CppObject __base; };   // Square

} // namespace app
