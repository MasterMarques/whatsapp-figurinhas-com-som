; Instalador do Windows (NSIS, incluído pelo electron-builder: electron-builder.yml › nsis.include).
; Os textos cabem numa linha da janela (~45 caracteres); mais que isso, a segunda linha aparece cortada.
; O instalador de 1 clique só mostra uma barra; aqui o texto acima dela diz em que etapa está, para não
; parecer travado. A etapa 1 (copiar ~300 MB do app e do FFmpeg) é a demorada.

LangString figurinhasStep1 1046 "Etapa 1 de 3 · Copiando os arquivos (1 a 2 min)..."
LangString figurinhasStep1 1033 "Step 1 of 3 · Copying files (1 to 2 min)..."
LangString figurinhasStep2 1046 "Etapa 2 de 3 · Criando os atalhos..."
LangString figurinhasStep2 1033 "Step 2 of 3 · Creating shortcuts..."
LangString figurinhasStep3 1046 "Etapa 3 de 3 · Pronto! Abrindo o painel..."
LangString figurinhasStep3 1033 "Step 3 of 3 · Done! Opening the panel..."

; Troca o texto da janela do instalador de 1 clique (o mesmo jeito que o electron-builder usa para o texto inicial).
!macro figurinhasBanner TEXT
  ${IfNot} ${Silent}
    Push $0
    FindWindow $0 "#32770" "" $hwndparent
    FindWindow $0 "#32770" "" $hwndparent $0
    GetDlgItem $0 $0 1000
    SendMessage $0 ${WM_SETTEXT} 0 "STR:${TEXT}"
    Pop $0
  ${EndIf}
!macroend

; Etapa 1: logo no começo, na checagem "o app está aberto?" (que continua sendo a padrão do electron-builder).
; Daqui até o fim da cópia dos arquivos é a parte demorada; antes, aparecia só "Instalando, por favor aguarde...".
; Com este gancho definido, o electron-builder deixa de incluir o que a checagem padrão usa: incluímos aqui.
!ifndef GetProcessInfo
  !include "getProcessInfo.nsh"
  Var pid
!endif
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    !insertmacro figurinhasBanner "$(figurinhasStep1)"
  !endif
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

; Etapa 2: arquivos copiados; em seguida vêm o registro no Windows e os atalhos.
!macro customFiles_x64
  !insertmacro figurinhasBanner "$(figurinhasStep2)"
!macroend

; Etapa 3: tudo instalado; o app abre logo depois (runAfterFinish) e abre o painel.
!macro customInstall
  !insertmacro figurinhasBanner "$(figurinhasStep3)"
  Sleep 1200
!macroend
