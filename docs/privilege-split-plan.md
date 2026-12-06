# REDLINE privilege split: plan

Status: cause identified and reproduced, fix is an unelevated UI plus a narrow elevated helper, unverified on
real hardware because we do not have a machine with a real GPU.

## Why this is the fix and not a theory

Two independent measurements on the same runner image (windows-2025-vs2026, 20261129.326.1):

- The builds agent's minimal Electron app, packaged with `requestedExecutionLevel: requireAdministrator` and
  containing no REDLINE code, dies with exit `-2147483645` before reaching its own code. The same code launched
  directly in the same High-integrity session paints.
- REDLINE 0.8.2 with `requireAdministrator` dies at 1 s: nine `GPU process launch failed: error_code=18`, then
  `FATAL:gpu_data_manager_impl_private.cc(423) GPU process isn't usable. Goodbye.` The same source built with
  `asInvoker` paints in hardware mode: `window-painted` at 3.2 s, `launch-done painted=true`, empty stderr, 520
  non-black screen samples.

The manifest is the single variable. A fully elevated token cannot host Chromium's sandboxed GPU child; a
linked or limited token in the same session creates it fine. `asar` and `extraResources` are not suspects and
need no further bisecting.

Consequence: the crash is caused by how we package the app, not by the machine. The watchdog in 0.8.2 and 0.8.3
is a rescue, and a rescue is not a fix.

## Piece 1 - the app stops being elevated

- `win.requestedExecutionLevel` becomes `asInvoker`. Nothing in the Electron tree runs elevated: browser
  process, renderer, GPU.
- Power plan switching stays in the app: `powercfg /setactive` works for a normal user.
- GPU-less detection, so the first launch does not have to crash to find out: at startup, before the window is
  created, read the display adapters. If there is no real adapter (VM, headless, "Microsoft Basic Display
  Adapter"), start in software mode from that first launch and record the reason in `render-mode.json` as
  `no-real-adapter` rather than `died-before-first-paint`. The watchdog stays as a rescue for the case where a
  real adapter exists but the GPU process still cannot start.
- Installer no longer requests admin for the app. Upgrading from an elevated install replaces the executable,
  so the new manifest takes effect on the next launch.

## Piece 2 - the helper, and only two operations

The helper is a separate small program, not a second copy of the app. It accepts exactly two calls over a
named pipe and can do nothing else:

- `setPowerLimit(watts)`
- `setClockLock(mhz | off)`

Rules:

- Pipe ACL: the installing user only.
- Caller check on top of the ACL: resolve the client process id from the pipe connection to its image path and
  accept only the installed app's own executable path. Anything else is refused and logged.
- Values are validated against the hardware limits read at request time. Refuse, do not clamp: if the slider
  says 250 W and the card reports 220, the app shows the refusal and the reason instead of quietly setting 220.
- A third operation name is refused, and that is verified.
- Every privileged call is logged: timestamp, operation, requested value, validated value, result, caller path.
  The log lives in the app's user-data folder and the app can show it in diagnostics.
- Elevation is granted once at install, not per use: a scheduled task with highest privileges, created by the
  installer, started on demand by the app. No UAC prompt per slider move, and no service in session 0 where
  NVIDIA's driver interface is the least predictable.
- The task must not be startable by another local account, and uninstalling removes it.

## Piece 3 - the app works fully without the helper

- Monitor, FPS overlay, benchmark and profiles all work with no helper and no admin.
- The two privileged controls show as unavailable, with the reason, rather than failing silently or crashing.
- That state is a supported product state, not a degraded one.

## Verification before anything is called fixed

1. The app paints in hardware mode as `asInvoker`, on the build that ships.
2. GPU-less detection: on a runner with no real adapter, the first launch starts in software mode with reason
   `no-real-adapter` and never crashes first.
3. With the helper: a power-limit request reaches the driver path and returns a structured error on a machine
   with no NVIDIA GPU.
4. Without the helper: the two controls report unavailable, and monitor, FPS and benchmark paths still work end
   to end.
5. The pipe refuses a third operation name.
6. The pipe refuses a client whose image path is not the installed app.
7. A second local account cannot start the scheduled task.
8. Uninstall removes the scheduled task and the helper.

## Sequencing

1. Piece 1 first, because it alone removes the crash and needs no new component. It is also the only piece that
   can be verified on the runner we have.
2. Piece 2 next, with the pipe, caller check, logging and the scheduled task.
3. Piece 3 last, so the unavailable states are designed against the finished helper rather than guessed.

Nothing in this plan is in 0.8.3. The honest status line until someone runs it on a machine with a real GPU:
cause identified, workaround shipped, real fix next version, unverified on real hardware.
