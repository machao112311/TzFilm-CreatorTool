@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0"
title 抖音工作台

rem 双击启动「抖音工作台」，会自动打开浏览器 http://127.0.0.1:8790/ 。
rem 这个黑窗口开着，看板就一直在后台刷新；关掉窗口或者按 Ctrl+C，看板就停了。
rem 已经开着的时候再双击一次：不会开第二个，只会把浏览器再打开一次（server.py 启动时自己会查端口）。
rem 想先看虚构的演示数据：在命令行里运行「启动看板.bat --demo」。
rem 注意：上面头两行必须是纯英文。这个文件是 UTF-8 编码，系统要等 chcp 65001 那一行执行完，才认得后面的中文。

set "PY="
set "CHECK=import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
py -3 -c "%CHECK%" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "%CHECK%" >nul 2>nul && set "PY=python"
if not defined PY python3 -c "%CHECK%" >nul 2>nul && set "PY=python3"
if not defined PY goto nopython

%PY% -I server.py --open %*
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
echo   2. 安装时勾上「Add python.exe to PATH」，然后一路点下一步。
echo   3. 装好以后，重新双击「启动看板.bat」。
echo.
echo 也可以在 Microsoft Store 里搜「Python」来装。
echo.
echo 按任意键关掉这个窗口。
pause >nul

:done
popd
endlocal
