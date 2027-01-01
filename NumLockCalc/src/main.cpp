#include <windows.h>
#include <objidl.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <gdiplus.h>
#include <richedit.h>
#include <shellapi.h>

#include <algorithm>
#include <cwchar>
#include <string>
#include <vector>

#include "core/calc_engine.h"
#include "platform/system.h"

#ifndef DWMWA_USE_IMMERSIVE_DARK_MODE
#define DWMWA_USE_IMMERSIVE_DARK_MODE 20
#endif
#ifndef DWMWA_WINDOW_CORNER_PREFERENCE
#define DWMWA_WINDOW_CORNER_PREFERENCE 33
#endif
#ifndef DWMWCP_ROUND
#define DWMWCP_ROUND 2
#endif
#ifndef TPM_WORKAREA
#define TPM_WORKAREA 0x00010000L
#endif

namespace {

constexpr wchar_t kWindowClass[] = L"NumLockCalcWndClass";
constexpr wchar_t kMutexName[]   = L"Local\\NumLockCalc_SingleInstance";

constexpr UINT_PTR kEditSubclassId = 1;
constexpr UINT_PTR kBtnSubclassId  = 2;
constexpr UINT_PTR kCopiedTimerId  = 10;
constexpr UINT     kTrayIconId     = 1;

constexpr int IDI_APP_ICON     = 101;
constexpr int IDR_FONT_JBM_REG = 201;
constexpr int IDR_FONT_JBM_MED = 202;
constexpr int IDR_FONT_JBM_SB  = 203;
constexpr int IDR_FONT_PJS_MED = 204;
constexpr int IDR_FONT_PJS_SB  = 205;

enum CtrlId {
    IDC_STATIC_TITLE = 90,
    IDC_BTN_TITLE_MENU,
    IDC_BTN_PIN,
    IDC_BTN_MIN,
    IDC_BTN_HIDE,

    IDC_EDIT_INPUT = 100,
    IDC_BTN_PREVIEW,
    IDC_LIST_HISTORY,

    IDC_BTN_ANS = 200,
    IDC_BTN_CLEAR,
    IDC_BTN_BACK,

    IDC_KEY_BASE = 300
};

enum MenuCmd {
    IDM_SHOW = 1001,
    IDM_VIEW_COMPACT,
    IDM_VIEW_STANDARD,
    IDM_VIEW_SCI,
    IDM_ANGLE_DEG,
    IDM_ANGLE_RAD,
    IDM_ANGLE_GRAD,
    IDM_THEME_SYSTEM,
    IDM_THEME_LIGHT,
    IDM_THEME_DARK,
    IDM_HOTKEY_NUMLOCK,
    IDM_HOTKEY_SCROLLLOCK,
    IDM_HOTKEY_PAUSE,
    IDM_HOTKEY_CTRLALTSPACE,
    IDM_HOTKEY_F9,
    IDM_TOGGLE_HISTORY,
    IDM_COPY_ON_ENTER,
    IDM_COPY_WITH_COMMA,
    IDM_KEEP_NUMLOCK_ON,
    IDM_AUTOSTART,
    IDM_EXIT
};

struct ThemeColors {
    COLORREF bg;
    COLORREF titleBg;
    COLORREF surface;
    COLORREF historyBg;
    COLORREF sciBg;
    COLORREF sciHover;
    COLORREF stdBg;
    COLORREF stdHover;
    COLORREF ansBg;
    COLORREF ansHover;
    COLORREF ansBorder;
    COLORREF ansText;
    COLORREF accentBg;
    COLORREF accentHover;
    COLORREF accentPressed;
    COLORREF border;
    COLORREF subtleBorder;
    COLORREF focusBorder;
    COLORREF text;
    COLORREF titleText;
    COLORREF textMuted;
    COLORREF textOk;
    COLORREF textErr;
    COLORREF matchBg;
    COLORREF matchFg;
    COLORREF mismatchBg;
    COLORREF hoverPill;
    COLORREF pinActiveBg;
    COLORREF pinActiveFg;
};

ThemeColors GetTheme(bool dark) {
    if (dark) {
        return {
            RGB(32, 32, 32),    // bg (#202020)
            RGB(26, 26, 26),    // titleBg (#1a1a1a)
            RGB(43, 43, 43),    // surface (#2b2b2b)
            RGB(38, 38, 38),    // historyBg (#262626)
            RGB(45, 45, 45),    // sciBg (#2d2d2d)
            RGB(58, 58, 58),    // sciHover (#3a3a3a)
            RGB(54, 54, 54),    // stdBg (#363636)
            RGB(68, 68, 68),    // stdHover (#444444)
            RGB(24, 38, 68),    // ansBg
            RGB(30, 52, 92),    // ansHover
            RGB(52, 98, 178),   // ansBorder
            RGB(147, 197, 253), // ansText
            RGB(37, 99, 235),   // accentBg (#2563eb)
            RGB(29, 78, 216),   // accentHover (#1d4ed8)
            RGB(30, 64, 175),   // accentPressed
            RGB(64, 64, 64),    // border
            RGB(48, 48, 48),    // subtleBorder
            RGB(59, 130, 246),  // focusBorder (#3b82f6)
            RGB(245, 245, 245), // text
            RGB(212, 212, 216), // titleText (neutral-300)
            RGB(163, 163, 163), // textMuted
            RGB(52, 211, 153),  // textOk (#34d399)
            RGB(248, 113, 113), // textErr (#f87171)
            RGB(38, 72, 128),   // matchBg
            RGB(219, 234, 254), // matchFg
            RGB(127, 29, 29),   // mismatchBg
            RGB(52, 52, 52),    // hoverPill
            RGB(30, 58, 110),   // pinActiveBg
            RGB(96, 165, 250)   // pinActiveFg
        };
    }
    return {
        RGB(244, 244, 245), // bg (neutral-100)
        RGB(234, 234, 237), // titleBg
        RGB(255, 255, 255), // surface
        RGB(255, 255, 255), // historyBg
        RGB(230, 230, 234), // sciBg
        RGB(218, 218, 224), // sciHover
        RGB(255, 255, 255), // stdBg
        RGB(245, 245, 247), // stdHover
        RGB(239, 246, 255), // ansBg
        RGB(219, 234, 254), // ansHover
        RGB(147, 197, 253), // ansBorder
        RGB(29, 78, 216),   // ansText
        RGB(37, 99, 235),   // accentBg
        RGB(29, 78, 216),   // accentHover
        RGB(30, 64, 175),   // accentPressed
        RGB(212, 212, 216), // border
        RGB(232, 232, 236), // subtleBorder
        RGB(37, 99, 235),   // focusBorder
        RGB(23, 23, 23),    // text
        RGB(64, 64, 64),    // titleText (neutral-700)
        RGB(115, 115, 115), // textMuted
        RGB(4, 120, 87),    // textOk (#047857)
        RGB(220, 38, 38),   // textErr (#dc2626)
        RGB(219, 234, 254), // matchBg
        RGB(29, 78, 216),   // matchFg
        RGB(254, 202, 202), // mismatchBg
        RGB(226, 226, 230), // hoverPill
        RGB(219, 234, 254), // pinActiveBg
        RGB(37, 99, 235)    // pinActiveFg
    };
}

struct KeypadButton {
    int            id;
    const wchar_t* label;
    const wchar_t* insert;
    int            col;
    int            row;
    int            colSpan;
    bool           isSci;
    bool           isAccent;
    bool           isAns;
};

template <typename HandleT>
class UniqueGdi {
public:
    UniqueGdi() = default;
    explicit UniqueGdi(HandleT h) : h_(h) {}
    ~UniqueGdi() { reset(); }
    UniqueGdi(const UniqueGdi&) = delete;
    UniqueGdi& operator=(const UniqueGdi&) = delete;
    void reset(HandleT h = nullptr) {
        if (h_) DeleteObject(h_);
        h_ = h;
    }
    HandleT get() const { return h_; }
    operator HandleT() const { return h_; }
private:
    HandleT h_ = nullptr;
};

class ScopedMemDc {
public:
    ScopedMemDc(HDC target, int w, int h) : w_(w), h_(h) {
        if (w <= 0 || h <= 0) return;
        dc_ = CreateCompatibleDC(target);
        if (!dc_) return;
        bmp_ = CreateCompatibleBitmap(target, w, h);
        if (!bmp_) {
            DeleteDC(dc_);
            dc_ = nullptr;
            return;
        }
        oldBmp_ = SelectObject(dc_, bmp_);
    }
    ~ScopedMemDc() {
        if (dc_) {
            if (oldFont_) SelectObject(dc_, oldFont_);
            if (oldBmp_)  SelectObject(dc_, oldBmp_);
            DeleteDC(dc_);
        }
        if (bmp_) DeleteObject(bmp_);
    }
    ScopedMemDc(const ScopedMemDc&) = delete;
    ScopedMemDc& operator=(const ScopedMemDc&) = delete;

    bool valid() const { return dc_ != nullptr; }
    HDC  dc()    const { return dc_; }
    void selectFont(HFONT font) {
        if (!dc_ || !font) return;
        HGDIOBJ prev = SelectObject(dc_, font);
        if (!oldFont_) oldFont_ = prev;
    }
    void blitTo(HDC target, int x, int y) const {
        if (dc_) BitBlt(target, x, y, w_, h_, dc_, 0, 0, SRCCOPY);
    }
private:
    HDC     dc_      = nullptr;
    HBITMAP bmp_     = nullptr;
    HGDIOBJ oldBmp_  = nullptr;
    HGDIOBJ oldFont_ = nullptr;
    int     w_       = 0;
    int     h_       = 0;
};

struct AppState {
    HWND hwndMain = nullptr, hwndTitle = nullptr;
    HWND hwndBtnMenu = nullptr, hwndBtnPin = nullptr, hwndBtnMin = nullptr, hwndBtnHide = nullptr;
    HWND hwndEdit = nullptr, hwndPreview = nullptr;
    HWND hwndHistory = nullptr, hwndTooltip = nullptr;
    HWND hoveredHwnd = nullptr;

    int  titleBarH = 34;
    RECT historyCardRc{};
    RECT inputCardRc{};

    std::vector<KeypadButton> keyDefs;
    calc::CalcEngine          engine;
    sys::Settings             settings;

    bool             darkMode        = false;
    ThemeColors      theme           = GetTheme(false);
    UniqueGdi<HBRUSH> bgBrush;
    UniqueGdi<HBRUSH> titleBrush;
    UniqueGdi<HBRUSH> surfaceBrush;
    UniqueGdi<HBRUSH> historyBrush;
    UniqueGdi<HBRUSH> hoverPillBrush;
    UniqueGdi<HPEN>   subtlePen;
    UniqueGdi<HFONT>  fontUi;
    UniqueGdi<HFONT>  fontUiMedium;
    UniqueGdi<HFONT>  fontSmall;
    UniqueGdi<HFONT>  fontSci;
    UniqueGdi<HFONT>  fontAns;
    UniqueGdi<HFONT>  fontStd;
    UniqueGdi<HFONT>  fontInput;
    UniqueGdi<HFONT>  fontPreview;
    UniqueGdi<HFONT>  fontHistExpr;
    UniqueGdi<HFONT>  fontHistRes;
    UINT             dpi             = 96;

    void releaseGdi() {
        bgBrush.reset(); titleBrush.reset(); surfaceBrush.reset();
        historyBrush.reset(); hoverPillBrush.reset(); subtlePen.reset();
        fontUi.reset(); fontUiMedium.reset(); fontSmall.reset();
        fontSci.reset(); fontAns.reset(); fontStd.reset();
        fontInput.reset(); fontPreview.reset();
        fontHistExpr.reset(); fontHistRes.reset();
    }

    bool        reallyQuit        = false;
    bool        inHighlight       = false;
    bool        suppressReset     = false;
    bool        justCommitted     = false;
    bool        showCopiedFlash   = false;
    bool        inputFocused      = false;
    bool        titleMenuOpen     = false;
    bool        hasDwmRound       = false;
    bool        isRichEdit        = false;
    ULONGLONG   menuClosedOnBtnMs = 0;
    std::vector<HANDLE> fontHandles;

    int         historyCursor     = -1;
    std::string lastRawResult     = "0";
    std::wstring previewText      = L"Ans = 0";
    calc::EvalStatus previewStat  = calc::EvalStatus::Empty;
    UINT        wmTaskbarCreated  = 0;
};

AppState g_app;

int Sx(int px) { return MulDiv(px, static_cast<int>(g_app.dpi), 96); }

Gdiplus::Color ToGpColor(COLORREF c, BYTE alpha = 255) {
    return Gdiplus::Color(alpha, GetRValue(c), GetGValue(c), GetBValue(c));
}

void AddRoundedRect(Gdiplus::GraphicsPath& path, float x, float y, float w, float h, float r) {
    const float d = std::min(r * 2.0f, std::min(w, h));
    if (d <= 0.5f) {
        path.AddRectangle(Gdiplus::RectF(x, y, w, h));
        return;
    }
    path.AddArc(x, y, d, d, 180.0f, 90.0f);
    path.AddArc(x + w - d, y, d, d, 270.0f, 90.0f);
    path.AddArc(x + w - d, y + h - d, d, d, 0.0f, 90.0f);
    path.AddArc(x, y + h - d, d, d, 90.0f, 90.0f);
    path.CloseFigure();
}

std::wstring FormatWithGroups(const std::string& raw) {
    if (raw.empty()) return {};
    std::string s = raw, sign, expPart, fracPart;
    if (s[0] == '-') { sign = "-"; s.erase(0, 1); }
    if (const size_t ep = s.find_first_of("eE"); ep != std::string::npos) {
        expPart = s.substr(ep); s.resize(ep);
    }
    if (const size_t dp = s.find('.'); dp != std::string::npos) {
        fracPart = s.substr(dp); s.resize(dp);
    }
    std::string grouped;
    grouped.reserve(s.size() + s.size());
    for (size_t i = 0; i < s.size(); ++i) {
        grouped.push_back(s[i]);
        const size_t rem = s.size() - i - 1;
        if (rem > 0 && rem % 3 == 0) grouped.append("\xE2\x80\x89"); // U+2009 thin space
    }
    return sys::Utf8ToWide(sign + grouped + fracPart + expPart);
}

struct AutoCloseResult {
    calc::EvalResult eval;
    int              autoClosed = 0;
};

AutoCloseResult PreviewWithAutoClose(const std::string& expr) {
    int balance = 0;
    for (char c : expr) {
        if (c == '(') ++balance;
        else if (c == ')' && balance > 0) --balance;
    }
    if (balance > 0) {
        std::string closed = expr;
        closed.append(static_cast<size_t>(balance), ')');
        auto res = g_app.engine.preview(closed);
        if (res.ok()) return {res, balance};
    }
    return {g_app.engine.preview(expr), 0};
}

std::wstring GetEditText() {
    const int len = GetWindowTextLengthW(g_app.hwndEdit);
    if (len <= 0) return {};
    std::wstring buf(len + 1, L'\0');
    GetWindowTextW(g_app.hwndEdit, buf.data(), len + 1);
    buf.resize(len);
    return buf;
}

void SetEditTextProgrammatic(const std::wstring& text, bool selectAll) {
    g_app.suppressReset = true;
    SetWindowTextW(g_app.hwndEdit, text.c_str());
    const LONG n = static_cast<LONG>(text.size());
    CHARRANGE cr = selectAll ? CHARRANGE{0, n} : CHARRANGE{n, n};
    SendMessageW(g_app.hwndEdit, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&cr));
    g_app.suppressReset = false;
}

struct BracketMatch {
    bool found = false, matched = false;
    LONG openPos = -1, closePos = -1;
};

BracketMatch FindMatchingBracket(const std::wstring& s, LONG caret) {
    const LONG n = static_cast<LONG>(s.size());
    auto isB = [](wchar_t c) { return c == L'(' || c == L')'; };
    LONG idx = -1;
    if (caret > 0 && caret - 1 < n && isB(s[caret - 1])) idx = caret - 1;
    else if (caret >= 0 && caret < n && isB(s[caret])) idx = caret;
    if (idx < 0) return {};

    if (s[idx] == L'(') {
        int d = 0;
        for (LONG i = idx; i < n; ++i) {
            if (s[i] == L'(') ++d;
            else if (s[i] == L')' && --d == 0) return {true, true, idx, i};
        }
        return {true, false, idx, -1};
    }
    int d = 0;
    for (LONG i = idx; i >= 0; --i) {
        if (s[i] == L')') ++d;
        else if (s[i] == L'(' && --d == 0) return {true, true, i, idx};
    }
    return {true, false, idx, -1};
}

void HighlightMatchingBrackets() {
    if (g_app.inHighlight || !g_app.hwndEdit || !g_app.isRichEdit) return;
    g_app.inHighlight = true;

    const std::wstring text = GetEditText();
    CHARRANGE oldSel{};
    SendMessageW(g_app.hwndEdit, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&oldSel));

    const DWORD oldMask = static_cast<DWORD>(SendMessageW(g_app.hwndEdit, EM_SETEVENTMASK, 0, 0));
    SendMessageW(g_app.hwndEdit, WM_SETREDRAW, FALSE, 0);

    CHARFORMAT2W base{};
    base.cbSize      = sizeof(base);
    base.dwMask      = CFM_COLOR | CFM_BACKCOLOR;
    base.crTextColor = g_app.theme.text;
    base.crBackColor = g_app.theme.surface;
    SendMessageW(g_app.hwndEdit, EM_SETCHARFORMAT, SCF_ALL, reinterpret_cast<LPARAM>(&base));

    const BracketMatch m = FindMatchingBracket(text, oldSel.cpMin);
    if (m.found) {
        auto paint = [&](LONG pos, COLORREF fg, COLORREF bg) {
            CHARRANGE cr{pos, pos + 1};
            SendMessageW(g_app.hwndEdit, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&cr));
            CHARFORMAT2W cf{};
            cf.cbSize = sizeof(cf);
            cf.dwMask = CFM_COLOR | CFM_BACKCOLOR;
            cf.crTextColor = fg;
            cf.crBackColor = bg;
            SendMessageW(g_app.hwndEdit, EM_SETCHARFORMAT, SCF_SELECTION, reinterpret_cast<LPARAM>(&cf));
        };
        if (m.matched) {
            paint(m.openPos,  g_app.theme.matchFg, g_app.theme.matchBg);
            paint(m.closePos, g_app.theme.matchFg, g_app.theme.matchBg);
        } else {
            paint(m.openPos, g_app.theme.text, g_app.theme.mismatchBg);
        }
    }

    SendMessageW(g_app.hwndEdit, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&oldSel));
    SendMessageW(g_app.hwndEdit, EM_SETEVENTMASK, 0, oldMask);
    SendMessageW(g_app.hwndEdit, WM_SETREDRAW, TRUE, 0);
    InvalidateRect(g_app.hwndEdit, nullptr, FALSE);
    g_app.inHighlight = false;
}

void UpdateTooltipText(HWND target, const std::wstring& text) {
    if (!g_app.hwndTooltip || !target) return;
    TOOLINFOW ti{};
    ti.cbSize   = sizeof(ti);
    ti.hwnd     = g_app.hwndMain;
    ti.uId      = reinterpret_cast<UINT_PTR>(target);
    ti.lpszText = const_cast<wchar_t*>(text.c_str());
    SendMessageW(g_app.hwndTooltip, TTM_UPDATETIPTEXTW, 0, reinterpret_cast<LPARAM>(&ti));
}

std::wstring FormatForClipboard(const std::string& raw) {
    std::string out = raw;
    if (g_app.settings.copyWithComma) {
        std::replace(out.begin(), out.end(), '.', ',');
    }
    return sys::Utf8ToWide(out);
}

void UpdateAnsTooltip() {
    HWND btnAns = GetDlgItem(g_app.hwndMain, IDC_BTN_ANS);
    std::wstring tip = L"Ans = " + FormatWithGroups(g_app.engine.ansFormatted())
                     + L"  (Tab / Alt+A)";
    UpdateTooltipText(btnAns, tip);
}

void UpdatePinTooltip() {
    UpdateTooltipText(g_app.hwndBtnPin,
        g_app.settings.pinned ? L"Закреплён поверх окон" : L"Закрепить поверх окон");
}

void UpdateLivePreview() {
    if (g_app.showCopiedFlash) {
        g_app.showCopiedFlash = false;
        KillTimer(g_app.hwndMain, kCopiedTimerId);
    }

    const AutoCloseResult ac = PreviewWithAutoClose(sys::WideToUtf8(GetEditText()));
    g_app.previewStat = ac.eval.status;

    if (ac.eval.status == calc::EvalStatus::Ok) {
        g_app.lastRawResult = ac.eval.formatted;
        g_app.previewText   = L"= " + FormatWithGroups(ac.eval.formatted);
        if (ac.autoClosed > 0) g_app.previewText += L"  (+" + std::to_wstring(ac.autoClosed) + L" ')')";
    } else if (ac.eval.status == calc::EvalStatus::Empty) {
        g_app.previewText = L"Ans = " + FormatWithGroups(g_app.engine.ansFormatted());
    } else if (ac.eval.status == calc::EvalStatus::Incomplete) {
        g_app.previewText = L"...";
    } else {
        g_app.previewText = sys::Utf8ToWide(ac.eval.error);
    }

    InvalidateRect(g_app.hwndPreview, nullptr, FALSE);
    HighlightMatchingBrackets();
}

void RebuildHistoryBox() {
    SendMessageW(g_app.hwndHistory, LB_RESETCONTENT, 0, 0);
    const auto& hist = g_app.engine.history();
    for (const auto& item : hist) {
        const std::wstring line = sys::Utf8ToWide(item.expression) + L"\t= " + FormatWithGroups(item.formatted);
        SendMessageW(g_app.hwndHistory, LB_ADDSTRING, 0, reinterpret_cast<LPARAM>(line.c_str()));
    }
    if (!hist.empty()) {
        SendMessageW(g_app.hwndHistory, LB_SETTOPINDEX, static_cast<WPARAM>(hist.size() - 1), 0);
    }
    if (g_app.settings.showHistory) {
        ShowWindow(g_app.hwndHistory, hist.empty() ? SW_HIDE : SW_SHOW);
        InvalidateRect(g_app.hwndMain, &g_app.historyCardRc, FALSE);
    }
}

void InsertTokenAtCaret(const wchar_t* token, bool moveInside = false) {
    g_app.justCommitted = false;
    SendMessageW(g_app.hwndEdit, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(token));
    if (moveInside) {
        CHARRANGE cr{};
        SendMessageW(g_app.hwndEdit, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&cr));
        if (cr.cpMin > 0) {
            cr.cpMin -= 1; cr.cpMax = cr.cpMin;
            SendMessageW(g_app.hwndEdit, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&cr));
        }
    }
    SetFocus(g_app.hwndEdit);
    HighlightMatchingBrackets();
}

void OnCommit() {
    std::string expr = sys::WideToUtf8(GetEditText());
    int balance = 0;
    for (char c : expr) {
        if (c == '(') ++balance;
        else if (c == ')' && balance > 0) --balance;
    }
    if (balance > 0) expr.append(static_cast<size_t>(balance), ')');

    const auto res = g_app.engine.commit(expr);
    if (!res.ok()) {
        if (res.status == calc::EvalStatus::Empty) return;
        g_app.previewStat = res.status;
        g_app.previewText = sys::Utf8ToWide(res.error);
        InvalidateRect(g_app.hwndPreview, nullptr, FALSE);
        return;
    }

    g_app.lastRawResult = res.formatted;
    g_app.historyCursor = -1;
    if (g_app.settings.copyOnEnter) {
        sys::CopyTextToClipboard(g_app.hwndMain, FormatForClipboard(res.formatted));
    }

    SetEditTextProgrammatic(sys::Utf8ToWide(res.formatted), true);
    g_app.justCommitted = true;
    RebuildHistoryBox();
    UpdateAnsTooltip();
    UpdateLivePreview();
}

void NavigateHistory(int delta) {
    const auto& hist = g_app.engine.history();
    if (hist.empty()) return;
    if (g_app.historyCursor < 0) {
        if (delta > 0) g_app.historyCursor = 0; else return;
    } else {
        g_app.historyCursor += delta;
    }
    if (g_app.historyCursor < 0) {
        g_app.historyCursor = -1;
        SetEditTextProgrammatic(L"", false);
        UpdateLivePreview();
        return;
    }
    if (g_app.historyCursor >= static_cast<int>(hist.size())) {
        g_app.historyCursor = static_cast<int>(hist.size()) - 1;
    }
    const auto& item = hist[hist.size() - 1 - static_cast<size_t>(g_app.historyCursor)];
    SetEditTextProgrammatic(sys::Utf8ToWide(item.expression), false);
    g_app.justCommitted = false;
    UpdateLivePreview();
}

void LoadEmbeddedFonts(HINSTANCE hInst) {
    const int ids[] = {
        IDR_FONT_JBM_REG,
        IDR_FONT_JBM_MED,
        IDR_FONT_JBM_SB,
        IDR_FONT_PJS_MED,
        IDR_FONT_PJS_SB
    };
    for (int id : ids) {
        HRSRC res = FindResourceW(hInst, MAKEINTRESOURCEW(id), RT_RCDATA);
        if (!res) continue;
        HGLOBAL hData = LoadResource(hInst, res);
        if (!hData) continue;
        const DWORD size = SizeofResource(hInst, res);
        void* ptr = LockResource(hData);
        if (!ptr || size == 0) continue;
        DWORD count = 0;
        HANDLE hFont = AddFontMemResourceEx(ptr, size, nullptr, &count);
        if (hFont) g_app.fontHandles.push_back(hFont);
    }
}

void UnloadEmbeddedFonts() {
    for (HANDLE h : g_app.fontHandles) RemoveFontMemResourceEx(h);
    g_app.fontHandles.clear();
}

void RecreateFonts() {
    auto mk = [](int px, int weight, const wchar_t* face, DWORD pitch = DEFAULT_PITCH) {
        return CreateFontW(-Sx(px), 0, 0, 0, weight, FALSE, FALSE, FALSE,
            DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, pitch, face);
    };

    const bool hasCustom = !g_app.fontHandles.empty();

    g_app.fontUi.reset(mk(11, hasCustom ? FW_NORMAL : FW_NORMAL,   hasCustom ? L"Plus Jakarta Sans Medium"   : L"Segoe UI"));
    g_app.fontUiMedium.reset(mk(11, hasCustom ? FW_NORMAL : FW_MEDIUM,   hasCustom ? L"Plus Jakarta Sans Medium"   : L"Segoe UI"));
    g_app.fontSmall.reset(mk(10, hasCustom ? FW_NORMAL : FW_NORMAL,   hasCustom ? L"Plus Jakarta Sans Medium"   : L"Segoe UI"));
    g_app.fontSci.reset(mk(11, hasCustom ? FW_NORMAL : FW_MEDIUM,   hasCustom ? L"JetBrains Mono Medium"      : L"Consolas", FIXED_PITCH));
    g_app.fontAns.reset(mk(11, hasCustom ? FW_NORMAL : FW_SEMIBOLD, hasCustom ? L"JetBrains Mono SemiBold"    : L"Consolas", FIXED_PITCH));
    g_app.fontStd.reset(mk(12, hasCustom ? FW_NORMAL : FW_MEDIUM,   hasCustom ? L"Plus Jakarta Sans Medium"   : L"Segoe UI"));
    g_app.fontInput.reset(mk(16, FW_NORMAL,                           hasCustom ? L"JetBrains Mono"             : L"Consolas", FIXED_PITCH));
    g_app.fontPreview.reset(mk(13, hasCustom ? FW_NORMAL : FW_SEMIBOLD, hasCustom ? L"JetBrains Mono SemiBold"    : L"Consolas", FIXED_PITCH));
    g_app.fontHistExpr.reset(mk(11, FW_NORMAL,                           hasCustom ? L"JetBrains Mono"             : L"Consolas", FIXED_PITCH));
    g_app.fontHistRes.reset(mk(11, hasCustom ? FW_NORMAL : FW_SEMIBOLD, hasCustom ? L"JetBrains Mono SemiBold"    : L"Consolas", FIXED_PITCH));
}

void ApplyPinnedState() {
    SetWindowPos(
        g_app.hwndMain,
        g_app.settings.pinned ? HWND_TOPMOST : HWND_NOTOPMOST,
        0, 0, 0, 0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    UpdatePinTooltip();
    InvalidateRect(g_app.hwndBtnPin, nullptr, FALSE);
}

void ApplyTheme() {
    if (g_app.settings.themeMode == 1)      g_app.darkMode = false;
    else if (g_app.settings.themeMode == 2) g_app.darkMode = true;
    else                                    g_app.darkMode = sys::IsSystemDarkMode();

    g_app.theme = GetTheme(g_app.darkMode);

    g_app.bgBrush.reset(CreateSolidBrush(g_app.theme.bg));
    g_app.titleBrush.reset(CreateSolidBrush(g_app.theme.titleBg));
    g_app.surfaceBrush.reset(CreateSolidBrush(g_app.theme.surface));
    g_app.historyBrush.reset(CreateSolidBrush(g_app.theme.historyBg));
    g_app.hoverPillBrush.reset(CreateSolidBrush(g_app.theme.hoverPill));
    g_app.subtlePen.reset(CreatePen(PS_SOLID, 1, g_app.theme.subtleBorder));

    const BOOL dark = g_app.darkMode ? TRUE : FALSE;
    DwmSetWindowAttribute(g_app.hwndMain, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));

    if (g_app.hwndEdit && g_app.isRichEdit) {
        SendMessageW(g_app.hwndEdit, EM_SETBKGNDCOLOR, 0, g_app.theme.surface);
        CHARFORMAT2W def{};
        def.cbSize = sizeof(def);
        def.dwMask = CFM_COLOR | CFM_BACKCOLOR;
        def.crTextColor = g_app.theme.text;
        def.crBackColor = g_app.theme.surface;
        SendMessageW(g_app.hwndEdit, EM_SETCHARFORMAT, SCF_DEFAULT, reinterpret_cast<LPARAM>(&def));
        HighlightMatchingBrackets();
    }
    InvalidateRect(g_app.hwndMain, nullptr, TRUE);
    RedrawWindow(g_app.hwndMain, nullptr, nullptr, RDW_INVALIDATE | RDW_ALLCHILDREN);
}

void ApplyLayout() {
    const int pad   = Sx(8);
    const int gap   = Sx(5);
    const bool showStd = g_app.settings.viewMode >= 1;
    const bool showSci = g_app.settings.viewMode >= 2;
    const int cols  = showSci ? 7 : 4;
    const int keyW  = showSci ? Sx(50) : Sx(58);
    const int keyH  = showSci ? Sx(29) : Sx(32);
    const int histH = Sx(100);
    const int editCardH = Sx(36);
    const int prevH = Sx(24);

    const int clientW = pad * 2 + (showStd ? (cols * keyW + (cols - 1) * gap) : Sx(262));

    // Titlebar
    g_app.titleBarH = Sx(28);
    const int tbBtnW = Sx(20), tbBtnH = Sx(18), tbY = (g_app.titleBarH - tbBtnH) / 2;
    const int tbGap  = Sx(2);

    SendMessageW(g_app.hwndTitle, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontUiMedium.get()), TRUE);
    MoveWindow(g_app.hwndBtnMenu, pad - Sx(2), tbY, tbBtnW, tbBtnH, TRUE);
    MoveWindow(g_app.hwndTitle,   pad + tbBtnW + Sx(3), tbY, Sx(130), tbBtnH, TRUE);

    int rx = clientW - pad + Sx(2);
    rx -= tbBtnW; MoveWindow(g_app.hwndBtnHide, rx, tbY, tbBtnW, tbBtnH, TRUE);
    rx -= (tbBtnW + tbGap); MoveWindow(g_app.hwndBtnMin, rx, tbY, tbBtnW, tbBtnH, TRUE);
    rx -= (tbBtnW + tbGap); MoveWindow(g_app.hwndBtnPin, rx, tbY, tbBtnW, tbBtnH, TRUE);

    int y = g_app.titleBarH + pad;

    // Optional History Drawer ABOVE Input
    if (g_app.settings.showHistory) {
        g_app.historyCardRc = {pad, y, clientW - pad, y + histH};
        SendMessageW(g_app.hwndHistory, LB_SETITEMHEIGHT, 0, Sx(23));
        MoveWindow(g_app.hwndHistory,
                   g_app.historyCardRc.left + Sx(2),
                   g_app.historyCardRc.top + Sx(2),
                   (g_app.historyCardRc.right - g_app.historyCardRc.left) - Sx(4),
                   (g_app.historyCardRc.bottom - g_app.historyCardRc.top) - Sx(4),
                   TRUE);
        ShowWindow(g_app.hwndHistory, g_app.engine.history().empty() ? SW_HIDE : SW_SHOW);
        y += histH + Sx(6);
    } else {
        g_app.historyCardRc = {};
        ShowWindow(g_app.hwndHistory, SW_HIDE);
    }

    // Rounded Input Container + inset borderless RichEdit
    g_app.inputCardRc = {pad, y, clientW - pad, y + editCardH};
    const int editPadX = Sx(8);
    const int editInnerH = Sx(22);
    const int editTop = y + (editCardH - editInnerH) / 2 + Sx(1);
    SendMessageW(g_app.hwndEdit, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontInput.get()), TRUE);
    MoveWindow(g_app.hwndEdit, pad + editPadX, editTop, (clientW - pad * 2) - editPadX * 2, editInnerH, TRUE);
    y += editCardH + Sx(5);

    // Live Preview Bar
    MoveWindow(g_app.hwndPreview, pad, y, clientW - pad * 2, prevH, TRUE);
    y += prevH + (showStd ? Sx(6) : pad);

    // Keypad Grid
    for (const auto& def : g_app.keyDefs) {
        HWND hBtn = GetDlgItem(g_app.hwndMain, def.id);
        if (!hBtn) continue;
        const bool visible = def.isSci ? showSci : showStd;
        ShowWindow(hBtn, visible ? SW_SHOW : SW_HIDE);
        if (!visible) continue;
        const int col = (!def.isSci && showSci) ? (def.col + 3) : def.col;
        MoveWindow(hBtn, pad + col * (keyW + gap), y + def.row * (keyH + gap),
                   def.colSpan * keyW + (def.colSpan - 1) * gap, keyH, TRUE);
    }
    if (showStd) {
        y += 5 * keyH + 4 * gap + pad;
    }

    const DWORD style   = static_cast<DWORD>(GetWindowLongPtrW(g_app.hwndMain, GWL_STYLE));
    const DWORD exStyle = static_cast<DWORD>(GetWindowLongPtrW(g_app.hwndMain, GWL_EXSTYLE));
    RECT rc{0, 0, clientW, y};
    AdjustWindowRectExForDpi(&rc, style, FALSE, exStyle, g_app.dpi);
    const int winW = rc.right - rc.left;
    const int winH = rc.bottom - rc.top;
    SetWindowPos(
        g_app.hwndMain,
        g_app.settings.pinned ? HWND_TOPMOST : HWND_NOTOPMOST,
        0, 0, winW, winH,
        SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);

    if (!g_app.hasDwmRound) {
        const int r = Sx(20);
        HRGN rgn = CreateRoundRectRgn(0, 0, winW + 1, winH + 1, r, r);
        SetWindowRgn(g_app.hwndMain, rgn, TRUE);
    }
    InvalidateRect(g_app.hwndMain, nullptr, TRUE);
}

void UpdateTrayTooltip(HWND hwnd) {
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid); nid.hWnd = hwnd; nid.uID = kTrayIconId;
    nid.uFlags = NIF_TIP;
    const std::wstring tip = std::wstring(L"NumLock Calculator (") + sys::GetHotkeyLabel(g_app.settings.hotkeyMode) + L")";
    wcscpy_s(nid.szTip, ARRAYSIZE(nid.szTip), tip.c_str());
    Shell_NotifyIconW(NIM_MODIFY, &nid);
    UpdateTooltipText(g_app.hwndBtnMin,
        std::wstring(L"Свернуть в трей (") + sys::GetHotkeyLabel(g_app.settings.hotkeyMode) + L")");
}

void BuildTrayIcon(HWND hwnd) {
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid); nid.hWnd = hwnd; nid.uID = kTrayIconId;
    nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    nid.uCallbackMessage = sys::WM_APP_TRAY;
    const int cx = GetSystemMetrics(SM_CXSMICON);
    const int cy = GetSystemMetrics(SM_CYSMICON);
    HICON customIcon = reinterpret_cast<HICON>(LoadImageW(
        GetModuleHandleW(nullptr), MAKEINTRESOURCEW(IDI_APP_ICON), IMAGE_ICON, cx, cy, LR_DEFAULTCOLOR));
    nid.hIcon = customIcon ? customIcon : LoadIconW(nullptr, IDI_APPLICATION);
    const std::wstring tip = std::wstring(L"NumLock Calculator (") + sys::GetHotkeyLabel(g_app.settings.hotkeyMode) + L")";
    wcscpy_s(nid.szTip, ARRAYSIZE(nid.szTip), tip.c_str());
    Shell_NotifyIconW(NIM_ADD, &nid);
    if (customIcon) DestroyIcon(customIcon);
}

void RemoveTrayIcon(HWND hwnd) {
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid); nid.hWnd = hwnd; nid.uID = kTrayIconId;
    Shell_NotifyIconW(NIM_DELETE, &nid);
}

void ShowAppMenu(HWND hwnd, POINT pt, UINT flags, TPMPARAMS* tpm = nullptr, bool fromTitleBtn = false) {
    HMENU menu = CreatePopupMenu();
    const std::wstring toggleLabel = std::wstring(IsWindowVisible(hwnd) ? L"Скрыть (" : L"Показать (")
                                   + sys::GetHotkeyLabel(g_app.settings.hotkeyMode) + L")";
    AppendMenuW(menu, MF_STRING, IDM_SHOW, toggleLabel.c_str());
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 0 ? MF_CHECKED : 0), IDM_VIEW_COMPACT,  L"Компактный вид");
    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 1 ? MF_CHECKED : 0), IDM_VIEW_STANDARD, L"Обычный вид");
    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 2 ? MF_CHECKED : 0), IDM_VIEW_SCI,      L"Инженерный вид");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

    HMENU angleMenu = CreatePopupMenu();
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 0 ? MF_CHECKED : 0), IDM_ANGLE_DEG,  L"Градусы (DEG)");
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 1 ? MF_CHECKED : 0), IDM_ANGLE_RAD,  L"Радианы (RAD)");
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 2 ? MF_CHECKED : 0), IDM_ANGLE_GRAD, L"Грады (GRAD)");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(angleMenu), L"Углы");

    HMENU themeMenu = CreatePopupMenu();
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 0 ? MF_CHECKED : 0), IDM_THEME_SYSTEM, L"Системная");
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 1 ? MF_CHECKED : 0), IDM_THEME_LIGHT,  L"Светлая");
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 2 ? MF_CHECKED : 0), IDM_THEME_DARK,   L"Тёмная");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(themeMenu), L"Тема");

    HMENU hotkeyMenu = CreatePopupMenu();
    AppendMenuW(hotkeyMenu, MF_STRING | (g_app.settings.hotkeyMode == 0 ? MF_CHECKED : 0), IDM_HOTKEY_NUMLOCK,      L"NumLock (Shift+NumLock — штатно)");
    AppendMenuW(hotkeyMenu, MF_STRING | (g_app.settings.hotkeyMode == 1 ? MF_CHECKED : 0), IDM_HOTKEY_SCROLLLOCK,   L"ScrollLock (Shift+ScrollLock — штатно)");
    AppendMenuW(hotkeyMenu, MF_STRING | (g_app.settings.hotkeyMode == 2 ? MF_CHECKED : 0), IDM_HOTKEY_PAUSE,        L"Pause / Break");
    AppendMenuW(hotkeyMenu, MF_STRING | (g_app.settings.hotkeyMode == 3 ? MF_CHECKED : 0), IDM_HOTKEY_CTRLALTSPACE, L"Ctrl + Alt + Space");
    AppendMenuW(hotkeyMenu, MF_STRING | (g_app.settings.hotkeyMode == 4 ? MF_CHECKED : 0), IDM_HOTKEY_F9,           L"F9");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(hotkeyMenu), L"Горячая клавиша");

    AppendMenuW(menu, MF_STRING | (g_app.settings.showHistory ? MF_CHECKED : 0), IDM_TOGGLE_HISTORY, L"История вычислений");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (g_app.settings.copyOnEnter   ? MF_CHECKED : 0), IDM_COPY_ON_ENTER,   L"Копировать результат по Enter");
    AppendMenuW(menu, MF_STRING | (g_app.settings.copyWithComma ? MF_CHECKED : 0), IDM_COPY_WITH_COMMA, L"Копировать с запятой (,)");
    AppendMenuW(menu, MF_STRING | (g_app.settings.keepNumLockOn ? MF_CHECKED : 0), IDM_KEEP_NUMLOCK_ON, L"Всегда держать NumLock включённым");
    AppendMenuW(menu, MF_STRING | (sys::IsAutoStartEnabled()    ? MF_CHECKED : 0), IDM_AUTOSTART,       L"Запускать вместе с Windows");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, IDM_EXIT, L"Выход");

    if (fromTitleBtn) {
        g_app.titleMenuOpen = true;
        InvalidateRect(g_app.hwndBtnMenu, nullptr, FALSE);
    }

    SetForegroundWindow(hwnd);
    TrackPopupMenuEx(menu, flags, pt.x, pt.y, hwnd, tpm);

    if (fromTitleBtn) {
        g_app.titleMenuOpen = false;
        POINT cursorPt{};
        RECT btnRc{};
        GetCursorPos(&cursorPt);
        GetWindowRect(g_app.hwndBtnMenu, &btnRc);
        if (PtInRect(&btnRc, cursorPt)) {
            g_app.menuClosedOnBtnMs = GetTickCount64();
        }
        InvalidateRect(g_app.hwndBtnMenu, nullptr, FALSE);
    }

    PostMessageW(hwnd, WM_NULL, 0, 0);
    DestroyMenu(menu);
}

void ShowTrayMenu(HWND hwnd) {
    POINT pt{};
    GetCursorPos(&pt);
    ShowAppMenu(hwnd, pt, TPM_RIGHTBUTTON | TPM_WORKAREA, nullptr, false);
}

void ShowTitleBarMenu(HWND hwnd) {
    RECT rc{};
    GetWindowRect(g_app.hwndBtnMenu, &rc);
    TPMPARAMS tpm{sizeof(TPMPARAMS), rc};
    ShowAppMenu(hwnd, POINT{rc.left, rc.bottom + Sx(4)},
                TPM_LEFTALIGN | TPM_TOPALIGN | TPM_VERTICAL | TPM_WORKAREA | TPM_RIGHTBUTTON, &tpm, true);
}

LRESULT CALLBACK BtnSubclassProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    switch (msg) {
        case WM_LBUTTONDOWN:
            if (hwnd == g_app.hwndBtnMenu && (GetTickCount64() - g_app.menuClosedOnBtnMs < 250)) {
                g_app.menuClosedOnBtnMs = 0;
                return 0;
            }
            break;

        case WM_MOUSEMOVE:
            if (g_app.hoveredHwnd != hwnd) {
                HWND prev = g_app.hoveredHwnd;
                g_app.hoveredHwnd = hwnd;
                if (prev) InvalidateRect(prev, nullptr, FALSE);
                InvalidateRect(hwnd, nullptr, FALSE);
                TRACKMOUSEEVENT tme{sizeof(tme), TME_LEAVE, hwnd, 0};
                TrackMouseEvent(&tme);
            }
            break;

        case WM_MOUSELEAVE:
            if (g_app.hoveredHwnd == hwnd) {
                g_app.hoveredHwnd = nullptr;
                InvalidateRect(hwnd, nullptr, FALSE);
            }
            break;

        case WM_CAPTURECHANGED:
            if (g_app.hwndEdit && GetForegroundWindow() == g_app.hwndMain && !g_app.titleMenuOpen) {
                SetFocus(g_app.hwndEdit);
            }
            break;
    }
    return DefSubclassProc(hwnd, msg, wParam, lParam);
}

LRESULT CALLBACK EditSubclassProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    switch (msg) {
        case WM_SETFOCUS: {
            g_app.inputFocused = true;
            RECT rc = g_app.inputCardRc;
            InflateRect(&rc, Sx(5), Sx(5));
            InvalidateRect(g_app.hwndMain, &rc, FALSE);
            break;
        }

        case WM_KILLFOCUS: {
            g_app.inputFocused = false;
            RECT rc = g_app.inputCardRc;
            InflateRect(&rc, Sx(5), Sx(5));
            InvalidateRect(g_app.hwndMain, &rc, FALSE);
            break;
        }

        case WM_PASTE: {
            std::wstring text = sys::ReadTextFromClipboard(g_app.hwndMain);
            std::wstring clean;
            clean.reserve(text.size());
            for (wchar_t c : text) {
                if (c != L'\r' && c != L'\n') clean.push_back(c);
            }
            if (!clean.empty()) {
                g_app.justCommitted = false;
                SendMessageW(hwnd, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(clean.c_str()));
            }
            return 0;
        }

        case WM_SYSKEYDOWN:
            if ((wParam == 'A' || wParam == 'a') && (GetKeyState(VK_MENU) & 0x8000)) {
                InsertTokenAtCaret(L"ans");
                return 0;
            }
            break;

        case WM_SYSCHAR:
            if (wParam == 'A' || wParam == 'a') return 0; // Suppress Windows system beep on Alt+A
            break;

        case WM_KEYDOWN: {
            const bool isExtended = (lParam & (1LL << 24)) != 0;
            if (wParam == VK_RETURN) { OnCommit(); return 0; }
            if (wParam == VK_ESCAPE) {
                if (GetWindowTextLengthW(hwnd) > 0) {
                    SetEditTextProgrammatic(L"", false);
                    g_app.justCommitted = false; g_app.historyCursor = -1;
                    UpdateLivePreview();
                } else {
                    sys::HideAndRestoreFocus(g_app.hwndMain, g_app.settings.keepNumLockOn);
                }
                return 0;
            }
            if (wParam == VK_TAB) { InsertTokenAtCaret(L"ans"); return 0; }

            // Real arrow keys have KF_EXTENDED == 1; physical Numpad keys with NumLock OFF have KF_EXTENDED == 0.
            if (isExtended) {
                if (wParam == VK_UP)   { NavigateHistory(1);  return 0; }
                if (wParam == VK_DOWN) { NavigateHistory(-1); return 0; }
            } else {
                wchar_t numpadChar = 0;
                switch (wParam) {
                    case VK_INSERT: numpadChar = L'0'; break;
                    case VK_END:    numpadChar = L'1'; break;
                    case VK_DOWN:   numpadChar = L'2'; break;
                    case VK_NEXT:   numpadChar = L'3'; break;
                    case VK_LEFT:   numpadChar = L'4'; break;
                    case VK_CLEAR:  numpadChar = L'5'; break;
                    case VK_RIGHT:  numpadChar = L'6'; break;
                    case VK_HOME:   numpadChar = L'7'; break;
                    case VK_UP:     numpadChar = L'8'; break;
                    case VK_PRIOR:  numpadChar = L'9'; break;
                    case VK_DELETE: numpadChar = L'.'; break;
                    default: break;
                }
                if (numpadChar != 0) {
                    SendMessageW(hwnd, WM_CHAR, static_cast<WPARAM>(numpadChar), 0);
                    if (g_app.settings.keepNumLockOn) {
                        PostMessageW(g_app.hwndMain, sys::WM_APP_ENSURE_NUMLOCK, 0, 0);
                    }
                    return 0;
                }
            }
            break;
        }

        case WM_CHAR: {
            const wchar_t ch = static_cast<wchar_t>(wParam);
            if (ch == L'\r' || ch == L'\t' || ch == 0x1B) return 0;

            if (ch == L'\b') {
                CHARRANGE cr{};
                SendMessageW(hwnd, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&cr));
                if (cr.cpMin == cr.cpMax && cr.cpMin > 0) {
                    const std::wstring text = GetEditText();
                    if (cr.cpMin < static_cast<LONG>(text.size()) && text[cr.cpMin - 1] == L'(' && text[cr.cpMin] == L')') {
                        CHARRANGE pair{cr.cpMin - 1, cr.cpMin + 1};
                        SendMessageW(hwnd, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&pair));
                        SendMessageW(hwnd, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(L""));
                        return 0;
                    }
                }
                break;
            }

            if (g_app.justCommitted && ch < 128 && calc::CalcEngine::isContinuationOperator(static_cast<char>(ch))) {
                g_app.justCommitted = false;
                std::wstring expr = L"ans"; expr.push_back(ch);
                SetEditTextProgrammatic(expr, false);
                UpdateLivePreview();
                return 0;
            }

            if (ch == L'(') {
                g_app.justCommitted = false;
                CHARRANGE cr{};
                SendMessageW(hwnd, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&cr));
                if (cr.cpMax > cr.cpMin) {
                    const std::wstring wrapped = L"(" + GetEditText().substr(cr.cpMin, cr.cpMax - cr.cpMin) + L")";
                    SendMessageW(hwnd, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(wrapped.c_str()));
                } else {
                    SendMessageW(hwnd, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(L"()"));
                    CHARRANGE inside{cr.cpMin + 1, cr.cpMin + 1};
                    SendMessageW(hwnd, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&inside));
                }
                return 0;
            }

            if (ch == L')') {
                CHARRANGE cr{};
                SendMessageW(hwnd, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&cr));
                if (cr.cpMin == cr.cpMax) {
                    const std::wstring text = GetEditText();
                    if (cr.cpMin < static_cast<LONG>(text.size()) && text[cr.cpMin] == L')') {
                        CHARRANGE step{cr.cpMin + 1, cr.cpMin + 1};
                        SendMessageW(hwnd, EM_EXSETSEL, 0, reinterpret_cast<LPARAM>(&step));
                        HighlightMatchingBrackets();
                        return 0;
                    }
                }
            }
            break;
        }
    }
    return DefSubclassProc(hwnd, msg, wParam, lParam);
}

void DrawPreviewBar(const DRAWITEMSTRUCT* dis) {
    HDC hdc = dis->hDC;
    const RECT& rc = dis->rcItem;
    const int w = rc.right - rc.left;
    const int h = rc.bottom - rc.top;
    ScopedMemDc mem(hdc, w, h);
    if (!mem.valid()) return;
    HDC memDc = mem.dc();

    const bool hovered = (g_app.hoveredHwnd == dis->hwndItem);
    const bool pressed = (dis->itemState & ODS_SELECTED) != 0;
    const bool isErr   = (!g_app.showCopiedFlash && g_app.previewStat == calc::EvalStatus::Error);

    {
        Gdiplus::Graphics g(memDc);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.Clear(ToGpColor(g_app.theme.bg));

        if ((hovered || pressed) && !isErr) {
            Gdiplus::GraphicsPath path;
            AddRoundedRect(path, 0.5f, 0.5f, static_cast<float>(w) - 1.0f, static_cast<float>(h) - 1.0f, static_cast<float>(Sx(6)));
            Gdiplus::SolidBrush fill(ToGpColor(g_app.theme.hoverPill));
            g.FillPath(&fill, &path);
        }

        // Small left icon (hidden on error so full error text fits cleanly)
        if (!isErr) {
            const float iconX = static_cast<float>(Sx(8));
            const float iconY = (static_cast<float>(h) - static_cast<float>(Sx(12))) * 0.5f;
            const float s = static_cast<float>(Sx(1));
            if (g_app.showCopiedFlash) {
                Gdiplus::Pen pen(ToGpColor(g_app.theme.textOk), 1.6f * s);
                pen.SetStartCap(Gdiplus::LineCapRound);
                pen.SetEndCap(Gdiplus::LineCapRound);
                g.DrawLine(&pen, iconX + 1.0f * s, iconY + 6.5f * s, iconX + 4.5f * s, iconY + 10.0f * s);
                g.DrawLine(&pen, iconX + 4.5f * s, iconY + 10.0f * s, iconX + 11.0f * s, iconY + 2.5f * s);
            } else {
                const COLORREF ic = hovered ? g_app.theme.text : g_app.theme.textMuted;
                Gdiplus::Pen pen(ToGpColor(ic, hovered ? 220 : 170), 1.2f * s);
                g.DrawRectangle(&pen, iconX + 3.5f * s, iconY + 3.5f * s, 7.0f * s, 7.5f * s);
                g.DrawLine(&pen, iconX + 1.5f * s, iconY + 8.5f * s, iconX + 1.5f * s, iconY + 1.5f * s);
                g.DrawLine(&pen, iconX + 1.5f * s, iconY + 1.5f * s, iconX + 8.0f * s, iconY + 1.5f * s);
            }
        }
    }

    SetBkMode(memDc, TRANSPARENT);

    int rightStart = Sx(8);
    if (!isErr) {
        const wchar_t* hint = g_app.showCopiedFlash ? L"Скопировано" : L"Клик — копировать";
        mem.selectFont(g_app.fontSmall);
        RECT calcRc{0, 0, 0, h};
        DrawTextW(memDc, hint, -1, &calcRc, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_CALCRECT);
        const int leftX = Sx(21);
        RECT leftRc{leftX, 0, leftX + (calcRc.right - calcRc.left) + Sx(6), h};
        SetTextColor(memDc, g_app.showCopiedFlash ? g_app.theme.textOk : (hovered ? g_app.theme.text : g_app.theme.textMuted));
        DrawTextW(memDc, hint, -1, &leftRc, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP);
        rightStart = leftRc.right + Sx(6);
    }

    // Right preview value (guaranteed no overlap with left hint)
    RECT rightRc{std::min(rightStart, w - Sx(8)), 0, w - Sx(8), h};
    mem.selectFont(isErr ? g_app.fontUi : g_app.fontPreview);
    COLORREF valCol = g_app.theme.textMuted;
    if (g_app.showCopiedFlash || g_app.previewStat == calc::EvalStatus::Ok) valCol = g_app.theme.textOk;
    else if (g_app.previewStat == calc::EvalStatus::Error) valCol = g_app.theme.textErr;
    SetTextColor(memDc, valCol);
    DrawTextW(memDc, g_app.previewText.c_str(), -1, &rightRc, DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);

    mem.blitTo(hdc, rc.left, rc.top);
}

void DrawModernButton(const DRAWITEMSTRUCT* dis) {
    const int id = static_cast<int>(dis->CtlID);
    if (id == IDC_BTN_PREVIEW) {
        DrawPreviewBar(dis);
        return;
    }

    HDC hdc = dis->hDC;
    const RECT& rc = dis->rcItem;
    const int w = rc.right - rc.left;
    const int h = rc.bottom - rc.top;
    if (w <= 0 || h <= 0) return;

    const bool isTitleBtn = (id == IDC_BTN_TITLE_MENU || id == IDC_BTN_PIN || id == IDC_BTN_MIN || id == IDC_BTN_HIDE);
    const bool hovered    = (g_app.hoveredHwnd == dis->hwndItem);
    const bool pressed    = (dis->itemState & ODS_SELECTED) != 0;

    ScopedMemDc mem(hdc, w, h);
    if (!mem.valid()) return;
    HDC memDc = mem.dc();

    {
        Gdiplus::Graphics g(memDc);
        g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
        g.Clear(ToGpColor(isTitleBtn ? g_app.theme.titleBg : g_app.theme.bg));

        const float fw = static_cast<float>(w);
        const float fh = static_cast<float>(h);
        const float s  = static_cast<float>(Sx(1)) * 0.85f;

        if (isTitleBtn) {
            bool drawBg = false;
            COLORREF fillCol = g_app.theme.hoverPill;
            COLORREF iconCol = hovered ? g_app.theme.text : g_app.theme.textMuted;

            if (id == IDC_BTN_HIDE && (hovered || pressed)) {
                drawBg = true;
                fillCol = pressed ? RGB(185, 28, 28) : RGB(220, 38, 38);
                iconCol = RGB(255, 255, 255);
            } else if (id == IDC_BTN_PIN && g_app.settings.pinned) {
                drawBg = true;
                fillCol = g_app.theme.pinActiveBg;
                iconCol = g_app.theme.pinActiveFg;
            } else if (id == IDC_BTN_TITLE_MENU && g_app.titleMenuOpen) {
                drawBg = true;
                fillCol = g_app.theme.pinActiveBg;
                iconCol = g_app.theme.pinActiveFg;
            } else if (hovered || pressed) {
                drawBg = true;
                fillCol = g_app.theme.hoverPill;
            }

            if (drawBg) {
                Gdiplus::GraphicsPath path;
                AddRoundedRect(path, 0.5f, 0.5f, fw - 1.0f, fh - 1.0f, static_cast<float>(Sx(5)));
                Gdiplus::SolidBrush fill(ToGpColor(fillCol));
                g.FillPath(&fill, &path);
            }

            const float cx = fw * 0.5f;
            const float cy = fh * 0.5f;
            Gdiplus::Pen pen(ToGpColor(iconCol), 1.5f * s);
            pen.SetStartCap(Gdiplus::LineCapRound);
            pen.SetEndCap(Gdiplus::LineCapRound);
            pen.SetLineJoin(Gdiplus::LineJoinRound);

            if (id == IDC_BTN_TITLE_MENU) {
                const float r = 3.5f * s;
                Gdiplus::PointF pts[3] = {
                    {cx - r, cy - 1.5f * s},
                    {cx,     cy + 2.0f * s},
                    {cx + r, cy - 1.5f * s}
                };
                g.DrawLines(&pen, pts, 3);
            } else if (id == IDC_BTN_MIN) {
                g.DrawLine(&pen, cx - 4.5f * s, cy, cx + 4.5f * s, cy);
            } else if (id == IDC_BTN_HIDE) {
                const float r = 4.0f * s;
                g.DrawLine(&pen, cx - r, cy - r, cx + r, cy + r);
                g.DrawLine(&pen, cx + r, cy - r, cx - r, cy + r);
            } else if (id == IDC_BTN_PIN) {
                // Vertical Lucide-style pushpin icon
                g.DrawLine(&pen, cx - 3.2f * s, cy - 5.0f * s, cx + 3.2f * s, cy - 5.0f * s);
                Gdiplus::PointF body[4] = {
                    {cx - 2.2f * s, cy - 5.0f * s},
                    {cx + 2.2f * s, cy - 5.0f * s},
                    {cx + 4.0f * s, cy + 1.0f * s},
                    {cx - 4.0f * s, cy + 1.0f * s}
                };
                g.DrawPolygon(&pen, body, 4);
                g.DrawLine(&pen, cx, cy + 1.0f * s, cx, cy + 5.5f * s);
            }
        } else {
            bool isSci = false, isAccent = false, isAns = false;
            for (const auto& def : g_app.keyDefs) {
                if (def.id == id) {
                    isSci = def.isSci;
                    isAccent = def.isAccent;
                    isAns = def.isAns;
                    break;
                }
            }

            COLORREF bgCol     = g_app.theme.stdBg;
            COLORREF borderCol = g_app.theme.border;
            COLORREF textCol   = g_app.theme.text;

            if (isAccent) {
                bgCol     = pressed ? g_app.theme.accentPressed : (hovered ? g_app.theme.accentHover : g_app.theme.accentBg);
                borderCol = g_app.theme.accentHover;
                textCol   = RGB(255, 255, 255);
            } else if (isAns) {
                bgCol     = (hovered || pressed) ? g_app.theme.ansHover : g_app.theme.ansBg;
                borderCol = g_app.theme.ansBorder;
                textCol   = g_app.theme.ansText;
            } else if (isSci) {
                bgCol     = (hovered || pressed) ? g_app.theme.sciHover : g_app.theme.sciBg;
                borderCol = g_app.theme.border;
                textCol   = g_app.theme.text;
            } else {
                bgCol     = (hovered || pressed) ? g_app.theme.stdHover : g_app.theme.stdBg;
                borderCol = g_app.theme.border;
                textCol   = g_app.theme.text;
            }

            Gdiplus::GraphicsPath path;
            AddRoundedRect(path, 0.5f, 0.5f, fw - 1.5f, fh - 1.5f, static_cast<float>(Sx(6)));
            Gdiplus::SolidBrush fill(ToGpColor(bgCol));
            Gdiplus::Pen border(ToGpColor(borderCol), 1.0f);
            g.FillPath(&fill, &path);
            g.DrawPath(&border, &path);

            if (id == IDC_BTN_BACK) {
                const float cx = fw * 0.5f;
                const float cy = fh * 0.5f;
                Gdiplus::Pen pen(ToGpColor(textCol), 1.4f * s);
                pen.SetStartCap(Gdiplus::LineCapRound);
                pen.SetEndCap(Gdiplus::LineCapRound);
                pen.SetLineJoin(Gdiplus::LineJoinRound);
                Gdiplus::PointF body[5] = {
                    {cx - 7.5f * s, cy},
                    {cx - 3.0f * s, cy - 4.5f * s},
                    {cx + 7.0f * s, cy - 4.5f * s},
                    {cx + 7.0f * s, cy + 4.5f * s},
                    {cx - 3.0f * s, cy + 4.5f * s}
                };
                g.DrawPolygon(&pen, body, 5);
                g.DrawLine(&pen, cx - 0.5f * s, cy - 2.0f * s, cx + 3.5f * s, cy + 2.0f * s);
                g.DrawLine(&pen, cx + 3.5f * s, cy - 2.0f * s, cx - 0.5f * s, cy + 2.0f * s);
            } else {
                wchar_t label[32]{};
                GetWindowTextW(dis->hwndItem, label, 32);
                SetBkMode(memDc, TRANSPARENT);
                SetTextColor(memDc, textCol);
                mem.selectFont(isAns ? g_app.fontAns : (isSci ? g_app.fontSci : (isAccent ? g_app.fontPreview : g_app.fontStd)));
                RECT textRc{0, 0, w, h};
                DrawTextW(memDc, label, -1, &textRc, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
            }
        }
    }

    mem.blitTo(hdc, rc.left, rc.top);
}

void DrawHistoryItem(const DRAWITEMSTRUCT* dis) {
    if (dis->itemID == static_cast<UINT>(-1)) return;
    HDC hdc = dis->hDC;
    const RECT& rc = dis->rcItem;
    const bool selected = (dis->itemState & ODS_SELECTED) != 0;

    FillRect(hdc, &rc, selected ? g_app.hoverPillBrush.get() : g_app.historyBrush.get());

    // Subtle bottom divider
    HGDIOBJ oldPen = SelectObject(hdc, g_app.subtlePen.get());
    MoveToEx(hdc, rc.left + Sx(8), rc.bottom - 1, nullptr);
    LineTo(hdc, rc.right - Sx(8), rc.bottom - 1);
    SelectObject(hdc, oldPen);

    const int len = static_cast<int>(SendMessageW(dis->hwndItem, LB_GETTEXTLEN, dis->itemID, 0));
    if (len <= 0) return;
    std::wstring line(len + 1, L'\0');
    SendMessageW(dis->hwndItem, LB_GETTEXT, dis->itemID, reinterpret_cast<LPARAM>(line.data()));
    line.resize(len);

    std::wstring expr = line, res;
    if (const size_t tab = line.find(L'\t'); tab != std::wstring::npos) {
        expr = line.substr(0, tab);
        res  = line.substr(tab + 1);
    }

    SetBkMode(hdc, TRANSPARENT);
    const int padX = Sx(10);

    // Measure result width on the right
    HGDIOBJ oldFont = SelectObject(hdc, g_app.fontHistRes.get());
    SIZE resSize{};
    GetTextExtentPoint32W(hdc, res.c_str(), static_cast<int>(res.size()), &resSize);

    RECT resRc{rc.right - padX - resSize.cx - Sx(4), rc.top, rc.right - padX, rc.bottom - 1};
    SetTextColor(hdc, g_app.theme.text);
    DrawTextW(hdc, res.c_str(), -1, &resRc, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);

    RECT exprRc{rc.left + padX, rc.top, std::max(rc.left + padX, resRc.left - Sx(8)), rc.bottom - 1};
    SelectObject(hdc, g_app.fontHistExpr.get());
    SetTextColor(hdc, g_app.theme.textMuted);
    DrawTextW(hdc, expr.c_str(), -1, &exprRc, DT_LEFT | DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS);
    SelectObject(hdc, oldFont);
}

void CreateControls(HWND hwnd) {
    auto mkBtn = [&](const wchar_t* txt, int id) {
        HWND h = CreateWindowExW(0, L"BUTTON", txt, WS_CHILD | WS_VISIBLE | BS_OWNERDRAW,
                                 0, 0, 0, 0, hwnd, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), nullptr, nullptr);
        SetWindowSubclass(h, BtnSubclassProc, kBtnSubclassId, 0);
        return h;
    };

    g_app.hwndTitle = CreateWindowExW(0, L"STATIC", L"NumLock Calculator",
        WS_CHILD | WS_VISIBLE | SS_LEFT | SS_CENTERIMAGE, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_STATIC_TITLE)), nullptr, nullptr);
    g_app.hwndBtnMenu = mkBtn(L"", IDC_BTN_TITLE_MENU);
    g_app.hwndBtnPin  = mkBtn(L"", IDC_BTN_PIN);
    g_app.hwndBtnMin  = mkBtn(L"", IDC_BTN_MIN);
    g_app.hwndBtnHide = mkBtn(L"", IDC_BTN_HIDE);

    g_app.hwndEdit = CreateWindowExW(0, MSFTEDIT_CLASS, L"",
        WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_EDIT_INPUT)), nullptr, nullptr);
    g_app.isRichEdit = (g_app.hwndEdit != nullptr);
    if (!g_app.hwndEdit) {
        g_app.hwndEdit = CreateWindowExW(0, L"EDIT", L"",
            WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL, 0, 0, 0, 0, hwnd,
            reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_EDIT_INPUT)), nullptr, nullptr);
    }
    if (g_app.hwndEdit) {
        if (g_app.isRichEdit) {
            SendMessageW(g_app.hwndEdit, EM_SETEVENTMASK, 0, ENM_CHANGE | ENM_SELCHANGE);
        }
        SetWindowSubclass(g_app.hwndEdit, EditSubclassProc, kEditSubclassId, 0);
    }

    g_app.hwndPreview = mkBtn(L"", IDC_BTN_PREVIEW);

    g_app.hwndHistory = CreateWindowExW(0, L"LISTBOX", L"",
        WS_CHILD | WS_VSCROLL | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT | LBS_OWNERDRAWFIXED | LBS_HASSTRINGS,
        0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_LIST_HISTORY)), nullptr, nullptr);

    int nextId = IDC_KEY_BASE;
    auto addKey = [&](const wchar_t* lbl, const wchar_t* ins, int col, int row,
                      int span = 1, bool isSci = false, bool isAccent = false, bool isAns = false, int fixedId = 0) {
        g_app.keyDefs.push_back({fixedId ? fixedId : nextId++, lbl, ins, col, row, span, isSci, isAccent, isAns});
    };

    addKey(L"sin",  L"sin()",  0, 0, 1, true); addKey(L"cos",  L"cos()",  1, 0, 1, true); addKey(L"tan",  L"tan()",  2, 0, 1, true);
    addKey(L"asin", L"asin()", 0, 1, 1, true); addKey(L"acos", L"acos()", 1, 1, 1, true); addKey(L"atan", L"atan()", 2, 1, 1, true);
    addKey(L"ln",   L"ln()",   0, 2, 1, true); addKey(L"log",  L"log()",  1, 2, 1, true); addKey(L"sqrt", L"sqrt()", 2, 2, 1, true);
    addKey(L"x^y",  L"^",      0, 3, 1, true); addKey(L"x!",   L"!",      1, 3, 1, true); addKey(L"%",    L"%",      2, 3, 1, true);
    addKey(L"pi",   L"pi",     0, 4, 1, true); addKey(L"e",    L"e",      1, 4, 1, true); addKey(L"( )",  L"()",     2, 4, 1, true);

    addKey(L"Ans", L"ans",  0, 0, 1, false, false, true,  IDC_BTN_ANS);
    addKey(L"C",   nullptr, 1, 0, 1, false, false, false, IDC_BTN_CLEAR);
    addKey(L"⌫",   nullptr, 2, 0, 1, false, false, false, IDC_BTN_BACK);
    addKey(L"/",   L"/",    3, 0);
    addKey(L"7",   L"7",    0, 1); addKey(L"8", L"8", 1, 1); addKey(L"9", L"9", 2, 1); addKey(L"*", L"*", 3, 1);
    addKey(L"4",   L"4",    0, 2); addKey(L"5", L"5", 1, 2); addKey(L"6", L"6", 2, 2); addKey(L"-", L"-", 3, 2);
    addKey(L"1",   L"1",    0, 3); addKey(L"2", L"2", 1, 3); addKey(L"3", L"3", 2, 3); addKey(L"+", L"+", 3, 3);
    addKey(L"0",   L"0",    0, 4, 2); addKey(L".", L".", 2, 4); addKey(L"=", nullptr, 3, 4, 1, false, true);

    for (const auto& def : g_app.keyDefs) mkBtn(def.label, def.id);

    g_app.hwndTooltip = CreateWindowExW(WS_EX_TOPMOST, TOOLTIPS_CLASSW, nullptr,
        WS_POPUP | TTS_NOPREFIX | TTS_ALWAYSTIP, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT, CW_USEDEFAULT,
        hwnd, nullptr, nullptr, nullptr);
    auto addTip = [&](HWND target, const wchar_t* text) {
        TOOLINFOW ti{};
        ti.cbSize   = sizeof(ti);
        ti.uFlags   = TTF_IDISHWND | TTF_SUBCLASS;
        ti.hwnd     = hwnd;
        ti.uId      = reinterpret_cast<UINT_PTR>(target);
        ti.lpszText = const_cast<wchar_t*>(text);
        SendMessageW(g_app.hwndTooltip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&ti));
    };
    addTip(GetDlgItem(hwnd, IDC_BTN_ANS), L"Ans = 0  (Tab / Alt+A)");
    addTip(g_app.hwndBtnMenu, L"Меню настроек (как в трее)");
    addTip(g_app.hwndBtnPin,  L"Закреплён поверх окон");
    addTip(g_app.hwndBtnMin,  L"Свернуть в трей (NumLock)");
    addTip(g_app.hwndBtnHide, L"Скрыть в трей");
}

void SaveWindowPos() {
    RECT rc{};
    if (GetWindowRect(g_app.hwndMain, &rc)) { g_app.settings.posX = rc.left; g_app.settings.posY = rc.top; }
}

void PaintMainWindow(HWND hwnd) {
    PAINTSTRUCT ps{};
    HDC hdc = BeginPaint(hwnd, &ps);
    RECT rc{};
    GetClientRect(hwnd, &rc);
    const int w = rc.right - rc.left;
    const int h = rc.bottom - rc.top;
    ScopedMemDc mem(hdc, w, h);
    if (mem.valid()) {
        HDC memDc = mem.dc();

        {
            Gdiplus::Graphics g(memDc);
            g.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
            g.Clear(ToGpColor(g_app.theme.bg));

            // Titlebar fill + separator
            Gdiplus::SolidBrush tbBrush(ToGpColor(g_app.theme.titleBg));
            g.FillRectangle(&tbBrush, 0, 0, w, g_app.titleBarH);

            Gdiplus::Pen borderPen(ToGpColor(g_app.theme.border), 1.0f);
            g.DrawLine(&borderPen, 0, g_app.titleBarH, w, g_app.titleBarH);

            // Optional History Card
            if (g_app.settings.showHistory && g_app.historyCardRc.right > g_app.historyCardRc.left) {
                const auto& hr = g_app.historyCardRc;
                Gdiplus::GraphicsPath hp;
                AddRoundedRect(hp,
                    static_cast<float>(hr.left) + 0.5f,
                    static_cast<float>(hr.top) + 0.5f,
                    static_cast<float>(hr.right - hr.left) - 1.0f,
                    static_cast<float>(hr.bottom - hr.top) - 1.0f,
                    static_cast<float>(Sx(8)));
                Gdiplus::SolidBrush hFill(ToGpColor(g_app.theme.historyBg));
                g.FillPath(&hFill, &hp);
                g.DrawPath(&borderPen, &hp);
            }

            // Rounded Input Card (with blue focus ring when RichEdit is focused)
            if (g_app.inputCardRc.right > g_app.inputCardRc.left) {
                const auto& ir = g_app.inputCardRc;
                const float x = static_cast<float>(ir.left) + 0.5f;
                const float y = static_cast<float>(ir.top) + 0.5f;
                const float iw = static_cast<float>(ir.right - ir.left) - 1.0f;
                const float ih = static_cast<float>(ir.bottom - ir.top) - 1.0f;
                const float rad = static_cast<float>(Sx(8));

                if (g_app.inputFocused) {
                    Gdiplus::GraphicsPath ring;
                    AddRoundedRect(ring, x - 1.5f, y - 1.5f, iw + 3.0f, ih + 3.0f, rad + 1.5f);
                    Gdiplus::Pen ringPen(ToGpColor(g_app.theme.focusBorder, 55), 3.0f);
                    g.DrawPath(&ringPen, &ring);
                }

                Gdiplus::GraphicsPath ip;
                AddRoundedRect(ip, x, y, iw, ih, rad);
                Gdiplus::SolidBrush iFill(ToGpColor(g_app.theme.surface));
                g.FillPath(&iFill, &ip);

                Gdiplus::Pen iPen(ToGpColor(g_app.inputFocused ? g_app.theme.focusBorder : g_app.theme.border),
                                  g_app.inputFocused ? 1.5f : 1.0f);
                g.DrawPath(&iPen, &ip);
            }

            // Subtle outer 1px rounded window border
            Gdiplus::GraphicsPath outerPath;
            AddRoundedRect(outerPath, 0.5f, 0.5f, static_cast<float>(w) - 1.5f, static_cast<float>(h) - 1.5f,
                           g_app.hasDwmRound ? static_cast<float>(Sx(8)) : static_cast<float>(Sx(10)));
            Gdiplus::Pen outerPen(ToGpColor(g_app.theme.border), 1.0f);
            g.DrawPath(&outerPen, &outerPath);
        }

        // Empty history placeholder text
        if (g_app.settings.showHistory && g_app.engine.history().empty()) {
            SetBkMode(memDc, TRANSPARENT);
            SetTextColor(memDc, g_app.theme.textMuted);
            mem.selectFont(g_app.fontUi);
            RECT emptyRc = g_app.historyCardRc;
            DrawTextW(memDc, L"История пуста — нажмите Enter для записи расчёта", -1, &emptyRc,
                      DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        }

        mem.blitTo(hdc, 0, 0);
    }
    EndPaint(hwnd, &ps);
}

LRESULT CALLBACK MainWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    if (msg == g_app.wmTaskbarCreated && g_app.wmTaskbarCreated != 0) { BuildTrayIcon(hwnd); return 0; }

    switch (msg) {
        case WM_CREATE: {
            g_app.hwndMain = hwnd;
            g_app.dpi = GetDpiForWindow(hwnd);
            const DWORD cornerPref = DWMWCP_ROUND;
            g_app.hasDwmRound = SUCCEEDED(
                DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, &cornerPref, sizeof(cornerPref)));
            RecreateFonts(); CreateControls(hwnd); ApplyTheme(); ApplyLayout();
            UpdateAnsTooltip(); UpdatePinTooltip(); BuildTrayIcon(hwnd); UpdateTrayTooltip(hwnd);
            sys::InstallNumLockHook(hwnd);
            if (g_app.settings.keepNumLockOn) PostMessageW(hwnd, sys::WM_APP_ENSURE_NUMLOCK, 0, 0);
            return 0;
        }

        case WM_ACTIVATE: {
            const LRESULT res = DefWindowProcW(hwnd, msg, wParam, lParam);
            if (LOWORD(wParam) != WA_INACTIVE) {
                if (g_app.hwndEdit && !g_app.titleMenuOpen) {
                    SetFocus(g_app.hwndEdit);
                }
                if (g_app.settings.keepNumLockOn) {
                    PostMessageW(hwnd, sys::WM_APP_ENSURE_NUMLOCK, 0, 0);
                }
            }
            return res;
        }

        case sys::WM_APP_ENSURE_NUMLOCK:
            if (g_app.settings.keepNumLockOn) sys::EnsureNumLockOn();
            return 0;

        case WM_LBUTTONDOWN:
            if (g_app.hwndEdit) SetFocus(g_app.hwndEdit);
            return 0;

        case WM_NCHITTEST: {
            POINT pt{static_cast<short>(LOWORD(lParam)), static_cast<short>(HIWORD(lParam))};
            ScreenToClient(hwnd, &pt);
            if (pt.y >= 0 && pt.y < g_app.titleBarH) return HTCAPTION;
            return HTCLIENT;
        }

        case sys::WM_APP_TOGGLE:
            sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit, g_app.settings.pinned, g_app.settings.keepNumLockOn);
            if (IsWindowVisible(hwnd) && g_app.hwndEdit) {
                SetFocus(g_app.hwndEdit);
                SendMessageW(g_app.hwndEdit, EM_SETSEL, 0, -1);
            }
            return 0;
        case sys::WM_APP_TRAY:
            if (lParam == WM_LBUTTONUP) sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit, g_app.settings.pinned, g_app.settings.keepNumLockOn);
            else if (lParam == WM_RBUTTONUP) ShowTrayMenu(hwnd);
            return 0;

        case WM_DPICHANGED: {
            g_app.dpi = HIWORD(wParam);
            if (const auto* suggested = reinterpret_cast<const RECT*>(lParam)) {
                SetWindowPos(hwnd, nullptr, suggested->left, suggested->top, 0, 0,
                             SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            }
            RecreateFonts(); ApplyLayout();
            return 0;
        }
        case WM_SETTINGCHANGE:
            if (lParam && wcscmp(reinterpret_cast<const wchar_t*>(lParam), L"ImmersiveColorSet") == 0) ApplyTheme();
            return 0;

        case WM_MEASUREITEM: {
            auto* mis = reinterpret_cast<MEASUREITEMSTRUCT*>(lParam);
            if (mis && mis->CtlID == IDC_LIST_HISTORY) {
                mis->itemHeight = static_cast<UINT>(Sx(23));
                return TRUE;
            }
            break;
        }

        case WM_DRAWITEM: {
            const auto* dis = reinterpret_cast<const DRAWITEMSTRUCT*>(lParam);
            if (dis && dis->CtlID == IDC_LIST_HISTORY) {
                DrawHistoryItem(dis);
                return TRUE;
            }
            DrawModernButton(dis);
            return TRUE;
        }

        case WM_ERASEBKGND:
            return 1;

        case WM_PAINT:
            PaintMainWindow(hwnd);
            return 0;

        case WM_CTLCOLORSTATIC: {
            HDC hdc = reinterpret_cast<HDC>(wParam);
            SetBkColor(hdc, g_app.theme.titleBg);
            SetTextColor(hdc, g_app.theme.titleText);
            return reinterpret_cast<LRESULT>(g_app.titleBrush.get());
        }

        case WM_CTLCOLORLISTBOX: {
            HDC hdc = reinterpret_cast<HDC>(wParam);
            SetBkColor(hdc, g_app.theme.historyBg);
            SetTextColor(hdc, g_app.theme.text);
            return reinterpret_cast<LRESULT>(g_app.historyBrush.get());
        }

        case WM_NOTIFY:
            if (const auto* hdr = reinterpret_cast<const NMHDR*>(lParam); hdr && hdr->idFrom == IDC_EDIT_INPUT && hdr->code == EN_SELCHANGE)
                HighlightMatchingBrackets();
            return 0;

        case WM_TIMER:
            if (wParam == kCopiedTimerId) { KillTimer(hwnd, kCopiedTimerId); g_app.showCopiedFlash = false; UpdateLivePreview(); }
            return 0;

        case WM_MOVE: if (IsWindowVisible(hwnd)) SaveWindowPos(); return 0;
        case WM_EXITSIZEMOVE: if (IsWindowVisible(hwnd)) { SaveWindowPos(); sys::SaveSettings(g_app.settings); } return 0;

        case WM_COMMAND: {
            const int id = LOWORD(wParam), code = HIWORD(wParam);
            if (id == IDC_EDIT_INPUT && code == EN_CHANGE) {
                if (!g_app.suppressReset) { g_app.justCommitted = false; g_app.historyCursor = -1; }
                UpdateLivePreview(); return 0;
            }
            if (id == IDC_BTN_PREVIEW && code == BN_CLICKED) {
                if (!g_app.lastRawResult.empty()) {
                    sys::CopyTextToClipboard(hwnd, FormatForClipboard(g_app.lastRawResult));
                    g_app.showCopiedFlash = true;
                    InvalidateRect(g_app.hwndPreview, nullptr, FALSE);
                    SetTimer(hwnd, kCopiedTimerId, 950, nullptr);
                }
                SetFocus(g_app.hwndEdit); return 0;
            }
            if (id == IDC_LIST_HISTORY && (code == LBN_SELCHANGE || code == LBN_DBLCLK)) {
                const int sel = static_cast<int>(SendMessageW(g_app.hwndHistory, LB_GETCURSEL, 0, 0));
                const auto& hist = g_app.engine.history();
                if (sel >= 0 && sel < static_cast<int>(hist.size())) {
                    SetEditTextProgrammatic(sys::Utf8ToWide(hist[static_cast<size_t>(sel)].expression), false);
                    g_app.justCommitted = false; UpdateLivePreview(); SetFocus(g_app.hwndEdit);
                }
                return 0;
            }

            switch (id) {
                case IDC_BTN_TITLE_MENU:
                    ShowTitleBarMenu(hwnd);
                    SetFocus(g_app.hwndEdit);
                    return 0;
                case IDC_BTN_PIN:
                    g_app.settings.pinned = !g_app.settings.pinned;
                    ApplyPinnedState();
                    sys::SaveSettings(g_app.settings);
                    SetFocus(g_app.hwndEdit);
                    return 0;
                case IDC_BTN_MIN:
                case IDC_BTN_HIDE:
                    sys::HideAndRestoreFocus(hwnd, g_app.settings.keepNumLockOn);
                    return 0;
                case IDM_SHOW:                sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit, g_app.settings.pinned, g_app.settings.keepNumLockOn); return 0;
                case IDM_VIEW_COMPACT:        g_app.settings.viewMode = 0; ApplyLayout(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_VIEW_STANDARD:       g_app.settings.viewMode = 1; ApplyLayout(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_VIEW_SCI:            g_app.settings.viewMode = 2; ApplyLayout(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_ANGLE_DEG:           g_app.settings.angleMode = 0; g_app.engine.setAngleMode(calc::AngleMode::Deg);  UpdateLivePreview(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_ANGLE_RAD:           g_app.settings.angleMode = 1; g_app.engine.setAngleMode(calc::AngleMode::Rad);  UpdateLivePreview(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_ANGLE_GRAD:          g_app.settings.angleMode = 2; g_app.engine.setAngleMode(calc::AngleMode::Grad); UpdateLivePreview(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_THEME_SYSTEM:        g_app.settings.themeMode = 0; ApplyTheme(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_THEME_LIGHT:         g_app.settings.themeMode = 1; ApplyTheme(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_THEME_DARK:          g_app.settings.themeMode = 2; ApplyTheme(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_HOTKEY_NUMLOCK:      g_app.settings.hotkeyMode = 0; sys::SetHotkeyMode(0); UpdateTrayTooltip(hwnd); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_HOTKEY_SCROLLLOCK:   g_app.settings.hotkeyMode = 1; sys::SetHotkeyMode(1); UpdateTrayTooltip(hwnd); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_HOTKEY_PAUSE:        g_app.settings.hotkeyMode = 2; sys::SetHotkeyMode(2); UpdateTrayTooltip(hwnd); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_HOTKEY_CTRLALTSPACE: g_app.settings.hotkeyMode = 3; sys::SetHotkeyMode(3); UpdateTrayTooltip(hwnd); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_HOTKEY_F9:           g_app.settings.hotkeyMode = 4; sys::SetHotkeyMode(4); UpdateTrayTooltip(hwnd); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_TOGGLE_HISTORY:      g_app.settings.showHistory = !g_app.settings.showHistory; ApplyLayout(); sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_COPY_ON_ENTER:       g_app.settings.copyOnEnter = !g_app.settings.copyOnEnter; sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_COPY_WITH_COMMA:     g_app.settings.copyWithComma = !g_app.settings.copyWithComma; sys::SaveSettings(g_app.settings); SetFocus(g_app.hwndEdit); return 0;
                case IDM_KEEP_NUMLOCK_ON:
                    g_app.settings.keepNumLockOn = !g_app.settings.keepNumLockOn;
                    sys::SaveSettings(g_app.settings);
                    if (g_app.settings.keepNumLockOn) PostMessageW(hwnd, sys::WM_APP_ENSURE_NUMLOCK, 0, 0);
                    SetFocus(g_app.hwndEdit);
                    return 0;
                case IDM_AUTOSTART:           sys::SetAutoStartEnabled(!sys::IsAutoStartEnabled()); SetFocus(g_app.hwndEdit); return 0;
                case IDM_EXIT:                g_app.reallyQuit = true; DestroyWindow(hwnd); return 0;
            }

            for (const auto& def : g_app.keyDefs) {
                if (def.id != id) continue;
                if (def.id == IDC_BTN_CLEAR) {
                    SetEditTextProgrammatic(L"", false); g_app.justCommitted = false; UpdateLivePreview(); SetFocus(g_app.hwndEdit);
                } else if (def.id == IDC_BTN_BACK) {
                    SetFocus(g_app.hwndEdit); SendMessageW(g_app.hwndEdit, WM_CHAR, VK_BACK, 0);
                } else if (!def.insert) {
                    OnCommit(); SetFocus(g_app.hwndEdit);
                } else {
                    const std::wstring ins = def.insert;
                    if (g_app.justCommitted && ins.size() == 1 && ins[0] < 128 &&
                        calc::CalcEngine::isContinuationOperator(static_cast<char>(ins[0]))) {
                        g_app.justCommitted = false;
                        g_app.historyCursor = -1;
                        SetEditTextProgrammatic(L"ans" + ins, false);
                        UpdateLivePreview();
                        SetFocus(g_app.hwndEdit);
                    } else {
                        InsertTokenAtCaret(ins.c_str(), ins.size() >= 2 && ins.substr(ins.size() - 2) == L"()");
                    }
                }
                return 0;
            }
            return 0;
        }

        case WM_ENDSESSION:
            if (wParam) { SaveWindowPos(); sys::SaveSettings(g_app.settings); }
            return 0;

        case WM_CLOSE:
            if (!g_app.reallyQuit) { sys::HideAndRestoreFocus(hwnd, g_app.settings.keepNumLockOn); return 0; }
            DestroyWindow(hwnd); return 0;

        case WM_DESTROY:
            SaveWindowPos(); sys::SaveSettings(g_app.settings); sys::UninstallNumLockHook(); RemoveTrayIcon(hwnd);
            g_app.releaseGdi();
            PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(hwnd, msg, wParam, lParam);
}

} // namespace

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE, PWSTR cmdLine, int) {
    HANDLE hMutex = CreateMutexW(nullptr, TRUE, kMutexName);
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        if (HWND existing = FindWindowW(kWindowClass, nullptr)) PostMessageW(existing, sys::WM_APP_TOGGLE, 0, 0);
        if (hMutex) CloseHandle(hMutex);
        return 0;
    }

    Gdiplus::GdiplusStartupInput gdipInput;
    ULONG_PTR gdipToken = 0;
    Gdiplus::GdiplusStartup(&gdipToken, &gdipInput, nullptr);

    const bool startInTray = (cmdLine && wcsstr(cmdLine, L"--tray") != nullptr);
    INITCOMMONCONTROLSEX icc{sizeof(icc), ICC_WIN95_CLASSES | ICC_STANDARD_CLASSES};
    InitCommonControlsEx(&icc);
    LoadLibraryW(L"msftedit.dll");
    LoadEmbeddedFonts(hInst);

    g_app.settings = sys::LoadSettings();
    sys::SetHotkeyMode(g_app.settings.hotkeyMode);
    g_app.engine.setAngleMode(static_cast<calc::AngleMode>(std::clamp(g_app.settings.angleMode, 0, 2)));
    g_app.wmTaskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");

    WNDCLASSEXW wc{};
    wc.cbSize        = sizeof(wc);
    wc.style         = CS_DROPSHADOW;
    wc.lpfnWndProc   = MainWndProc;
    wc.hInstance     = hInst;
    wc.hIcon         = reinterpret_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(IDI_APP_ICON), IMAGE_ICON, 32, 32, LR_DEFAULTCOLOR | LR_SHARED));
    wc.hIconSm       = reinterpret_cast<HICON>(LoadImageW(hInst, MAKEINTRESOURCEW(IDI_APP_ICON), IMAGE_ICON, 16, 16, LR_DEFAULTCOLOR | LR_SHARED));
    wc.hCursor       = LoadCursorW(nullptr, IDC_ARROW);
    wc.lpszClassName = kWindowClass;
    RegisterClassExW(&wc);

    const DWORD exStyle = WS_EX_TOOLWINDOW | (g_app.settings.pinned ? WS_EX_TOPMOST : 0);
    HWND hwnd = CreateWindowExW(exStyle, kWindowClass, L"NumLock Calculator",
        WS_POPUP | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, 480, 420, nullptr, nullptr, hInst, nullptr);

    RECT rc{}; GetWindowRect(hwnd, &rc);
    sys::PositionOnActiveMonitor(hwnd, rc.right - rc.left, rc.bottom - rc.top,
                                 g_app.settings.posX, g_app.settings.posY, g_app.settings.pinned);

    if (!startInTray) { sys::SaveForegroundIfExternal(hwnd); ShowWindow(hwnd, SW_SHOW); SetFocus(g_app.hwndEdit); }

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }

    UnloadEmbeddedFonts();
    Gdiplus::GdiplusShutdown(gdipToken);
    if (hMutex) CloseHandle(hMutex);
    return static_cast<int>(msg.wParam);
}
