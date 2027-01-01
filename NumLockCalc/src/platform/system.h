#pragma once

#include <windows.h>
#include <string>

namespace sys {

constexpr UINT WM_APP_TOGGLE         = WM_APP + 1;
constexpr UINT WM_APP_TRAY           = WM_APP + 2;
constexpr UINT WM_APP_ENSURE_NUMLOCK = WM_APP + 3;

std::string  WideToUtf8(const std::wstring& s);
std::wstring Utf8ToWide(const std::string& s);
std::wstring GetExePath();
std::wstring GetConfigPath();

bool IsSystemDarkMode();
bool CopyTextToClipboard(HWND owner, const std::wstring& text);

// Глобальный хоткей вызова окна (для клавиатур с Numpad и без него)
enum class HotkeyMode : int {
    NumLock       = 0, // NumLock (Shift+NumLock штатно)
    ScrollLock    = 1, // ScrollLock (Shift+ScrollLock штатно)
    Pause         = 2, // Pause / Break
    CtrlAltSpace  = 3, // Ctrl + Alt + Space
    F9            = 4  // F9
};

const wchar_t* GetHotkeyLabel(int mode);

// Низкоуровневый хук глобального хоткея
bool InstallNumLockHook(HWND targetWnd);
void UninstallNumLockHook();
void SetHotkeyMode(int mode);
void EnsureNumLockOn();
bool IsNumLockOn();
std::wstring ReadTextFromClipboard(HWND owner);

// Показ/скрытие поверх всех окон с сохранением и возвратом фокуса
void ToggleWindowWithFocus(HWND mainWnd, HWND focusWnd, bool pinned = true, bool keepNumLockOn = true);
void HideAndRestoreFocus(HWND mainWnd, bool keepNumLockOn = true);
void SaveForegroundIfExternal(HWND mainWnd);
void PositionOnActiveMonitor(HWND mainWnd, int w, int h, int savedX, int savedY, bool pinned = true);

// Автозапуск в HKCU\Software\Microsoft\Windows\CurrentVersion\Run
bool IsAutoStartEnabled();
bool SetAutoStartEnabled(bool enable);

// Портативные настройки (INI рядом с exe или fallback в %APPDATA%)
struct Settings {
    int  viewMode      = 2;     // 0=Compact, 1=Standard, 2=Scientific
    int  angleMode     = 0;     // 0=Deg, 1=Rad, 2=Grad
    int  themeMode     = 0;     // 0=System, 1=Light, 2=Dark
    int  hotkeyMode    = 0;     // 0=NumLock, 1=ScrollLock, 2=Pause, 3=Ctrl+Alt+Space, 4=F9
    bool showHistory   = true;
    bool copyOnEnter   = false;
    bool copyWithComma = false;
    bool keepNumLockOn = true;
    bool pinned        = true;
    int  posX          = CW_USEDEFAULT;
    int  posY          = CW_USEDEFAULT;
};

Settings LoadSettings();
void     SaveSettings(const Settings& s);

} // namespace sys
