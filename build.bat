@echo off
setlocal EnableExtensions
cd /d "%~dp0"

set "MODE=release"
set "AUTO_RUN=0"
set "NO_PAUSE=0"
set "SKIP_DLL=0"

:parse_args
if "%~1"=="" goto :run_build
if /i "%~1"=="debug" set "MODE=debug"
if /i "%~1"=="release" set "MODE=release"
if /i "%~1"=="run" set "AUTO_RUN=1"
if /i "%~1"=="--skip-dll" set "SKIP_DLL=1"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"
shift
goto :parse_args

:run_build
where cargo >nul 2>&1
if errorlevel 1 (
    echo [ERROR] cargo not found on PATH. Install Rust via https://rustup.rs
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
)

if "%SKIP_DLL%"=="1" goto :after_dll
set "MSBUILD=C:\Program Files\Microsoft Visual Studio\2022\Community\MSBuild\Current\Bin\MSBuild.exe"
if not exist "%MSBUILD%" set "MSBUILD=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\MSBuild\Current\Bin\MSBuild.exe"
if not exist "%MSBUILD%" set "MSBUILD=C:\Program Files\Microsoft Visual Studio\18\Insiders\MSBuild\Current\Bin\MSBuild.exe"
if not exist "%MSBUILD%" (
    echo [ERROR] MSBuild.exe not found. Install Visual Studio 2022 C++ Build Tools.
    if "%NO_PAUSE%"=="0" pause
    exit /b 1
)
echo === [1/2] Building dank-realm.dll ^(Release^|x64^) ===
"%MSBUILD%" "%~dp0internal\il2cpp-dll-injection.vcxproj" /p:Configuration=Release /p:Platform=x64 /m /v:minimal
if errorlevel 1 goto :build_failed
:after_dll

where npm >nul 2>&1
if not errorlevel 1 (
    echo === Building React UI ^(dank\ui^) ===
    pushd "%~dp0dank\ui"
    if not exist "node_modules" call npm install
    call npm run build
    if errorlevel 1 (
        popd
        goto :build_failed
    )
    popd
) else (
    if not exist "%~dp0dank\ui\dist\index.html" (
        echo [WARN] dank\ui\dist missing and npm not found.
    )
)

pushd "%~dp0dank"
if "%MODE%"=="debug" (
    echo === [2/2] Building DankRealm.exe [DEBUG] ===
    cargo build
    if errorlevel 1 (
        popd
        goto :build_failed
    )
    copy /Y "%~dp0assets\dank-realm.dll" "%~dp0dank\target\debug\dank-realm.dll" >nul
    copy /Y "%~dp0assets\winhttp.dll" "%~dp0dank\target\debug\winhttp.dll" >nul
    set "OUT_EXE=%~dp0dank\target\debug\DankRealm.exe"
) else (
    echo === [2/2] Building DankRealm.exe [RELEASE] ===
    cargo build --release
    if errorlevel 1 (
        popd
        goto :build_failed
    )
    set "OUT_EXE=%~dp0dank\target\release\DankRealm.exe"
    if not exist "%~dp0dist" mkdir "%~dp0dist"
    copy /Y "%OUT_EXE%" "%~dp0dist\DankRealm.exe" >nul
)
popd

echo.
echo [OK] Build succeeded:
echo      DLL: %~dp0assets\dank-realm.dll
echo      EXE: %OUT_EXE%
if /i "%MODE%"=="release" echo      DIST: %~dp0dist\DankRealm.exe
echo.

if "%AUTO_RUN%"=="1" (
    start "" "%OUT_EXE%"
    exit /b 0
)

if "%NO_PAUSE%"=="1" exit /b 0

set "LAUNCH="
set /p "LAUNCH=Press [R] + Enter to launch now, or Enter to exit: "
if /i "%LAUNCH%"=="R" (
    start "" "%OUT_EXE%"
)
exit /b 0

:build_failed
echo.
echo [FAILED] Build exited with error %ERRORLEVEL%.
if "%NO_PAUSE%"=="0" pause
exit /b 1
