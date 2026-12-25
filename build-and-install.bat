@echo off
setlocal EnableExtensions DisableDelayedExpansion
title HR Manager - Build and Install
pushd "%~dp0"
if errorlevel 1 goto badfolder
if not exist "tools\build-windows.js" goto notextracted
if not exist "package.json" goto notextracted

call :checknode
if not errorlevel 1 goto build

echo.
echo Node.js 22.13 or newer is required (free, one time only).
where winget >nul 2>nul
if errorlevel 1 goto manualnode
choice /c YN /m "Install Node.js automatically now"
if errorlevel 2 goto manualnode
winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :checknode
if errorlevel 1 goto manualnode

:build
echo.
set "DATA=--with-data"
if exist "data-to-include\*.db" goto run
if exist "data-to-include\*.enc" goto run
set "DATA="
choice /c YN /m "Put the employees data of this computer inside the EXE"
if not errorlevel 2 set "DATA=--with-data"
:run
node "tools\build-windows.js" %DATA% %*
if errorlevel 1 goto failed

echo.
choice /c YN /m "Build completed. Install the program on this computer now"
if errorlevel 2 goto openfolder
for %%F in ("HR-Manager-Setup-*.exe") do start "" "%%~fF"
goto done

:openfolder
start "" explorer "%CD%"
:done
popd
exit /b 0

:checknode
where node >nul 2>nul
if errorlevel 1 exit /b 1
node -e "var v=process.versions.node.split('.');process.exit(+v[0]>22||(+v[0]===22&&+v[1]>=13)?0:1)"
exit /b %errorlevel%

:manualnode
echo.
echo Install the LTS version from the page that opens, then run this file again.
start "" https://nodejs.org/en/download
goto failed

:notextracted
echo Extract the whole ZIP file to a normal folder first, then run this file from there.
goto failed

:badfolder
echo Cannot open this folder. Copy it to a local folder such as C:\hr-app
:failed
echo.
echo The program was NOT built. Read the message above.
pause
exit /b 1
