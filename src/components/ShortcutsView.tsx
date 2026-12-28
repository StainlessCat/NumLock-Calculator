import { ArrowRight } from 'lucide-react';

interface ShortcutRow {
  keys: string;
  action: string;
  detail: string;
  tryExpr?: string;
}

const SHORTCUTS: ShortcutRow[] = [
  {
    keys: 'NumLock (или F9)',
    action: 'Показать / свернуть в трей',
    detail:
      'В Windows перехватывается через WH_KEYBOARD_LL без переключения индикатора и с возвратом фокуса в прошлое окно. В браузере также работает F9 для ноутбуков без Numpad.',
  },
  {
    keys: 'Shift + NumLock',
    action: 'Штатное переключение индикатора',
    detail: 'Хук пропускает комбинацию в ОС, позволяя при необходимости выключить или включить лампочку Numpad.',
  },
  {
    keys: 'Tab / Alt + A',
    action: 'Вставить ans в позицию курсора',
    detail: 'Вставляет ссылку на последний зафиксированный результат, сохраняя полную точность double и читаемость формулы.',
    tryExpr: 'sqrt(ans) * 2',
  },
  {
    keys: '+  -  *  /  ^ после Enter',
    action: 'Продолжение расчёта как в Casio',
    detail: 'Сразу после фиксации результата нажатие бинарного оператора автоматически подставляет ans+ (ans-, ans*, ans/, ans^).',
    tryExpr: '1000 + 15%',
  },
  {
    keys: '(  и  )  и  Backspace',
    action: 'Автозакрытие и подсветка парных скобок',
    detail: 'Ввод ( ставит () с курсором внутри или оборачивает выделение. Ввод ) перешагивает закрывающую скобку. Backspace внутри () удаляет пару.',
    tryExpr: 'sin(30 + 15',
  },
  {
    keys: '↑ / ↓',
    action: 'Листать историю выражений',
    detail: 'Позволяет мгновенно вернуть прошлую формулу в строку ввода, поправить один параметр и пересчитать.',
  },
  {
    keys: 'Enter',
    action: 'Зафиксировать результат и обновить Ans',
    detail: 'Автоматически достраивает незакрытые скобки, записывает расчёт в историю и при включённой опции копирует чистое число без пробелов.',
    tryExpr: '1250000 * 1.2',
  },
  {
    keys: 'Esc',
    action: 'Очистить строку / свернуть в трей',
    detail: 'Первое нажатие очищает поле ввода, повторное нажатие по пустой строке сворачивает калькулятор в трей.',
  },
];

interface ShortcutsViewProps {
  onTryExpression: (expr: string) => void;
}

export function ShortcutsView({ onTryExpression }: ShortcutsViewProps) {
  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="pb-6 border-b border-neutral-200 dark:border-neutral-800 space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
          Клавиатурная эргономика и синтаксис
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Все основные сценарии работают без отрыва рук от клавиатуры и совпадают между веб-прототипом и Win32-сборкой
        </p>
      </div>

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden divide-y divide-neutral-200 dark:divide-neutral-800">
        {SHORTCUTS.map((row) => (
          <div
            key={row.keys}
            className="px-5 py-4 grid grid-cols-1 md:grid-cols-[200px_1fr_auto] gap-3 md:gap-6 items-center"
          >
            <div className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              {row.keys}
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {row.action}
              </div>
              <div className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {row.detail}
              </div>
            </div>
            <div className="md:text-right">
              {row.tryExpr && (
                <button
                  type="button"
                  onClick={() => onTryExpression(row.tryExpr!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors whitespace-nowrap"
                >
                  <span>Проверить</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2">
          <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Инженерные функции
          </div>
          <p className="font-mono text-xs text-neutral-600 dark:text-neutral-400 leading-6">
            sin, cos, tan, tg, ctg, asin, acos, atan, sinh, cosh, tanh, sqrt, cbrt, ln, log(x), log(x; base), log2, exp, abs, floor, ceil, round, pow(a; b), mod(a; b)
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2">
          <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Константы и операторы
          </div>
          <p className="font-mono text-xs text-neutral-600 dark:text-neutral-400 leading-6">
            pi, e, ans · правоассоциативная степень 2^3^2 = 512 · факториал 5! = 120 · проценты 1000 + 15% = 1150 · неявное умножение 2pi, 2(3+4), 2ans
          </p>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-2">
          <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Разделитель дроби
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-6">
            Парсер одинаково принимает точку <span className="font-mono font-medium text-neutral-900 dark:text-neutral-200">.</span> и запятую <span className="font-mono font-medium text-neutral-900 dark:text-neutral-200">,</span> вне зависимости от раскладки RU/EN. Аргументы функций разделяются через <span className="font-mono font-medium text-neutral-900 dark:text-neutral-200">;</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
