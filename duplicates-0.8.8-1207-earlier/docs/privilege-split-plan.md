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
- **No adapter-name heuristic, on purpose.** An earlier draft started software rendering on machines that report
  no real adapter. It was measured out: on the same runner, the elevated build died in the GPU process while the
  same source built `asInvoker` painted in hardware mode on an adapter called "Microsoft Hyper-V Video" (2,028
  non-black UI samples, window-painted at 2.7 s). A driver-string guess would move a working machine into
  software rendering, which is a regression dressed as a safeguard. The only fallback is the evidence-based one:
  the GPU process died before the first paint, so start in software rendering and remember it.
- Installer and app are different things and must be written down separately: **the installer may elevate, the
  app never does.** Creating the scheduled task for the helper needs an elevated installer, so the installer
  keeps its UAC prompt; the app executable inside it is `asInvoker`. Without this distinction the task creation
  fails silently on a per-user install and Piece 2 ships broken.
- ~~The install directory must be one a normal user can write, so the app's own updater can replace the executable
  without admin.~~ **Reversed in 0.8.8.** There is no updater, and a user-writable install directory plus a task that
  starts that executable elevated is an elevation shortcut for every program running as the user. The installer is now
  per machine (`C:\Program Files\REDLINE`) and the helper is only registered for a location that standard users cannot
  change (see "Resolved in 0.8.8" at the end).
- Upgrading from an elevated 0.8.x install replaces the executable, so the new manifest takes effect on the next
  launch, and any old scheduled-task state is cleaned up.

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

Every way the helper can be absent has to land in that state with its own name, because all of them happen in the
field. Each is a bounded wait followed by a named failure, never an indefinite wait on a pipe:

| state | what the app shows |
| --- | --- |
| helper never installed, or the scheduled task missing | "power and clock control need the helper, which is not installed" |
| the user disabled or deleted the scheduled task | "the helper task is disabled or missing - reinstall or re-enable it in Task Scheduler" |
| the task exists but the helper fails to start (process dies, pipe never answers) | "the helper did not start - see the helper log" plus the log path |
| the helper is up but refuses this caller (image mismatch, missing addon) | the refusal reason the helper logged, verbatim |
| the helper answers but the driver refuses (no NVIDIA adapter, out of range) | the driver's own message |

Bounds: connect to the pipe 1.5 s, wait for an answer 3 s, wait for the task to bring the helper up 5 s. A
timeout is reported as the state above, not as "working" and not as a spinner.

## Three install outcomes, all of which must work

1. Elevated install with the helper: full product, both privileged controls live.
2. Install where the helper or its scheduled task fails: the app works fully, the two controls report
   unavailable with the reason.
3. An existing elevated 0.8.x install upgrading to `asInvoker`: executable replaced, manifest takes effect on
   the next launch, old scheduled-task state cleaned up. This is the path most users take, and it is the one we
   can test on the runner.

## Verification before anything is called fixed

1. The app paints in hardware mode as `asInvoker`, on the build that ships.
2. The app starts in hardware mode on the runner that used to kill it, with no fallback recorded, and a
   composited frame on screen (window-painted plus real UI pixels, not just the window background).
3. With the helper: a power-limit request reaches the driver path and returns a structured error on a machine
   with no NVIDIA GPU.
4. Without the helper: the two controls report unavailable, and monitor, FPS and benchmark paths still work end
   to end.
5. The pipe refuses a third operation name.
6. The pipe refuses a client whose image path is not the installed app.
7. A second local account cannot start the scheduled task.
8. Uninstall removes the scheduled task and the helper.
9. The upgrade case: install an elevated 0.8.x build, then install the new one over it, and confirm the app is
   `asInvoker` after the upgrade and that nothing from the old install is left running or scheduled.
10. The install directory is writable by a normal user, so the app's own updater can replace the executable
    without admin.

## Sequencing

1. Piece 1 first, because it alone removes the crash and needs no new component. The installer keeps its UAC
   prompt for the helper task only; the app never elevates. It is also the only piece that
   can be verified on the runner we have.
2. Piece 2 next, with the pipe, caller check, logging and the scheduled task.
3. Piece 3 last, so the unavailable states are designed against the finished helper rather than guessed.

Nothing in this plan is in 0.8.3. The honest status line until someone runs it on a machine with a real GPU:
cause identified, workaround shipped, real fix next version, unverified on real hardware.

## Measured: what the caller check can and cannot be built on

The original design assumed the addon could hand its connected pipe handle to `net.Socket({ fd: handle })`. Two
runs settled that, and both are quoted because the negative is the load-bearing part:

- run 47608854380, raw handle: `server: ACCEPT-FAIL Unsupported fd type: UNKNOWN`, `client: CLIENT-TIMEOUT`.
- run 47609041560, converted first with `_open_osfhandle`: `server: handle 748 -> fd 3` then the same
  `ACCEPT-FAIL Unsupported fd type: UNKNOWN`.

Windows itself is certain about the handle - the addon's `diagnose` prints
`handle=748 fileType=3 lastError=258 crtFd=3 osfhandleBack=748`, and `fileType=3` is `FILE_TYPE_PIPE`. The
runtime round trip returns the same handle; Node's classifier still refuses it. There is no version of "hand
JavaScript the handle" to build on.

So the addon owns the whole pipe: `createPipe`, blocking `accept`/`read`/`write`/`flush`/`close` on libuv's
thread pool, promises to JavaScript, protocol in JavaScript. The caller identity still comes from the connected
handle (`GetNamedPipeClientProcessId` then `QueryFullProcessImageName`), never from anything the client says.

Green on run 47609621454, commit e617390:

- probe: `CLIENT-GOT pong`, `SERVER-GOT ping`, `SERVER-END <eof>` - bytes both ways through an ordinary Node client.
- app image allowed: caller `electron.exe` pid 7496, answered `limits-unavailable: spawn nvidia-smi ENOENT`
  (no NVIDIA adapter on the runner, which is the expected answer there).
- a different unelevated process refused, by running it: `caller-is-not-the-app`, caller `node.exe` pid 5912,
  expected the app's `electron.exe`.
- third operation refused: `unknown-operation`, `runArbitraryCommand`.
- fails closed without the module: exit 3, `refusing to start: the caller check did not load`.

One lesson from that run: the first version of the refusal was correct and invisible - the helper closed the pipe
with the answer still buffered and the client's own write failed with EPIPE before it read the reply. The answer is
now flushed before the close. A refusal nobody can read is a support ticket, not a security control.

## Piece 2, measured on the runner

Run 47616832281, commit ea72d1a, all green:

- registration from `build/helper-task.ps1` (the installer's own script): `runLevel=Highest triggers=0
  user=runneradmin`, action `electron.exe <app> --redline-helper`, config written with the app path.
- started with `schtasks /run`: the helper booted, its start line says `elevated:true` (measured with
  `net session`), and it answered `state:no-driver` - it reached the driver path.
- a second local account: `schtasks /run` exit 1, and the pipe answered
  `ERR connect EPERM \.\pipe
edline-helper`. The task file's ACL is `runneradmin:(R)`, Administrators and
  SYSTEM full, nothing else.
- the uninstall script: `task=False configDir=False`.

Three failures the run found, each a check that failed for the wrong reason and looked like a real result:
a scheduled task starts in the system folder, so a relative app path pointed at nothing; Windows PowerShell 5.1
writes a BOM with `-Encoding UTF8`, which made a correct config unreadable; and a probe passed as an `-e` string
through `Start-Process -Credential` arrived mangled into a syntax error, which is indistinguishable from a refusal
until you read the error text.

## Piece 2, what is left

The app showing the named state in the UI, and a built installer proving the NSIS hook registers the task at
install and removes it at uninstall. The scripts are proven; the hook that calls them is not.


## Resolved in 0.8.8: the install location is part of the trust boundary

The helper task starts `REDLINE.exe` elevated, so everything that file loads - and every folder above it - decides who can get
elevation. Up to 0.8.7 that was a folder any program of the same user could write (the reason given above, an updater, does
not exist), so replacing the file and running the task gave elevation without a prompt. The caller check on the pipe could
not prevent this, because the task launches the file before the helper code runs.

What changed:

- The installer is per machine (Program Files, UAC at install).
- `build/helper-task.ps1` registers the task only if the exe, its folder, `resources\` and its contents are owned by SYSTEM,
  Administrators or TrustedInstaller and not writable by Everyone, Authenticated Users, Users or the installing user, and
  no folder above can be renamed or replaced by them. Otherwise it records `refused: ...` in `install-result.txt`,
  removes a task an older install left, and the app shows the reason. Fail closed.
- `%ProgramData%\REDLINE` is created with administrators + SYSTEM full control, everyone else read-only; a folder a standard
  user created first is wiped.
- Tests: `test/win/location-check.test.ps1` (the real functions against fake ACLs, in CI), `win-installer-helper.yml` and
  `win-upgrade-check.yml` (the real installer, on Windows).

Still true: the elevation is available to anything that can run `schtasks /run` as the installing user, but what it starts is
now a file only administrators can change, and the helper itself only performs the two validated operations.
