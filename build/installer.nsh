; Runs before anything is changed, so the installed 32-bit version keeps working
!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${RunningX64}
      MessageBox MB_OK|MB_ICONINFORMATION "This DBVolt version needs 64-bit Windows. Your Windows is 32-bit, so the update was not installed. DBVolt 0.2.5 is the last version for 32-bit Windows and you can keep using it.$\r$\n$\r$\nVersi DBVolt ini membutuhkan Windows 64-bit. Windows Anda 32-bit, jadi pembaruan tidak dipasang. DBVolt 0.2.5 adalah versi terakhir untuk Windows 32-bit dan tetap bisa Anda pakai."
      Quit
    ${EndIf}
  !endif
!macroend
