// REDLINE frame cap helper.
//
// This is a separate process on purpose. It talks to NVIDIA's driver settings through NVAPI, and a driver call
// that misbehaves takes this program down and nothing else: REDLINE reads one line of JSON from its stdout and
// decides what to show from that. It draws nothing, injects nothing and never touches a game.
//
// The cap it sets is NVIDIA's own frame rate limiter (driver setting FRL_FPS, id 0x10835002, "Frame Rate
// Limiter" in NVIDIA's header). REDLINE does not implement a limiter of its own; this program turns the
// driver's limiter on, reads it back, and reports what the driver says it holds.
//
// Commands, each printing exactly one line of JSON on stdout:
//   probe              is the driver limiter reachable at all, and what does it hold now
//   get                the current cap
//   set <fps>          set the cap, then read it back
//   clear              remove the cap, then read it back
//
// Exit code 0 means the command did what it said (and the readback agrees); 1 means it did not, and the JSON
// carries the reason. Nothing is ever silently clamped.

#ifdef REDLINE_FPCAP_TEST
#include "test_shim.h"
#else
#include <windows.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "nvapi_min.h"

// The driver's limiter setting. FRL_FPS_ID is 0x10835002 in NvApiDriverSettings.h; NVIDIA's own UI offers
// 20 to 1000 frames per second, and the setting's own maximum is 0x3FF. The range below is the one the user
// can be offered without inventing numbers: outside it the program refuses instead of clamping.
static const int CAP_MIN = 20;
static const int CAP_MAX = 1000;

typedef void *(*QueryInterfaceFn)(NvU32);

static HMODULE g_nvapi = NULL;

static void json_string(const char *in, char *out, size_t cap) {
    size_t o = 0;
    out[o++] = '"';
    for (size_t i = 0; in[i] && o + 7 < cap; i++) {
        unsigned char c = (unsigned char)in[i];
        if (c == '"' || c == '\\') { out[o++] = '\\'; out[o++] = (char)c; }
        else if (c < 0x20) { o += (size_t)snprintf(out + o, cap - o, "\\u%04x", c); }
        else out[o++] = (char)c;
    }
    out[o++] = '"';
    out[o] = 0;
}

// Every NVAPI entry point comes through NvAPI_QueryInterface, so nothing links against nvapi64.lib: on a machine
// with no NVIDIA driver the DLL simply is not there, LoadLibrary fails, and this program says so instead of
// failing to start.
template <typename T> static T nv_entry(NvU32 id) {
    if (!g_nvapi) return NULL;
    QueryInterfaceFn q = (QueryInterfaceFn)GetProcAddress(g_nvapi, "nvapi_QueryInterface");
    if (!q) return NULL;
    return (T)q(id);
}

struct Api {
    NvAPI_Status (__cdecl *Initialize)(void);
    NvAPI_Status (__cdecl *Unload)(void);
    NvAPI_Status (__cdecl *GetErrorMessage)(NvAPI_Status, NvAPI_ShortString);
    NvAPI_Status (__cdecl *CreateSession)(NvDRSSessionHandle *);
    NvAPI_Status (__cdecl *DestroySession)(NvDRSSessionHandle);
    NvAPI_Status (__cdecl *LoadSettings)(NvDRSSessionHandle);
    NvAPI_Status (__cdecl *SaveSettings)(NvDRSSessionHandle);
    NvAPI_Status (__cdecl *GetBaseProfile)(NvDRSSessionHandle, NvDRSProfileHandle *);
    NvAPI_Status (__cdecl *SetSetting)(NvDRSSessionHandle, NvDRSProfileHandle, NVDRS_SETTING *);
    NvAPI_Status (__cdecl *GetSetting)(NvDRSSessionHandle, NvDRSProfileHandle, NvU32, NVDRS_SETTING *);
    NvAPI_Status (__cdecl *DeleteProfileSetting)(NvDRSSessionHandle, NvDRSProfileHandle, NvU32);
};

static void fail(const char *op, const char *reason, long code) {
    char r[512];
    json_string(reason, r, sizeof r);
    printf("{\"ok\":false,\"op\":\"%s\",\"reason\":%s,\"code\":%ld}\n", op, r, code);
    fflush(stdout);
}

static void status_text(Api &api, NvAPI_Status s, char *out, size_t cap) {
    NvAPI_ShortString desc;
    desc[0] = 0;
    if (api.GetErrorMessage && api.GetErrorMessage(s, desc) == NVAPI_OK && desc[0]) {
        snprintf(out, cap, "%s (NVAPI %d)", desc, (int)s);
    } else {
        snprintf(out, cap, "NVAPI %d", (int)s);
    }
}

// Opens a driver settings session on the base profile. The base profile is NVIDIA's "Global Settings", so a cap
// set there is the driver's cap for every application, which is what "cap my frames" means when nothing more
// specific was asked for.
static bool open_session(Api &api, NvDRSSessionHandle *session, NvDRSProfileHandle *profile,
                         const char *op, char *why, size_t cap) {
    NvAPI_Status s = api.CreateSession(session);
    if (s != NVAPI_OK) { status_text(api, s, why, cap); return false; }
    s = api.LoadSettings(*session);
    if (s != NVAPI_OK) { status_text(api, s, why, cap); api.DestroySession(*session); return false; }
    s = api.GetBaseProfile(*session, profile);
    if (s != NVAPI_OK) { status_text(api, s, why, cap); api.DestroySession(*session); return false; }
    (void)op;
    return true;
}

// Reads what the driver holds. NVAPI_SETTING_NOT_FOUND is not a failure: it means no cap is set, which is a
// fact worth printing rather than an error.
static bool read_cap(Api &api, NvDRSSessionHandle session, NvDRSProfileHandle profile,
                     bool *present, NvU32 *value, char *why, size_t cap) {
    NVDRS_SETTING setting;
    memset(&setting, 0, sizeof setting);
    setting.version = NVDRS_SETTING_VER;
    setting.settingId = REDLINE_FRL_FPS_ID;
    NvAPI_Status s = api.GetSetting(session, profile, REDLINE_FRL_FPS_ID, &setting);
    if (s == NVAPI_SETTING_NOT_FOUND) { *present = false; *value = 0; return true; }
    if (s != NVAPI_OK) { status_text(api, s, why, cap); return false; }
    *present = true;
    *value = setting.u32CurrentValue;
    return true;
}

static void print_state(const char *op, bool present, NvU32 value, const char *note) {
    char n[512];
    json_string(note ? note : "", n, sizeof n);
    if (present) {
        printf("{\"ok\":true,\"op\":\"%s\",\"limiter\":{\"setting\":\"FRL_FPS\",\"id\":\"0x10835002\","
               "\"scope\":\"base-profile\",\"enabled\":%s,\"cap\":%u},\"note\":%s}\n",
               op, value > 0 ? "true" : "false", value, n);
    } else {
        printf("{\"ok\":true,\"op\":\"%s\",\"limiter\":{\"setting\":\"FRL_FPS\",\"id\":\"0x10835002\","
               "\"scope\":\"base-profile\",\"enabled\":false,\"cap\":null},\"note\":%s}\n", op, n);
    }
    fflush(stdout);
}

// The per-game limiter, in its own file because it shares nothing with the driver path but the JSON printer.
#ifndef REDLINE_FPCAP_TEST
#include "fpscap_process.h"
#endif

int main(int argc, char **argv) {
    const char *op = argc > 1 ? argv[1] : "probe";

    // Answered before any NVIDIA code is reached: a machine with no NVIDIA card can still cap a game with this.
#ifndef REDLINE_FPCAP_TEST
    if (!strcmp(op, "attach") || !strcmp(op, "detach") || !strcmp(op, "status") || !strcmp(op, "limit")) {
        return cmd_process(argc, argv);
    }
#endif

    // The value is checked before the driver is touched, so a number outside the offered range is reported as that
    // and not as a driver problem on a machine that has no driver to blame.
    if (strcmp(op, "probe") != 0 && strcmp(op, "get") != 0 && strcmp(op, "set") != 0 && strcmp(op, "clear") != 0) {
        fail(op, "unknown command: use probe, get, set <fps> or clear", 0);
        return 1;
    }
    long want = 0;
    if (strcmp(op, "set") == 0) {
        if (argc < 3) { fail(op, "no frame rate given", 0); return 1; }
        char *end = NULL;
        want = strtol(argv[2], &end, 10);
        if (!end || *end || want <= 0) { fail(op, "the frame rate is not a number", 0); return 1; }
        if (want < CAP_MIN || want > CAP_MAX) {
            char reason[200];
            snprintf(reason, sizeof reason,
                     "refused: %ld fps is outside the %d to %d the driver's limiter is offered with",
                     want, CAP_MIN, CAP_MAX);
            fail(op, reason, 0);
            return 1;
        }
    }

    g_nvapi = LoadLibraryA("nvapi64.dll");
    if (!g_nvapi) g_nvapi = LoadLibraryA("nvapi.dll");
    if (!g_nvapi) {
        fail(op, "no NVIDIA driver on this machine: nvapi64.dll is not present, so there is no driver limiter to set", GetLastError());
        return 1;
    }

    Api api;
    api.Initialize = nv_entry<NvAPI_Status (__cdecl *)(void)>(0x0150e828);
    api.Unload = nv_entry<NvAPI_Status (__cdecl *)(void)>(0xd22bdd7e);
    api.GetErrorMessage = nv_entry<NvAPI_Status (__cdecl *)(NvAPI_Status, NvAPI_ShortString)>(0x6c2d048c);
    api.CreateSession = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle *)>(0x0694d52e);
    api.DestroySession = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle)>(0xdad9cff8);
    api.LoadSettings = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle)>(0x375dbd6b);
    api.SaveSettings = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle)>(0xfcbc7e14);
    api.GetBaseProfile = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle, NvDRSProfileHandle *)>(0xda8466a0);
    api.SetSetting = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle, NvDRSProfileHandle, NVDRS_SETTING *)>(0x577dd202);
    api.GetSetting = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle, NvDRSProfileHandle, NvU32, NVDRS_SETTING *)>(0x73bf8338);
    api.DeleteProfileSetting = nv_entry<NvAPI_Status (__cdecl *)(NvDRSSessionHandle, NvDRSProfileHandle, NvU32)>(0xe4a26362);
    if (!api.Initialize || !api.CreateSession || !api.LoadSettings || !api.SaveSettings ||
        !api.GetBaseProfile || !api.SetSetting || !api.GetSetting || !api.DeleteProfileSetting) {
        fail(op, "the NVIDIA interface answered but not the driver settings calls this program needs", 0);
        return 1;
    }

    NvAPI_Status s = api.Initialize();
    if (s != NVAPI_OK) {
        char why[256];
        status_text(api, s, why, sizeof why);
        char reason[400];
        snprintf(reason, sizeof reason, "NVAPI did not start: %s", why);
        fail(op, reason, (long)s);
        return 1;
    }

    NvDRSSessionHandle session = NULL;
    NvDRSProfileHandle profile = NULL;
    char why[256] = {0};

    if (strcmp(op, "probe") == 0 || strcmp(op, "get") == 0) {
        if (!open_session(api, &session, &profile, op, why, sizeof why)) {
            fail(op, why, 0);
            api.Unload();
            return 1;
        }
        bool present = false; NvU32 value = 0;
        bool ok = read_cap(api, session, profile, &present, &value, why, sizeof why);
        if (!ok) { fail(op, why, 0); api.DestroySession(session); api.Unload(); return 1; }
        print_state(op, present, value,
                    "the driver's own frame rate limiter, read from the driver's settings");
        api.DestroySession(session);
        api.Unload();
        return 0;
    }

    if (strcmp(op, "set") == 0) {
        if (!open_session(api, &session, &profile, op, why, sizeof why)) {
            fail(op, why, 0);
            api.Unload();
            return 1;
        }
        NVDRS_SETTING setting;
        memset(&setting, 0, sizeof setting);
        setting.version = NVDRS_SETTING_VER;
        setting.settingId = REDLINE_FRL_FPS_ID;
        setting.settingType = NVDRS_DWORD_TYPE;
        setting.settingLocation = NVDRS_CURRENT_PROFILE_LOCATION;
        setting.u32CurrentValue = (NvU32)want;
        s = api.SetSetting(session, profile, &setting);
        if (s != NVAPI_OK) {
            char t[256]; status_text(api, s, t, sizeof t);
            char reason[400]; snprintf(reason, sizeof reason, "the driver refused the cap: %s", t);
            fail(op, reason, (long)s);
            api.DestroySession(session); api.Unload();
            return 1;
        }
        s = api.SaveSettings(session);
        if (s != NVAPI_OK) {
            char t[256]; status_text(api, s, t, sizeof t);
            char reason[400]; snprintf(reason, sizeof reason, "the cap was set but the driver would not save it: %s", t);
            fail(op, reason, (long)s);
            api.DestroySession(session); api.Unload();
            return 1;
        }
        // The readback is the point. A setting that was accepted and then does not come back is not a cap, and
        // the caller must not show a control for it.
        bool present = false; NvU32 value = 0;
        if (!read_cap(api, session, profile, &present, &value, why, sizeof why)) {
            fail(op, why, 0); api.DestroySession(session); api.Unload(); return 1;
        }
        if (!present || value != (NvU32)want) {
            char reason[300];
            if (present) {
                snprintf(reason, sizeof reason,
                         "the driver accepted %ld fps but reads back %u, so no cap is claimed", want, (unsigned)value);
            } else {
                snprintf(reason, sizeof reason,
                         "the driver accepted %ld fps but holds nothing afterwards, so no cap is claimed", want);
            }
            fail(op, reason, 0);
            api.DestroySession(session); api.Unload();
            return 1;
        }
        print_state(op, present, value, "set and read back from the driver");
        api.DestroySession(session);
        api.Unload();
        return 0;
    }

    if (strcmp(op, "clear") == 0) {
        if (!open_session(api, &session, &profile, op, why, sizeof why)) {
            fail(op, why, 0); api.Unload(); return 1;
        }
        s = api.DeleteProfileSetting(session, profile, REDLINE_FRL_FPS_ID);
        if (s != NVAPI_OK && s != NVAPI_SETTING_NOT_FOUND) {
            char t[256]; status_text(api, s, t, sizeof t);
            char reason[400]; snprintf(reason, sizeof reason, "the driver would not clear the cap: %s", t);
            fail(op, reason, (long)s);
            api.DestroySession(session); api.Unload();
            return 1;
        }
        s = api.SaveSettings(session);
        if (s != NVAPI_OK) {
            char t[256]; status_text(api, s, t, sizeof t);
            char reason[400]; snprintf(reason, sizeof reason, "the cap was cleared but the driver would not save it: %s", t);
            fail(op, reason, (long)s);
            api.DestroySession(session); api.Unload();
            return 1;
        }
        bool present = false; NvU32 value = 0;
        if (!read_cap(api, session, profile, &present, &value, why, sizeof why)) {
            fail(op, why, 0); api.DestroySession(session); api.Unload(); return 1;
        }
        print_state(op, present, value, present ? "the driver still holds a cap after clearing" : "cleared and read back from the driver");
        api.DestroySession(session);
        api.Unload();
        return present ? 1 : 0;
    }

    fail(op, "unknown command: use probe, get, set <fps> or clear", 0);
    api.Unload();
    return 1;
}
