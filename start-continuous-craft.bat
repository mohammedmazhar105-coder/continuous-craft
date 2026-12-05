@echo off
setlocal EnableExtensions

title Continuous Craft Launcher

rem Always resolve the project root from this script's own location.
set "PROJECT_ROOT=%~dp0"
if "%PROJECT_ROOT:~-1%"=="\" set "PROJECT_ROOT=%PROJECT_ROOT:~0,-1%"
cd /d "%PROJECT_ROOT%" >nul 2>&1

set "SERVER_TITLE=Continuous Craft - Server"
set "CLIENT_TITLE=Continuous Craft - Client"
set "CLIENT_URL=http://127.0.0.1:5173/"

echo ============================================================
echo  Continuous Craft - local launcher
echo ============================================================
echo.

if not exist "%PROJECT_ROOT%\server\package.json" goto :missing_project
if not exist "%PROJECT_ROOT%\client\package.json" goto :missing_project

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  echo         Install Node.js 20 or newer, then run this launcher again.
  goto :fail
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
if errorlevel 1 (
  echo [ERROR] Node.js 20 or newer is required. Found:
  node --version
  goto :fail
)

where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found on PATH.
  echo         Install Node.js 20 or newer, then run this launcher again.
  goto :fail
)

if not exist "%PROJECT_ROOT%\server\node_modules" (
  echo [ERROR] Server dependencies are missing.
  echo         Run npm install inside the server folder, then run this launcher again.
  goto :fail
)

if not exist "%PROJECT_ROOT%\client\node_modules" (
  echo [ERROR] Client dependencies are missing.
  echo         Run npm install inside the client folder, then run this launcher again.
  goto :fail
)

if not exist "%PROJECT_ROOT%\server\.env" (
  echo [WARN] server\.env was not found.
  echo        Copy server\.env.example to server\.env and fill in the required values.
  echo.
)

echo [1/4] Checking PostgreSQL...
call :ensure_postgres
if errorlevel 1 goto :fail

echo [2/4] Starting the API server window...
start "%SERVER_TITLE%" /d "%PROJECT_ROOT%\server" cmd /k "title %SERVER_TITLE% & npm run dev & title %SERVER_TITLE% & echo. & echo The server process has exited. This window was kept open. & pause"
if errorlevel 1 (
  echo [ERROR] Could not open the server window.
  goto :fail
)

echo [3/4] Starting the client window...
start "%CLIENT_TITLE%" /d "%PROJECT_ROOT%\client" cmd /k "title %CLIENT_TITLE% & npm run dev & title %CLIENT_TITLE% & echo. & echo The client process has exited. This window was kept open. & pause"
if errorlevel 1 (
  echo [ERROR] Could not open the client window.
  goto :fail
)

echo [4/4] Waiting for the client at %CLIENT_URL% ...
call :wait_for_client
if errorlevel 1 (
  echo.
  echo [ERROR] The client did not respond within the time limit.
  echo         Check the "%CLIENT_TITLE%" window for the reason.
  echo         The server and client windows have been left open.
  goto :fail
)

echo.
echo [OK] The client is responding. Opening the site in your browser...
start "" "%CLIENT_URL%"
echo.
echo Continuous Craft is starting:
echo   Server window : %SERVER_TITLE%
echo   Client window : %CLIENT_TITLE%
echo   Site address  : %CLIENT_URL%
echo.
echo To stop it, run stop-continuous-craft.bat.
echo.
pause
exit /b 0

:missing_project
echo [ERROR] Could not find server\package.json and client\package.json under:
echo         "%PROJECT_ROOT%"
echo         Keep this launcher in the Continuous Craft project root.
goto :fail

:fail
echo.
echo Launcher stopped. Any server or client windows that were opened are left running.
echo Press any key to close this launcher window.
pause >nul
exit /b 1

rem ------------------------------------------------------------
rem Check PostgreSQL, starting the local Windows service if needed.
rem ------------------------------------------------------------
:ensure_postgres
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $c = New-Object System.Net.Sockets.TcpClient; $c.Connect('127.0.0.1', 5432); $c.Close(); exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  echo       PostgreSQL is already listening on port 5432.
  exit /b 0
)

set "PG_SERVICE="
for /f "usebackq delims=" %%S in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = @(Get-Service -Name 'postgres*' -ErrorAction SilentlyContinue); if ($s.Count -gt 0) { $s[0].Name }"`) do set "PG_SERVICE=%%S"

if not defined PG_SERVICE (
  echo [ERROR] PostgreSQL is not listening on port 5432 and no PostgreSQL
  echo         Windows service was found.
  echo         Start PostgreSQL manually, then run this launcher again.
  exit /b 1
)

echo       PostgreSQL is not listening. Trying to start service "%PG_SERVICE%"...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Service -Name '%PG_SERVICE%' -ErrorAction Stop; exit 0 } catch { Write-Host ('      ' + $_.Exception.Message); exit 1 }"
if errorlevel 1 (
  echo [ERROR] Could not start the PostgreSQL service "%PG_SERVICE%".
  echo         Start it manually from the Windows Services app, or run this
  echo         launcher as Administrator.
  exit /b 1
)

set /a PG_TRIES=0
:wait_for_postgres
set /a PG_TRIES+=1
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $c = New-Object System.Net.Sockets.TcpClient; $c.Connect('127.0.0.1', 5432); $c.Close(); exit 0 } catch { exit 1 }"
if not errorlevel 1 (
  echo       PostgreSQL is running.
  exit /b 0
)
if %PG_TRIES% GEQ 20 (
  echo [ERROR] The PostgreSQL service "%PG_SERVICE%" started, but port 5432
  echo         did not become reachable. Check the PostgreSQL service logs.
  exit /b 1
)
ping -n 2 127.0.0.1 >nul
goto :wait_for_postgres

rem ------------------------------------------------------------
rem Poll the Vite client until it answers, with a time limit.
rem ------------------------------------------------------------
:wait_for_client
set /a WAIT_TRIES=0
:wait_for_client_loop
set /a WAIT_TRIES+=1
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri '%CLIENT_URL%' -TimeoutSec 1; if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 500) { exit 0 } } catch { }; exit 1"
if not errorlevel 1 exit /b 0
if %WAIT_TRIES% GEQ 60 exit /b 1
ping -n 2 127.0.0.1 >nul
goto :wait_for_client_loop
