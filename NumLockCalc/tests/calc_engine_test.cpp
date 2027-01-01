#include "core/calc_engine.h"

#include <iostream>
#include <string>

int main() {
    calc::CalcEngine eng;
    int failures = 0;

    auto expectOk = [&](const std::string& expr, const std::string& expected) {
        const auto r = eng.preview(expr);
        if (!r.ok() || r.formatted != expected) {
            std::cerr << "FAIL [ok]: " << expr << " => '" << r.formatted
                      << "' (err='" << r.error << "'), expected '" << expected << "'\n";
            ++failures;
        }
    };

    auto expectErr = [&](const std::string& expr) {
        const auto r = eng.preview(expr);
        if (r.status != calc::EvalStatus::Error) {
            std::cerr << "FAIL [err]: " << expr << " => status=" << static_cast<int>(r.status)
                      << " formatted='" << r.formatted << "'\n";
            ++failures;
        }
    };

    // 1. Exact decimal arithmetic & smart decimal separator
    expectOk("0.1 + 0.2", "0.3");
    expectOk("0.1 + 0.2 - 0.3", "0");
    expectOk("0.3 / 0.1", "3");
    expectOk("1,5 + 2,25", "3.75");
    expectOk("1000 + 15%", "1150");
    expectOk("1000 - 15%", "850");
    expectOk("1250000 * 1.2", "1500000");
    expectOk("0.000001 + 0.000002", "0.000003");

    // 2. Scientific functions, precedence, implicit multiplication, fallback
    expectOk("sin(30)", "0.5");
    expectOk("sin(360000)", "0");
    expectOk("cos(90)", "0");
    expectOk("2^3^2", "512");
    expectOk("log(8; 2) + 5!", "123");
    expectOk("2(3 + 4)", "14");
    expectOk("1 / 3", "0.333333333333");

    // 3. Exact Ans chaining
    const auto c1 = eng.commit("0.1 + 0.2");
    if (!c1.ok() || c1.formatted != "0.3") {
        std::cerr << "FAIL [commit]: 0.1 + 0.2\n";
        ++failures;
    }
    expectOk("ans - 0.3", "0");

    // 4. Regression tests from security/edge-case audit:
    // 4a. Zero with huge exponent must NOT freeze UI thread
    expectOk("0e999999999", "0");
    // 4b. Huge negative exponent must NOT trigger signed integer overflow UB
    expectErr("1e-2147483648");
    expectOk("1e-200", "1e-200");
    // 4c. Deeply nested parens must return Error, NOT stack overflow
    const std::string deepParens = std::string(500, '(') + "1" + std::string(500, ')');
    expectErr(deepParens);
    // 4d. Deep unary minus chain must return Error, NOT stack overflow
    const std::string deepUnary = std::string(500, '-') + "1";
    expectErr(deepUnary);
    // 4e. Division by zero, domain errors, and huge factorial UB guard
    expectErr("1 / 0");
    expectErr("sqrt(-1)");
    expectErr("171!");
    expectErr("1e20!");

    // 4f. Pasted Unicode operators & thin/non-breaking spaces
    expectOk("1\xE2\x80\x89" "250 + 50", "1300");      // U+2009 thin space
    expectOk("1\xC2\xA0" "000 \xE2\x88\x92 50", "950"); // U+00A0 NBSP + U+2212 minus
    expectOk("2 \xC3\x97 3 \xC3\xB7 2", "3");           // × and ÷
    expectErr("\xD1\x84");                              // Cyrillic 'ф' clean UTF-8 error

    if (failures == 0) {
        std::cout << "ALL CTEST CHECKS PASSED!\n";
        return 0;
    }
    std::cerr << failures << " test(s) failed.\n";
    return 1;
}
