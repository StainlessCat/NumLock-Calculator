#include "platform/system.h"

#include <cstring>
#include <filesystem>

namespace sys {
namespace {

constexpr wchar_t kRunKeyPath[]   = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
constexpr wchar_t kRunValueName[] = L"NumLockCalc";

HHOOK g_hook              = nullptr;
HWND  g_hookTarget        = nullptr;
int   g_hotkeyMode        = 0;
bool  g_swallowingKey     = false;
bool  g_hotkeyHeld        = false;
HWND  g_prevForeground    = nullptr;

bool IsCtrlDown()  { return (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0; }
bool IsAltDown()   { return (GetAsyncKeyState(VK_MENU)    & 0x8000) != 0; }
bool IsShiftDown() { return (GetAsyncKeyState(VK_SHIFT)   & 0x8000) != 0; }
bool IsWinDown()   { return ((GetAsyncKeyState(VK_LWIN) | GetAsyncKeyState(VK_RWIN)) & 0x8000) != 0; }

bool MatchesActiveHotkeyVk(DWORD vk) {
    switch (g_hotkeyMode) {
        case 0: return vk == VK_NUMLOCK;
        case 1: return vk == VK_SCROLL;
        case 2: return vk == VK_PAUSE;
        case 3: return vk == VK_SPACE;
        case 4: return vk == VK_F9;
        default: return vk == VK_NUMLOCK;
    }
}

bool MatchesActiveHotkeyModifiers() {
    switch (g_hotkeyMode) {
        case 0: // NumLock: Shift+NumLock passes through
        case 1: // ScrollLock: Shift+ScrollLock passes through
            return !IsShiftDown();
        case 2: // Pause
        case 4: // F9
            return !IsCtrlDown() && !IsAltDown() && !IsShiftDown() && !IsWinDown();
        case 3: // Ctrl+Alt+Space
            return IsCtrlDown() && IsAltDown() && !IsShiftDown() && !IsWinDown();
        default:
            return !IsShiftDown();
    }
}

LRESULT CALLBACK LowLevelKeyboardProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION) {
        const auto* kb = reinterpret_cast<const KBDLLHOOKSTRUCT*>(lParam);
        if (!(kb->flags & LLKHF_INJECTED) && MatchesActiveHotkeyVk(kb->vkCode)) {
            const bool isDown = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
            const bool isUp   = (wParam == WM_KEYUP   || wParam == WM_SYSKEYUP);

            if (isDown) {
                if (!g_swallowingKey && MatchesActiveHotkeyModifiers()) {
                    g_swallowingKey = true;
                }
                if (g_swallowingKey) {
                    if (!g_hotkeyHeld) {
                        g_hotkeyHeld = true;
                        PostMessageW(g_hookTarget, WM_APP_TOGGLE, 0, 0);
                    }
                    return 1;
                }
            } else if (isUp) {
                g_hotkeyHeld = false;
                if (g_swallowingKey) {
                    g_swallowingKey = false;
                    return 1;
                }
            }
        }
    }
    return CallNextHookEx(g_hook, nCode, wParam, lParam);
}

void ForceForeground(HWND hwnd, bool pinned) {
    HWND fg = GetForegroundWindow();
    if (fg == hwnd) return;

    const DWORD fgThread  = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
    const DWORD curThread = GetCurrentThreadId();

    bool attached = false;
    if (fgThread != 0 && fgThread != curThread) {
        attached = AttachThreadInput(curThread, fgThread, TRUE) != FALSE;
    }

    SetWindowPos(hwnd, pinned ? HWND_TOPMOST : HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);

    if (attached) {
        AttachThreadInput(curThread, fgThread, FALSE);
    }
}

bool IsDirectoryWritable(const std::filesystem::path& dir) {
    const auto probe = dir / L".__nlc_write_test";
    HANDLE h = CreateFileW(probe.c_str(), GENERIC_WRITE, 0, nullptr,
                           CREATE_ALWAYS, FILE_ATTRIBUTE_TEMPORARY | FILE_FLAG_DELETE_ON_CLOSE, nullptr);
    if (h == INVALID_HANDLE_VALUE) return false;
    CloseHandle(h);
    return true;
}

} // namespace

std::string WideToUtf8(const std::wstring& s) {
    if (s.empty()) return {};
    const int size = WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0, nullptr, nullptr);
    std::string out(size, '\0');
    WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size, nullptr, nullptr);
    return out;
}

std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    std::wstring out(size, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size);
    return out;
}

std::wstring GetExePath() {
    std::wstring buf(MAX_PATH, L'\0');
    while (true) {
        const DWORD len = GetModuleFileNameW(nullptr, buf.data(), static_cast<DWORD>(buf.size()));
        if (len == 0) return {};
        if (len < buf.size() - 1) {
            buf.resize(len);
            return buf;
        }
        buf.resize(buf.size() * 2);
    }
}

std::wstring GetConfigPath() {
    static std::wstring cached;
    if (!cached.empty()) return cached;

    std::filesystem::path exeDir = std::filesystem::path(GetExePath()).parent_path();
    if (!exeDir.empty() && IsDirectoryWritable(exeDir)) {
        cached = (exeDir / L"NumLockCalc.ini").wstring();
        return cached;
    }

    wchar_t appData[MAX_PATH]{};
    if (GetEnvironmentVariableW(L"APPDATA", appData, MAX_PATH) > 0) {
        std::filesystem::path dir = std::filesystem::path(appData) / L"NumLockCalc";
        std::error_code ec;
        std::filesystem::create_directories(dir, ec);
        cached = (dir / L"settings.ini").wstring();
        return cached;
    }

    cached = (exeDir / L"NumLockCalc.ini").wstring();
    return cached;
}

bool IsSystemDarkMode() {
    DWORD value = 1;
    DWORD size  = sizeof(value);
    const LSTATUS st = RegGetValueW(
        HKEY_CURRENT_USER,
        L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
        L"AppsUseLightTheme",
        RRF_RT_REG_DWORD,
        nullptr,
        &value,
        &size);
    return (st == ERROR_SUCCESS) && (value == 0);
}

bool CopyTextToClipboard(HWND owner, const std::wstring& text) {
    if (!OpenClipboard(owner)) return false;
    EmptyClipboard();

    const size_t bytes = (text.size() + 1) * sizeof(wchar_t);
    HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (!hMem) {
        CloseClipboard();
        return false;
    }

    void* ptr = GlobalLock(hMem);
    if (ptr) {
        memcpy(ptr, text.c_str(), bytes);
        GlobalUnlock(hMem);
        SetClipboardData(CF_UNICODETEXT, hMem);
    } else {
        GlobalFree(hMem);
    }

    CloseClipboard();
    return true;
}

const wchar_t* GetHotkeyLabel(int mode) {
    switch (mode) {
        case 0: return L"NumLock";
        case 1: return L"ScrollLock";
        case 2: return L"Pause";
        case 3: return L"Ctrl+Alt+Space";
        case 4: return L"F9";
        default: return L"NumLock";
    }
}

void SetHotkeyMode(int mode) {
    g_hotkeyMode = (mode >= 0 && mode <= 4) ? mode : 0;
    g_swallowingKey = false;
    g_hotkeyHeld = false;
}

bool InstallNumLockHook(HWND targetWnd) {
    g_hookTarget = targetWnd;
    g_hook = SetWindowsHookExW(WH_KEYBOARD_LL, LowLevelKeyboardProc, GetModuleHandleW(nullptr), 0);
    return g_hook != nullptr;
}

void UninstallNumLockHook() {
    if (g_hook) {
        UnhookWindowsHookEx(g_hook);
        g_hook = nullptr;
    }
}

void SaveForegroundIfExternal(HWND mainWnd) {
    HWND fg = GetForegroundWindow();
    if (fg && fg != mainWnd) {
        g_prevForeground = fg;
    }
}

void HideAndRestoreFocus(HWND mainWnd) {
    ShowWindow(mainWnd, SW_HIDE);
    if (g_prevForeground && IsWindow(g_prevForeground)) {
        SetForegroundWindow(g_prevForeground);
    }
}

void ToggleWindowWithFocus(HWND mainWnd, HWND focusWnd, bool pinned) {
    if (IsWindowVisible(mainWnd)) {
        HideAndRestoreFocus(mainWnd);
    } else {
        SaveForegroundIfExternal(mainWnd);
        ShowWindow(mainWnd, SW_SHOW);
        ForceForeground(mainWnd, pinned);
        SetFocus(focusWnd);
        SendMessageW(focusWnd, EM_SETSEL, 0, -1);
    }
}

void PositionOnActiveMonitor(HWND mainWnd, int w, int h, int savedX, int savedY, bool pinned) {
    const HWND zOrder = pinned ? HWND_TOPMOST : HWND_NOTOPMOST;
    if (savedX != CW_USEDEFAULT && savedY != CW_USEDEFAULT) {
        RECT probe{savedX, savedY, savedX + w, savedY + h};
        if (MonitorFromRect(&probe, MONITOR_DEFAULTTONULL) != nullptr) {
            SetWindowPos(mainWnd, zOrder, savedX, savedY, w, h, SWP_NOACTIVATE);
            return;
        }
    }

    POINT pt{};
    GetCursorPos(&pt);
    HMONITOR mon = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    GetMonitorInfoW(mon, &mi);

    const int x = mi.rcWork.right - w - 32;
    const int y = mi.rcWork.bottom - h - 32;
    SetWindowPos(mainWnd, zOrder, x, y, w, h, SWP_NOACTIVATE);
}

bool IsAutoStartEnabled() {
    wchar_t buf[MAX_PATH * 2]{};
    DWORD size = sizeof(buf);
    const LSTATUS st = RegGetValueW(
        HKEY_CURRENT_USER, kRunKeyPath, kRunValueName,
        RRF_RT_REG_SZ, nullptr, buf, &size);
    return st == ERROR_SUCCESS && buf[0] != L'\0';
}

bool SetAutoStartEnabled(bool enable) {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, kRunKeyPath, 0, KEY_SET_VALUE, &hKey) != ERROR_SUCCESS) {
        return false;
    }

    LSTATUS st = ERROR_SUCCESS;
    if (enable) {
        const std::wstring cmd = L"\"" + GetExePath() + L"\" --tray";
        st = RegSetValueExW(
            hKey, kRunValueName, 0, REG_SZ,
            reinterpret_cast<const BYTE*>(cmd.c_str()),
            static_cast<DWORD>((cmd.size() + 1) * sizeof(wchar_t)));
    } else {
        st = RegDeleteValueW(hKey, kRunValueName);
        if (st == ERROR_FILE_NOT_FOUND) st = ERROR_SUCCESS;
    }

    RegCloseKey(hKey);
    return st == ERROR_SUCCESS;
}

Settings LoadSettings() {
    Settings s;
    const auto path = GetConfigPath();
    s.viewMode      = GetPrivateProfileIntW(L"General", L"ViewMode",      2, path.c_str());
    s.angleMode     = GetPrivateProfileIntW(L"General", L"AngleMode",     0, path.c_str());
    s.themeMode     = GetPrivateProfileIntW(L"General", L"ThemeMode",     0, path.c_str());
    s.hotkeyMode    = GetPrivateProfileIntW(L"General", L"HotkeyMode",    0, path.c_str());
    s.showHistory   = GetPrivateProfileIntW(L"General", L"ShowHistory",   1, path.c_str()) != 0;
    s.copyOnEnter   = GetPrivateProfileIntW(L"General", L"CopyOnEnter",   0, path.c_str()) != 0;
    s.copyWithComma = GetPrivateProfileIntW(L"General", L"CopyWithComma", 0, path.c_str()) != 0;
    s.pinned        = GetPrivateProfileIntW(L"General", L"Pinned",        1, path.c_str()) != 0;
    s.posX          = static_cast<int>(GetPrivateProfileIntW(L"Window", L"X", CW_USEDEFAULT, path.c_str()));
    s.posY          = static_cast<int>(GetPrivateProfileIntW(L"Window", L"Y", CW_USEDEFAULT, path.c_str()));
    return s;
}

void SaveSettings(const Settings& s) {
    const auto path = GetConfigPath();
    WritePrivateProfileStringW(L"General", L"ViewMode",      std::to_wstring(s.viewMode).c_str(),    path.c_str());
    WritePrivateProfileStringW(L"General", L"AngleMode",     std::to_wstring(s.angleMode).c_str(),   path.c_str());
    WritePrivateProfileStringW(L"General", L"ThemeMode",     std::to_wstring(s.themeMode).c_str(),   path.c_str());
    WritePrivateProfileStringW(L"General", L"HotkeyMode",    std::to_wstring(s.hotkeyMode).c_str(),  path.c_str());
    WritePrivateProfileStringW(L"General", L"ShowHistory",   s.showHistory   ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"General", L"CopyOnEnter",   s.copyOnEnter   ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"General", L"CopyWithComma", s.copyWithComma ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"General", L"Pinned",        s.pinned        ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"Window",  L"X",             std::to_wstring(s.posX).c_str(),        path.c_str());
    WritePrivateProfileStringW(L"Window",  L"Y",             std::to_wstring(s.posY).c_str(),        path.c_str());
}

} // namespace sys
