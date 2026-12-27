!include "${TAURIDIR}\..\common\installer\shortcuts.nsh"

!macro NSIS_HOOK_PREINSTALL
  !insertmacro PMM_REMEMBER_SHORTCUTS 0
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !insertmacro PMM_SHORTCUTS_PAGE
!macroend
