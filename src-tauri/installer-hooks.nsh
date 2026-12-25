; Preserve existing user preferences on updater and /NS installs.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} $NoShortcutMode <> 1
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}
!macroend
