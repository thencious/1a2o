@echo off
setlocal
rem Restore a paired Android phone's local connection. No tokens are stored here.
set "ADB=%~dp0..\..\.context\android-tools\sdk\platform-tools\adb.exe"
if not exist "%ADB%" set "ADB=adb.exe"
"%ADB%" -d shell pm path app.oneatwoo 2>nul | findstr /b /c:"package:" >nul
if errorlevel 1 (
  echo Connect one USB phone with 1a2o installed and approve USB debugging.
  goto failed
)
powershell.exe -NoProfile -NonInteractive -Command "try { $r = Invoke-RestMethod 'http://127.0.0.1:3012/api/mobile/pair/status' -MaximumRedirection 0 -TimeoutSec 5 -ErrorAction Stop; if ($r.app -eq '1a2o') {exit 0} } catch {} exit 1"
if errorlevel 1 (
  echo Start 1a2o on this computer and check Settings - General - Android.
  goto failed
)
"%ADB%" -d reverse --list | findstr /e /l /c:" tcp:3012 tcp:3012" >nul
if errorlevel 1 (
  "%ADB%" -d reverse --no-rebind tcp:3012 tcp:3012
  if errorlevel 1 (
    echo Could not connect. Check USB debugging and whether port 3012 is already in use.
    goto failed
  )
)
"%ADB%" -d shell am start -n app.oneatwoo/.MainActivity >nul
if errorlevel 1 goto failed
echo 1a2o is connected over USB. Tap Reconnect if local Tasks and Notes is open.
exit /b 0

:failed
pause
exit /b 1
