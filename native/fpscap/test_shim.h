// Linux-side stand-in for the Windows calls the helper makes, so its own logic can be exercised here.
// It is only compiled when REDLINE_FPCAP_TEST is defined; the shipped helper uses the real Windows headers.
// LoadLibraryA returns nothing, which is exactly what the helper sees on a machine with no NVIDIA driver.
#pragma once
#include <cstdint>
#include <cstdlib>

#define __cdecl
typedef void *HMODULE;

static inline HMODULE LoadLibraryA(const char *) {
    // FPCAP_TEST_DLL makes the shim pretend the DLL is there, so the "interface answered but not the calls we
    // need" branch can be exercised too.
    return getenv("FPCAP_TEST_DLL") ? (HMODULE)1 : nullptr;
}
static inline void *GetProcAddress(HMODULE, const char *) { return nullptr; }
static inline unsigned long GetLastError(void) { return 126UL; }
