@echo off
rem Pokrece GLAVNU (main) sesiju projekta giga-ai-voice.
rem Sesija: 01a27ef7-1437-76b4-9f97-f7ac7152296a ("GIGA AI VOICE - main")
setlocal
cd /d "%~dp0"

set "FREEPI=%APPDATA%\npm\free-pi-cli.cmd"
if not exist "%FREEPI%" set "FREEPI=free-pi-cli"

call "%FREEPI%" --session 01a27ef7-1437-76b4-9f97-f7ac7152296a
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo Freepi se zatvorio sa kodom %RC%.
  pause
)
endlocal
