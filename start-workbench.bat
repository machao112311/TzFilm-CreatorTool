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
set "PY="
for /f "delims=" %%I in ('cscript.exe //nologo "%~dp0start-workbench-hidden.vbs" --find-console') do set "PY=%%I"
if not defined PY goto nopython
echo Starting machao-CreatorTool. Keep this window open.
echo The server will print the dashboard address when it is ready.
"%PY%" -IB -u "%~dp0server.py" --open %*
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
echo Python 3.9 or newer was not found via PATH, py -3, or PythonCore registry.
:fail
pause
exit /b 1
