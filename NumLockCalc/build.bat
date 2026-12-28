@echo off
setlocal
chcp 65001 >nul

where cmake >nul 2>&1
if errorlevel 1 (
    echo [Ошибка] CMake не найден в PATH.
    echo Установите CMake: https://cmake.org/download/
    echo или откройте папку в Visual Studio 2022 ^(Desktop development with C++^).
    pause
    exit /b 1
)

echo === Конфигурация CMake ^(NumLock Calculator^) ===
cmake -B build
if errorlevel 1 (
    echo [Ошибка] Не удалось сконфигурировать проект. Убедитесь, что установлен Visual Studio Build Tools или MinGW-w64.
    pause
    exit /b 1
)

echo === Сборка Release ===
cmake --build build --config Release
if errorlevel 1 (
    echo [Ошибка] Сборка завершилась с ошибкой.
    pause
    exit /b 1
)

if exist "build\Release\NumLockCalc.exe" (
    copy /Y "build\Release\NumLockCalc.exe" "NumLockCalc.exe" >nul
    echo.
    echo Готово! Портативный файл: NumLockCalc.exe
) else if exist "build\NumLockCalc.exe" (
    copy /Y "build\NumLockCalc.exe" "NumLockCalc.exe" >nul
    echo.
    echo Готово! Портативный файл: NumLockCalc.exe
) else (
    echo Сборка завершена. Ищите NumLockCalc.exe в папке build\.
)

pause
