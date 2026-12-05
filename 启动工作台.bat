@echo off
chcp 65001 >nul
setlocal
title machao-CreatorTool
if /i not "%~d0"=="D:" (
  echo 请先将 machao-CreatorTool 放到 D:\Devin-work，再双击启动。
  goto fail
)
pushd "%~dp0" || goto fail
set "TEMP=%~dp0runtime\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "SQLITE_TMPDIR=%TEMP%"
set "PYTHONPYCACHEPREFIX=%~dp0runtime\pycache"
set "PYTHONDONTWRITEBYTECODE=1"
set "DY_DASH_PORTABLE=1"
if not exist "%TEMP%\" (
  mkdir "%TEMP%" || goto fail
)
where python.exe >nul 2>nul || goto nopython
python.exe -IB -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)" >nul 2>nul || goto nopython
python.exe -IB server.py --open --workbench-browser %*
if errorlevel 1 goto fail
popd
exit /b 0

:nopython
echo 未找到可用的 Python 3.9 或更新版本。请将 D: 盘上的 Python 加入 PATH，再重试。
:fail
pause
exit /b 1
