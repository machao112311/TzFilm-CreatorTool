@echo off
setlocal
title machao-CreatorTool
if /i not "%~d0"=="D:" (
  echo Put machao-CreatorTool under D:\Devin-work before starting it.
  goto fail
)
pushd "%~dp0" || goto directory_error
set "TEMP=%~dp0runtime\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "SQLITE_TMPDIR=%TEMP%"
set "PYTHONPYCACHEPREFIX=%~dp0runtime\pycache"
set "PYTHONDONTWRITEBYTECODE=1"
set "DY_DASH_PORTABLE=1"
if not exist "%TEMP%\" mkdir "%TEMP%" || goto directory_error
where.exe python.exe >nul 2>nul || goto nopython
echo Starting machao-CreatorTool. Keep this window open.
echo The server will print the dashboard address when it is ready.
python.exe -IB -u "%~dp0server.py" --open --workbench-browser %*
set "RESULT=%ERRORLEVEL%"
popd
if "%RESULT%"=="0" (
  echo machao-CreatorTool stopped.
) else (
  echo machao-CreatorTool exited with code %RESULT%. See the error above or runtime\logs\server-fatal.log.
)
pause
exit /b %RESULT%

:directory_error
echo Could not open the workbench folder or create runtime\tmp.
goto fail

:nopython
echo Python was not found. Add Python 3.9 or newer from the D: drive to PATH.
:fail
pause
exit /b 1
