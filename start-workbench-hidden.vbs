Option Explicit

Dim shell, fso, env, app, runtime, python, cmd, folder, candidate
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
Set env = shell.Environment("PROCESS")
app = fso.GetParentFolderName(WScript.ScriptFullName)
If UCase(fso.GetDriveName(app)) <> "D:" Then WScript.Quit 1
runtime = fso.BuildPath(app, "runtime")
If Not fso.FolderExists(runtime) Then fso.CreateFolder runtime
If Not fso.FolderExists(runtime & "\tmp") Then fso.CreateFolder runtime & "\tmp"
If Not fso.FolderExists(runtime & "\logs") Then fso.CreateFolder runtime & "\logs"

env("TEMP") = runtime & "\tmp"
env("TMP") = env("TEMP")
env("TMPDIR") = env("TEMP")
env("SQLITE_TMPDIR") = env("TEMP")
env("PYTHONPYCACHEPREFIX") = runtime & "\pycache"
env("PYTHONDONTWRITEBYTECODE") = "1"
env("DY_DASH_PORTABLE") = "1"
env("DY_DASH_PORT") = "8790"
shell.CurrentDirectory = app

python = ""
For Each folder In Split(env("PATH"), ";")
    folder = Replace(Trim(folder), """", "")
    If UCase(fso.GetDriveName(folder)) = "D:" Then
        candidate = fso.BuildPath(folder, "pythonw.exe")
        If fso.FileExists(candidate) Then
            python = candidate
            Exit For
        End If
    End If
Next
If python = "" Then
    Dim log
    Set log = fso.OpenTextFile(runtime & "\logs\server-background.log", 8, True)
    log.WriteLine Now & " Add Python 3.9+ (pythonw.exe) on D: to PATH."
    log.Close
    WScript.Quit 1
End If
cmd = """" & python & """ -IB """ & app & "\server.py"" --background"
shell.Run cmd, 0, False
