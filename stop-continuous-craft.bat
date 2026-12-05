@echo off
setlocal EnableExtensions

title Continuous Craft Stopper

set "FOUND=0"
echo ============================================================
echo  Continuous Craft - stop local windows
echo ============================================================
echo.

call :close_matching "Continuous Craft - Server"
call :close_matching "Continuous Craft - Client"

if "%FOUND%"=="0" (
  echo No Continuous Craft server or client windows were found.
  echo Nothing was stopped.
) else (
  echo.
  echo Done. Only the server and client windows started by
  echo start-continuous-craft.bat were closed.
)

echo.
pause
exit /b 0

:close_matching
set "MARKER=%~1"
set "MATCHED=0"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$self = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $PID); $helper = $self.ParentProcessId; $parent = (Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $helper)).ParentProcessId; $procs = @(Get-CimInstance Win32_Process -Filter 'Name = ''cmd.exe'''); foreach ($p in $procs) { if ($p.ProcessId -ne $helper -and $p.ProcessId -ne $parent -and $p.CommandLine -like '*%MARKER%*') { $p.ProcessId } }"`) do (
  set "MATCHED=1"
  set "FOUND=1"
  taskkill /T /F /PID %%P >nul 2>&1
  if not errorlevel 1 (
    echo   Closed %MARKER% window.
  ) else (
    echo   Could not close %MARKER% window with PID %%P.
  )
)
if "%MATCHED%"=="0" (
  echo   Not running: %MARKER%
)
exit /b 0
