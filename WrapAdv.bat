@echo off
rem WrapAdv - lancador para Windows. Duplo clique para abrir.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao foi encontrado. Instale o Node 20 ou mais novo em https://nodejs.org e abra de novo.
  pause
  exit /b 1
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 20 (
  echo O WrapAdv precisa do Node 20 ou mais novo. Versao encontrada: %NODE_MAJOR%.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Preparando na primeira vez...
  call npm ci --omit=dev
  if errorlevel 1 ( pause & exit /b 1 )
)
rem Cria o atalho na Area de Trabalho so na primeira vez (silencioso).
node bin\atalho.js --criar --silencioso >nul 2>nul
node bin\wrapadv.js
if errorlevel 1 pause
