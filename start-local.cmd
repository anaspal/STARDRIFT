@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set "VENDOR=%~dp0vendor\three-r128"

if not exist "%~dp0index.html" goto missing
if not exist "%~dp0game.js" goto missing
if not exist "%~dp0service-worker.js" goto missing
if not exist "%~dp0manifest.webmanifest" goto missing
if not exist "%~dp0icons\icon-192.png" goto missing
if not exist "%~dp0icons\icon-512.png" goto missing
if not exist "%~dp0js\core\storage.js" goto missing
if not exist "%~dp0js\core\state-machine.js" goto missing
if not exist "%~dp0js\core\settings.js" goto missing
if not exist "%~dp0js\systems\combat.js" goto missing
if not exist "%~dp0js\systems\progression.js" goto missing
if not exist "%~dp0js\systems\worlds.js" goto missing
if not exist "%~dp0js\systems\boss.js" goto missing
if not exist "%~dp0js\systems\shipyard.js" goto missing
if not exist "%VENDOR%\three.min.js" goto missing
if not exist "%VENDOR%\shaders\CopyShader.js" goto missing
if not exist "%VENDOR%\shaders\LuminosityHighPassShader.js" goto missing
if not exist "%VENDOR%\postprocessing\EffectComposer.js" goto missing
if not exist "%VENDOR%\postprocessing\RenderPass.js" goto missing
if not exist "%VENDOR%\postprocessing\ShaderPass.js" goto missing
if not exist "%VENDOR%\postprocessing\MaskPass.js" goto missing
if not exist "%VENDOR%\postprocessing\UnrealBloomPass.js" goto missing

where py >nul 2>nul
if %errorlevel%==0 goto use_py
where python >nul 2>nul
if %errorlevel%==0 goto use_python

echo Python غير مثبت. سيتم فتح اللعبة مباشرة.
echo ملاحظة: اللعب يعمل، لكن PWA وService Worker يحتاجان localhost أو HTTPS.
start "" "%~dp0index.html"
exit /b 0

:use_py
start "STARDRIFT Local Server" cmd /k "cd /d ""%~dp0"" && py -m http.server 8000 --bind 127.0.0.1"
goto open_local

:use_python
start "STARDRIFT Local Server" cmd /k "cd /d ""%~dp0"" && python -m http.server 8000 --bind 127.0.0.1"

:open_local
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:8000/"
exit /b 0

:missing
echo ملفات STARDRIFT غير مكتملة.
echo تأكد من فك ضغط الحزمة كاملة، بما في ذلك مجلدا js وvendor وأيقونات التطبيق.
pause
exit /b 1
