# REDLINE frame cap helper (`redline-fpscap.exe`)

A separate process that turns on **NVIDIA's own frame rate limiter** through the driver's settings interface and
reads back what the driver holds. It is not a limiter of REDLINE's own: no injection, no hooking a game, no
overlay inside the game's rendering. It draws nothing.

Why a separate process: a driver call that misbehaves takes this program down and nothing else. REDLINE reads one
line of JSON from its stdout and decides what to show from that line alone.

## Commands

Every command prints exactly one line of JSON on stdout. Exit code 0 means the command did what it said and the
readback agrees; 1 means it did not, and the JSON carries the reason.

| Command | What it does |
| --- | --- |
| `probe` | Can the driver limiter be reached at all, and what does it hold now |
| `get` | The current cap |
| `set <fps>` | Set the cap, save it, then read it back |
| `clear` | Remove the cap, save, then read it back |

Successful `probe`/`get`:

```json
{"ok":true,"op":"probe","limiter":{"setting":"FRL_FPS","id":"0x10835002","scope":"base-profile","enabled":true,"cap":144},"note":"the driver's own frame rate limiter, read from the driver's settings"}
```

Refusal on a machine with no NVIDIA driver:

```json
{"ok":false,"op":"probe","reason":"no NVIDIA driver on this machine: nvapi64.dll is not present, so there is no driver limiter to set","code":126}
```

A `set` that the driver does not keep is a failure, not a success:

```json
{"ok":false,"op":"set","reason":"the driver accepted 144 fps but reads back 60, so no cap is claimed","code":0}
```

## What it touches

- Driver setting `FRL_FPS` (`0x10835002`, "Frame Rate Limiter" in NVIDIA's `NvApiDriverSettings.h`), on the
  **base profile**, which is NVIDIA's Global Settings, so it applies to every application.
- The accepted range is 20 to 1000 fps, which is the range NVIDIA's own control panel offers. Outside that the
  program refuses; it never clamps a number the user typed into something else.
- Nothing else is written. No files, no registry, no game process.

## What is verified, and what is not

Verified:

- It builds to a Windows x64 console executable (`PE32+ executable (console) x86-64, for MS Windows`), importing
  only `KERNEL32.dll` and the UCRT api-sets. NVAPI is resolved at run time, so a machine without the NVIDIA driver
  gets a JSON refusal rather than a missing-DLL dialog.
- The same source built for this Linux box with the Windows calls stubbed (`g++ -DREDLINE_FPCAP_TEST`, see
  `test_shim.h`) answers every refusal path as documented: no driver, a missing value, a value that is not a
  number, a value outside 20 to 1000, an unknown command, and a driver DLL that answers without the settings
  calls. Each prints one line of JSON and exits 1.
- Every NVAPI function id and the `FRL_FPS` id come from NVIDIA's own public headers (`NVIDIA/nvapi`,
  `nvapi_interface.h` and `NvApiDriverSettings.h`), not from memory. The `NVDRS_SETTING` layout is transcribed
  from those headers with NVIDIA's 4-byte packing, and `nvapi_min.h` refuses to compile if the size or the field
  offsets are not what the driver expects, so a struct the driver would reject can never be sent.
- The build on 2026-12-19 was a cross-build (`zig c++ -target x86_64-windows-gnu`); `build.ps1` is the MSVC
  build for a Windows machine.

Not verified, and not claimed:

- **It has never been run.** No machine in this environment has Windows or an NVIDIA GPU, so no cap has been set,
  read back, or measured. Nothing here proves the driver accepts the value.
- Whether the cap is enforced for a game that is already running (NVIDIA's limiter is read when an application
  starts; the control has to say "from the next launch" until someone measures it).
- Whether a standard user, rather than the elevated helper, can save a driver setting on a locked-down machine.

Until a run on a machine with an NVIDIA GPU produces a `set` whose readback matches, REDLINE shows no frame cap
control at all, with the reason on screen. That is deliberate: a slider that does nothing is worse than a named
gap.
