# NumLock Calculator (C++20 / Win32)

Портативный нативный инженерный калькулятор для Windows без внешних зависимостей.

## Быстрая сборка на Windows

### Вариант 1 — скрипт build.bat
1. Распакуйте архив.
2. Запустите `build.bat` (требуется CMake и компилятор: Visual Studio 2022 Build Tools или MinGW-w64 с GCC 13+).
3. Готовый файл `NumLockCalc.exe` появится рядом с `build.bat`.

### Вариант 2 — вручную (Visual Studio 2022 / MSVC)
```powershell
cmake -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
```
Готовый один файл: `build\Release\NumLockCalc.exe`.

### Вариант 3 — MinGW-w64 (MSYS2 / GCC 13+)
```powershell
cmake -B build -G "MinGW Makefiles" -DCMAKE_BUILD_TYPE=Release
cmake --build build
```
Готовый один файл: `build\NumLockCalc.exe`.

## Основные клавиши и управление
- **NumLock** — показать / свернуть в трей с возвратом фокуса
- **Shift + NumLock** — штатное переключение индикатора NumLock
- **Кнопка «▾» слева от заголовка** или **ПКМ по значку в трее** — меню вида, углов, темы, истории, автозапуска и выхода
- **Tab / Alt+A** — вставить `ans` в текущую позицию курсора
- **+ - * / ^** сразу после Enter — продолжить расчёт от `ans`
- **Enter** — зафиксировать в истории и обновить `ans`
- **Esc** — очистить строку / повторно свернуть в трей
- **↑ / ↓** — листать историю выражений
