# What Afterburner and RTSS do, and where REDLINE stands

Kept next to the code because the product's claims should be checkable against their own documentation rather than
against an adjective. Sources: MSI's Afterburner pages and its own walkthrough articles, and Guru3D's RTSS listing and
the RTSS 7.3 change notes. Written 2026-12-30 against Afterburner 4.6.6/4.6.7 and RTSS 7.3.7.

## The facts worth repeating, in their words

- The overlay is not Afterburner's. MSI's guide: "To display hardware monitoring data, you need to have RivaTuner
  Statistics Server installed", and "both MSI Afterburner and RivaTuner Statistics Server must run in the background".
- Turning it on crosses two screens: Settings > Monitoring, tick a metric, set "Show in On-Screen Display", Apply, then
  the OSD tab, bind a key, Apply - and "global hotkeys like this one only function when the Settings menu is closed".
- Average and 1% low exist only during a recording: "the benchmark mode must be recording in order to see them
  updating in real time".
- One fan curve for the whole machine: "There's one custom fan profile, so the fan profile doesn't change when
  selecting different saved profiles", and on a laptop it does not exist at all.
- Five profile slots, keys 1 to 5, and Ctrl+1 to Ctrl+5 deletes them.
- OC Scanner takes about 30 minutes and needs Unlock Voltage Control and Unlock Voltage Monitoring first.
- RTSS: "Anticheat systems of some online games may restrict On-Screen Display usage and block connection to the
  server", and "Stealth hooking mode is currently not supported in 64-bit applications".
- RTSS is a server with no product of its own: "GUI for such functionality is normally located at client application
  side".

## What REDLINE does about it

- One program for the overlay. A style is one pick, not a per-metric checklist across two screens.
- A per-game profile switches itself when the game starts and carries the power plan and the GPU power with it.
- A synthetic benchmark (CPU single and multi, RAM copy, disk read and write) with stored history and a delta.
- Sessions plus a printable report: average FPS, 1% low, median frame time, p95, p99 and spike rate.
- Network and battery readings, which neither of them reads.
- A support card that names what the card and driver allow, including the controls REDLINE does not have and why.

## What REDLINE does not have, and why

- Clock offsets, GPU voltage, the voltage/frequency curve, OC Scanner and a temperature limit: voltage, the curve and
  OC Scanner need the NVIDIA NVAPI SDK, which is not free to redistribute. The card says so rather than leaving it
  blank.
- Fan curve control: the NVIDIA driver tool cannot set fan speed; AMD and Intel need their own SDKs. Also said on the
  card.
- Vulkan and DirectX 9 frame caps, 32-bit games, scanline sync: not built. The limiter's card says which APIs it
  covers.
- DirectX 12: hooked through the same vtable as DirectX 11, and never measured. Unmeasured, not absent.

## The read-back rule

Anything REDLINE writes to the card is read back and compared: a power limit is claimed only when `power.limit`
reports it, and a frame cap only when the limiter's own counter agrees. A clock lock is the exception that is stated
out loud - nvidia-smi has no query that returns the lock, so the answer says "not a readback of the lock" and reports
the clock the card is running at instead.
