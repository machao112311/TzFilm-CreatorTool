@echo off
setlocal
if /i not "%~d0"=="D:" (
  echo Put machao-CreatorTool under D:\Devin-work before enabling sign-in startup.
  exit /b 1
)
reg.exe add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "machao-CreatorTool" /t REG_SZ /d "wscript.exe \"%~dp0start-workbench-hidden.vbs\"" /f
if errorlevel 1 exit /b 1
start "" wscript.exe "%~dp0start-workbench-hidden.vbs"
