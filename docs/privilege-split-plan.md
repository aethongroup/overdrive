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
- The install directory must be one a normal user can write (`%LOCALAPPDATA%\Programs\REDLINE`), so the app's
  own updater can replace the executable without admin. Confirmed in the plan, checked in the verification.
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

## Piece 2, measured end to end (run 47623251153, commit 36ba3f5)

The real installer, built by `npm run dist` on windows-latest, walked the whole path a user takes:

| Step | Result |
| --- | --- |
| Build | REDLINE-Setup-0.8.7.exe, 82,635,710 bytes |
| Install (silent) | task registered: runLevel Highest, 0 triggers, action `REDLINE.exe --redline-helper` |
| Config | `%ProgramData%\REDLINE\helper.json` = `{"appPath":"...\Programs\REDLINE\REDLINE.exe"}`, no BOM |
| Task deleted by the user | app still alive, uiSamples=1283, Control cards say the helper is not installed |
| Uninstall | task=False, configDir=False |

Two build-time failures on the way, both NSIS-level and both real:

1. `installer.nsh` had two `!macro customUnInstall` blocks. NSIS rejects the second definition outright.
2. NSIS 3.0.4.1 has no `$COMMONAPPDATA` constant. It warns (`unknown variable/constant`), and electron-builder runs makensis with warnings as errors, so the build died before installing anything. The config folder now comes from `ReadEnvStr $3 "ProgramData"`, the same environment variable the helper script writes under.

A third lesson, from the UI step: the app opens on **Monitor**, so a screenshot taken right after launch shows the monitor charts and proves nothing about the two privileged cards. `build/ui-probe.ps1` clicks through to Control before shooting. The click offset (362,26) is a fixed position that holds while the window is maximised at 0,0 on the 1024x768 runner; the screenshot, not the click, is the evidence.

What this does not show: the runner has no NVIDIA GPU, so no power limit or clock lock has been applied on real hardware; the installer is unsigned; and the two broken-task states (task disabled, task present but nothing answering) were not yet in the UI at this run.

## The named unavailable states, and the evidence for each (run 47632108702, commit ff8f11d)

Piece 3's job is that the app says which piece is missing instead of waiting on a pipe that will never answer. Three
states, each reached the way a user reaches it, each proven by a screenshot of the Control tab rather than by a log line:

| State | How it was reached | What the user sees | Screenshot |
| --- | --- | --- | --- |
| helper-missing | the task was deleted (run 47623251153) | both cards: "Needs the REDLINE helper, which is not installed. Reinstalling REDLINE adds it back." | `helper-missing-ui.png` |
| helper-task-failed | the task was disabled in Task Scheduler, app launched fresh | both cards, at load, no click: "The REDLINE helper task could not be started. Re-enable "REDLINE Helper" in Task Scheduler." | `helper-task-disabled.png` |
| helper-did-not-start | the task enabled, its action rewritten to `cmd /c exit`, then the power-limit Apply button pressed | the clicked card: "The REDLINE helper did not start. Its log is in %ProgramData%\REDLINE\helper.log." The app stays alive. | `helper-did-not-start.png` |

Two things this cost, both worth keeping:

1. `status()` originally asked only whether the task *exists*, so a disabled task answered "installed, starts on demand"
   and the UI (which skips that state at load) said nothing at all. A present-but-disabled task is knowable without
   waiting on anything: `schtasks /query /fo list /v` reports `Scheduled Task State: Disabled`, and that is now mapped
   to `helper-task-failed`. The lesson is the same as the rest of this project: "the task is there" is not "the helper
   can run".
2. The did-not-start case was first tested by rewriting the task's action *after* disabling it for the previous case, so
   it re-tested the disabled case and passed. The step now enables the task, prints its resulting state, and fails if
   the state is not `Ready`.

The UI shows the load-time state on both cards; a state reached by clicking a button is reported on the card that was
clicked, which is why only the power-limit card carries the sentence in the did-not-start shot.

## An unexplained one-off, recorded rather than explained away

Run 47629740156's silent install produced nothing and exited in about 9 seconds, with no installer error anywhere. The
next run, with the same workflow, installed on the first attempt (exit=0 after 29s). The install step now records the
exit code and elapsed time per attempt and prints the registry entries and event-log lines when nothing appears, so a
repeat is diagnosable; a retry exists so one flake does not fail the whole run, and the log keeps both attempts so the
retry cannot hide it.

## 0.8.8: published, and the gate ran on the published bytes (run 47645724205, commit be51726)

The release rule the project now follows: **publish what you gate, and gate what you publish.** One installer is built
once, hashed, uploaded to a draft release, downloaded back, and the whole gate installs *that* file. Only if every step
passes does the release stop being a draft, and then the public URL is downloaded once more and its hash compared.

| Fact | Value |
| --- | --- |
| Public installer | `REDLINE-Setup-0.8.8.exe`, 82,966,308 bytes |
| sha256 | `73d1ac6e3eb1b159af9eedb5767921aad065b0289cf4f8fa8ce53cd6b3269296` |
| URL | https://github.com/aethongroup/overdrive/releases/download/v0.8.8/REDLINE-Setup-0.8.8.exe |
| Release | `v0.8.8`, tag -> be51726, draft=false, **prerelease=true** |
| Install | exit 0 after 19 s, first attempt |
| Task | runLevel Highest, 0 triggers, `REDLINE.exe --redline-helper` |
| First cold click | helper.log: boot, start `elevated:true`, then `event:call op=setPowerLimit requested=160` from `REDLINE.exe` |
| Uninstall | task=False, configDir=False, installDir=False |

Why a prerelease: `v0.8.8` carries a Windows installer only. Promoting it would take over as "latest" and leave a phone
visitor with no APK. `v0.8.7` stays the release the releases page shows, and the gated bytes still get a public,
installable URL, which is what "gate what you publish" needs.

### One build recipe

`npm run dist:win` is the only path that produces a Windows installer: it fetches the vendor binaries, asserts every
file in `build/required-vendor.json` (PresentMon first: minimum size and an `MZ` header), then packages. `npm run dist`
delegates to it, the release gate calls it, and `build.yml`'s Windows job no longer has a PresentMon step of its own.
The defect this fixed was real and would have shipped: the gate had been building installers with **no PresentMon**, so
per-game FPS was missing from every build the gate ever tested while the release build had it. A build that passes its
own gates and is not the product is the worst class of bug in this repo.

### A control that cannot work is not shown

On a machine with no NVIDIA card the two cards show one sentence and **no controls at all** - no empty number field and
no live Apply button, which had read as a broken app. Residual: the clock-lock card on such a machine is currently an
empty card (heading only). It should carry one line; that is a next-build fix.

### The test seam, and its hard rules

No machine in this pipeline has an NVIDIA card, so hiding the controls whenever the hardware cannot do the job would
mean the helper's own states could never be photographed again. `REDLINE_TEST_GPU_LIMITS` reports a plausible card
**only when `nvidia-smi` did not answer**, so a real driver always wins. It is inert unless set, never on by default,
and every screenshot taken through it is logged `SIMULATED-GPU: on` in `install.txt` and labelled that way in reports.
A screenshot that looks like a working power limit when no card ever answered would make the rest of the evidence
worthless.

### The crash, unresolved and recorded as such

`REDLINE-Setup-0.8.8.exe` died with exit `-1073741819` (0xC0000005) in run 47642123070 and again, earlier, at 11:10 and
11:14 (the "9-second silent install" that had been mistaken for a flake). It did **not** reproduce:

- run 47644446117: the published 0.8.7 installer installed on the same runner (exit 0, 7 s), so the runner is not it;
- run 47644556494: three builds from three commits (ff8f11d, 0c954fe, c6a3676) all installed, exit 0;
- run 47645724205: the gate itself installed 0.8.8 on the first attempt.

The same source has produced 82,635,966, 82,635,848, 82,635,886 and 82,966,308 bytes across builds, so the byte size is
not stable either, and a bisect cannot find an intermittent cause. The icon is ruled out for this repo: `build/icon.ico`
is byte-identical between the shipped tag and current main (sha256 `110e07b1...`). Payload comparison ruled out a
corrupt payload: both installers unpack cleanly, same 12 container entries, same stub size, same plugin set; the only
payload differences were the three helper files added and PresentMon missing (the defect above).

What is left is a count, not a theory: 20 installs of the normal build and 20 of an uncompressed variant, with free
memory, process count and CPU recorded at each start (`win-installer-rate.yml`). An access violation inside a
self-extractor is a likelier shape than one inside the app, and compression is what that code is doing.

### The count, and the A/B that answers whether 0.8.8 caused it

Run 47652247223 (commit 141a98c), 20 installs of each build: the normal build crashed 3/20 (82,966,328 bytes, sha256
`dba050b3...`) and the store/uncompressed build crashed 4/20 (83,950,710 bytes, sha256 `058cf3d7...`), 7/40 in total,
about 17%. Every fault was identical: faulting module `System.dll`, version 0.0.0.0, time stamp `0x5c157efa`, exception
`0xc0000005`, fault offset `0x00001581`, module path inside `%TEMP%\nsxXXXX.tmp`. Free memory was 13.0-13.2 GB in every
run and CPU 0-26% with no pattern, so memory and CPU are ruled out, and compression is ruled out by the count itself.

Run 47661642485 (commit 51f4bcb) installs the **published** installers, not fresh builds: 0.8.7 crashed 3/20 (15%) and
0.8.8 crashed 6/20 (30%), both files hash-verified against their release assets before the loop started, and all nine
crashes carried the same `System.dll` signature. A two-sided Fisher test on 3/20 against 6/20 gives p = 0.451, so the
gap between the two versions is not distinguishable from noise at this sample size.

Conclusion: the crash predates 0.8.8 and is present in the shipped 0.8.7. It is not caused by the privilege-split work
and not caused by the PresentMon/vendor-recipe change. What is still unknown is the trigger inside the NSIS
self-extractor, which is where the next investigation goes (the `System.dll` plugin path and the NSIS version), not the
app itself.

One earlier A/B attempt, run 47657491518, produced no numbers: its fault-printing line had backslash-escaped quotes
inside a YAML block scalar, so PowerShell failed to parse the whole script and the install loop never ran. Fixed in
51f4bcb by splitting the event message on `[Environment]::NewLine`.

### Resolved in 0.8.9: the crash was the known-folder read

The installer's per-user path comes from electron-builder's `multiUser.nsh`, which asks Windows for the per-user
Program Files folder and then reads the answer with `System::Call '*$2(&w${NSIS_MAX_STRLEN} .s)'` - a fixed 2048-byte
copy out of a buffer the size of the path it holds, about 96 bytes. Whether that over-read reaches an unmapped page
depends on where the heap put the string, which is why the fault was intermittent but always at offset `0x1581` inside
`System.dll`, and identical across builds, compressors and free-memory levels. It also explains the shape of every
earlier measurement: the call is in `.onInit`, so the installer dies in one to two seconds with nothing installed, and
it only runs on a machine with **no previous install** - the upgrade path reads the old location from the registry
first. Upgrades were never at risk; fresh installs were. The newest electron-builder (26.18.0) still contains the same
two lines, so there was no upstream fix to take and no config flag that avoids it.

The fix is a `preInit` macro in `build/installer.nsh`: it writes the default path into
`HKCU\Software\{APP_GUID}\InstallLocation` before that template code runs, so the call is never made. One behaviour
change, stated in `CHANGELOG.md`: a machine that has redirected its per-user Program Files folder now gets the standard
`%LOCALAPPDATA%\Programs\REDLINE`.

Evidence, all on published artifacts:

- Control run 47663078207, published 0.8.7, fresh installs: **10 of 20 crashed** with the same `System.dll` fault. The
  rate is machine-dependent: 3 of 20 on the A/B runner earlier the same day, 10 of 20 here, 7 of 40 in the rate run.
  That variance is the heap layout, which is what the diagnosis predicts.
- Gate run 47663170811, published 0.8.9, twenty fresh installs of the bytes downloaded back from the draft release
  (the install-location value deleted before each one): **0 of 20 crashed**, all twenty installed. Two-sided Fisher
  against the control: p = 0.000436.

Published, then promoted to the release the download page serves: `REDLINE-Setup-0.8.9.exe`, 82,966,205 bytes,
sha256 `4d2ca64d2b430d5b46597b01bf2ef7982116f7c4a7c11395254ee7a961341329`. It went out as a prerelease first, because
only the Windows installer was built; the page was handing people the 0.8.7 installer, which dies on a fresh install, so
0.8.9 was promoted to latest on the user's instruction. Promoting a prerelease is not enough on its own: GitHub keeps a
separate latest pointer that has to be set (`make_latest`) or `/releases/latest` keeps answering the old tag.

Per platform, and this is what the page shows because each button is labelled from the asset it resolves to: Windows
0.8.9 (fixed), Linux AppImage and .deb 0.8.7, macOS arm64 and x64 0.8.7, Android .apk 0.8.7. Those platforms did not
change, so they were not rebuilt. `0.8.7` stays published with all thirteen assets as the rollback path.
The same gate proved the clock-lock card's no-NVIDIA sentence in a screenshot (`gpu-unavailable.png`), which was the
other open item from 0.8.8.

## The hole this plan left open, and how 0.8.36 closes it

Recorded because the plan above argued for the thing that turned out to be the hole.

Up to 0.8.35 REDLINE installed per user into `%LOCALAPPDATA%\Programs\REDLINE`, a folder any program running as that
user can write, and the helper's scheduled task starts `REDLINE.exe --redline-helper` from there at the Highest run
level. That combination is a standing UAC bypass: overwrite the exe, run `schtasks /run /tn "REDLINE Helper"`, and the
replaced code runs elevated with no prompt. The caller check on the pipe cannot help, because the task launches whatever
is at that path before any of our code runs. The plan kept the folder writable "so the app's own updater can replace the
executable"; there is no updater in this code base, so nothing needed that.

0.8.36 closes it from both ends:

- the installer is per machine (`nsis.perMachine`), so the app lives in `C:\Program Files\REDLINE` behind the installer's
  UAC prompt, and the per-user `preInit` workaround went with the per-user install;
- `build/helper-task.ps1` refuses to register the task for any location a standard user could change. It checks the owner
  and the ACL of the exe, its folder and `resources\` by well-known SID, ignores inherit-only entries, treats a Deny
  entry as not a grant, and walks up every parent folder, because a writable folder above the install lets the whole
  tree be renamed or replaced. A refusal is written to `%ProgramData%\REDLINE\install-result.txt` and the app shows that
  reason instead of the generic "reinstall";
- `%ProgramData%\REDLINE` is created with inheritance removed and an administrators-and-SYSTEM-only ACL, and a folder a
  standard user created beforehand is deleted first.

What proves it: `test/win/location-check.test.ps1` runs the production `Test-Location`/`Find-Weakness` code against fake
ACL objects (the ACL APIs are stubbed; the owner test, the inherit-only rule and the parent walk are the real code) and
runs in the Windows build job. It includes a folder whose own ACL looks safe and whose parent is writable, and the same
case one level higher, which is how a folder gets replaced under you. `win-upgrade-check.yml` covers the path existing
users take: per-user install upgraded to the per-machine build, task re-registered against Program Files, and a failure
if the task still points at the user-writable folder.
