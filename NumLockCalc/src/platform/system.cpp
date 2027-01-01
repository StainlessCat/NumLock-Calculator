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

void ForceForeground(HWND hwnd, HWND focusWnd, bool pinned) {
    HWND fg = GetForegroundWindow();
    const DWORD fgThread  = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
    const DWORD curThread = GetCurrentThreadId();

    bool attached = false;
    if (fgThread != 0 && fgThread != curThread) {
        attached = AttachThreadInput(curThread, fgThread, TRUE) != FALSE;
    }

    ShowWindow(hwnd, SW_SHOW);
    SetWindowPos(hwnd, pinned ? HWND_TOPMOST : HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
    if (GetForegroundWindow() != hwnd) {
        SwitchToThisWindow(hwnd, TRUE);
        SetForegroundWindow(hwnd);
    }
    SetActiveWindow(hwnd);
    if (focusWnd) {
        SetFocus(focusWnd);
    }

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
    if (size <= 0) return {};
    std::string out(static_cast<size_t>(size), '\0');
    WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size, nullptr, nullptr);
    return out;
}

std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    if (size <= 0) return {};
    std::wstring out(static_cast<size_t>(size), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size);
    return out;
}

std::wstring GetExePath() {
    std::wstring buf(MAX_PATH, L'\0');
    while (buf.size() <= 32768) {
        const DWORD len = GetModuleFileNameW(nullptr, buf.data(), static_cast<DWORD>(buf.size()));
        if (len == 0) return {};
        if (len < buf.size() - 1) {
            buf.resize(len);
            return buf;
        }
        buf.resize(buf.size() * 2);
    }
    return {};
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
    const DWORD envLen = GetEnvironmentVariableW(L"APPDATA", appData, MAX_PATH);
    if (envLen > 0 && envLen < MAX_PATH) {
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

    bool ok = false;
    void* ptr = GlobalLock(hMem);
    if (ptr) {
        memcpy(ptr, text.c_str(), bytes);
        GlobalUnlock(hMem);
        if (SetClipboardData(CF_UNICODETEXT, hMem) != nullptr) {
            ok = true;
        } else {
            GlobalFree(hMem);
        }
    } else {
        GlobalFree(hMem);
    }

    CloseClipboard();
    return ok;
}

std::wstring ReadTextFromClipboard(HWND owner) {
    if (!OpenClipboard(owner)) return {};
    std::wstring result;
    if (HANDLE hData = GetClipboardData(CF_UNICODETEXT)) {
        if (const wchar_t* ptr = static_cast<const wchar_t*>(GlobalLock(hData))) {
            result = ptr;
            GlobalUnlock(hData);
        }
    }
    CloseClipboard();
    return result;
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

bool IsNumLockOn() {
    // Synchronize toggle state with the active foreground thread when possible
    HWND fg = GetForegroundWindow();
    const DWORD fgThread  = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
    const DWORD curThread = GetCurrentThreadId();
    bool attached = false;
    if (fgThread != 0 && fgThread != curThread) {
        attached = AttachThreadInput(curThread, fgThread, TRUE) != FALSE;
    }
    const bool on = (GetKeyState(VK_NUMLOCK) & 0x0001) != 0;
    if (attached) {
        AttachThreadInput(curThread, fgThread, FALSE);
    }
    return on;
}

void EnsureNumLockOn() {
    static ULONGLONG s_lastToggleMs = 0;
    const ULONGLONG now = GetTickCount64();
    if (now - s_lastToggleMs < 350) {
        return; // Prevent double-toggling before Windows processes queued SendInput
    }
    if (!IsNumLockOn()) {
        s_lastToggleMs = now;
        INPUT inputs[2]{};
        inputs[0].type       = INPUT_KEYBOARD;
        inputs[0].ki.wVk     = VK_NUMLOCK;
        inputs[0].ki.wScan   = 0x45;
        inputs[0].ki.dwFlags = KEYEVENTF_EXTENDEDKEY;

        inputs[1].type       = INPUT_KEYBOARD;
        inputs[1].ki.wVk     = VK_NUMLOCK;
        inputs[1].ki.wScan   = 0x45;
        inputs[1].ki.dwFlags = KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP;

        SendInput(2, inputs, sizeof(INPUT));
    }
}

void SaveForegroundIfExternal(HWND mainWnd) {
    HWND fg = GetForegroundWindow();
    if (!fg || fg == mainWnd) return;

    wchar_t cls[64]{};
    if (GetClassNameW(fg, cls, static_cast<int>(std::size(cls))) > 0) {
        if (wcscmp(cls, L"Shell_TrayWnd") == 0 ||
            wcscmp(cls, L"Shell_SecondaryTrayWnd") == 0 ||
            wcscmp(cls, L"NotifyIconOverflowWindow") == 0) {
            return;
        }
    }
    g_prevForeground = fg;
}

void HideAndRestoreFocus(HWND mainWnd, bool keepNumLockOn) {
    (void)keepNumLockOn; // Never toggle NumLock from a hiding/unfocused state; avoid stale state flips
    ShowWindow(mainWnd, SW_HIDE);
    if (g_prevForeground && IsWindow(g_prevForeground)) {
        SetForegroundWindow(g_prevForeground);
    }
}

void ToggleWindowWithFocus(HWND mainWnd, HWND focusWnd, bool pinned, bool keepNumLockOn) {
    if (IsWindowVisible(mainWnd) && GetForegroundWindow() == mainWnd) {
        HideAndRestoreFocus(mainWnd, keepNumLockOn);
    } else {
        SaveForegroundIfExternal(mainWnd);
        ForceForeground(mainWnd, focusWnd, pinned);
        if (focusWnd) {
            SetFocus(focusWnd);
            SendMessageW(focusWnd, EM_SETSEL, 0, -1);
        }
        if (keepNumLockOn) {
            // Post asynchronously so GetKeyState reflects the newly-activated foreground queue
            PostMessageW(mainWnd, WM_APP_ENSURE_NUMLOCK, 0, 0);
        }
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
    auto clampInt = [](int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); };
    s.viewMode      = clampInt(GetPrivateProfileIntW(L"General", L"ViewMode",   2, path.c_str()), 0, 2);
    s.angleMode     = clampInt(GetPrivateProfileIntW(L"General", L"AngleMode",  0, path.c_str()), 0, 2);
    s.themeMode     = clampInt(GetPrivateProfileIntW(L"General", L"ThemeMode",  0, path.c_str()), 0, 2);
    s.hotkeyMode    = clampInt(GetPrivateProfileIntW(L"General", L"HotkeyMode", 0, path.c_str()), 0, 4);
    s.showHistory   = GetPrivateProfileIntW(L"General", L"ShowHistory",   1, path.c_str()) != 0;
    s.copyOnEnter   = GetPrivateProfileIntW(L"General", L"CopyOnEnter",   0, path.c_str()) != 0;
    s.copyWithComma = GetPrivateProfileIntW(L"General", L"CopyWithComma", 0, path.c_str()) != 0;
    s.keepNumLockOn = GetPrivateProfileIntW(L"General", L"KeepNumLockOn", 1, path.c_str()) != 0;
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
    WritePrivateProfileStringW(L"General", L"KeepNumLockOn", s.keepNumLockOn ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"General", L"Pinned",        s.pinned        ? L"1" : L"0",          path.c_str());
    WritePrivateProfileStringW(L"Window",  L"X",             std::to_wstring(s.posX).c_str(),        path.c_str());
    WritePrivateProfileStringW(L"Window",  L"Y",             std::to_wstring(s.posY).c_str(),        path.c_str());
}

} // namespace sys
