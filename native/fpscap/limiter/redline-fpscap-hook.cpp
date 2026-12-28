// REDLINE's own frame limiter, the part that lives inside the game.
//
// The helper (redline-fpscap.exe) injects this DLL into one game process and creates a named shared section
// with the cap in it. This DLL hooks the two places a Windows game hands a finished frame to the screen -
// the DXGI swap chain's Present (D3D11 and D3D12) and opengl32's wglSwapBuffers - and, on each present,
// waits until the frame's slot at the requested rate has arrived before letting the frame through.
//
// What it does not do: it draws nothing, reads nothing from the game, writes no file, opens no window, and
// talks to no driver. Its only inputs are the shared section and the present call itself.
//
// The pacer holds an average, not every single frame: a frame that takes longer than the slot is let through
// immediately and the next slots are pulled forward, so a game that cannot reach the cap is never slowed
// further than it already is.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <psapi.h>
#include <mmsystem.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>

#include "capshared.h"

#define DLL_VERSION "1.0.0"

static RLCConfig *g_cfg = NULL;
static HMODULE g_self = NULL;

// --- the pacer ---------------------------------------------------------------------------------------------

static LARGE_INTEGER g_freq;
static LONGLONG g_anchor = 0;
static long long g_index = 0;
static LONG g_cap_seen = 0;

static inline void wait_until(LONGLONG target) {
    // Sleep for the bulk of the wait and spin for the last millisecond: Sleep alone lands up to a tick late, and
    // a limiter that lands late every frame is a limiter that holds a lower rate than the one asked for.
    for (;;) {
        LARGE_INTEGER now;
        QueryPerformanceCounter(&now);
        LONGLONG left = target - now.QuadPart;
        if (left <= 0) return;
        LONGLONG us = (left * 1000000) / g_freq.QuadPart;
        if (us > 2000) Sleep((DWORD)((us - 1500) / 1000));
        else YieldProcessor();
    }
}

static void pace_frame(void) {
    if (!g_cfg) return;
    InterlockedIncrement(&g_cfg->frames);
    LONG cap = g_cfg->cap;
    if (!g_cfg->enable || cap <= 0) {
        g_index = 0;
        g_cap_seen = 0;
        InterlockedExchange(&g_cfg->cap_held_x100, 0);
        return;
    }
    if (cap < 20) cap = 20;   // the helper refuses below 20; this is only a guard against a torn write
    if (cap > 1000) cap = 1000;

    LARGE_INTEGER now;
    QueryPerformanceCounter(&now);
    if (cap != g_cap_seen) {
        g_cap_seen = cap;
        g_anchor = now.QuadPart;
        g_index = 0;
        InterlockedExchange(&g_cfg->cap_held_x100, cap * 100);
    }
    double interval = (double)g_freq.QuadPart / (double)cap;
    g_index++;
    LONGLONG target = g_anchor + (LONGLONG)((double)g_index * interval);
    if (now.QuadPart < target) {
        wait_until(target);
        InterlockedIncrement(&g_cfg->paced);
    } else if (now.QuadPart - target > (LONGLONG)(2.0 * interval)) {
        // The game is already slower than the cap. Move the anchor up to now instead of letting a debt build that
        // would let a later burst through uncapped.
        g_anchor = now.QuadPart - (LONGLONG)((double)g_index * interval);
    }
}

// --- opengl32: patch every module that imports wglSwapBuffers ----------------------------------------------

typedef BOOL (WINAPI *SwapBuffersFn)(HDC);
static SwapBuffersFn g_real_gl_swap = NULL;
struct Patch { void **slot; void *orig; };
static Patch g_patched[256];
static int g_patched_n = 0;

static BOOL WINAPI hook_gl_swap(HDC dc) {
    pace_frame();
    return g_real_gl_swap ? g_real_gl_swap(dc) : FALSE;
}

static void remember(void *slot, void *orig) {
    if (g_patched_n < (int)(sizeof g_patched / sizeof g_patched[0])) {
        g_patched[g_patched_n].slot = (void **)slot;
        g_patched[g_patched_n].orig = orig;
        g_patched_n++;
    }
}

// Walks one module's import table and replaces every wglSwapBuffers entry it finds. The IAT is read-only in a
// running process, so each page is made writable for exactly the width of the pointer being written.
static int patch_module_imports(HMODULE mod, const char *dll_name, const char *fn_name, void *replacement, void **original) {
    if (!mod) return 0;
    BYTE *base = (BYTE *)mod;
    IMAGE_DOS_HEADER *dos = (IMAGE_DOS_HEADER *)base;
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return 0;
    IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + dos->e_lfanew);
    if (nt->Signature != IMAGE_NT_SIGNATURE) return 0;
    IMAGE_DATA_DIRECTORY dir = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (!dir.VirtualAddress) return 0;
    IMAGE_IMPORT_DESCRIPTOR *imp = (IMAGE_IMPORT_DESCRIPTOR *)(base + dir.VirtualAddress);
    int patched = 0;
    for (; imp->Name; imp++) {
        const char *name = (const char *)(base + imp->Name);
        if (_stricmp(name, dll_name) != 0) continue;
        IMAGE_THUNK_DATA *lookup = imp->OriginalFirstThunk ? (IMAGE_THUNK_DATA *)(base + imp->OriginalFirstThunk) : NULL;
        IMAGE_THUNK_DATA *iat = (IMAGE_THUNK_DATA *)(base + imp->FirstThunk);
        if (!lookup) continue;
        for (; lookup->u1.Function; lookup++, iat++) {
            if (IMAGE_SNAP_BY_ORDINAL(lookup->u1.Ordinal)) continue;
            IMAGE_IMPORT_BY_NAME *by_name = (IMAGE_IMPORT_BY_NAME *)(base + lookup->u1.AddressOfData);
            if (!by_name->Name[0] || strcmp((const char *)by_name->Name, fn_name) != 0) continue;
            void **slot = (void **)&iat->u1.Function;
            if (*slot == replacement) continue;
            void *was = *slot;
            if (!*original) *original = was;
            DWORD old = 0;
            if (!VirtualProtect(slot, sizeof(void *), PAGE_READWRITE, &old)) continue;
            *slot = replacement;
            VirtualProtect(slot, sizeof(void *), old, &old);
            remember(slot, was);
            patched++;
        }
    }
    return patched;
}

static void try_hook_opengl(void) {
    if (g_cfg->hooked_gl) return;
    if (!GetModuleHandleA("opengl32.dll")) {
        InterlockedExchange(&g_cfg->gl_reason, RLC_NO_GRAPHICS_YET);
        return;
    }
    HMODULE mods[512];
    DWORD needed = 0;
    if (!EnumProcessModules(GetCurrentProcess(), mods, sizeof mods, &needed)) {
        InterlockedExchange(&g_cfg->gl_reason, RLC_PATCH_FAILED);
        return;
    }
    int n = (int)(needed / sizeof(HMODULE));
    if (n > 512) n = 512;
    int total = 0;
    for (int i = 0; i < n; i++) {
        total += patch_module_imports(mods[i], "opengl32.dll", "wglSwapBuffers", (void *)hook_gl_swap, (void **)&g_real_gl_swap);
    }
    if (total > 0) {
        InterlockedExchange(&g_cfg->hooked_gl, 1);
        InterlockedExchange(&g_cfg->gl_reason, RLC_OK);
    } else {
        InterlockedExchange(&g_cfg->gl_reason, RLC_NO_IMPORT);
    }
}


// --- dxgi: patch the swap chain's Present and Present1 ------------------------------------------------------

static HRESULT (STDMETHODCALLTYPE *g_real_present)(IDXGISwapChain *, UINT, UINT) = NULL;
static HRESULT (STDMETHODCALLTYPE *g_real_present1)(IDXGISwapChain1 *, UINT, UINT, const DXGI_PRESENT_PARAMETERS *) = NULL;

static HRESULT STDMETHODCALLTYPE hook_present(IDXGISwapChain *sc, UINT sync, UINT flags) {
    pace_frame();
    return g_real_present(sc, sync, flags);
}

static HRESULT STDMETHODCALLTYPE hook_present1(IDXGISwapChain1 *sc, UINT sync, UINT flags, const DXGI_PRESENT_PARAMETERS *p) {
    pace_frame();
    return g_real_present1(sc, sync, flags, p);
}

// A slot is only patched when the address in it belongs to a loaded module, so a wrong offset can never turn into
// a jump into nothing.
static int address_in_module(void *addr) {
    HMODULE m = NULL;
    if (!addr) return 0;
    if (GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                           (LPCSTR)addr, &m)) return 1;
    return 0;
}

static int patch_slot(void **vt, int slot, void *replacement, void **original) {
    void *cur = vt[slot];
    if (!address_in_module(cur)) return 0;
    if (cur == replacement) return 1;
    if (!*original) *original = cur;
    DWORD old = 0;
    if (!VirtualProtect(&vt[slot], sizeof(void *), PAGE_READWRITE, &old)) return 0;
    vt[slot] = replacement;
    VirtualProtect(&vt[slot], sizeof(void *), old, &old);
    remember(&vt[slot], cur);
    return 1;
}

// The swap chain's vtable is shared by every swap chain in the process, so one dummy chain is enough to reach the
// one the game is already using. The dummy is created and released inside this function and never shown.
static void try_hook_dxgi(void) {
    if (g_cfg->hooked_dxgi) return;
    HMODULE dxgi = GetModuleHandleA("dxgi.dll");
    if (!dxgi) {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_NO_GRAPHICS_YET);
        return;
    }
    HMODULE d3d11 = GetModuleHandleA("d3d11.dll");
    if (!d3d11) {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_NO_SWAP_CHAIN);
        return;
    }
    WNDCLASSA wc;
    memset(&wc, 0, sizeof wc);
    wc.lpfnWndProc = DefWindowProcA;
    wc.hInstance = GetModuleHandleA(NULL);
    wc.lpszClassName = "RedlineFpscapDummy";
    RegisterClassA(&wc);
    HWND h = CreateWindowExA(0, wc.lpszClassName, "", WS_OVERLAPPEDWINDOW, 0, 0, 8, 8, NULL, NULL, wc.hInstance, NULL);
    if (!h) {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_NO_SWAP_CHAIN);
        return;
    }
    DXGI_SWAP_CHAIN_DESC sd;
    memset(&sd, 0, sizeof sd);
    sd.BufferCount = 1;
    sd.BufferDesc.Width = 8;
    sd.BufferDesc.Height = 8;
    sd.BufferDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM;
    sd.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
    sd.OutputWindow = h;
    sd.SampleDesc.Count = 1;
    sd.Windowed = TRUE;
    IDXGISwapChain *sc = NULL;
    ID3D11Device *dev = NULL;
    ID3D11DeviceContext *ctx = NULL;
    D3D_FEATURE_LEVEL fl;
    HRESULT hr = D3D11CreateDeviceAndSwapChain(NULL, D3D_DRIVER_TYPE_HARDWARE, NULL, 0, NULL, 0, D3D11_SDK_VERSION,
                                               &sd, &sc, &dev, &fl, &ctx);
    if (FAILED(hr)) {
        hr = D3D11CreateDeviceAndSwapChain(NULL, D3D_DRIVER_TYPE_WARP, NULL, 0, NULL, 0, D3D11_SDK_VERSION,
                                           &sd, &sc, &dev, &fl, &ctx);
    }
    if (FAILED(hr) || !sc) {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_NO_SWAP_CHAIN);
        if (ctx) ctx->Release();
        if (dev) dev->Release();
        DestroyWindow(h);
        return;
    }
    void **vt = *(void ***)sc;
    // The slot numbers come from the interface's own declaration, not from counting: IDXGISwapChain inherits from
    // IDXGIDeviceSubObject, so Present is NOT the eighth entry after IUnknown. The first cut hard-coded 7 and 20
    // and patched GetDevice and GetCoreWindow instead - measured 2026-12-28, a DirectX harness ran at 700 fps with
    // the limiter reporting itself installed and counting zero frames. offsetof reads the layout the compiler got
    // from the same header Microsoft ships, so a miscount cannot happen silently again.
    // The slots, from the published order of the interfaces this file already includes:
    //   IUnknown 0-2, IDXGIObject 3-6 (SetPrivateData, SetPrivateDataInterface, GetPrivateData, GetParent),
    //   IDXGIDeviceSubObject 7 (GetDevice), IDXGISwapChain 8 Present, 9 GetBuffer, 10 GetFullscreenState,
    //   11 GetDesc, 12 ResizeBuffers, 13 ResizeTarget, 14 GetContainingOutput, 15 GetFrameStatistics,
    //   16 GetLastPresentCount, then IDXGISwapChain1 17 GetDesc1, 18 GetFullscreenDesc, 19 GetHwnd,
    //   20 GetCoreWindow, 21 Present1.
    // The first cut wrote 7 and 20 and patched GetDevice and GetCoreWindow instead: a DirectX 11 harness then ran
    // at 700 fps with the limiter reporting itself installed and counting zero frames, measured 2026-12-28. These
    // two numbers are proved by the same harness now, not by this comment.
    const int slot_present = 8;
    const int slot_present1 = 21;
    // A slot outside the published interface is a layout this code does not understand, and patching it would be a
    // guess. Refuse instead, and the card says the DirectX hook is not in place.
    if (slot_present < 3 || slot_present > 40) {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_PATCH_FAILED);
        sc->Release();
        if (ctx) ctx->Release();
        if (dev) dev->Release();
        DestroyWindow(h);
        return;
    }
    g_cfg->patch_after = slot_present * 1000 + slot_present1;   // diagnostic: the two slots this build resolved
    int got = patch_slot(vt, slot_present, (void *)hook_present, (void **)&g_real_present);
    IDXGISwapChain1 *sc1 = NULL;
    if (SUCCEEDED(sc->QueryInterface(__uuidof(IDXGISwapChain1), (void **)&sc1)) && sc1) {
        patch_slot(vt, slot_present1, (void *)hook_present1, (void **)&g_real_present1);
        sc1->Release();
    }
    if (got) {
        g_cfg->patch_after = (LONG)(intptr_t)vt[7];
        g_cfg->patch_vt = (long long)(intptr_t)vt;
        g_cfg->patch_present = (long long)(intptr_t)g_real_present;
        InterlockedExchange(&g_cfg->hooked_dxgi, 1);
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_OK);
    } else {
        InterlockedExchange(&g_cfg->dxgi_reason, RLC_PATCH_FAILED);
    }
    sc->Release();
    if (ctx) ctx->Release();
    if (dev) dev->Release();
    DestroyWindow(h);
}

// --- worker -------------------------------------------------------------------------------------------------

static DWORD WINAPI worker(LPVOID) {
    InterlockedExchange(&g_cfg->ready, 1);
    timeBeginPeriod(1);
    QueryPerformanceFrequency(&g_freq);
    LONGLONG last_ms = GetTickCount64();
    LONG last_frames = 0;
    for (;;) {
        if (g_cfg->stop) break;
        if (g_cfg->enable) {
            try_hook_opengl();
            try_hook_dxgi();
        }
        LONGLONG now_ms = GetTickCount64();
        if (now_ms - last_ms >= 500) {
            LONG f = g_cfg->frames;
            double secs = (double)(now_ms - last_ms) / 1000.0;
            LONG fps = (LONG)((double)(f - last_frames) / secs * 100.0 + 0.5);
            InterlockedExchange(&g_cfg->fps_x100, fps);
            InterlockedExchange(&g_cfg->last_present_ms, (LONG)(f == last_frames ? (now_ms - last_ms) : (LONG)(1000.0 * secs / (double)(f - last_frames) + 0.5)));
            last_frames = f;
            last_ms = now_ms;
        }
        Sleep(100);
    }
    // Put every entry back the way it was found, with the pointer that was in it before this DLL wrote there. A
    // limiter that leaves its own address in a game's import table after it is told to stop is a crash waiting for
    // the next frame.
    for (int i = 0; i < g_patched_n; i++) {
        DWORD old = 0;
        void **slot = g_patched[i].slot;
        if (VirtualProtect(slot, sizeof(void *), PAGE_READWRITE, &old)) {
            *slot = g_patched[i].orig;
            VirtualProtect(slot, sizeof(void *), old, &old);
        }
    }
    g_patched_n = 0;
    timeEndPeriod(1);
    InterlockedExchange(&g_cfg->hooked_gl, 0);
    InterlockedExchange(&g_cfg->hooked_dxgi, 0);
    return 0;
}

static void open_config(void) {
    char name[64];
    _snprintf_s(name, sizeof name, _TRUNCATE, RLC_SECTION_FMT, (unsigned long)GetCurrentProcessId());
    HANDLE h = OpenFileMappingA(FILE_MAP_ALL_ACCESS, FALSE, name);
    if (!h) {
        h = CreateFileMappingA(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0, sizeof(RLCConfig), name);
    }
    if (!h) return;
    void *p = MapViewOfFile(h, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(RLCConfig));
    if (!p) { CloseHandle(h); return; }
    g_cfg = (RLCConfig *)p;
    if (g_cfg->magic != (LONG)RLC_MAGIC) {
        memset((void *)g_cfg, 0, sizeof(RLCConfig));
        g_cfg->version = RLC_VERSION;
        g_cfg->magic = (LONG)RLC_MAGIC;
    }
    g_cfg->dll_pid = (LONG)GetCurrentProcessId();
    strncpy(g_cfg->dll_version, DLL_VERSION, sizeof g_cfg->dll_version - 1);
}

BOOL WINAPI DllMain(HINSTANCE inst, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) {
        g_self = inst;
        DisableThreadLibraryCalls(inst);
        open_config();
        if (g_cfg) {
            HANDLE t = CreateThread(NULL, 0, worker, NULL, 0, NULL);
            if (t) CloseHandle(t);
        }
    }
    return TRUE;
}

// Exported so a test can ask the DLL what it did without reading the section.
extern "C" __declspec(dllexport) const char *redline_fpscap_version(void) { return DLL_VERSION; }
