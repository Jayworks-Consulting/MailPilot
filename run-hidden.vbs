' Starts MailPilot with no visible window. Used by install-background.bat.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
sh.CurrentDirectory = fso.GetParentFolderName(WScript.ScriptFullName)
sh.Run "cmd /c ""(if not exist data mkdir data) & node server.js >> data\server.log 2>&1""", 0, False
