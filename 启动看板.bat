@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0"
title machao-CreatorTool
if /i not "%~d0"=="D:" (
  echo 请先将工作台放到 D:\Devin-work，再双击启动。
  pause
  goto done
)
set "TEMP=%~dp0runtime\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "SQLITE_TMPDIR=%TEMP%"
set "PYTHONPYCACHEPREFIX=%~dp0runtime\pycache"
set "PYTHONDONTWRITEBYTECODE=1"
if not exist "%TEMP%\" (
  mkdir "%TEMP%"
  if errorlevel 1 (
    echo 无法创建工作台目录下的临时文件夹。
    pause
    goto done
  )
)

rem 双击启动 machao-CreatorTool，会自动打开浏览器 http://127.0.0.1:8790/ 。
rem 这个黑窗口开着，看板就一直在后台刷新；关掉窗口或者按 Ctrl+C，看板就停了。
rem 已经开着的时候再双击一次：不会开第二个，只会把浏览器再打开一次（server.py 启动时自己会查端口）。
rem 想先看虚构的演示数据：在命令行里运行「启动看板.bat --demo」。
rem 注意：上面头两行必须是纯英文。这个文件是 UTF-8 编码，系统要等 chcp 65001 那一行执行完，才认得后面的中文。

set "PY="
set "CHECK=import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
py -3 -IB -c "%CHECK%" >nul 2>nul && set "PY=py -3"
if not defined PY python -IB -c "%CHECK%" >nul 2>nul && set "PY=python"
if not defined PY python3 -IB -c "%CHECK%" >nul 2>nul && set "PY=python3"
if not defined PY goto nopython

%PY% -IB server.py --open --workbench-browser %*
if not errorlevel 1 goto done
echo.
echo 看板没有正常启动，上面是出错信息。
echo 按任意键关掉这个窗口。
pause >nul
goto done

:nopython
echo.
echo 没找到 Python 3.9 或更新的版本，看板启动不了。
echo.
echo 怎么装：
echo   1. 打开 https://www.python.org/downloads/ ，下载 Windows 版安装包。
echo   2. 将 Python 放到 D: 盘，将 Python 目录加入 PATH（Add python.exe to PATH）。
echo   3. 装好以后，重新双击「启动看板.bat」。
echo.
echo 按任意键关掉这个窗口。
pause >nul

:done
popd
endlocal
