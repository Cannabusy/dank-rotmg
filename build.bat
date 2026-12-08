@echo off
setlocal EnableExtensions
if not "%~dp0"=="" cd /d "%~dp0"
set "ROOT=%CD%"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
if not exist "%ROOT%\dank\Cargo.toml" (
    echo [ERROR] Could not locate repository root at "%ROOT%".
    exit /b 1
)

set "MODE=release"
set "AUTO_RUN=0"
set "NO_PAUSE=0"
set "SKIP_DLL=0"
set "FAIL_CODE=1"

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
"%MSBUILD%" "%ROOT%\internal\il2cpp-dll-injection.vcxproj" /p:Configuration=Release /p:Platform=x64 /m /v:minimal
if errorlevel 1 goto :build_failed
:after_dll

where npm >nul 2>&1
if not errorlevel 1 (
    echo === Building React UI ^(dank\ui^) ===
    pushd "%ROOT%\dank\ui"
    if not exist "node_modules" call npm install
    call npm run build
    if errorlevel 1 (
        popd
        goto :build_failed
    )
    popd
) else (
    if not exist "%ROOT%\dank\ui\dist\index.html" (
        echo [WARN] dank\ui\dist missing and npm not found.
    )
)

pushd "%ROOT%\dank"
if /i "%MODE%"=="debug" goto :build_debug
goto :build_release

:build_debug
echo === [2/2] Building DankRealm.exe [DEBUG] ===
cargo build
if errorlevel 1 (
    popd
    goto :build_failed
)
popd
copy /Y "%ROOT%\assets\dank-realm.dll" "%ROOT%\dank\target\debug\dank-realm.dll" >nul
copy /Y "%ROOT%\assets\winhttp.dll" "%ROOT%\dank\target\debug\winhttp.dll" >nul
set "OUT_EXE=%ROOT%\dank\target\debug\DankRealm.exe"
goto :after_cargo

:build_release
echo === [2/2] Building DankRealm.exe [RELEASE] ===
set "VER_FILE=%ROOT%\dank\VERSION"
set "VER_BAK=%ROOT%\dank\VERSION.bak"
copy /Y "%VER_FILE%" "%VER_BAK%" >nul
set "DANK_DIST_BUILD=1"
cargo build --release
set "CARGO_ERR=%ERRORLEVEL%"
set "DANK_DIST_BUILD="
if not "%CARGO_ERR%"=="0" (
    set "FAIL_CODE=%CARGO_ERR%"
    if exist "%VER_BAK%" move /Y "%VER_BAK%" "%VER_FILE%" >nul
    popd
    goto :build_failed_code
)
popd

set "OUT_EXE=%ROOT%\dank\target\release\DankRealm.exe"
set "DIST_DIR=%ROOT%\dist"
set "DIST_EXE=%DIST_DIR%\DankRealm.exe"
if not exist "%OUT_EXE%" (
    set "FAIL_CODE=1"
    echo [ERROR] Built binary not found at "%OUT_EXE%".
    if exist "%VER_BAK%" move /Y "%VER_BAK%" "%VER_FILE%" >nul
    goto :build_failed_code
)
if not exist "%DIST_DIR%" mkdir "%DIST_DIR%"
del /F /Q "%DIST_DIR%\*.old" >nul 2>&1
del /F /Q "%DIST_DIR%\*.new" >nul 2>&1
copy /Y "%OUT_EXE%" "%DIST_EXE%"
if errorlevel 1 goto :retry_dist_copy
goto :dist_copied

:retry_dist_copy
echo [WARN] Failed copying to "%DIST_EXE%" — retrying in 2s...
timeout /t 2 /nobreak >nul
copy /Y "%OUT_EXE%" "%DIST_EXE%"
if not errorlevel 1 goto :dist_copied
set "FAIL_CODE=1"
echo [ERROR] Could not copy "%OUT_EXE%" to "%DIST_EXE%" ^(close any running instance and retry^).
if exist "%VER_BAK%" move /Y "%VER_BAK%" "%VER_FILE%" >nul
goto :build_failed_code

:dist_copied
if exist "%VER_BAK%" del /F /Q "%VER_BAK%" >nul
if exist "%ROOT%\scripts" (
    if not exist "%DIST_DIR%\scripts" mkdir "%DIST_DIR%\scripts"
    xcopy /E /I /Y /Q "%ROOT%\scripts\*" "%DIST_DIR%\scripts\" >nul
)

:after_cargo
set /p BUILT_VER=<"%ROOT%\dank\VERSION"
echo.
echo [OK] Build succeeded ^(v%BUILT_VER%^):
echo      DLL: %ROOT%\assets\dank-realm.dll
echo      EXE: %OUT_EXE%
if /i "%MODE%"=="release" echo      DIST: %DIST_EXE%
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
set "FAIL_CODE=%ERRORLEVEL%"
:build_failed_code
echo.
echo [FAILED] Build exited with error %FAIL_CODE%.
if "%NO_PAUSE%"=="0" pause
exit /b %FAIL_CODE%
