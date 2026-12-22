; Windows uninstaller (BL-18, FR-87): before the app's files are removed, the app runs once more with
; --uninstall-cleanup to follow the data choices of the admin and of each profile (src/electron/uninstall-cleanup.ts).
; Not during an auto-update, which also runs the uninstaller. A silent uninstall asks nothing and keeps the data of
; profiles set to "ask".
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} ${Silent}
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall-cleanup --silent'
    ${else}
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall-cleanup'
    ${endIf}
  ${endIf}
!macroend
