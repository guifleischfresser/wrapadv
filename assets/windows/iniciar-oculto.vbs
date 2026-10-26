' WrapAdv - inicia o app SEM janela de console (usado pelo atalho WrapAdv.lnk).
' Argumento 1 (opcional): caminho do node.exe. Sem ele, usa "node" do PATH.
' A pasta do app e deduzida da posicao deste arquivo (assets\windows\ -> raiz).
Option Explicit
Dim sh, fso, raiz, node, cmd
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
raiz = fso.GetParentFolderName(fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)))
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0) Else node = "node"
sh.CurrentDirectory = raiz
cmd = """" & node & """ """ & raiz & "\bin\wrapadv-abrir.js"""
' 0 = janela oculta; False = nao espera terminar.
sh.Run cmd, 0, False
