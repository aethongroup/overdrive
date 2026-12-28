; Custom NSIS hooks for REDLINE.
;
; Two things the stock uninstaller cannot do for itself.
;
; 1. The uninstaller runs from inside $INSTDIR, so Windows refuses to remove the folder while that process is
;    alive. 0.8.3 tried a fixed two-second wait and the folder survived, because the wait was a guess. This
;    writes a small script to %TEMP% that retries the removal once a second for a minute, and only reports
;    success when the folder is actually gone. If it never goes, it records the contents and the error next to
;    it instead of pretending.
; 2. It is skipped when the uninstaller runs as part of an update, where the folder is about to be reused.
;
; The script changes directory to %TEMP% before it tries: the uninstaller's working directory is $INSTDIR, and
; a process cannot remove a directory that is its own current directory. That alone kept the folder standing
; even when it was empty.
;
; The launcher is NSIS Exec, not ExecShell: ExecShell goes through the shell and needs an interactive desktop,
; so in a service session it does nothing at all and the folder is left behind with no error anywhere. Exec
; starts the process directly, which works in a silent install and an uninstall alike.

; This file used to carry a preInit macro that wrote $LOCALAPPDATA\Programs\REDLINE into HKCU before
; electron-builder asked Windows for the per-user install folder. It dodged a real crash (a System.dll over-read,
; 0xC0000005, 3 of 20 installs in 0.8.7 and 7 of 40 in the rate run) but it pinned the app to a folder any program
; running as the user can write - and the privileged helper task starts that folder's exe elevated.
;
; 0.8.36 installs per-machine into Program Files behind a UAC prompt (nsis.perMachine in package.json), so the
; per-user path is never resolved and the macro is gone. If this ever goes back to a per-user install the crash
; comes back with it: the workaround and its measurements are in the history, and in CHANGELOG.md.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; The privileged helper goes with the app: its task and its configuration. Only on a real uninstall - an update
    ; reuses both, and removing them mid-update would leave the new build without a helper until the next install.
    ;
    ; Removed with schtasks and RMDir rather than the app's own script: an uninstaller must not depend on the files
    ; it is in the middle of deleting, and schtasks is part of Windows. The script stays for install, where the
    ; app's files are certainly there.
    ExecWait '"$SYSDIR\schtasks.exe" /delete /tn "REDLINE Helper" /f' $2
    DetailPrint "REDLINE helper task removal: exit $2"
    ; NSIS has no $COMMONAPPDATA constant (3.0.4.1 warns, and the builder treats the warning as an error), so the
    ; folder comes from the environment variable the helper script itself used to write it.
    ReadEnvStr $3 "ProgramData"
    ${if} $3 == ""
      StrCpy $3 "$WINDIR\..\ProgramData"
    ${endif}
    RMDir /r "$3\REDLINE"
    FileOpen $0 "$TEMP\REDLINE-cleanup.cmd" w
    FileWrite $0 '@echo off$\r$\n'
    FileWrite $0 'setlocal$\r$\n'
    FileWrite $0 'set "T=$INSTDIR"$\r$\n'
    FileWrite $0 'cd /d "%TEMP%"$\r$\n'
    FileWrite $0 'for /l %%i in (1,1,30) do ($\r$\n'
    FileWrite $0 '  if not exist "%T%" exit /b 0$\r$\n'
    FileWrite $0 '  rmdir "%T%" 2>nul && exit /b 0$\r$\n'
    FileWrite $0 '  timeout /t 1 /nobreak >nul$\r$\n'
    FileWrite $0 ')$\r$\n'
    FileWrite $0 'if exist "%T%" ($\r$\n'
    FileWrite $0 '  > "%TEMP%\REDLINE-uninstall-leftover.txt" echo rmdir failed; contents follow$\r$\n'
    FileWrite $0 '  >> "%TEMP%\REDLINE-uninstall-leftover.txt" dir /b /s "%T%" 2>&1$\r$\n'
    FileWrite $0 '  >> "%TEMP%\REDLINE-uninstall-leftover.txt" rmdir /s /q "%T%" 2>&1$\r$\n'
    FileWrite $0 ')$\r$\n'
    FileWrite $0 '(goto) 2>nul & del "%~f0"$\r$\n'
    FileClose $0
    Exec '"$SYSDIR\cmd.exe" /c "$TEMP\REDLINE-cleanup.cmd"'
  ${endif}
!macroend

; The helper task is created here, while the installer already holds elevation, and never by the app at first run:
; a task that exists permissively even for a moment is a window. The scripts live in resources\ so the same file the
; installer runs is the file the tests run - one source of truth for how the task is registered.
;
; A failure to register is recorded in %ProgramData%\REDLINE\install-result.txt and does not fail the install: the
; app still works, the two privileged controls report the named state, and the user is not left with a broken
; installer over a feature they may not use.
!macro customInstall
  ; The user the task is registered for. This used to be "$%USERDOMAIN%\$%USERNAME%" written straight into the
  ; ExecWait line, and that was wrong twice over: NSIS 3.0.4.1 (the version electron-builder ships on every
  ; platform) has no $%VAR% environment syntax at all, so makensis warned "unknown variable" and left the text as
  ; literal characters, and the "\$" before the user name escaped the dollar, so the second half could never
  ; expand either. The task was therefore registered for a user named literally "DOMAIN$%USERNAME%", which does
  ; not exist - an installer that runs a privileged helper as the wrong user is worse than one that does not run
  ; it. ReadEnvStr is the call this NSIS version does have, and the two halves are joined in a variable because a
  ; backslash written before a $ in a quoted string is still an escape.
  ReadEnvStr $0 "USERDOMAIN"
  ReadEnvStr $2 "USERNAME"
  StrCpy $3 "$0\"
  StrCpy $3 "$3$2"
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\helper-task.ps1" -Exe "$INSTDIR\REDLINE.exe" -User "$3"' $1
  DetailPrint "REDLINE helper task for $3: exit $1"
!macroend
