#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace calc {

struct Decimal {
    int64_t mantissa = 0;
    int8_t  scale    = 0; // value = mantissa * 10^(-scale), scale in [0..18]
};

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
    std::string ansFormatted() const;
    void   setAns(double value) { ans_ = (value == 0.0 ? 0.0 : value); ansDec_.reset(); }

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
    std::optional<Decimal>   ansDec_;
    AngleMode                angleMode_  = AngleMode::Deg;
    size_t                   maxHistory_ = 100;
    std::vector<HistoryItem> history_;
};

} // namespace calc
