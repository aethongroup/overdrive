; Custom NSIS hooks for REDLINE.
;
; The uninstaller runs from inside $INSTDIR, so Windows refuses to remove the folder
; while that process is alive: the stock uninstaller empties
; %LOCALAPPDATA%\Programs\REDLINE and then leaves the empty directory behind, which is
; a folder carrying the product name sitting in Programs after an uninstall.
;
; Hand the last step to a detached shell that waits for this process to exit and then
; removes the folder. It is deliberately non-recursive: if anything is still in there
; (or someone reinstalled within the two seconds) the rmdir fails harmlessly instead of
; deleting a fresh install. An update runs the old uninstaller in place, so skip that case.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ExecShell "open" '"$SYSDIR\cmd.exe"' '/c ping 127.0.0.1 -n 4 > nul & rmdir "$INSTDIR"' SW_HIDE
  ${endif}
!macroend
