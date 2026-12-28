// The one struct the frame cap helper and the DLL inside the game both use.
//
// The helper creates a named shared section before it injects the DLL, and the DLL opens the section by the
// name its own process id builds. That is the whole channel: no pipe, no window message, no polling of a file.
// REDLINE changes the cap by writing one LONG into this struct, and reads what the game actually did by
// reading the counters the DLL keeps.
//
// Every field is a LONG or a fixed char array so the layout is the same in a 64-bit helper and a 64-bit DLL,
// and so a reader never sees a torn value: the counters are written with InterlockedIncrement.
#pragma once
#include <stdint.h>

#define RLC_MAGIC 0x524C4331u /* 'RLC1' */
#define RLC_VERSION 1

// Why a hook is not in place. The helper turns these into a sentence; the DLL never invents a state name.
enum {
    RLC_OK = 0,
    RLC_NO_GRAPHICS_YET = 1,  // the game has not loaded a graphics module yet
    RLC_NO_SWAP_CHAIN = 2,    // dxgi is loaded but a swap chain could not be reached
    RLC_NO_IMPORT = 3,        // opengl32 is loaded but no module imports wglSwapBuffers
    RLC_PATCH_FAILED = 4      // VirtualProtect or the write itself was refused
};

#pragma pack(push, 4)
typedef struct RLCConfig {
    volatile LONG magic;      // RLC_MAGIC once the writer has filled the rest in
    volatile LONG version;
    volatile LONG cap;        // frames per second to hold; 0 means "do not pace"
    volatile LONG enable;     // 1 while pacing is on, 0 while the DLL is attached but idle
    volatile LONG stop;       // 1 asks the DLL to put every hook back
    volatile LONG ready;      // set by the DLL once its worker thread is running
    volatile LONG hooked_gl;  // 1 when wglSwapBuffers is hooked
    volatile LONG hooked_dxgi;// 1 when the swap chain's Present is hooked
    volatile LONG gl_reason;  // one of the RLC_* codes, why hooked_gl is 0
    volatile LONG dxgi_reason;
    volatile LONG frames;     // presents seen since attach
    volatile LONG paced;      // presents the pacer held back
    volatile LONG fps_x100;   // frames per second the DLL measured, times 100
    volatile LONG cap_held_x100; // the cap the DLL is actually applying, times 100 (0 = none)
    volatile LONG last_present_ms; // milliseconds between the last two presents
    volatile LONG pad0;
    char dll_version[24];
} RLCConfig;
#pragma pack(pop)

#define RLC_SECTION_FMT "Local\\REDLINE_FPCAP_%lu"
