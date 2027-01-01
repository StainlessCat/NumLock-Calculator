#include "calc_engine.h"

#include <algorithm>
#include <cctype>
#include <charconv>
#include <cmath>
#include <cstdint>
#include <format>
#include <limits>
#include <numbers>
#include <optional>
#include <stdexcept>

namespace calc {
namespace {

constexpr int8_t  kMaxDecScale    = 18;
constexpr int64_t kMaxDecMantissa = 9'000'000'000'000'000'000LL; // 9e18

Decimal normalizeDec(Decimal d) {
    if (d.mantissa == 0) return {0, 0};
    while (d.scale > 0 && (d.mantissa % 10 == 0)) {
        d.mantissa /= 10;
        --d.scale;
    }
    return d;
}

bool safeMul10(int64_t& v) {
    if (v > kMaxDecMantissa / 10 || v < -kMaxDecMantissa / 10) return false;
    v *= 10;
    return true;
}

std::optional<Decimal> parseDecimal(std::string_view s) {
    if (s.empty()) return std::nullopt;
    size_t i = 0;
    bool neg = false;
    if (s[i] == '-') { neg = true; ++i; }
    else if (s[i] == '+') { ++i; }

    int64_t mant = 0;
    int32_t fracDigits = 0;
    bool inFrac = false;
    bool hasDigit = false;

    while (i < s.size() && s[i] != 'e' && s[i] != 'E') {
        const char c = s[i++];
        if (c == '.') {
            if (inFrac) return std::nullopt;
            inFrac = true;
            continue;
        }
        if (c < '0' || c > '9') return std::nullopt;
        hasDigit = true;
        if (!safeMul10(mant)) return std::nullopt;
        const int digit = c - '0';
        if (mant > kMaxDecMantissa - digit) return std::nullopt;
        mant += digit;
        if (inFrac) ++fracDigits;
    }
    if (!hasDigit) return std::nullopt;

    int32_t exp10 = 0;
    if (i < s.size() && (s[i] == 'e' || s[i] == 'E')) {
        ++i;
        auto [ptr, ec] = std::from_chars(s.data() + i, s.data() + s.size(), exp10);
        if (ec != std::errc{} || ptr != s.data() + s.size()) return std::nullopt;
        if (exp10 < -100 || exp10 > 100) return std::nullopt;
    }

    if (mant == 0) return Decimal{0, 0};

    int32_t scale = fracDigits - exp10;
    while (scale < 0) {
        if (!safeMul10(mant)) return std::nullopt;
        ++scale;
    }
    if (scale > kMaxDecScale) {
        while (scale > kMaxDecScale && mant != 0 && (mant % 10 == 0)) {
            mant /= 10;
            --scale;
        }
        if (scale > kMaxDecScale) return std::nullopt;
    }

    if (neg) mant = -mant;
    return normalizeDec({mant, static_cast<int8_t>(scale)});
}

std::optional<Decimal> decAddSub(Decimal a, Decimal b, bool isSub) {
    if (isSub) b.mantissa = -b.mantissa;
    while (a.scale < b.scale) {
        if (!safeMul10(a.mantissa)) return std::nullopt;
        ++a.scale;
    }
    while (b.scale < a.scale) {
        if (!safeMul10(b.mantissa)) return std::nullopt;
        ++b.scale;
    }
#if defined(__SIZEOF_INT128__)
    const __int128 sum = static_cast<__int128>(a.mantissa) + static_cast<__int128>(b.mantissa);
    if (sum > kMaxDecMantissa || sum < -kMaxDecMantissa) return std::nullopt;
    return normalizeDec({static_cast<int64_t>(sum), a.scale});
#else
    if ((b.mantissa > 0 && a.mantissa > kMaxDecMantissa - b.mantissa) ||
        (b.mantissa < 0 && a.mantissa < -kMaxDecMantissa - b.mantissa)) {
        return std::nullopt;
    }
    return normalizeDec({a.mantissa + b.mantissa, a.scale});
#endif
}

std::optional<Decimal> decMul(Decimal a, Decimal b) {
    a = normalizeDec(a);
    b = normalizeDec(b);
    if (a.mantissa == 0 || b.mantissa == 0) return Decimal{0, 0};
#if defined(__SIZEOF_INT128__)
    __int128 prod = static_cast<__int128>(a.mantissa) * static_cast<__int128>(b.mantissa);
    int32_t scale = static_cast<int32_t>(a.scale) + static_cast<int32_t>(b.scale);
    while (scale > 0 && (prod % 10 == 0)) {
        prod /= 10;
        --scale;
    }
    if (scale > kMaxDecScale || prod > kMaxDecMantissa || prod < -kMaxDecMantissa) {
        return std::nullopt;
    }
    return normalizeDec({static_cast<int64_t>(prod), static_cast<int8_t>(scale)});
#else
    const int64_t absA = a.mantissa < 0 ? -a.mantissa : a.mantissa;
    const int64_t absB = b.mantissa < 0 ? -b.mantissa : b.mantissa;
    if (absA > kMaxDecMantissa / absB) return std::nullopt;
    int64_t prod = a.mantissa * b.mantissa;
    int32_t scale = static_cast<int32_t>(a.scale) + static_cast<int32_t>(b.scale);
    while (scale > 0 && (prod % 10 == 0)) {
        prod /= 10;
        --scale;
    }
    if (scale > kMaxDecScale) return std::nullopt;
    return normalizeDec({prod, static_cast<int8_t>(scale)});
#endif
}

std::optional<Decimal> decDiv(Decimal a, Decimal b) {
    a = normalizeDec(a);
    b = normalizeDec(b);
    if (b.mantissa == 0) return std::nullopt;
    if (a.mantissa == 0) return Decimal{0, 0};

    const bool neg = (a.mantissa < 0) != (b.mantissa < 0);
    uint64_t num = static_cast<uint64_t>(a.mantissa < 0 ? -a.mantissa : a.mantissa);
    uint64_t den = static_cast<uint64_t>(b.mantissa < 0 ? -b.mantissa : b.mantissa);
    int32_t scale = static_cast<int32_t>(a.scale) - static_cast<int32_t>(b.scale);

    // Exact terminating decimal division (up to 15 extra fractional digits)
    uint64_t quot = num / den;
    uint64_t rem  = num % den;
    int extra = 0;
    while (rem != 0 && extra < 15) {
        if (quot > static_cast<uint64_t>(kMaxDecMantissa) / 10) return std::nullopt;
        if (rem > std::numeric_limits<uint64_t>::max() / 10) return std::nullopt;
        rem *= 10;
        quot = quot * 10 + (rem / den);
        rem %= den;
        ++scale;
        ++extra;
    }
    if (rem != 0) return std::nullopt; // Non-terminating (e.g. 1/3) -> fallback to double

    while (scale < 0) {
        if (quot > static_cast<uint64_t>(kMaxDecMantissa) / 10) return std::nullopt;
        quot *= 10;
        ++scale;
    }
    if (scale > kMaxDecScale || quot > static_cast<uint64_t>(kMaxDecMantissa)) {
        return std::nullopt;
    }
    int64_t signedQ = static_cast<int64_t>(quot);
    if (neg) signedQ = -signedQ;
    return normalizeDec({signedQ, static_cast<int8_t>(scale)});
}

std::optional<Decimal> decPercent(Decimal a) {
    a = normalizeDec(a);
    if (a.mantissa == 0) return Decimal{0, 0};
    int32_t scale = static_cast<int32_t>(a.scale) + 2;
    int64_t mant = a.mantissa;
    while (scale > 0 && (mant % 10 == 0)) {
        mant /= 10;
        --scale;
    }
    if (scale > kMaxDecScale) return std::nullopt;
    return normalizeDec({mant, static_cast<int8_t>(scale)});
}

double decToDouble(Decimal d) {
    return static_cast<double>(d.mantissa) / std::pow(10.0, static_cast<double>(d.scale));
}

std::string formatDecimal(Decimal d) {
    d = normalizeDec(d);
    if (d.mantissa == 0) return "0";
    const bool neg = d.mantissa < 0;
    const uint64_t absMant = static_cast<uint64_t>(neg ? -d.mantissa : d.mantissa);
    std::string digits = std::to_string(absMant);
    std::string out = neg ? "-" : "";
    if (d.scale == 0) {
        out += digits;
        return out;
    }
    const size_t sc = static_cast<size_t>(d.scale);
    if (digits.size() <= sc) {
        out += "0.";
        out.append(sc - digits.size(), '0');
        out += digits;
    } else {
        const size_t split = digits.size() - sc;
        out += digits.substr(0, split);
        out += '.';
        out += digits.substr(split);
    }
    return out;
}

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
    explicit ParseError(const std::string& msg, bool inc = false)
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

        // Normalize common UTF-8 spaces and typographic math operators (pasted from Excel/web/history)
        if (ch >= 0x80) {
            const std::string_view rem = input.substr(i);
            if (rem.starts_with("\xC2\xA0")) { i += 2; continue; }                       // U+00A0 NBSP
            if (rem.starts_with("\xE2\x80\x89") || rem.starts_with("\xE2\x80\xAF")) {    // U+2009 / U+202F thin space
                i += 3; continue;
            }
            if (rem.starts_with("\xC3\x97")) { tokens.push_back({TokenType::Star,  0.0, {}}); i += 2; continue; } // ×
            if (rem.starts_with("\xC3\xB7")) { tokens.push_back({TokenType::Slash, 0.0, {}}); i += 2; continue; } // ÷
            if (rem.starts_with("\xE2\x88\x92") || rem.starts_with("\xE2\x80\x93")) {                             // − / –
                tokens.push_back({TokenType::Minus, 0.0, {}}); i += 3; continue;
            }

            // Extract full UTF-8 codepoint for clean error message
            size_t cpLen = 1;
            if ((ch & 0xE0) == 0xC0) cpLen = 2;
            else if ((ch & 0xF0) == 0xE0) cpLen = 3;
            else if ((ch & 0xF8) == 0xF0) cpLen = 4;
            cpLen = std::min(cpLen, rem.size());
            throw ParseError("Недопустимый символ: '" + std::string(rem.substr(0, cpLen)) + "'");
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
                } else if (!hasDot && hasDigit) {
                    // Allow Unicode thousands separators (NBSP U+00A0, thin space U+2009, narrow NBSP U+202F) inside integer part
                    const std::string_view rem = input.substr(i);
                    if (rem.starts_with("\xC2\xA0") && rem.size() > 2 &&
                        std::isdigit(static_cast<unsigned char>(rem[2]))) {
                        i += 2;
                    } else if ((rem.starts_with("\xE2\x80\x89") || rem.starts_with("\xE2\x80\xAF")) &&
                               rem.size() > 3 && std::isdigit(static_cast<unsigned char>(rem[3]))) {
                        i += 3;
                    } else {
                        break;
                    }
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

            tokens.push_back({TokenType::Number, val, numStr});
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
            case '+': tokens.push_back({TokenType::Plus,      0.0, {}}); break;
            case '-': tokens.push_back({TokenType::Minus,     0.0, {}}); break;
            case '*': tokens.push_back({TokenType::Star,      0.0, {}}); break;
            case '/': tokens.push_back({TokenType::Slash,     0.0, {}}); break;
            case '^': tokens.push_back({TokenType::Caret,     0.0, {}}); break;
            case '!': tokens.push_back({TokenType::Bang,      0.0, {}}); break;
            case '%': tokens.push_back({TokenType::Percent,   0.0, {}}); break;
            case '(': tokens.push_back({TokenType::LParen,    0.0, {}}); break;
            case ')': tokens.push_back({TokenType::RParen,    0.0, {}}); break;
            case ';': tokens.push_back({TokenType::Semicolon, 0.0, {}}); break;
            default:
                throw ParseError(std::string("Недопустимый символ: '") + input[i] + "'");
        }
        ++i;
    }

    tokens.push_back({TokenType::End, 0.0, {}});
    return tokens;
}

double toRadians(double x, AngleMode mode) {
    switch (mode) {
        case AngleMode::Deg:  return std::fmod(x, 360.0) * (std::numbers::pi / 180.0);
        case AngleMode::Grad: return std::fmod(x, 400.0) * (std::numbers::pi / 200.0);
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
    if (!std::isfinite(x) || x < 0.0 || std::abs(x - std::round(x)) > 1e-12) {
        throw ParseError("Факториал определён только для целых >= 0");
    }
    if (x > 170.0) {
        throw ParseError("Переполнение факториала (макс. 170!)");
    }
    const int n = static_cast<int>(std::round(x));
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
    double                 value     = 0.0;
    std::optional<Decimal> dec;
    bool                   isPercent = false;
};

class Parser {
public:
    Parser(const std::vector<Token>& tokens, double ans, std::optional<Decimal> ansDec, AngleMode mode)
        : tokens_(tokens), ans_(ans), ansDec_(ansDec), mode_(mode) {}

    TermValue parse() {
        TermValue result = parseAddSub();
        if (peek().type != TokenType::End) {
            throw ParseError("Лишние символы в конце выражения");
        }
        if (result.dec.has_value()) {
            result.value = decToDouble(*result.dec);
        }
        if (!std::isfinite(result.value)) {
            throw ParseError("Результат не является конечным числом");
        }
        if (result.value == 0.0) result.value = 0.0;
        return result;
    }

private:
    static constexpr int kMaxDepth = 128;

    struct DepthGuard {
        int& depth;
        explicit DepthGuard(int& d) : depth(d) {
            if (++depth > kMaxDepth) {
                throw ParseError("Слишком глубокая вложенность выражения");
            }
        }
        ~DepthGuard() { --depth; }
        DepthGuard(const DepthGuard&) = delete;
        DepthGuard& operator=(const DepthGuard&) = delete;
    };

    const std::vector<Token>& tokens_;
    size_t                 pos_    = 0;
    int                    depth_  = 0;
    double                 ans_    = 0.0;
    std::optional<Decimal> ansDec_;
    AngleMode              mode_   = AngleMode::Deg;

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

    TermValue parseAddSub() {
        DepthGuard guard(depth_);
        TermValue left = parseMulDiv();
        left.isPercent = false;

        while (peek().type == TokenType::Plus || peek().type == TokenType::Minus) {
            const TokenType op = consume().type;
            const TermValue right = parseMulDiv();
            const bool isSub = (op == TokenType::Minus);

            if (left.dec.has_value() && right.dec.has_value()) {
                std::optional<Decimal> delta = right.isPercent
                    ? decMul(*left.dec, *right.dec)
                    : right.dec;
                left.dec = delta.has_value() ? decAddSub(*left.dec, *delta, isSub) : std::nullopt;
            } else {
                left.dec.reset();
            }

            const double deltaF = right.isPercent ? (left.value * right.value) : right.value;
            left.value = isSub ? (left.value - deltaF) : (left.value + deltaF);
            if (left.dec.has_value()) left.value = decToDouble(*left.dec);
        }
        return left;
    }

    TermValue parseMulDiv() {
        TermValue acc = parseUnary();

        while (true) {
            if (peek().type == TokenType::Star) {
                consume();
                const TermValue rhs = parseUnary();
                acc.dec = (acc.dec && rhs.dec) ? decMul(*acc.dec, *rhs.dec) : std::nullopt;
                acc.value = acc.dec ? decToDouble(*acc.dec) : (acc.value * rhs.value);
                acc.isPercent = false;
            } else if (peek().type == TokenType::Slash) {
                consume();
                const TermValue rhs = parseUnary();
                if (rhs.value == 0.0) throw ParseError("Деление на ноль");
                acc.dec = (acc.dec && rhs.dec) ? decDiv(*acc.dec, *rhs.dec) : std::nullopt;
                acc.value = acc.dec ? decToDouble(*acc.dec) : (acc.value / rhs.value);
                acc.isPercent = false;
            } else if (canStartImplicitMul()) {
                const TermValue rhs = parseUnary();
                acc.dec = (acc.dec && rhs.dec) ? decMul(*acc.dec, *rhs.dec) : std::nullopt;
                acc.value = acc.dec ? decToDouble(*acc.dec) : (acc.value * rhs.value);
                acc.isPercent = false;
            } else {
                break;
            }
        }
        return acc;
    }

    TermValue parseUnary() {
        DepthGuard guard(depth_);
        if (peek().type == TokenType::Plus) {
            consume();
            return parseUnary();
        }
        if (peek().type == TokenType::Minus) {
            consume();
            TermValue v = parseUnary();
            v.value = -v.value;
            if (v.dec) v.dec->mantissa = -v.dec->mantissa;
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
            base.dec.reset();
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
                val.dec.reset();
                val.isPercent = false;
            } else {
                val.dec = val.dec ? decPercent(*val.dec) : std::nullopt;
                val.value = val.dec ? decToDouble(*val.dec) : (val.value / 100.0);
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
            return {tok.number, parseDecimal(tok.text), false};
        }

        if (tok.type == TokenType::Ident) {
            const std::string name = consume().text;

            if (name == "ans") return {ans_, ansDec_, false};
            if (name == "pi")  return {std::numbers::pi, std::nullopt, false};
            if (name == "e")   return {std::numbers::e, std::nullopt, false};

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
                    args.push_back(parseAddSub().value);
                    while (peek().type == TokenType::Semicolon) {
                        consume();
                        args.push_back(parseAddSub().value);
                    }
                }
                if (peek().type != TokenType::RParen) {
                    throw ParseError("Ожидалась закрывающая ')'", peek().type == TokenType::End);
                }
                consume();
                return {callFunction(name, args), std::nullopt, false};
            }

            throw ParseError("Неизвестное имя: " + name);
        }

        if (tok.type == TokenType::LParen) {
            consume();
            TermValue val = parseAddSub();
            if (peek().type != TokenType::RParen) {
                throw ParseError("Ожидалась закрывающая ')'", peek().type == TokenType::End);
            }
            consume();
            val.isPercent = false;
            return val;
        }

        throw ParseError("Неожиданный символ в выражении");
    }
};

bool isOnlyWhitespace(std::string_view sv) {
    return std::all_of(sv.begin(), sv.end(), [](unsigned char c) {
        return std::isspace(c);
    });
}

struct RawEval {
    EvalResult             res;
    std::optional<Decimal> dec;
};

RawEval evaluateInternal(std::string_view expr, double ans, std::optional<Decimal> ansDec, AngleMode mode) {
    if (isOnlyWhitespace(expr)) {
        return {{EvalStatus::Empty, 0.0, {}, {}}, std::nullopt};
    }

    try {
        const auto tokens = tokenize(expr);
        Parser parser(tokens, ans, ansDec, mode);
        const TermValue tv = parser.parse();
        std::string fmt = tv.dec.has_value() ? formatDecimal(*tv.dec) : CalcEngine::formatNumber(tv.value);
        return {{EvalStatus::Ok, tv.value, std::move(fmt), {}}, tv.dec};
    } catch (const ParseError& e) {
        return {
            {e.incomplete ? EvalStatus::Incomplete : EvalStatus::Error, 0.0, {}, e.what()},
            std::nullopt
        };
    }
}

} // namespace

std::string CalcEngine::formatNumber(double value) {
    if (value == 0.0) return "0";
    return std::format("{:.12g}", value);
}

std::string CalcEngine::ansFormatted() const {
    return ansDec_.has_value() ? formatDecimal(*ansDec_) : formatNumber(ans_);
}

EvalResult CalcEngine::preview(std::string_view expr) const {
    return evaluateInternal(expr, ans_, ansDec_, angleMode_).res;
}

EvalResult CalcEngine::commit(std::string_view expr) {
    RawEval raw = evaluateInternal(expr, ans_, ansDec_, angleMode_);
    if (raw.res.ok()) {
        ans_ = raw.res.value;
        ansDec_ = raw.dec;
        history_.push_back({std::string(expr), raw.res.value, raw.res.formatted});
        if (maxHistory_ > 0 && history_.size() > maxHistory_) {
            history_.erase(history_.begin());
        }
    }
    return raw.res;
}

} // namespace calc
