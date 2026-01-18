WScript.Sleep 10000
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\go2rtc"
WshShell.Run chr(34) & "C:\go2rtc\go2rtc.exe" & chr(34) & " -config C:\go2rtc\go2rtc.yaml", 0
Set WshShell = Nothing
