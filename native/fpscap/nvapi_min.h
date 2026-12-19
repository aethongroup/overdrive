// The part of NVIDIA's NVAPI that REDLINE's frame cap helper needs, transcribed from NVIDIA/nvapi
// (nvapi.h, NvApiDriverSettings.h, MIT licence) so the helper builds without the SAL-annotated headers and
// without an import library. Every value here is NVIDIA's, not ours: the setting id, the binary blob size and
// the field order all come from those headers, and the struct is laid out with the same 4-byte packing.
//
// If NVIDIA ever changes the layout, the version field the driver checks stops matching and the driver answers
// NVAPI_INCOMPATIBLE_STRUCT_VERSION. The helper treats that as a refusal and reports it, so a mismatch can never
// turn into a cap that silently is not there.
#ifndef REDLINE_NVAPI_MIN_H
#define REDLINE_NVAPI_MIN_H

#include <stddef.h>

typedef unsigned int   NvU32;
typedef unsigned char  NvU8;
typedef unsigned short NvU16;
typedef unsigned long long NvU64;
typedef float          NvF32;
typedef NvU32          NvAPI_Status;

#define NVAPI_OK                    0
#define NVAPI_SETTING_NOT_FOUND     (-206)

#define NVAPI_UNICODE_STRING_MAX    2048
#define NVAPI_BINARY_DATA_MAX       4096

typedef NvU16 NvAPI_UnicodeString[NVAPI_UNICODE_STRING_MAX];

// NvApiDriverSettings.h: "Frame Rate Limiter", FRL_FPS_ID = 0x10835002, FRL_FPS_DISABLED = 0, FRL_FPS_MAX = 0x3FF.
#define REDLINE_FRL_FPS_ID          0x10835002u

typedef enum _NVDRS_SETTING_TYPE {
    NVDRS_DWORD_TYPE = 0,
    NVDRS_BINARY_TYPE,
    NVDRS_STRING_TYPE,
    NVDRS_WSTRING_TYPE,
    NVDRS_QWORD_TYPE,
    NVDRS_FLOAT_TYPE
} NVDRS_SETTING_TYPE;

typedef enum _NVDRS_SETTING_LOCATION {
    NVDRS_CURRENT_PROFILE_LOCATION = 0,
    NVDRS_GLOBAL_PROFILE_LOCATION,
    NVDRS_BASE_PROFILE_LOCATION,
    NVDRS_DEFAULT_PROFILE_LOCATION
} NVDRS_SETTING_LOCATION;

typedef struct _NVDRS_BINARY_SETTING {
    NvU32 valueLength;
    NvU8  valueData[NVAPI_BINARY_DATA_MAX];
} NVDRS_BINARY_SETTING;

#pragma pack(push, 4)
typedef struct _NVDRS_SETTING_V1 {
    NvU32                   version;
    NvAPI_UnicodeString     settingName;
    NvU32                   settingId;
    NVDRS_SETTING_TYPE      settingType;
    NVDRS_SETTING_LOCATION  settingLocation;
    NvU32                   isCurrentPredefined;
    NvU32                   isPredefinedValid;
    union {
        NvU32                 u32PredefinedValue;
        NVDRS_BINARY_SETTING  binaryPredefinedValue;
        NvAPI_UnicodeString   wszPredefinedValue;
        NvU64                 u64PredefinedValue;
        NvF32                 f32PredefinedValue;
    };
    union {
        NvU32                 u32CurrentValue;
        NVDRS_BINARY_SETTING  binaryCurrentValue;
        NvAPI_UnicodeString   wszCurrentValue;
        NvU64                 u64CurrentValue;
        NvF32                 f32CurrentValue;
    };
} NVDRS_SETTING_V1;
#pragma pack(pop)

typedef NVDRS_SETTING_V1 NVDRS_SETTING;

#define NVDRS_SETTING_VER1  (NvU32)(sizeof(NVDRS_SETTING_V1) | ((NvU32)1 << 16))
#define NVDRS_SETTING_VER   NVDRS_SETTING_VER1

// The layout above is only correct if it is the size NVIDIA's own header produces: 4 version + 4096 name +
// five 4-byte fields + two 4100-byte unions. If this assert ever fails the helper will not build, which is the
// intended failure: a struct the driver does not recognise must never be sent to it.
static_assert(sizeof(NVDRS_SETTING) == 12320, "NVDRS_SETTING layout does not match NVIDIA's header");
static_assert(offsetof(NVDRS_SETTING, settingId) == 4100, "NVDRS_SETTING.settingId offset changed");
static_assert(offsetof(NVDRS_SETTING, u32CurrentValue) == 8220, "NVDRS_SETTING.u32CurrentValue offset changed");

// Entry points, resolved through NvAPI_QueryInterface with the ids from nvapi_interface.h.
typedef void *NvDRSSessionHandle;
typedef void *NvDRSProfileHandle;
typedef char NvAPI_ShortString[64];

#endif
