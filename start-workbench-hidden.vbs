Option Explicit

Dim shell, fso, env, app, runtime, python, cmd, console, exeName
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
env("PYTHON_MANAGER_AUTOMATIC_INSTALL") = "false"
If env("PYLAUNCHER_ALLOW_INSTALL") <> "" Then env.Remove "PYLAUNCHER_ALLOW_INSTALL"
If env("PYLAUNCHER_ALWAYS_INSTALL") <> "" Then env.Remove "PYLAUNCHER_ALWAYS_INSTALL"
shell.CurrentDirectory = app

console = False
If WScript.Arguments.Count > 0 Then console = WScript.Arguments(0) = "--find-console"
If console Then
    exeName = "python.exe"
Else
    exeName = "pythonw.exe"
End If
python = FindPython(exeName)
If console Then
    If python = "" Then WScript.Quit 1
    WScript.Echo python
    WScript.Quit 0
End If
If python = "" Then
    Dim log
    Set log = fso.OpenTextFile(runtime & "\logs\server-background.log", 8, True)
    log.WriteLine Now & " No Python 3.9+ (pythonw.exe) found via PATH, py -3, or PythonCore registry."
    log.Close
    WScript.Quit 1
End If
env("DY_DASH_PORT") = "8790"
cmd = Quote(python) & " -IB " & Quote(app & "\server.py") & " --background"
shell.Run cmd, 0, False

Function Quote(value)
    Quote = """" & value & """"
End Function

Function Exists(path)
    Exists = False
    If path = "" Or InStr(1, path, "\WindowsApps\", vbTextCompare) > 0 Then Exit Function
    Exists = fso.FileExists(path)
End Function

Function IsPython(path)
    IsPython = False
    If Not Exists(path) Then Exit Function
    On Error Resume Next
    IsPython = (shell.Run(Quote(path) & " -IBS -c " & _
        Quote("import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"), 0, True) = 0)
    On Error GoTo 0
End Function

Function FindPython(exeName)
    Dim folder, candidate, launcher, hive, root, name
    FindPython = ""
    For Each folder In Split(env("PATH"), ";")
        folder = shell.ExpandEnvironmentStrings(Replace(Trim(folder), """", ""))
        If folder <> "" And fso.GetDriveName(folder) <> "" Then
            For Each name In Array(exeName, "python3.exe")
                If name = exeName Or exeName = "python.exe" Then
                    candidate = fso.BuildPath(folder, name)
                    If IsPython(candidate) Then
                        FindPython = candidate
                        Exit Function
                    End If
                End If
            Next
            If launcher = "" Then
                candidate = fso.BuildPath(folder, "py.exe")
                If Exists(candidate) Then launcher = candidate
            End If
        End If
    Next
    If launcher = "" Then launcher = env("LOCALAPPDATA") & "\Programs\Python\Launcher\py.exe"
    If Not Exists(launcher) Then launcher = env("SystemRoot") & "\py.exe"
    candidate = FromPyLauncher(launcher, exeName)
    If candidate <> "" Then
        FindPython = candidate
        Exit Function
    End If
    For Each hive In Array(&H80000001, &H80000002)
        For Each root In Array("Software\Python\PythonCore", "Software\Wow6432Node\Python\PythonCore")
            candidate = FromRegistry(hive, root, exeName)
            If candidate <> "" Then
                FindPython = candidate
                Exit Function
            End If
        Next
    Next
End Function

Function FromPyLauncher(launcher, exeName)
    Dim output, code, stream, candidate
    FromPyLauncher = ""
    If Not Exists(launcher) Then Exit Function
    output = fso.BuildPath(env("TEMP"), fso.GetTempName)
    code = "import sys; from pathlib import Path; Path(sys.argv[1]).write_text(sys.executable, encoding='utf-16')"
    On Error Resume Next
    If shell.Run(Quote(launcher) & " -3 -IBS -c " & Quote(code) & " " & Quote(output), 0, True) = 0 Then
        If fso.FileExists(output) Then
            Set stream = fso.OpenTextFile(output, 1, False, -1)
            candidate = fso.BuildPath(fso.GetParentFolderName(stream.ReadAll), exeName)
            stream.Close
            If IsPython(candidate) Then FromPyLauncher = candidate
        End If
    End If
    If fso.FileExists(output) Then fso.DeleteFile output
    On Error GoTo 0
End Function

Function RegistryString(registry, hive, key, name)
    Dim value
    RegistryString = ""
    If registry.GetStringValue(hive, key, name, value) <> 0 Then
        If registry.GetExpandedStringValue(hive, key, name, value) <> 0 Then Exit Function
    End If
    If VarType(value) = vbString Then RegistryString = Trim(value)
End Function

Function FromRegistry(hive, root, exeName)
    Dim registry, versions, version, key, valueName, candidate, folder
    FromRegistry = ""
    On Error Resume Next
    Set registry = GetObject("winmgmts:{impersonationLevel=impersonate}!\\.\root\default:StdRegProv")
    If Err.Number <> 0 Then Exit Function
    If registry.EnumKey(hive, root, versions) <> 0 Or Not IsArray(versions) Then Exit Function
    valueName = "ExecutablePath"
    If exeName = "pythonw.exe" Then valueName = "WindowedExecutablePath"
    For Each version In versions
        key = root & "\" & version & "\InstallPath"
        candidate = RegistryString(registry, hive, key, valueName)
        If IsPython(candidate) Then
            FromRegistry = candidate
            Exit Function
        End If
        If exeName = "pythonw.exe" Then
            folder = fso.GetParentFolderName(RegistryString(registry, hive, key, "ExecutablePath"))
            If folder <> "" Then
                candidate = fso.BuildPath(folder, exeName)
                If IsPython(candidate) Then
                    FromRegistry = candidate
                    Exit Function
                End If
            End If
        End If
        folder = RegistryString(registry, hive, key, "")
        If folder <> "" Then
            candidate = fso.BuildPath(folder, exeName)
            If IsPython(candidate) Then
                FromRegistry = candidate
                Exit Function
            End If
        End If
    Next
    On Error GoTo 0
End Function
