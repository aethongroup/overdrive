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

; The stock per-user install path is resolved by asking Windows for the per-user Program Files folder and then
; reading the answer with System::Call '*$2(&w1024 .s)', which copies 2048 bytes out of an allocation the size of the
; path it holds (about 96 bytes). On a fresh install - and only on a fresh install, because the upgrade path reads the
; previous location from the registry first - that over-read lands past the end of the heap block and kills the
; installer with 0xC0000005 inside System.dll. Measured before the fix: 0.8.7 crashed 3 of 20 installs, 0.8.8 6 of 20,
; and the rate run 7 of 40, always at the same fault offset (0x1581) in System.dll.
;
; Writing the path that call would return, before initMultiUser asks for it, keeps the installer off that code path
; completely. The value written is the documented default on Windows 7 and later. A machine that has redirected the
; per-user Program Files folder gets the standard path instead of the redirected one, which is the only behaviour this
; changes, and it is recorded in CHANGELOG.md.
!macro preInit
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $0 == ""
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$LOCALAPPDATA\Programs\${APP_FILENAME}"
  ${endif}
!macroend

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
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$INSTDIR\resources\helper-task.ps1" -Exe "$INSTDIR\REDLINE.exe" -User "$%USERDOMAIN%\$%USERNAME%"' $1
  DetailPrint "REDLINE helper task: exit $1"
!macroend
