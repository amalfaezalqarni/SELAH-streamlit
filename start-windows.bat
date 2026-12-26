@echo off
rem Starts SELAH on Windows. The first start installs what it needs.
setlocal
title SELAH
cd /d "%~dp0"

if exist ".venv\installed.txt" goto start

echo.
echo  First start: SELAH installs its Python packages. This happens once.
echo.
set "PYTHON="
for %%V in (3.13 3.12 3.14 3.11) do (
  if not defined PYTHON py -%%V -c "import struct,sys; sys.exit(struct.calcsize('P') != 8 or 'ARM' in sys.version)" >nul 2>&1 && set "PYTHON=py -%%V"
)
if not defined PYTHON (
  python -c "import struct,sys; sys.exit(not (3,11) <= sys.version_info[:2] <= (3,14) or struct.calcsize('P') != 8)" >nul 2>&1 && set "PYTHON=python"
)
if not defined PYTHON (
  echo  Python was not found. Install Python 3.13 ^(64-bit^) from
  echo  https://www.python.org/downloads/windows/
  echo  then open this file again.
  echo.
  pause
  exit /b 1
)

rem The models need Microsoft's C++ files, which not every computer has.
if exist "%SystemRoot%\System32\msvcp140_1.dll" if exist "%SystemRoot%\System32\vcruntime140_1.dll" goto packages
echo  Installing the Microsoft Visual C++ files. Windows may ask for permission.
winget install --exact --id Microsoft.VCRedist.2015+.x64 --accept-package-agreements --accept-source-agreements
if exist "%SystemRoot%\System32\msvcp140_1.dll" goto packages
echo.
echo  That did not work. Install them from
echo  https://aka.ms/vs/17/release/vc_redist.x64.exe
echo  then open this file again.
echo.
pause
exit /b 1

:packages

%PYTHON% -m venv .venv || goto failed
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt || goto failed
echo installed> ".venv\installed.txt"

:start
echo.
echo  SELAH opens in your browser. Keep this window open while you use it.
echo  To stop SELAH, close this window.
echo.
".venv\Scripts\python.exe" -m streamlit run streamlit_app.py
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo  SELAH could not start. The lines above say why.
echo.
pause
exit /b 1
