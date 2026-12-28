export interface CppSourceFile {
  path: string;
  label: string;
  summary: string;
  language: 'cmake' | 'xml' | 'rc' | 'cpp' | 'md';
  content: string;
}

export const CPP_PROJECT_FILES: CppSourceFile[] = [
  {
    path: 'CMakeLists.txt',
    label: 'CMakeLists.txt',
    summary: 'Сборка C++20 со статическим CRT (/MT) в один портативный exe',
    language: 'cmake',
    content: `cmake_minimum_required(VERSION 3.20)
project(NumLockCalc LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Статический CRT -> один портативный exe без VC++ Redistributable
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_executable(NumLockCalc WIN32
    src/main.cpp
    src/core/calc_engine.cpp
    src/platform/system.cpp
    res/app.rc
)

target_include_directories(NumLockCalc PRIVATE src)

target_compile_definitions(NumLockCalc PRIVATE
    UNICODE
    _UNICODE
    WIN32_LEAN_AND_MEAN
    NOMINMAX
)

if(MSVC)
    target_compile_options(NumLockCalc PRIVATE /utf-8 /W4)
    # Манифест уже встроен через res/app.rc
    target_link_options(NumLockCalc PRIVATE /MANIFEST:NO)
endif()

target_link_libraries(NumLockCalc PRIVATE
    comctl32
    dwmapi
    shell32
    user32
    gdi32
    advapi32
)
`,
  },
  {
    path: 'res/app.manifest',
    label: 'res/app.manifest',
    summary: 'Common Controls v6 и честный Per-Monitor DPI v2',
    language: 'xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency>
    <dependentAssembly>
      <assemblyIdentity
          type="win32"
          name="Microsoft.Windows.Common-Controls"
          version="6.0.0.0"
          processorArchitecture="*"
          publicKeyToken="6595b64144ccf1df"
          language="*"/>
    </dependentAssembly>
  </dependency>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
    </windowsSettings>
  </application>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
    </application>
  </compatibility>
</assembly>
`,
  },
  {
    path: 'res/app.rc',
    label: 'res/app.rc',
    summary: 'Встраивание манифеста внутрь исполняемого файла',
    language: 'rc',
    content: `#include <windows.h>

// Встраиваем app.manifest внутрь exe (ID=1, RT_MANIFEST=24)
1 24 "app.manifest"
`,
  },
  {
    path: 'src/core/calc_engine.h',
    label: 'src/core/calc_engine.h',
    summary: 'Чистое C++20 ядро без windows.h: preview, commit, ans, история',
    language: 'cpp',
    content: `#pragma once

#include <string>
#include <string_view>
#include <vector>

namespace calc {

enum class AngleMode {
    Deg,
    Rad,
    Grad
};

enum class EvalStatus {
    Ok,
    Empty,      // пустая строка
    Incomplete, // выражение ещё не дописано (например "10 +" или "sin(30")
    Error       // реальная ошибка (деление на 0, неизвестная функция и т.п.)
};

struct EvalResult {
    EvalStatus  status = EvalStatus::Empty;
    double      value  = 0.0;
    std::string formatted;
    std::string error;

    bool ok() const { return status == EvalStatus::Ok; }
};

struct HistoryItem {
    std::string expression;
    double      result = 0.0;
    std::string formatted;
};

class CalcEngine {
public:
    // Живой предпросмотр: не меняет ans и не пишет в историю
    EvalResult preview(std::string_view expr) const;

    // Выполнение по Enter: при успехе обновляет ans и добавляет запись в историю
    EvalResult commit(std::string_view expr);

    double ans() const { return ans_; }
    void   setAns(double value) { ans_ = (value == 0.0 ? 0.0 : value); }

    AngleMode angleMode() const { return angleMode_; }
    void      setAngleMode(AngleMode mode) { angleMode_ = mode; }

    const std::vector<HistoryItem>& history() const { return history_; }
    void clearHistory() { history_.clear(); }
    void setMaxHistory(size_t maxItems) { maxHistory_ = maxItems; }

    static std::string formatNumber(double value);

    // Хелпер для UI (как в Casio): продолжение вычисления бинарным оператором
    static bool isContinuationOperator(char ch) {
        return ch == '+' || ch == '-' || ch == '*' || ch == '/' || ch == '^';
    }

private:
    double                   ans_        = 0.0;
    AngleMode                angleMode_  = AngleMode::Deg;
    size_t                   maxHistory_ = 100;
    std::vector<HistoryItem> history_;
};

} // namespace calc
`,
  },
  {
    path: 'src/core/calc_engine.cpp',
    label: 'src/core/calc_engine.cpp',
    summary: 'Рекурсивный парсер: тригонометрия, степени, факториал, проценты, ans',
    language: 'cpp',
    content: `#include "calc_engine.h"

#include <algorithm>
#include <cctype>
#include <charconv>
#include <cmath>
#include <format>
#include <numbers>
#include <stdexcept>

namespace calc {
namespace {

enum class TokenType {
    Number,
    Ident,
    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    Bang,
    Percent,
    LParen,
    RParen,
    Semicolon,
    End
};

struct Token {
    TokenType   type   = TokenType::End;
    double      number = 0.0;
    std::string text;
};

struct ParseError : std::runtime_error {
    bool incomplete;
    ParseError(const std::string& msg, bool inc = false)
        : std::runtime_error(msg), incomplete(inc) {}
};

std::string toLowerAscii(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

std::vector<Token> tokenize(std::string_view input) {
    std::vector<Token> tokens;
    size_t i = 0;

    while (i < input.size()) {
        const unsigned char ch = static_cast<unsigned char>(input[i]);

        if (std::isspace(ch)) {
            ++i;
            continue;
        }

        if (std::isdigit(ch) || ch == '.' || ch == ',') {
            std::string numStr;
            bool hasDot = false;
            bool hasDigit = false;

            while (i < input.size()) {
                const char c = input[i];
                if (std::isdigit(static_cast<unsigned char>(c))) {
                    hasDigit = true;
                    numStr.push_back(c);
                    ++i;
                } else if ((c == '.' || c == ',') && !hasDot) {
                    hasDot = true;
                    numStr.push_back('.');
                    ++i;
                } else {
                    break;
                }
            }

            if (!hasDigit) {
                throw ParseError("Ожидалась цифра", true);
            }

            if (i < input.size() && (input[i] == 'e' || input[i] == 'E')) {
                size_t j = i + 1;
                if (j < input.size() && (input[j] == '+' || input[j] == '-')) {
                    ++j;
                }
                if (j < input.size() && std::isdigit(static_cast<unsigned char>(input[j]))) {
                    numStr.push_back('e');
                    ++i;
                    if (input[i] == '+' || input[i] == '-') {
                        numStr.push_back(input[i++]);
                    }
                    while (i < input.size() && std::isdigit(static_cast<unsigned char>(input[i]))) {
                        numStr.push_back(input[i++]);
                    }
                }
            }

            double val = 0.0;
            const char* begin = numStr.data();
            const char* end   = begin + numStr.size();
            auto [ptr, ec] = std::from_chars(begin, end, val);
            if (ec != std::errc{} || ptr != end) {
                throw ParseError("Некорректное число");
            }

            tokens.push_back({TokenType::Number, val, {}});
            continue;
        }

        if (std::isalpha(ch) || ch == '_') {
            const size_t start = i;
            while (i < input.size()) {
                const unsigned char c = static_cast<unsigned char>(input[i]);
                if (std::isalnum(c) || c == '_') ++i;
                else break;
            }
            tokens.push_back({TokenType::Ident, 0.0, toLowerAscii(std::string(input.substr(start, i - start)))});
            continue;
        }

        switch (input[i]) {
            case '+': tokens.push_back({TokenType::Plus});      break;
            case '-': tokens.push_back({TokenType::Minus});     break;
            case '*': tokens.push_back({TokenType::Star});      break;
            case '/': tokens.push_back({TokenType::Slash});     break;
            case '^': tokens.push_back({TokenType::Caret});     break;
            case '!': tokens.push_back({TokenType::Bang});      break;
            case '%': tokens.push_back({TokenType::Percent});   break;
            case '(': tokens.push_back({TokenType::LParen});    break;
            case ')': tokens.push_back({TokenType::RParen});    break;
            case ';': tokens.push_back({TokenType::Semicolon}); break;
            default:
                throw ParseError(std::string("Недопустимый символ: '") + input[i] + "'");
        }
        ++i;
    }

    tokens.push_back({TokenType::End});
    return tokens;
}

double toRadians(double x, AngleMode mode) {
    switch (mode) {
        case AngleMode::Deg:  return x * (std::numbers::pi / 180.0);
        case AngleMode::Grad: return x * (std::numbers::pi / 200.0);
        case AngleMode::Rad:  return x;
    }
    return x;
}

double fromRadians(double r, AngleMode mode) {
    switch (mode) {
        case AngleMode::Deg:  return r * (180.0 / std::numbers::pi);
        case AngleMode::Grad: return r * (200.0 / std::numbers::pi);
        case AngleMode::Rad:  return r;
    }
    return r;
}

double snapZero(double v) {
    return (std::abs(v) < 1e-15) ? 0.0 : v;
}

double calcFactorial(double x) {
    if (x < 0.0 || std::abs(x - std::round(x)) > 1e-12) {
        throw ParseError("Факториал определён только для целых >= 0");
    }
    const int n = static_cast<int>(std::round(x));
    if (n > 170) {
        throw ParseError("Переполнение факториала (макс. 170!)");
    }
    double res = 1.0;
    for (int k = 2; k <= n; ++k) res *= static_cast<double>(k);
    return res;
}

double clampUnitForInverseTrig(double x) {
    if (x > 1.0 && x < 1.0 + 1e-15) return 1.0;
    if (x < -1.0 && x > -1.0 - 1e-15) return -1.0;
    return x;
}

struct TermValue {
    double value     = 0.0;
    bool   isPercent = false;
};

class Parser {
public:
    Parser(const std::vector<Token>& tokens, double ans, AngleMode mode)
        : tokens_(tokens), ans_(ans), mode_(mode) {}

    double parse() {
        const double result = parseAddSub();
        if (peek().type != TokenType::End) {
            throw ParseError("Лишние символы в конце выражения");
        }
        if (!std::isfinite(result)) {
            throw ParseError("Результат не является конечным числом");
        }
        return (result == 0.0) ? 0.0 : result;
    }

private:
    const std::vector<Token>& tokens_;
    size_t    pos_  = 0;
    double    ans_  = 0.0;
    AngleMode mode_ = AngleMode::Deg;

    const Token& peek() const { return tokens_[pos_]; }
    const Token& prev() const { return tokens_[pos_ - 1]; }
    const Token& consume()    { return tokens_[pos_++]; }

    bool isKnownFunction(const std::string& name) const {
        static const char* const funcs[] = {
            "sin", "cos", "tan", "tg",
            "asin", "acos", "atan", "ctg",
            "sinh", "cosh", "tanh",
            "sqrt", "cbrt", "ln", "log", "log2", "exp",
            "abs", "floor", "ceil", "round",
            "pow", "mod"
        };
        for (const char* f : funcs) {
            if (name == f) return true;
        }
        return false;
    }

    double callFunction(const std::string& name, const std::vector<double>& args) const {
        auto requireArgs = [&](size_t count) {
            if (args.size() != count) {
                throw ParseError("Неверное число аргументов для " + name);
            }
        };

        if (name == "log") {
            if (args.size() == 1) {
                if (args[0] <= 0.0) throw ParseError("Аргумент log должен быть > 0");
                return std::log10(args[0]);
            }
            if (args.size() == 2) {
                if (args[0] <= 0.0 || args[1] <= 0.0 || args[1] == 1.0) {
                    throw ParseError("Недопустимые аргументы log(x; основание)");
                }
                return std::log(args[0]) / std::log(args[1]);
            }
            throw ParseError("log принимает 1 или 2 аргумента");
        }

        if (name == "pow") {
            requireArgs(2);
            return std::pow(args[0], args[1]);
        }
        if (name == "mod") {
            requireArgs(2);
            if (args[1] == 0.0) throw ParseError("Деление на ноль");
            return std::fmod(args[0], args[1]);
        }

        requireArgs(1);
        const double x = args[0];

        if (name == "sin")  return snapZero(std::sin(toRadians(x, mode_)));
        if (name == "cos")  return snapZero(std::cos(toRadians(x, mode_)));
        if (name == "tan" || name == "tg") {
            const double r = toRadians(x, mode_);
            const double c = std::cos(r);
            if (std::abs(c) < 1e-15) throw ParseError("Тангенс не определён");
            return snapZero(std::sin(r) / c);
        }
        if (name == "ctg") {
            const double r = toRadians(x, mode_);
            const double s = std::sin(r);
            if (std::abs(s) < 1e-15) throw ParseError("Котангенс не определён");
            return snapZero(std::cos(r) / s);
        }
        if (name == "asin") {
            const double v = clampUnitForInverseTrig(x);
            if (v < -1.0 || v > 1.0) throw ParseError("Аргумент asin вне [-1; 1]");
            return fromRadians(std::asin(v), mode_);
        }
        if (name == "acos") {
            const double v = clampUnitForInverseTrig(x);
            if (v < -1.0 || v > 1.0) throw ParseError("Аргумент acos вне [-1; 1]");
            return fromRadians(std::acos(v), mode_);
        }
        if (name == "atan") return fromRadians(std::atan(x), mode_);

        if (name == "sinh") return std::sinh(x);
        if (name == "cosh") return std::cosh(x);
        if (name == "tanh") return std::tanh(x);

        if (name == "sqrt") {
            if (x < 0.0) throw ParseError("Корень из отрицательного числа");
            return std::sqrt(x);
        }
        if (name == "cbrt") return std::cbrt(x);
        if (name == "ln") {
            if (x <= 0.0) throw ParseError("Аргумент ln должен быть > 0");
            return std::log(x);
        }
        if (name == "log2") {
            if (x <= 0.0) throw ParseError("Аргумент log2 должен быть > 0");
            return std::log2(x);
        }
        if (name == "exp")   return std::exp(x);
        if (name == "abs")   return std::abs(x);
        if (name == "floor") return std::floor(x);
        if (name == "ceil")  return std::ceil(x);
        if (name == "round") return std::round(x);

        throw ParseError("Неизвестная функция: " + name);
    }

    bool canStartImplicitMul() const {
        if (pos_ == 0) return false;
        const TokenType next = peek().type;
        const TokenType last = prev().type;

        if (next == TokenType::Number) {
            return last == TokenType::RParen ||
                   last == TokenType::Bang   ||
                   last == TokenType::Percent;
        }
        return next == TokenType::Ident || next == TokenType::LParen;
    }

    double parseAddSub() {
        double left = parseMulDiv().value;

        while (peek().type == TokenType::Plus || peek().type == TokenType::Minus) {
            const TokenType op = consume().type;
            const TermValue right = parseMulDiv();
            const double delta = right.isPercent ? (left * right.value) : right.value;
            left = (op == TokenType::Plus) ? (left + delta) : (left - delta);
        }
        return left;
    }

    TermValue parseMulDiv() {
        TermValue acc = parseUnary();

        while (true) {
            if (peek().type == TokenType::Star) {
                consume();
                acc.value *= parseUnary().value;
                acc.isPercent = false;
            } else if (peek().type == TokenType::Slash) {
                consume();
                const double rhs = parseUnary().value;
                if (rhs == 0.0) throw ParseError("Деление на ноль");
                acc.value /= rhs;
                acc.isPercent = false;
            } else if (canStartImplicitMul()) {
                acc.value *= parseUnary().value;
                acc.isPercent = false;
            } else {
                break;
            }
        }
        return acc;
    }

    TermValue parseUnary() {
        if (peek().type == TokenType::Plus) {
            consume();
            return parseUnary();
        }
        if (peek().type == TokenType::Minus) {
            consume();
            TermValue v = parseUnary();
            v.value = -v.value;
            return v;
        }
        return parsePower();
    }

    TermValue parsePower() {
        TermValue base = parsePostfix();
        if (peek().type == TokenType::Caret) {
            consume();
            const double exp = parseUnary().value;
            base.value = std::pow(base.value, exp);
            base.isPercent = false;
        }
        return base;
    }

    TermValue parsePostfix() {
        TermValue val = parsePrimary();
        while (peek().type == TokenType::Bang || peek().type == TokenType::Percent) {
            const TokenType op = consume().type;
            if (op == TokenType::Bang) {
                val.value = calcFactorial(val.value);
                val.isPercent = false;
            } else {
                val.value /= 100.0;
                val.isPercent = true;
            }
        }
        return val;
    }

    TermValue parsePrimary() {
        const Token& tok = peek();

        if (tok.type == TokenType::End) {
            throw ParseError("Ожидалось число или выражение", true);
        }

        if (tok.type == TokenType::Number) {
            consume();
            return {tok.number, false};
        }

        if (tok.type == TokenType::Ident) {
            const std::string name = consume().text;

            if (name == "ans") return {ans_, false};
            if (name == "pi")  return {std::numbers::pi, false};
            if (name == "e")   return {std::numbers::e, false};

            if (isKnownFunction(name)) {
                if (peek().type != TokenType::LParen) {
                    throw ParseError("Ожидалась '(' после " + name, peek().type == TokenType::End);
                }
                consume();

                std::vector<double> args;
                if (peek().type == TokenType::End) {
                    throw ParseError("Ожидался аргумент функции " + name, true);
                }
                if (peek().type != TokenType::RParen) {
                    args.push_back(parseAddSub());
                    while (peek().type == TokenType::Semicolon) {
                        consume();
                        args.push_back(parseAddSub());
                    }
                }
                if (peek().type != TokenType::RParen) {
                    throw ParseError("Ожидалась закрывающая ')'", peek().type == TokenType::End);
                }
                consume();
                return {callFunction(name, args), false};
            }

            throw ParseError("Неизвестное имя: " + name);
        }

        if (tok.type == TokenType::LParen) {
            consume();
            const double val = parseAddSub();
            if (peek().type != TokenType::RParen) {
                throw ParseError("Ожидалась закрывающая ')'", peek().type == TokenType::End);
            }
            consume();
            return {val, false};
        }

        throw ParseError("Неожиданный символ в выражении");
    }
};

bool isOnlyWhitespace(std::string_view sv) {
    return std::all_of(sv.begin(), sv.end(), [](unsigned char c) {
        return std::isspace(c);
    });
}

} // namespace

std::string CalcEngine::formatNumber(double value) {
    if (value == 0.0) return "0";
    return std::format("{:.12g}", value);
}

EvalResult CalcEngine::preview(std::string_view expr) const {
    if (isOnlyWhitespace(expr)) {
        return {EvalStatus::Empty, 0.0, {}, {}};
    }

    try {
        const auto tokens = tokenize(expr);
        Parser parser(tokens, ans_, angleMode_);
        const double val = parser.parse();
        return {EvalStatus::Ok, val, formatNumber(val), {}};
    } catch (const ParseError& e) {
        return {
            e.incomplete ? EvalStatus::Incomplete : EvalStatus::Error,
            0.0,
            {},
            e.what()
        };
    }
}

EvalResult CalcEngine::commit(std::string_view expr) {
    EvalResult res = preview(expr);
    if (res.ok()) {
        ans_ = res.value;
        history_.push_back({std::string(expr), res.value, res.formatted});
        if (maxHistory_ > 0 && history_.size() > maxHistory_) {
            history_.erase(history_.begin());
        }
    }
    return res;
}

} // namespace calc
`,
  },
  {
    path: 'src/platform/system.h',
    label: 'src/platform/system.h',
    summary: 'Платформенный слой Win32: хук NumLock, фокус, автозапуск, INI',
    language: 'cpp',
    content: `#pragma once

#include <windows.h>
#include <string>

namespace sys {

constexpr UINT WM_APP_TOGGLE = WM_APP + 1;
constexpr UINT WM_APP_TRAY   = WM_APP + 2;

std::string  WideToUtf8(const std::wstring& s);
std::wstring Utf8ToWide(const std::string& s);
std::wstring GetExePath();
std::wstring GetConfigPath();

bool IsSystemDarkMode();
bool CopyTextToClipboard(HWND owner, const std::wstring& text);

// Низкоуровневый хук NumLock (Shift+NumLock пропускает штатно)
bool InstallNumLockHook(HWND targetWnd);
void UninstallNumLockHook();

// Показ/скрытие поверх всех окон с сохранением и возвратом фокуса
void ToggleWindowWithFocus(HWND mainWnd, HWND focusWnd);
void HideAndRestoreFocus(HWND mainWnd);
void SaveForegroundIfExternal(HWND mainWnd);
void PositionOnActiveMonitor(HWND mainWnd, int w, int h, int savedX, int savedY);

// Автозапуск в HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run
bool IsAutoStartEnabled();
bool SetAutoStartEnabled(bool enable);

// Портативные настройки (INI рядом с exe или fallback в %APPDATA%)
struct Settings {
    int  viewMode    = 1;     // 0=Compact, 1=Standard, 2=Scientific
    int  angleMode   = 0;     // 0=Deg, 1=Rad, 2=Grad
    int  themeMode   = 0;     // 0=System, 1=Light, 2=Dark
    bool showHistory = false;
    bool copyOnEnter = false;
    int  posX        = CW_USEDEFAULT;
    int  posY        = CW_USEDEFAULT;
};

Settings LoadSettings();
void     SaveSettings(const Settings& s);

} // namespace sys
`,
  },
  {
    path: 'src/platform/system.cpp',
    label: 'src/platform/system.cpp',
    summary: 'WH_KEYBOARD_LL, AttachThreadInput, HKCU Run, портативный конфиг',
    language: 'cpp',
    content: `#include "platform/system.h"

#include <filesystem>

namespace sys {
namespace {

constexpr wchar_t kRunKeyPath[]   = L"Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run";
constexpr wchar_t kRunValueName[] = L"NumLockCalc";

HHOOK g_hook              = nullptr;
HWND  g_hookTarget        = nullptr;
bool  g_swallowingNumLock = false;
bool  g_numLockHeld       = false;
HWND  g_prevForeground    = nullptr;

LRESULT CALLBACK LowLevelKeyboardProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HC_ACTION) {
        const auto* kb = reinterpret_cast<const KBDLLHOOKSTRUCT*>(lParam);
        if (kb->vkCode == VK_NUMLOCK && !(kb->flags & LLKHF_INJECTED)) {
            const bool isDown = (wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN);
            const bool isUp   = (wParam == WM_KEYUP   || wParam == WM_SYSKEYUP);

            if (isDown) {
                const bool shiftDown = (GetAsyncKeyState(VK_SHIFT) & 0x8000) != 0;
                if (!shiftDown && !g_swallowingNumLock) {
                    g_swallowingNumLock = true;
                }
                if (g_swallowingNumLock) {
                    if (!g_numLockHeld) {
                        g_numLockHeld = true;
                        PostMessageW(g_hookTarget, WM_APP_TOGGLE, 0, 0);
                    }
                    return 1;
                }
            } else if (isUp) {
                g_numLockHeld = false;
                if (g_swallowingNumLock) {
                    g_swallowingNumLock = false;
                    return 1;
                }
            }
        }
    }
    return CallNextHookEx(g_hook, nCode, wParam, lParam);
}

void ForceForeground(HWND hwnd) {
    HWND fg = GetForegroundWindow();
    if (fg == hwnd) return;

    const DWORD fgThread  = fg ? GetWindowThreadProcessId(fg, nullptr) : 0;
    const DWORD curThread = GetCurrentThreadId();

    bool attached = false;
    if (fgThread != 0 && fgThread != curThread) {
        attached = AttachThreadInput(curThread, fgThread, TRUE) != FALSE;
    }

    SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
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
    std::string out(size, '\\0');
    WideCharToMultiByte(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size, nullptr, nullptr);
    return out;
}

std::wstring Utf8ToWide(const std::string& s) {
    if (s.empty()) return {};
    const int size = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
    std::wstring out(size, L'\\0');
    MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), size);
    return out;
}

std::wstring GetExePath() {
    std::wstring buf(MAX_PATH, L'\\0');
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
        L"Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Themes\\\\Personalize",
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

void ToggleWindowWithFocus(HWND mainWnd, HWND focusWnd) {
    if (IsWindowVisible(mainWnd)) {
        HideAndRestoreFocus(mainWnd);
    } else {
        SaveForegroundIfExternal(mainWnd);
        ShowWindow(mainWnd, SW_SHOW);
        ForceForeground(mainWnd);
        SetFocus(focusWnd);
        SendMessageW(focusWnd, EM_SETSEL, 0, -1);
    }
}

void PositionOnActiveMonitor(HWND mainWnd, int w, int h, int savedX, int savedY) {
    if (savedX != CW_USEDEFAULT && savedY != CW_USEDEFAULT) {
        RECT probe{savedX, savedY, savedX + w, savedY + h};
        if (MonitorFromRect(&probe, MONITOR_DEFAULTTONULL) != nullptr) {
            SetWindowPos(mainWnd, HWND_TOPMOST, savedX, savedY, w, h, SWP_NOACTIVATE);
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
    SetWindowPos(mainWnd, HWND_TOPMOST, x, y, w, h, SWP_NOACTIVATE);
}

bool IsAutoStartEnabled() {
    wchar_t buf[MAX_PATH * 2]{};
    DWORD size = sizeof(buf);
    const LSTATUS st = RegGetValueW(
        HKEY_CURRENT_USER, kRunKeyPath, kRunValueName,
        RRF_RT_REG_SZ, nullptr, buf, &size);
    return st == ERROR_SUCCESS && buf[0] != L'\\0';
}

bool SetAutoStartEnabled(bool enable) {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, kRunKeyPath, 0, KEY_SET_VALUE, &hKey) != ERROR_SUCCESS) {
        return false;
    }

    LSTATUS st = ERROR_SUCCESS;
    if (enable) {
        const std::wstring cmd = L"\\"" + GetExePath() + L"\\" --tray";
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
    s.viewMode    = GetPrivateProfileIntW(L"General", L"ViewMode",    1, path.c_str());
    s.angleMode   = GetPrivateProfileIntW(L"General", L"AngleMode",   0, path.c_str());
    s.themeMode   = GetPrivateProfileIntW(L"General", L"ThemeMode",   0, path.c_str());
    s.showHistory = GetPrivateProfileIntW(L"General", L"ShowHistory", 0, path.c_str()) != 0;
    s.copyOnEnter = GetPrivateProfileIntW(L"General", L"CopyOnEnter", 0, path.c_str()) != 0;
    s.posX        = static_cast<int>(GetPrivateProfileIntW(L"Window", L"X", CW_USEDEFAULT, path.c_str()));
    s.posY        = static_cast<int>(GetPrivateProfileIntW(L"Window", L"Y", CW_USEDEFAULT, path.c_str()));
    return s;
}

void SaveSettings(const Settings& s) {
    const auto path = GetConfigPath();
    WritePrivateProfileStringW(L"General", L"ViewMode",    std::to_wstring(s.viewMode).c_str(),    path.c_str());
    WritePrivateProfileStringW(L"General", L"AngleMode",   std::to_wstring(s.angleMode).c_str(),   path.c_str());
    WritePrivateProfileStringW(L"General", L"ThemeMode",   std::to_wstring(s.themeMode).c_str(),   path.c_str());
    WritePrivateProfileStringW(L"General", L"ShowHistory", s.showHistory ? L"1" : L"0",            path.c_str());
    WritePrivateProfileStringW(L"General", L"CopyOnEnter", s.copyOnEnter ? L"1" : L"0",            path.c_str());
    WritePrivateProfileStringW(L"Window",  L"X",           std::to_wstring(s.posX).c_str(),        path.c_str());
    WritePrivateProfileStringW(L"Window",  L"Y",           std::to_wstring(s.posY).c_str(),        path.c_str());
}

} // namespace sys
`,
  },
  {
    path: 'src/main.cpp',
    label: 'src/main.cpp',
    summary: 'Win32 UI, RichEdit с подсветкой скобок, живой превью, трей, тёмная тема',
    language: 'cpp',
    content: `#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <richedit.h>
#include <shellapi.h>

#include <algorithm>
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
constexpr wchar_t kMutexName[]   = L"Local\\\\NumLockCalc_SingleInstance";

constexpr UINT_PTR kEditSubclassId = 1;
constexpr UINT_PTR kCopiedTimerId  = 10;
constexpr UINT     kTrayIconId     = 1;

enum CtrlId {
    IDC_STATIC_TITLE = 90,
    IDC_BTN_TITLE_MENU,
    IDC_BTN_HIDE,

    IDC_EDIT_INPUT = 100,
    IDC_STATIC_PREVIEW,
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
    IDM_TOGGLE_HISTORY,
    IDM_COPY_ON_ENTER,
    IDM_AUTOSTART,
    IDM_EXIT
};

struct ThemeColors {
    COLORREF bg;
    COLORREF surface;
    COLORREF btnBg;
    COLORREF btnAccent;
    COLORREF border;
    COLORREF text;
    COLORREF textMuted;
    COLORREF textOk;
    COLORREF textErr;
    COLORREF matchBg;
    COLORREF matchFg;
    COLORREF mismatchBg;
};

ThemeColors GetTheme(bool dark) {
    if (dark) {
        return {
            RGB(32, 32, 32),   RGB(43, 43, 43),   RGB(54, 54, 54),   RGB(0, 120, 212),
            RGB(72, 72, 72),   RGB(240, 240, 240),RGB(160, 160, 160),RGB(115, 210, 145),
            RGB(240, 110, 110),RGB(62, 102, 138), RGB(255, 255, 255),RGB(120, 48, 48)
        };
    }
    return {
        RGB(243, 243, 243),RGB(255, 255, 255),RGB(232, 232, 232),RGB(0, 103, 192),
        RGB(205, 205, 205),RGB(24, 24, 24),   RGB(110, 110, 110),RGB(16, 124, 16),
        RGB(196, 43, 28),  RGB(198, 224, 255),RGB(10, 40, 90),   RGB(255, 205, 205)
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
};

struct AppState {
    HWND hwndMain = nullptr, hwndTitle = nullptr, hwndBtnMenu = nullptr, hwndBtnHide = nullptr;
    HWND hwndEdit = nullptr, hwndPreview = nullptr;
    HWND hwndHistory = nullptr, hwndTooltip = nullptr;
    int  titleBarH = 28;

    std::vector<KeypadButton> keyDefs;
    calc::CalcEngine          engine;
    sys::Settings             settings;

    bool        darkMode        = false;
    ThemeColors theme           = GetTheme(false);
    HBRUSH      bgBrush         = nullptr;
    HBRUSH      surfaceBrush    = nullptr;
    HFONT       fontUi          = nullptr;
    HFONT       fontInput       = nullptr;
    HFONT       fontPreview     = nullptr;
    UINT        dpi             = 96;

    bool        reallyQuit      = false;
    bool        inHighlight     = false;
    bool        suppressReset   = false;
    bool        justCommitted   = false;
    bool        showCopiedFlash = false;
    int         historyCursor   = -1;
    std::string lastRawResult   = "0";
    std::wstring previewText    = L"Ans = 0";
    calc::EvalStatus previewStat = calc::EvalStatus::Empty;
    UINT        wmTaskbarCreated = 0;
};

AppState g_app;

int Sx(int px) { return MulDiv(px, static_cast<int>(g_app.dpi), 96); }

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
    grouped.reserve(s.size() + s.size() / 3);
    for (size_t i = 0; i < s.size(); ++i) {
        grouped.push_back(s[i]);
        const size_t rem = s.size() - i - 1;
        if (rem > 0 && rem % 3 == 0) grouped.push_back(' ');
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
    std::wstring buf(len + 1, L'\\0');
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
    if (g_app.inHighlight || !g_app.hwndEdit) return;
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

void UpdateAnsTooltip() {
    if (!g_app.hwndTooltip) return;
    HWND btnAns = GetDlgItem(g_app.hwndMain, IDC_BTN_ANS);
    if (!btnAns) return;
    std::wstring tip = L"Ans = " + FormatWithGroups(calc::CalcEngine::formatNumber(g_app.engine.ans()))
                     + L"  (Tab / Alt+A)";
    TOOLINFOW ti{};
    ti.cbSize   = sizeof(ti);
    ti.hwnd     = g_app.hwndMain;
    ti.uId      = reinterpret_cast<UINT_PTR>(btnAns);
    ti.lpszText = tip.data();
    SendMessageW(g_app.hwndTooltip, TTM_UPDATETIPTEXTW, 0, reinterpret_cast<LPARAM>(&ti));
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
        g_app.previewText = L"Ans = " + FormatWithGroups(calc::CalcEngine::formatNumber(g_app.engine.ans()));
    } else if (ac.eval.status == calc::EvalStatus::Incomplete) {
        g_app.previewText = L"...";
    } else {
        g_app.previewText = sys::Utf8ToWide(ac.eval.error);
    }

    SetWindowTextW(g_app.hwndPreview, g_app.previewText.c_str());
    InvalidateRect(g_app.hwndPreview, nullptr, TRUE);
    HighlightMatchingBrackets();
}

void RebuildHistoryBox() {
    SendMessageW(g_app.hwndHistory, LB_RESETCONTENT, 0, 0);
    const auto& hist = g_app.engine.history();
    // Хронологический порядок: нижние строки более новые
    for (const auto& item : hist) {
        const std::wstring line = sys::Utf8ToWide(item.expression) + L" = " + FormatWithGroups(item.formatted);
        SendMessageW(g_app.hwndHistory, LB_ADDSTRING, 0, reinterpret_cast<LPARAM>(line.c_str()));
    }
    if (!hist.empty()) {
        SendMessageW(g_app.hwndHistory, LB_SETTOPINDEX, static_cast<WPARAM>(hist.size() - 1), 0);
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
        g_app.previewStat = res.status;
        g_app.previewText = sys::Utf8ToWide(res.error);
        SetWindowTextW(g_app.hwndPreview, g_app.previewText.c_str());
        InvalidateRect(g_app.hwndPreview, nullptr, TRUE);
        return;
    }

    g_app.lastRawResult = res.formatted;
    g_app.historyCursor = -1;
    if (g_app.settings.copyOnEnter) {
        sys::CopyTextToClipboard(g_app.hwndMain, sys::Utf8ToWide(res.formatted));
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

void RecreateFonts() {
    auto del = [](HFONT& f) { if (f) { DeleteObject(f); f = nullptr; } };
    del(g_app.fontUi); del(g_app.fontInput); del(g_app.fontPreview);

    g_app.fontUi = CreateFontW(-Sx(13), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
        DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    g_app.fontInput = CreateFontW(-Sx(18), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
        DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, FIXED_PITCH, L"Consolas");
    g_app.fontPreview = CreateFontW(-Sx(15), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE,
        DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, FIXED_PITCH, L"Consolas");
}

void ApplyTheme() {
    if (g_app.settings.themeMode == 1)      g_app.darkMode = false;
    else if (g_app.settings.themeMode == 2) g_app.darkMode = true;
    else                                    g_app.darkMode = sys::IsSystemDarkMode();

    g_app.theme = GetTheme(g_app.darkMode);

    if (g_app.bgBrush) DeleteObject(g_app.bgBrush);
    if (g_app.surfaceBrush) DeleteObject(g_app.surfaceBrush);
    g_app.bgBrush      = CreateSolidBrush(g_app.theme.bg);
    g_app.surfaceBrush = CreateSolidBrush(g_app.theme.surface);

    const BOOL dark = g_app.darkMode ? TRUE : FALSE;
    DwmSetWindowAttribute(g_app.hwndMain, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof(dark));

    if (g_app.hwndEdit) {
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
}

void ApplyLayout() {
    const int pad = Sx(8), gap = Sx(4), editH = Sx(34), prevH = Sx(24), keyH = Sx(34), keyW = Sx(54), histH = Sx(110);
    const bool showStd = g_app.settings.viewMode >= 1;
    const bool showSci = g_app.settings.viewMode >= 2;
    const int cols = showSci ? 7 : 4;
    const int clientW = pad * 2 + (showStd ? (cols * keyW + (cols - 1) * gap) : Sx(290));

    // Компактный заголовок окна с кнопкой выпадающего меню слева от «NumLock Calculator»
    g_app.titleBarH = Sx(28);
    const int titleW = Sx(124);
    const int tbBtnW = Sx(22), tbBtnH = Sx(20), tbY = Sx(4);
    SendMessageW(g_app.hwndTitle, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontUi), TRUE);
    MoveWindow(g_app.hwndBtnMenu, pad, tbY, tbBtnW, tbBtnH, TRUE);
    MoveWindow(g_app.hwndTitle,   pad + tbBtnW + Sx(5), tbY, titleW, tbBtnH, TRUE);
    MoveWindow(g_app.hwndBtnHide, clientW - pad - tbBtnW, tbY, tbBtnW, tbBtnH, TRUE);

    int y = g_app.titleBarH + Sx(6);

    // Опциональное окно истории НАД строкой ввода (нижние строки — более новые)
    if (g_app.settings.showHistory) {
        SendMessageW(g_app.hwndHistory, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontUi), TRUE);
        MoveWindow(g_app.hwndHistory, pad, y, clientW - pad * 2, histH, TRUE);
        ShowWindow(g_app.hwndHistory, SW_SHOW);
        y += histH + gap;
    } else {
        ShowWindow(g_app.hwndHistory, SW_HIDE);
    }

    SendMessageW(g_app.hwndEdit, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontInput), TRUE);
    MoveWindow(g_app.hwndEdit, pad, y, clientW - pad * 2, editH, TRUE);
    y += editH + gap;

    SendMessageW(g_app.hwndPreview, WM_SETFONT, reinterpret_cast<WPARAM>(g_app.fontPreview), TRUE);
    MoveWindow(g_app.hwndPreview, pad, y, clientW - pad * 2, prevH, TRUE);
    y += prevH + gap;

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
    y += showStd ? (5 * keyH + 4 * gap + pad) : pad;

    const DWORD style   = static_cast<DWORD>(GetWindowLongPtrW(g_app.hwndMain, GWL_STYLE));
    const DWORD exStyle = static_cast<DWORD>(GetWindowLongPtrW(g_app.hwndMain, GWL_EXSTYLE));
    RECT rc{0, 0, clientW, y};
    AdjustWindowRectExForDpi(&rc, style, FALSE, exStyle, g_app.dpi);
    SetWindowPos(g_app.hwndMain, HWND_TOPMOST, 0, 0, rc.right - rc.left, rc.bottom - rc.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    InvalidateRect(g_app.hwndMain, nullptr, TRUE);
}

void BuildTrayIcon(HWND hwnd) {
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid); nid.hWnd = hwnd; nid.uID = kTrayIconId;
    nid.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP;
    nid.uCallbackMessage = sys::WM_APP_TRAY;
    nid.hIcon = LoadIconW(nullptr, IDI_APPLICATION);
    wcscpy_s(nid.szTip, L"NumLock Calculator (NumLock)");
    Shell_NotifyIconW(NIM_ADD, &nid);
}

void RemoveTrayIcon(HWND hwnd) {
    NOTIFYICONDATAW nid{};
    nid.cbSize = sizeof(nid); nid.hWnd = hwnd; nid.uID = kTrayIconId;
    Shell_NotifyIconW(NIM_DELETE, &nid);
}

void ShowAppMenu(HWND hwnd, POINT pt, UINT flags, TPMPARAMS* tpm = nullptr) {
    HMENU menu = CreatePopupMenu();
    AppendMenuW(menu, MF_STRING, IDM_SHOW, IsWindowVisible(hwnd) ? L"Скрыть (NumLock)" : L"Показать (NumLock)");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

    // Вид окна
    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 0 ? MF_CHECKED : 0), IDM_VIEW_COMPACT,  L"Компактный вид");
    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 1 ? MF_CHECKED : 0), IDM_VIEW_STANDARD, L"Обычный вид");
    AppendMenuW(menu, MF_STRING | (g_app.settings.viewMode == 2 ? MF_CHECKED : 0), IDM_VIEW_SCI,      L"Инженерный вид");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);

    // Единицы углов
    HMENU angleMenu = CreatePopupMenu();
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 0 ? MF_CHECKED : 0), IDM_ANGLE_DEG,  L"Градусы (DEG)");
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 1 ? MF_CHECKED : 0), IDM_ANGLE_RAD,  L"Радианы (RAD)");
    AppendMenuW(angleMenu, MF_STRING | (g_app.settings.angleMode == 2 ? MF_CHECKED : 0), IDM_ANGLE_GRAD, L"Грады (GRAD)");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(angleMenu), L"Углы");

    // Тема оформления
    HMENU themeMenu = CreatePopupMenu();
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 0 ? MF_CHECKED : 0), IDM_THEME_SYSTEM, L"Системная");
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 1 ? MF_CHECKED : 0), IDM_THEME_LIGHT,  L"Светлая");
    AppendMenuW(themeMenu, MF_STRING | (g_app.settings.themeMode == 2 ? MF_CHECKED : 0), IDM_THEME_DARK,   L"Тёмная");
    AppendMenuW(menu, MF_POPUP, reinterpret_cast<UINT_PTR>(themeMenu), L"Тема");

    AppendMenuW(menu, MF_STRING | (g_app.settings.showHistory ? MF_CHECKED : 0), IDM_TOGGLE_HISTORY, L"История вычислений");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING | (g_app.settings.copyOnEnter ? MF_CHECKED : 0), IDM_COPY_ON_ENTER,  L"Копировать результат по Enter");
    AppendMenuW(menu, MF_STRING | (sys::IsAutoStartEnabled()  ? MF_CHECKED : 0), IDM_AUTOSTART,      L"Запускать вместе с Windows");
    AppendMenuW(menu, MF_SEPARATOR, 0, nullptr);
    AppendMenuW(menu, MF_STRING, IDM_EXIT, L"Выход");

    SetForegroundWindow(hwnd);
    TrackPopupMenuEx(menu, flags, pt.x, pt.y, hwnd, tpm);
    PostMessageW(hwnd, WM_NULL, 0, 0);
    DestroyMenu(menu);
}

void ShowTrayMenu(HWND hwnd) {
    POINT pt{};
    GetCursorPos(&pt);
    ShowAppMenu(hwnd, pt, TPM_RIGHTBUTTON | TPM_WORKAREA);
}

void ShowTitleBarMenu(HWND hwnd) {
    RECT rc{};
    GetWindowRect(g_app.hwndBtnMenu, &rc);
    // TPM_VERTICAL + TPM_WORKAREA + rcExclude: меню не перекрывает кнопку и не уходит под панель задач,
    // автоматически открываясь вверх при нехватке места снизу
    TPMPARAMS tpm{sizeof(TPMPARAMS), rc};
    ShowAppMenu(hwnd, POINT{rc.left, rc.bottom + Sx(2)},
                TPM_LEFTALIGN | TPM_TOPALIGN | TPM_VERTICAL | TPM_WORKAREA | TPM_RIGHTBUTTON, &tpm);
}

LRESULT CALLBACK EditSubclassProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam, UINT_PTR, DWORD_PTR) {
    switch (msg) {
        case WM_PASTE:
            SendMessageW(hwnd, EM_PASTESPECIAL, CF_UNICODETEXT, 0);
            return 0;

        case WM_SYSKEYDOWN:
            if ((wParam == 'A' || wParam == 'a') && (GetKeyState(VK_MENU) & 0x8000)) {
                InsertTokenAtCaret(L"ans");
                return 0;
            }
            break;

        case WM_KEYDOWN:
            if (wParam == VK_RETURN) { OnCommit(); return 0; }
            if (wParam == VK_ESCAPE) {
                if (GetWindowTextLengthW(hwnd) > 0) {
                    SetEditTextProgrammatic(L"", false);
                    g_app.justCommitted = false; g_app.historyCursor = -1;
                    UpdateLivePreview();
                } else {
                    sys::HideAndRestoreFocus(g_app.hwndMain);
                }
                return 0;
            }
            if (wParam == VK_TAB)  { InsertTokenAtCaret(L"ans"); return 0; }
            if (wParam == VK_UP)   { NavigateHistory(1);  return 0; }
            if (wParam == VK_DOWN) { NavigateHistory(-1); return 0; }
            if (wParam == VK_BACK) {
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
            }
            break;

        case WM_CHAR: {
            const wchar_t ch = static_cast<wchar_t>(wParam);
            if (ch == L'\\r' || ch == L'\\t' || ch == 0x1B) return 0;

            if (g_app.justCommitted && ch < 128 && calc::CalcEngine::isContinuationOperator(static_cast<char>(ch))) {
                g_app.justCommitted = false;
                std::wstring expr = L"ans"; expr.push_back(ch);
                SetEditTextProgrammatic(expr, false);
                UpdateLivePreview();
                return 0;
            }

            if (ch == L'(') {
                CHARRANGE cr{};
                SendMessageW(hwnd, EM_EXGETSEL, 0, reinterpret_cast<LPARAM>(&cr));
                if (cr.cpMax > cr.cpMin) {
                    const std::wstring wrapped = L"(" + GetEditText().substr(cr.cpMin, cr.cpMax - cr.cpMin) + L")";
                    SendMessageW(hwnd, EM_REPLACESEL, TRUE, reinterpret_cast<LPARAM>(wrapped.c_str()));
                } else {
                    g_app.justCommitted = false;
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

void DrawFlatButton(const DRAWITEMSTRUCT* dis) {
    HDC hdc = dis->hDC;
    const RECT& rc = dis->rcItem;
    const int id = static_cast<int>(dis->CtlID);
    const bool isTitleBtn = (id == IDC_BTN_TITLE_MENU || id == IDC_BTN_HIDE);
    bool isAccent = false;
    for (const auto& def : g_app.keyDefs) if (def.id == id) { isAccent = def.isAccent; break; }

    COLORREF bg = isTitleBtn ? g_app.theme.bg : (isAccent ? g_app.theme.btnAccent : g_app.theme.btnBg);
    if (dis->itemState & ODS_SELECTED) {
        bg = isAccent ? RGB(0, 90, 170) : (isTitleBtn ? g_app.theme.btnBg : g_app.theme.border);
    }

    const COLORREF penColor = isAccent ? bg : (id == IDC_BTN_HIDE ? bg : g_app.theme.border);
    HBRUSH fill = CreateSolidBrush(bg);
    HPEN   pen  = CreatePen(PS_SOLID, 1, penColor);
    auto oldFill = SelectObject(hdc, fill);
    auto oldPen  = SelectObject(hdc, pen);
    RoundRect(hdc, rc.left, rc.top, rc.right, rc.bottom, Sx(4), Sx(4));
    SelectObject(hdc, oldFill); SelectObject(hdc, oldPen);
    DeleteObject(fill); DeleteObject(pen);

    wchar_t label[32]{};
    GetWindowTextW(dis->hwndItem, label, 32);
    SetBkMode(hdc, TRANSPARENT);
    SetTextColor(hdc, isAccent ? RGB(255, 255, 255) : (isTitleBtn ? g_app.theme.textMuted : g_app.theme.text));
    SelectObject(hdc, g_app.fontUi);
    RECT textRc = rc;
    DrawTextW(hdc, label, -1, &textRc, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
}

void CreateControls(HWND hwnd) {
    auto mkBtn = [&](const wchar_t* txt, int id) {
        return CreateWindowExW(0, L"BUTTON", txt, WS_CHILD | WS_VISIBLE | BS_OWNERDRAW,
                               0, 0, 0, 0, hwnd, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), nullptr, nullptr);
    };

    g_app.hwndTitle = CreateWindowExW(0, L"STATIC", L"NumLock Calculator",
        WS_CHILD | WS_VISIBLE | SS_LEFT | SS_CENTERIMAGE, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_STATIC_TITLE)), nullptr, nullptr);
    g_app.hwndBtnMenu = mkBtn(L"▾", IDC_BTN_TITLE_MENU);
    g_app.hwndBtnHide = mkBtn(L"×", IDC_BTN_HIDE);

    g_app.hwndEdit = CreateWindowExW(WS_EX_CLIENTEDGE, MSFTEDIT_CLASS, L"",
        WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_EDIT_INPUT)), nullptr, nullptr);
    SendMessageW(g_app.hwndEdit, EM_SETEVENTMASK, 0, ENM_CHANGE | ENM_SELCHANGE);
    SetWindowSubclass(g_app.hwndEdit, EditSubclassProc, kEditSubclassId, 0);

    g_app.hwndPreview = CreateWindowExW(0, L"STATIC", L"Ans = 0",
        WS_CHILD | WS_VISIBLE | SS_RIGHT | SS_NOTIFY | SS_CENTERIMAGE, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_STATIC_PREVIEW)), nullptr, nullptr);

    g_app.hwndHistory = CreateWindowExW(WS_EX_CLIENTEDGE, L"LISTBOX", L"",
        WS_CHILD | WS_VSCROLL | LBS_NOTIFY | LBS_NOINTEGRALHEIGHT, 0, 0, 0, 0, hwnd,
        reinterpret_cast<HMENU>(static_cast<INT_PTR>(IDC_LIST_HISTORY)), nullptr, nullptr);

    int nextId = IDC_KEY_BASE;
    auto addKey = [&](const wchar_t* lbl, const wchar_t* ins, int col, int row,
                      int span = 1, bool isSci = false, bool isAccent = false, int fixedId = 0) {
        g_app.keyDefs.push_back({fixedId ? fixedId : nextId++, lbl, ins, col, row, span, isSci, isAccent});
    };

    addKey(L"sin",  L"sin()",  0, 0, 1, true); addKey(L"cos",  L"cos()",  1, 0, 1, true); addKey(L"tan",  L"tan()",  2, 0, 1, true);
    addKey(L"asin", L"asin()", 0, 1, 1, true); addKey(L"acos", L"acos()", 1, 1, 1, true); addKey(L"atan", L"atan()", 2, 1, 1, true);
    addKey(L"ln",   L"ln()",   0, 2, 1, true); addKey(L"log",  L"log()",  1, 2, 1, true); addKey(L"sqrt", L"sqrt()", 2, 2, 1, true);
    addKey(L"x^y",  L"^",      0, 3, 1, true); addKey(L"x!",   L"!",      1, 3, 1, true); addKey(L"%",    L"%",      2, 3, 1, true);
    addKey(L"pi",   L"pi",     0, 4, 1, true); addKey(L"e",    L"e",      1, 4, 1, true); addKey(L"(",    L"()",     2, 4, 1, true);

    addKey(L"Ans", L"ans",  0, 0, 1, false, false, IDC_BTN_ANS);
    addKey(L"C",   nullptr, 1, 0, 1, false, false, IDC_BTN_CLEAR);
    addKey(L"⌫",   nullptr, 2, 0, 1, false, false, IDC_BTN_BACK);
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
        TOOLINFOW ti{sizeof(ti), TTF_IDISHWND | TTF_SUBCLASS, hwnd, reinterpret_cast<UINT_PTR>(target)};
        ti.lpszText = const_cast<wchar_t*>(text);
        SendMessageW(g_app.hwndTooltip, TTM_ADDTOOLW, 0, reinterpret_cast<LPARAM>(&ti));
    };
    addTip(GetDlgItem(hwnd, IDC_BTN_ANS), L"Ans = 0  (Tab / Alt+A)");
    addTip(g_app.hwndBtnMenu, L"Меню калькулятора (как в трее)");
    addTip(g_app.hwndBtnHide, L"Свернуть в трей (NumLock)");
}

void SaveWindowPos() {
    RECT rc{};
    if (GetWindowRect(g_app.hwndMain, &rc)) { g_app.settings.posX = rc.left; g_app.settings.posY = rc.top; }
}

LRESULT CALLBACK MainWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    if (msg == g_app.wmTaskbarCreated && g_app.wmTaskbarCreated != 0) { BuildTrayIcon(hwnd); return 0; }

    switch (msg) {
        case WM_CREATE: {
            g_app.hwndMain = hwnd;
            g_app.dpi = GetDpiForWindow(hwnd);
            const DWORD cornerPref = DWMWCP_ROUND;
            DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, &cornerPref, sizeof(cornerPref));
            RecreateFonts(); CreateControls(hwnd); ApplyTheme(); ApplyLayout();
            UpdateAnsTooltip(); BuildTrayIcon(hwnd); sys::InstallNumLockHook(hwnd);
            return 0;
        }

        case WM_NCHITTEST: {
            POINT pt{static_cast<short>(LOWORD(lParam)), static_cast<short>(HIWORD(lParam))};
            ScreenToClient(hwnd, &pt);
            if (pt.y >= 0 && pt.y < g_app.titleBarH) return HTCAPTION;
            return HTCLIENT;
        }

        case sys::WM_APP_TOGGLE: sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit); return 0;
        case sys::WM_APP_TRAY:
            if (lParam == WM_LBUTTONUP) sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit);
            else if (lParam == WM_RBUTTONUP) ShowTrayMenu(hwnd);
            return 0;

        case WM_DPICHANGED: g_app.dpi = HIWORD(wParam); RecreateFonts(); ApplyLayout(); return 0;
        case WM_SETTINGCHANGE:
            if (lParam && wcscmp(reinterpret_cast<const wchar_t*>(lParam), L"ImmersiveColorSet") == 0) ApplyTheme();
            return 0;

        case WM_DRAWITEM: DrawFlatButton(reinterpret_cast<const DRAWITEMSTRUCT*>(lParam)); return TRUE;
        case WM_ERASEBKGND: {
            HDC hdc = reinterpret_cast<HDC>(wParam);
            RECT rc{}; GetClientRect(hwnd, &rc);
            FillRect(hdc, &rc, g_app.bgBrush);
            HPEN sep = CreatePen(PS_SOLID, 1, g_app.theme.border);
            auto oldPen = SelectObject(hdc, sep);
            MoveToEx(hdc, 0, g_app.titleBarH, nullptr);
            LineTo(hdc, rc.right, g_app.titleBarH);
            SelectObject(hdc, oldPen); DeleteObject(sep);
            return 1;
        }
        case WM_CTLCOLORSTATIC: {
            HDC hdc = reinterpret_cast<HDC>(wParam);
            SetBkColor(hdc, g_app.theme.bg);
            COLORREF col = g_app.theme.text;
            if (reinterpret_cast<HWND>(lParam) == g_app.hwndPreview) {
                col = (g_app.showCopiedFlash || g_app.previewStat == calc::EvalStatus::Ok) ? g_app.theme.textOk
                    : (g_app.previewStat == calc::EvalStatus::Error ? g_app.theme.textErr : g_app.theme.textMuted);
            }
            SetTextColor(hdc, col);
            return reinterpret_cast<LRESULT>(g_app.bgBrush);
        }
        case WM_CTLCOLORLISTBOX: {
            HDC hdc = reinterpret_cast<HDC>(wParam);
            SetBkColor(hdc, g_app.theme.surface); SetTextColor(hdc, g_app.theme.text);
            return reinterpret_cast<LRESULT>(g_app.surfaceBrush);
        }
        case WM_NOTIFY:
            if (const auto* hdr = reinterpret_cast<const NMHDR*>(lParam); hdr && hdr->idFrom == IDC_EDIT_INPUT && hdr->code == EN_SELCHANGE)
                HighlightMatchingBrackets();
            return 0;

        case WM_TIMER:
            if (wParam == kCopiedTimerId) { KillTimer(hwnd, kCopiedTimerId); g_app.showCopiedFlash = false; UpdateLivePreview(); }
            return 0;

        case WM_MOVE: if (IsWindowVisible(hwnd)) SaveWindowPos(); return 0;

        case WM_COMMAND: {
            const int id = LOWORD(wParam), code = HIWORD(wParam);
            if (id == IDC_EDIT_INPUT && code == EN_CHANGE) {
                if (!g_app.suppressReset) { g_app.justCommitted = false; g_app.historyCursor = -1; }
                UpdateLivePreview(); return 0;
            }
            if (id == IDC_STATIC_PREVIEW && code == STN_CLICKED) {
                if (!g_app.lastRawResult.empty()) {
                    sys::CopyTextToClipboard(hwnd, sys::Utf8ToWide(g_app.lastRawResult));
                    g_app.showCopiedFlash = true;
                    SetWindowTextW(g_app.hwndPreview, L"Скопировано");
                    InvalidateRect(g_app.hwndPreview, nullptr, TRUE);
                    SetTimer(hwnd, kCopiedTimerId, 900, nullptr);
                }
                SetFocus(g_app.hwndEdit); return 0;
            }
            if (id == IDC_LIST_HISTORY && code == LBN_DBLCLK) {
                const int sel = static_cast<int>(SendMessageW(g_app.hwndHistory, LB_GETCURSEL, 0, 0));
                const auto& hist = g_app.engine.history();
                if (sel >= 0 && sel < static_cast<int>(hist.size())) {
                    SetEditTextProgrammatic(sys::Utf8ToWide(hist[static_cast<size_t>(sel)].expression), false);
                    g_app.justCommitted = false; UpdateLivePreview(); SetFocus(g_app.hwndEdit);
                }
                return 0;
            }

            switch (id) {
                case IDC_BTN_TITLE_MENU: ShowTitleBarMenu(hwnd); SetFocus(g_app.hwndEdit); return 0;
                case IDC_BTN_HIDE:       sys::HideAndRestoreFocus(hwnd); return 0;
                case IDM_SHOW:           sys::ToggleWindowWithFocus(hwnd, g_app.hwndEdit); return 0;
                case IDM_VIEW_COMPACT:   g_app.settings.viewMode = 0; ApplyLayout(); return 0;
                case IDM_VIEW_STANDARD:  g_app.settings.viewMode = 1; ApplyLayout(); return 0;
                case IDM_VIEW_SCI:       g_app.settings.viewMode = 2; ApplyLayout(); return 0;
                case IDM_ANGLE_DEG:      g_app.settings.angleMode = 0; g_app.engine.setAngleMode(calc::AngleMode::Deg);  UpdateLivePreview(); return 0;
                case IDM_ANGLE_RAD:      g_app.settings.angleMode = 1; g_app.engine.setAngleMode(calc::AngleMode::Rad);  UpdateLivePreview(); return 0;
                case IDM_ANGLE_GRAD:     g_app.settings.angleMode = 2; g_app.engine.setAngleMode(calc::AngleMode::Grad); UpdateLivePreview(); return 0;
                case IDM_THEME_SYSTEM:   g_app.settings.themeMode = 0; ApplyTheme(); return 0;
                case IDM_THEME_LIGHT:    g_app.settings.themeMode = 1; ApplyTheme(); return 0;
                case IDM_THEME_DARK:     g_app.settings.themeMode = 2; ApplyTheme(); return 0;
                case IDM_TOGGLE_HISTORY: g_app.settings.showHistory = !g_app.settings.showHistory; ApplyLayout(); return 0;
                case IDM_COPY_ON_ENTER:  g_app.settings.copyOnEnter = !g_app.settings.copyOnEnter; return 0;
                case IDM_AUTOSTART:      sys::SetAutoStartEnabled(!sys::IsAutoStartEnabled()); return 0;
                case IDM_EXIT:           g_app.reallyQuit = true; DestroyWindow(hwnd); return 0;
            }

            for (const auto& def : g_app.keyDefs) {
                if (def.id != id) continue;
                if (def.id == IDC_BTN_CLEAR) {
                    SetEditTextProgrammatic(L"", false); g_app.justCommitted = false; UpdateLivePreview(); SetFocus(g_app.hwndEdit);
                } else if (def.id == IDC_BTN_BACK) {
                    SetFocus(g_app.hwndEdit); SendMessageW(g_app.hwndEdit, WM_KEYDOWN, VK_BACK, 0); SendMessageW(g_app.hwndEdit, WM_CHAR, VK_BACK, 0);
                } else if (!def.insert) {
                    OnCommit(); SetFocus(g_app.hwndEdit);
                } else {
                    const std::wstring ins = def.insert;
                    InsertTokenAtCaret(ins.c_str(), ins.size() >= 2 && ins.substr(ins.size() - 2) == L"()");
                }
                return 0;
            }
            return 0;
        }

        case WM_CLOSE:
            if (!g_app.reallyQuit) { sys::HideAndRestoreFocus(hwnd); return 0; }
            DestroyWindow(hwnd); return 0;

        case WM_DESTROY:
            SaveWindowPos(); sys::SaveSettings(g_app.settings); sys::UninstallNumLockHook(); RemoveTrayIcon(hwnd);
            if (g_app.bgBrush) DeleteObject(g_app.bgBrush);
            if (g_app.surfaceBrush) DeleteObject(g_app.surfaceBrush);
            if (g_app.fontUi) DeleteObject(g_app.fontUi);
            if (g_app.fontInput) DeleteObject(g_app.fontInput);
            if (g_app.fontPreview) DeleteObject(g_app.fontPreview);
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

    const bool startInTray = (cmdLine && wcsstr(cmdLine, L"--tray") != nullptr);
    INITCOMMONCONTROLSEX icc{sizeof(icc), ICC_WIN95_CLASSES | ICC_STANDARD_CLASSES};
    InitCommonControlsEx(&icc);
    LoadLibraryW(L"msftedit.dll");

    g_app.settings = sys::LoadSettings();
    g_app.engine.setAngleMode(static_cast<calc::AngleMode>(std::clamp(g_app.settings.angleMode, 0, 2)));
    g_app.wmTaskbarCreated = RegisterWindowMessageW(L"TaskbarCreated");

    WNDCLASSEXW wc{sizeof(wc)};
    wc.lpfnWndProc = MainWndProc; wc.hInstance = hInst;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW); wc.lpszClassName = kWindowClass;
    RegisterClassExW(&wc);

    HWND hwnd = CreateWindowExW(WS_EX_TOPMOST | WS_EX_TOOLWINDOW, kWindowClass, L"NumLock Calculator",
        WS_POPUP | WS_BORDER, CW_USEDEFAULT, CW_USEDEFAULT, 300, 300, nullptr, nullptr, hInst, nullptr);

    RECT rc{}; GetWindowRect(hwnd, &rc);
    sys::PositionOnActiveMonitor(hwnd, rc.right - rc.left, rc.bottom - rc.top, g_app.settings.posX, g_app.settings.posY);

    if (!startInTray) { sys::SaveForegroundIfExternal(hwnd); ShowWindow(hwnd, SW_SHOW); SetFocus(g_app.hwndEdit); }

    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
    if (hMutex) CloseHandle(hMutex);
    return static_cast<int>(msg.wParam);
}
`,
  },
  {
    path: 'README.md',
    label: 'README.md',
    summary: 'Инструкция по сборке в один портативный exe через CMake и MSVC',
    language: 'md',
    content: `# NumLock Calculator (C++20 / Win32)

Портативный нативный инженерный калькулятор для Windows без зависимостей.

## Сборка (Visual Studio 2022 / MSVC)

\`\`\`powershell
cmake -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release
\`\`\`

Готовый один файл: \`build\\Release\\NumLockCalc.exe\`.

## Основные клавиши
- **NumLock** — показать / свернуть в трей с возвратом фокуса
- **Shift + NumLock** — штатное переключение индикатора NumLock
- **Tab / Alt+A** — вставить \`ans\` в текущую позицию курсора
- **+ - * / ^** сразу после Enter — продолжить расчёт от \`ans\`
- **Enter** — зафиксировать в истории и обновить \`ans\`
- **Esc** — очистить строку / повторно свернуть в трей
- **↑ / ↓** — листать историю выражений
`,
  },
];
