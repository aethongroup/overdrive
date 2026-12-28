// The per-game half of the frame cap helper: REDLINE's own limiter, inside one game process.
//
// The driver limiter in fpscap.cpp is one cap for the whole PC and exists only on NVIDIA cards. This is the
// other half: the helper creates a named shared section holding the cap, injects redline-fpscap-hook.dll into
// the process the game runs in, and the DLL holds the rate at that game's own present calls. Nothing global
// changes, and the game can be uncapped again without touching anything else on the machine.
//
//   attach --pid <pid> [--fps <n>]   put the DLL in the process, with a cap
//   limit  --pid <pid> --fps <n>     change the cap of an attached process (0 turns pacing off)
//   status --pid <pid>               what the DLL inside the game measured
//   detach --pid <pid>               stop pacing and put the hooks back
//
// Every answer is one line of JSON. A refusal names the reason in a sentence, and nothing is ever reported as
// capped unless the DLL inside the game is the one that said so.
//
// Included by fpscap.cpp, which owns json_string(), CAP_MIN and CAP_MAX.
#include "capshared.h"

static void print_json(const char *op, DWORD pid, bool ok, const char *reason, const char *extra) {
    char r[700];
    json_string(reason ? reason : "", r, sizeof r);
    printf("{\"ok\":%s,\"op\":\"%s\",\"pid\":%lu,\"engine\":\"hook\"", ok ? "true" : "false", op, (unsigned long)pid);
    if (!ok) printf(",\"reason\":%s", r);
    printf("%s}\n", extra ? extra : "");
    fflush(stdout);
}

static RLCConfig *map_cfg(DWORD pid, bool create) {
    char name[64];
    snprintf(name, sizeof name, RLC_SECTION_FMT, (unsigned long)pid);
    HANDLE h = create ? CreateFileMappingA(INVALID_HANDLE_VALUE, NULL, PAGE_READWRITE, 0, sizeof(RLCConfig), name)
                      : OpenFileMappingA(FILE_MAP_ALL_ACCESS, FALSE, name);
    if (!h) return NULL;
    void *p = MapViewOfFile(h, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(RLCConfig));
    if (!p) { CloseHandle(h); return NULL; }
    RLCConfig *c = (RLCConfig *)p;
    if (create && c->magic != (LONG)RLC_MAGIC) {
        memset(c, 0, sizeof(RLCConfig));
        c->version = RLC_VERSION;
        c->magic = (LONG)RLC_MAGIC;
    }
    return c;
}

static bool helper_dll_path(wchar_t *out, size_t cap) {
    wchar_t exe[MAX_PATH];
    DWORD n = GetModuleFileNameW(NULL, exe, MAX_PATH);
    if (!n || n >= MAX_PATH) return false;
    wchar_t *slash = wcsrchr(exe, L'\\');
    if (!slash) return false;
    *(slash + 1) = 0;
    _snwprintf(out, cap, L"%sredline-fpscap-hook.dll", exe);
    out[cap - 1] = 0;
    return GetFileAttributesW(out) != INVALID_FILE_ATTRIBUTES;
}

static bool inject_dll(HANDLE proc, const wchar_t *dll, char *why, size_t cap) {
    size_t bytes = (wcslen(dll) + 1) * sizeof(wchar_t);
    void *mem = VirtualAllocEx(proc, NULL, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if (!mem) { snprintf(why, cap, "the game would not let this helper write into it (error %lu)", GetLastError()); return false; }
    if (!WriteProcessMemory(proc, mem, dll, bytes, NULL)) {
        snprintf(why, cap, "the game would not let this helper write into it (error %lu)", GetLastError());
        VirtualFreeEx(proc, mem, 0, MEM_RELEASE);
        return false;
    }
    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    FARPROC load = GetProcAddress(k32, "LoadLibraryW");
    HANDLE t = CreateRemoteThread(proc, NULL, 0, (LPTHREAD_START_ROUTINE)load, mem, 0, NULL);
    if (!t) {
        snprintf(why, cap, "the game would not let this helper start a thread in it (error %lu)", GetLastError());
        VirtualFreeEx(proc, mem, 0, MEM_RELEASE);
        return false;
    }
    WaitForSingleObject(t, 10000);
    DWORD rc = 0;
    GetExitCodeThread(t, &rc);
    CloseHandle(t);
    VirtualFreeEx(proc, mem, 0, MEM_RELEASE);
    if (!rc) { snprintf(why, cap, "the game loaded nothing from the helper library, so nothing is holding its frames"); return false; }
    return true;
}

static int cmd_process(int argc, char **argv) {
    const char *op = argv[1];
    long pid = 0, fps = -1;
    for (int i = 2; i < argc; i++) {
        if (!strcmp(argv[i], "--pid") && i + 1 < argc) pid = strtol(argv[++i], NULL, 10);
        else if (!strcmp(argv[i], "--fps") && i + 1 < argc) fps = strtol(argv[++i], NULL, 10);
    }
    if (pid <= 0) { print_json(op, 0, false, "no process id was given, so there is no game to cap", NULL); return 1; }
    if (fps > 0 && (fps < CAP_MIN || fps > CAP_MAX)) {
        char reason[220];
        snprintf(reason, sizeof reason, "refused: %ld fps is outside the %d to %d a cap is offered with", fps, CAP_MIN, CAP_MAX);
        print_json(op, (DWORD)pid, false, reason, NULL);
        return 1;
    }
    HANDLE proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_CREATE_THREAD,
                              FALSE, (DWORD)pid);
    if (!proc) {
        char reason[320];
        DWORD e = GetLastError();
        if (e == ERROR_ACCESS_DENIED)
            snprintf(reason, sizeof reason, "the game runs with more rights than REDLINE has, so this helper cannot reach it: start REDLINE as administrator");
        else
            snprintf(reason, sizeof reason, "no process with that id is running (error %lu)", e);
        print_json(op, (DWORD)pid, false, reason, NULL);
        return 1;
    }
    BOOL wow = FALSE;
    IsWow64Process(proc, &wow);
    if (wow) {
        print_json(op, (DWORD)pid, false, "this is a 32-bit game and the limiter is built for 64-bit games only, so no cap is applied", NULL);
        CloseHandle(proc);
        return 1;
    }
    if (!strcmp(op, "status")) {
        RLCConfig *c = map_cfg((DWORD)pid, false);
        if (!c) { print_json(op, (DWORD)pid, false, "the limiter is not attached to this game", NULL); CloseHandle(proc); return 1; }
        char extra[500];
        snprintf(extra, sizeof extra,
                 ",\"cap\":%ld,\"fps\":%.2f,\"frames\":%ld,\"paced\":%ld,\"hooked\":{\"opengl\":%s,\"dxgi\":%s},"
                 "\"reasons\":{\"opengl\":%ld,\"dxgi\":%ld},\"dll\":\"%s\"",
                 (long)c->cap, (double)c->fps_x100 / 100.0, (long)c->frames, (long)c->paced,
                 c->hooked_gl ? "true" : "false", c->hooked_dxgi ? "true" : "false",
                 (long)c->gl_reason, (long)c->dxgi_reason, c->dll_version);
        print_json(op, (DWORD)pid, true, NULL, extra);
        CloseHandle(proc);
        return 0;
    }
    if (!strcmp(op, "detach")) {
        RLCConfig *c = map_cfg((DWORD)pid, false);
        if (!c) { print_json(op, (DWORD)pid, false, "the limiter is not attached to this game", NULL); CloseHandle(proc); return 1; }
        InterlockedExchange(&c->enable, 0);
        InterlockedExchange(&c->cap, 0);
        InterlockedExchange(&c->stop, 1);
        print_json(op, (DWORD)pid, true, NULL, ",\"cap\":0");
        CloseHandle(proc);
        return 0;
    }
    if (!strcmp(op, "limit")) {
        if (fps < 0) { print_json(op, (DWORD)pid, false, "no frame rate was given", NULL); CloseHandle(proc); return 1; }
        RLCConfig *c = map_cfg((DWORD)pid, false);
        if (!c) { print_json(op, (DWORD)pid, false, "the limiter is not attached to this game", NULL); CloseHandle(proc); return 1; }
        InterlockedExchange(&c->cap, (LONG)fps);
        InterlockedExchange(&c->enable, fps > 0 ? 1 : 0);
        char extra[80];
        snprintf(extra, sizeof extra, ",\"cap\":%ld", fps);
        print_json(op, (DWORD)pid, true, NULL, extra);
        CloseHandle(proc);
        return 0;
    }
    if (strcmp(op, "attach") != 0) { print_json(op, (DWORD)pid, false, "unknown command", NULL); CloseHandle(proc); return 1; }

    wchar_t dll[MAX_PATH];
    if (!helper_dll_path(dll, MAX_PATH)) {
        print_json(op, (DWORD)pid, false, "the limiter library is not in this install next to the helper, so no cap can be applied", NULL);
        CloseHandle(proc);
        return 1;
    }
    RLCConfig *c = map_cfg((DWORD)pid, true);
    if (!c) { print_json(op, (DWORD)pid, false, "this helper could not create the shared settings for the game", NULL); CloseHandle(proc); return 1; }
    LONG want = fps > 0 ? (LONG)fps : 0;
    InterlockedExchange(&c->cap, want);
    InterlockedExchange(&c->enable, want > 0 ? 1 : 0);
    InterlockedExchange(&c->stop, 0);
    char why[400] = {0};
    if (!inject_dll(proc, dll, why, sizeof why)) {
        print_json(op, (DWORD)pid, false, why, NULL);
        CloseHandle(proc);
        return 1;
    }
    // The DLL sets ready once its worker thread is running, which is the only evidence that the library is really
    // working inside the game rather than merely loaded and idle.
    bool ready = false;
    for (int i = 0; i < 60 && !ready; i++) { if (c->ready) ready = true; else Sleep(100); }
    if (!ready) {
        print_json(op, (DWORD)pid, false, "the limiter library loaded into the game but its worker never started, so nothing is holding the frames", NULL);
        CloseHandle(proc);
        return 1;
    }
    char extra[500];
    snprintf(extra, sizeof extra,
             ",\"cap\":%ld,\"hooked\":{\"opengl\":%s,\"dxgi\":%s},\"reasons\":{\"opengl\":%ld,\"dxgi\":%ld},\"dll\":\"%s\"",
             (long)want, c->hooked_gl ? "true" : "false", c->hooked_dxgi ? "true" : "false",
             (long)c->gl_reason, (long)c->dxgi_reason, c->dll_version);
    print_json(op, (DWORD)pid, true, NULL, extra);
    CloseHandle(proc);
    return 0;
}
