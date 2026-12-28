import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Minus, Pin, X } from 'lucide-react';
import {
  AngleMode,
  autoCloseExpression,
  findMatchingBracket,
  formatRawNumber,
  formatWithGroups,
  HistoryItem,
  isContinuationOperator,
  previewWithAutoClose,
} from '../core/calcEngine';

export type ViewMode = 'compact' | 'standard' | 'scientific';

interface KeypadDef {
  id: string;
  label: string;
  insert?: string;
  action?: 'clear' | 'backspace' | 'commit';
  colSpan?: number;
  isAccent?: boolean;
  isAns?: boolean;
}

const SCI_KEYS: KeypadDef[] = [
  { id: 'sin', label: 'sin', insert: 'sin()' },
  { id: 'cos', label: 'cos', insert: 'cos()' },
  { id: 'tan', label: 'tan', insert: 'tan()' },
  { id: 'asin', label: 'asin', insert: 'asin()' },
  { id: 'acos', label: 'acos', insert: 'acos()' },
  { id: 'atan', label: 'atan', insert: 'atan()' },
  { id: 'ln', label: 'ln', insert: 'ln()' },
  { id: 'log', label: 'log', insert: 'log()' },
  { id: 'sqrt', label: 'sqrt', insert: 'sqrt()' },
  { id: 'pow', label: 'x^y', insert: '^' },
  { id: 'fact', label: 'x!', insert: '!' },
  { id: 'pct', label: '%', insert: '%' },
  { id: 'pi', label: 'pi', insert: 'pi' },
  { id: 'e', label: 'e', insert: 'e' },
  { id: 'parens', label: '( )', insert: '()' },
];

const STD_KEYS: KeypadDef[] = [
  { id: 'ans', label: 'Ans', insert: 'ans', isAns: true },
  { id: 'clear', label: 'C', action: 'clear' },
  { id: 'back', label: '⌫', action: 'backspace' },
  { id: 'div', label: '/', insert: '/' },
  { id: '7', label: '7', insert: '7' },
  { id: '8', label: '8', insert: '8' },
  { id: '9', label: '9', insert: '9' },
  { id: 'mul', label: '*', insert: '*' },
  { id: '4', label: '4', insert: '4' },
  { id: '5', label: '5', insert: '5' },
  { id: '6', label: '6', insert: '6' },
  { id: 'sub', label: '-', insert: '-' },
  { id: '1', label: '1', insert: '1' },
  { id: '2', label: '2', insert: '2' },
  { id: '3', label: '3', insert: '3' },
  { id: 'add', label: '+', insert: '+' },
  { id: '0', label: '0', insert: '0', colSpan: 2 },
  { id: 'dot', label: '.', insert: '.' },
  { id: 'eq', label: '=', action: 'commit', isAccent: true },
];

interface CalculatorWindowProps {
  expression: string;
  onExpressionChange: (next: string) => void;
  ans: number;
  angleMode: AngleMode;
  viewMode: ViewMode;
  showHistory: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  copyOnEnter: boolean;
  history: HistoryItem[];
  onCommit: (exprToCommit: string) => { ok: boolean; formatted: string };
  onHideToTray: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  justCommitted: boolean;
  onJustCommittedChange: (val: boolean) => void;
  titleMenuOpen: boolean;
  onToggleTitleMenu: () => void;
  renderTitleMenu: (opts: { maxHeight?: number; menuRef: React.RefObject<HTMLDivElement | null> }) => React.ReactNode;
  boundaryRef?: React.RefObject<HTMLElement | null>;
  onTitlebarPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export function CalculatorWindow({
  expression,
  onExpressionChange,
  ans,
  angleMode,
  viewMode,
  showHistory,
  pinned,
  onTogglePin,
  copyOnEnter,
  history,
  onCommit,
  onHideToTray,
  inputRef,
  justCommitted,
  onJustCommittedChange,
  titleMenuOpen,
  onToggleTitleMenu,
  renderTitleMenu,
  boundaryRef,
  onTitlebarPointerDown,
}: CalculatorWindowProps) {
  const [caretPos, setCaretPos] = useState(0);
  const [historyCursor, setHistoryCursor] = useState(-1);
  const [copiedFlash, setCopiedFlash] = useState(false);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [ansHover, setAnsHover] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    maxHeight?: number;
    direction: 'down' | 'up';
  }>({ top: 26, direction: 'down' });

  const copiedTimerRef = useRef<number | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const historyListRef = useRef<HTMLDivElement | null>(null);
  const titleAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleMenuRef = useRef<HTMLDivElement | null>(null);

  const updateTitleMenuPosition = useCallback(() => {
    const anchor = titleAnchorRef.current;
    const btn = menuBtnRef.current;
    const menu = titleMenuRef.current;
    if (!anchor || !btn || !menu) return;

    const anchorRect = anchor.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const boundaryRect = boundaryRef?.current?.getBoundingClientRect();

    // Keep menu strictly within desktop work area (above taskbar) AND browser viewport
    const safeTop = boundaryRect ? Math.max(8, boundaryRect.top + 6) : 8;
    const safeBottom = boundaryRect
      ? Math.min(window.innerHeight - 8, boundaryRect.bottom - 6)
      : window.innerHeight - 8;
    const availableTotal = Math.max(160, safeBottom - safeTop);

    const naturalHeight = menu.scrollHeight;
    const gap = 4;
    const spaceBelow = safeBottom - (btnRect.bottom + gap);
    const spaceAbove = btnRect.top - gap - safeTop;

    let direction: 'down' | 'up' = 'down';
    let viewportTop = btnRect.bottom + gap;
    let maxHeight: number | undefined;

    if (naturalHeight <= spaceBelow) {
      direction = 'down';
      viewportTop = btnRect.bottom + gap;
    } else {
      // Does not fit below: flip menu upward and clamp strictly above taskbar & inside viewport
      direction = 'up';
      const effectiveHeight = Math.min(naturalHeight, availableTotal);
      if (naturalHeight <= spaceAbove) {
        viewportTop = btnRect.top - gap - naturalHeight;
      } else {
        viewportTop = Math.max(safeTop, Math.min(btnRect.top - gap - effectiveHeight, safeBottom - effectiveHeight));
      }
      if (naturalHeight > availableTotal) {
        maxHeight = availableTotal;
      }
    }

    setMenuPosition({
      top: Math.round(viewportTop - anchorRect.top),
      maxHeight,
      direction,
    });
  }, [boundaryRef]);

  useLayoutEffect(() => {
    if (!titleMenuOpen) return;
    updateTitleMenuPosition();
    const onReflow = () => updateTitleMenuPosition();
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [titleMenuOpen, viewMode, showHistory, updateTitleMenuPosition]);

  const preview = useMemo(
    () => previewWithAutoClose(expression, ans, angleMode),
    [expression, ans, angleMode],
  );

  const bracketMatch = useMemo(
    () => findMatchingBracket(expression, caretPos),
    [expression, caretPos],
  );

  const lastRawResult = useMemo(() => {
    if (preview.eval.status === 'ok') return preview.eval.formatted;
    return formatRawNumber(ans);
  }, [preview, ans]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  // Keep history scrolled to the newest entry at the bottom
  useEffect(() => {
    if (showHistory && historyListRef.current) {
      historyListRef.current.scrollTop = historyListRef.current.scrollHeight;
    }
  }, [showHistory, history.length]);

  const syncCaret = () => {
    const el = inputRef.current;
    if (!el) return;
    setCaretPos(el.selectionStart ?? expression.length);
    setScrollLeft(el.scrollLeft);
  };

  const setInputAndCaret = (nextExpr: string, start: number, end = start) => {
    onExpressionChange(nextExpr);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
      setCaretPos(start);
      setScrollLeft(el.scrollLeft);
    });
  };

  const flashCopied = () => {
    setCopiedFlash(true);
    if (copiedTimerRef.current) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => setCopiedFlash(false), 1000);
  };

  const copyRawResult = async (raw: string) => {
    try {
      await navigator.clipboard.writeText(raw);
      flashCopied();
    } catch {
      // Fallback if clipboard API blocked in sandbox
      flashCopied();
    }
  };

  const handleCommitAction = () => {
    const closedExpr = autoCloseExpression(expression);
    const res = onCommit(closedExpr);
    if (!res.ok) return;

    setHistoryCursor(-1);
    onJustCommittedChange(true);
    if (copyOnEnter) {
      void copyRawResult(res.formatted);
    }
    setInputAndCaret(res.formatted, 0, res.formatted.length);
  };

  const insertTokenAtCaret = (token: string, moveInsideParens = false) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? expression.length;
    const end = el?.selectionEnd ?? expression.length;

    const base = justCommitted && start === 0 && end === expression.length ? '' : expression;
    const selStart = justCommitted && start === 0 && end === expression.length ? 0 : start;
    const selEnd = justCommitted && start === 0 && end === expression.length ? 0 : end;

    onJustCommittedChange(false);
    setHistoryCursor(-1);

    const next = base.slice(0, selStart) + token + base.slice(selEnd);
    const nextCaret = selStart + token.length - (moveInsideParens ? 1 : 0);
    setInputAndCaret(next, nextCaret);
  };

  const navigateHistory = (delta: number) => {
    if (history.length === 0) return;

    let nextCursor = historyCursor;
    if (nextCursor < 0) {
      if (delta > 0) nextCursor = 0;
      else return;
    } else {
      nextCursor += delta;
    }

    if (nextCursor < 0) {
      setHistoryCursor(-1);
      onJustCommittedChange(false);
      setInputAndCaret('', 0);
      return;
    }

    if (nextCursor >= history.length) {
      nextCursor = history.length - 1;
    }

    const item = history[history.length - 1 - nextCursor];
    setHistoryCursor(nextCursor);
    onJustCommittedChange(false);
    setInputAndCaret(item.expression, item.expression.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const start = el.selectionStart ?? expression.length;
    const end = el.selectionEnd ?? expression.length;

    if (e.key === 'Enter') {
      e.preventDefault();
      handleCommitAction();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      if (expression.length > 0) {
        onJustCommittedChange(false);
        setHistoryCursor(-1);
        setInputAndCaret('', 0);
      } else {
        onHideToTray();
      }
      return;
    }

    // Tab or Alt+A -> insert "ans" at caret
    if (e.key === 'Tab' || (e.altKey && (e.key === 'a' || e.key === 'A' || e.code === 'KeyA'))) {
      e.preventDefault();
      insertTokenAtCaret('ans');
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      navigateHistory(1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      navigateHistory(-1);
      return;
    }

    // Casio continuation: immediately after Enter, typing + - * / ^ inserts "ans+" etc.
    if (justCommitted && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && isContinuationOperator(e.key)) {
      e.preventDefault();
      onJustCommittedChange(false);
      setHistoryCursor(-1);
      const next = `ans${e.key}`;
      setInputAndCaret(next, next.length);
      return;
    }

    // Auto-close '(' -> '()' or wrap selection in '(...)'
    if (e.key === '(' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onJustCommittedChange(false);
      setHistoryCursor(-1);
      if (end > start) {
        const wrapped = `(${expression.slice(start, end)})`;
        const next = expression.slice(0, start) + wrapped + expression.slice(end);
        setInputAndCaret(next, start + wrapped.length);
      } else {
        const next = expression.slice(0, start) + '()' + expression.slice(end);
        setInputAndCaret(next, start + 1);
      }
      return;
    }

    // Step over existing ')'
    if (e.key === ')' && !e.ctrlKey && !e.metaKey && !e.altKey && start === end && expression[start] === ')') {
      e.preventDefault();
      setInputAndCaret(expression, start + 1);
      return;
    }

    // Backspace inside empty '()' removes both
    if (e.key === 'Backspace' && start === end && start > 0 && expression[start - 1] === '(' && expression[start] === ')') {
      e.preventDefault();
      const next = expression.slice(0, start - 1) + expression.slice(start + 1);
      setInputAndCaret(next, start - 1);
      return;
    }
  };

  const handleButtonPress = (def: KeypadDef) => {
    if (def.action === 'clear') {
      onJustCommittedChange(false);
      setHistoryCursor(-1);
      setInputAndCaret('', 0);
      return;
    }

    if (def.action === 'backspace') {
      const el = inputRef.current;
      const start = el?.selectionStart ?? expression.length;
      const end = el?.selectionEnd ?? expression.length;
      onJustCommittedChange(false);
      if (end > start) {
        const next = expression.slice(0, start) + expression.slice(end);
        setInputAndCaret(next, start);
      } else if (start > 0) {
        if (expression[start - 1] === '(' && expression[start] === ')') {
          const next = expression.slice(0, start - 1) + expression.slice(start + 1);
          setInputAndCaret(next, start - 1);
        } else {
          const next = expression.slice(0, start - 1) + expression.slice(start);
          setInputAndCaret(next, start - 1);
        }
      } else {
        inputRef.current?.focus();
      }
      return;
    }

    if (def.action === 'commit') {
      handleCommitAction();
      return;
    }

    if (def.insert) {
      if (justCommitted && def.insert.length === 1 && isContinuationOperator(def.insert)) {
        onJustCommittedChange(false);
        const next = `ans${def.insert}`;
        setInputAndCaret(next, next.length);
        return;
      }
      const moveInside = def.insert.endsWith('()');
      insertTokenAtCaret(def.insert, moveInside);
    }
  };

  const windowWidthClass =
    viewMode === 'scientific'
      ? 'w-[492px] max-w-full'
      : viewMode === 'standard'
        ? 'w-[320px] max-w-full'
        : 'w-[348px] max-w-full';

  const renderedChars = useMemo(() => {
    return expression.split('').map((ch, idx) => {
      const isMatchedChar =
        bracketMatch.found &&
        bracketMatch.matched &&
        (idx === bracketMatch.openPos || idx === bracketMatch.closePos);
      const isMismatchedChar =
        bracketMatch.found && !bracketMatch.matched && idx === bracketMatch.openPos;

      if (isMatchedChar) {
        return (
          <span
            key={idx}
            className="rounded-[3px] bg-blue-500/20 text-blue-700 dark:bg-blue-400/30 dark:text-blue-200 font-semibold"
          >
            {ch}
          </span>
        );
      }
      if (isMismatchedChar) {
        return (
          <span
            key={idx}
            className="rounded-[3px] bg-red-500/20 text-red-700 dark:bg-red-500/35 dark:text-red-200 font-semibold"
          >
            {ch}
          </span>
        );
      }
      return <React.Fragment key={idx}>{ch}</React.Fragment>;
    });
  }, [expression, bracketMatch]);

  return (
    <div
      className={`${windowWidthClass} relative rounded-xl border border-neutral-300/90 dark:border-neutral-700/90 bg-neutral-100/95 dark:bg-[#202020]/95 shadow-2xl shadow-black/15 dark:shadow-black/50 backdrop-blur-md transition-[max-width] duration-150 ease-out`}
      role="region"
      aria-label="Окно NumLock Calculator"
    >
      {/* Win11 ToolWindow Titlebar */}
      <div
        onPointerDown={onTitlebarPointerDown}
        className={`flex items-center justify-between px-2.5 py-2 rounded-t-xl border-b border-neutral-200/80 dark:border-neutral-800 bg-neutral-200/50 dark:bg-[#1a1a1a]/90 select-none ${
          onTitlebarPointerDown ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <div ref={titleAnchorRef} className="relative flex items-center gap-1.5 min-w-0">
          <button
            ref={menuBtnRef}
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleTitleMenu();
            }}
            aria-label="Меню калькулятора"
            aria-haspopup="menu"
            aria-expanded={titleMenuOpen}
            title="Меню настроек (как в трее)"
            className={`p-0.5 rounded transition-colors shrink-0 ${
              titleMenuOpen
                ? 'bg-blue-600/15 text-blue-700 dark:text-blue-300'
                : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-300/60 dark:hover:bg-neutral-700/70'
            }`}
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                titleMenuOpen && menuPosition.direction === 'up' ? 'rotate-180' : ''
              }`}
            />
          </button>
          <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300 tracking-tight whitespace-nowrap">
            NumLock Calculator
          </span>

          {titleMenuOpen && (
            <div
              className="absolute left-0 z-50"
              style={{ top: `${menuPosition.top}px` }}
            >
              {renderTitleMenu({
                maxHeight: menuPosition.maxHeight,
                menuRef: titleMenuRef,
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={onTogglePin}
            title={pinned ? 'Закреплён поверх окон' : 'Закрепить поверх окон'}
            aria-label={pinned ? 'Открепить окно' : 'Закрепить окно поверх других'}
            className={`p-1 rounded transition-colors ${
              pinned
                ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
                : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-300/50 dark:hover:bg-neutral-700/60'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onHideToTray}
            title="Свернуть в трей (NumLock)"
            aria-label="Свернуть в трей"
            className="p-1 rounded text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-300/50 dark:hover:bg-neutral-700/60 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onHideToTray}
            title="Скрыть в трей"
            aria-label="Закрыть в трей"
            className="p-1 rounded text-neutral-500 hover:text-white hover:bg-red-600 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="p-2.5 space-y-2">
        {/* Optional In-Window History Drawer ABOVE Input (newest entries at bottom) */}
        {showHistory && (
          <div
            ref={historyListRef}
            className="rounded-lg border border-neutral-300/80 dark:border-neutral-700/80 bg-white dark:bg-[#262626] max-h-32 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800"
          >
            {history.length === 0 ? (
              <div className="px-3 py-3 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                История пуста — нажмите Enter для записи расчёта
              </div>
            ) : (
              history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onJustCommittedChange(false);
                    setInputAndCaret(item.expression, item.expression.length);
                  }}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/50 transition-colors"
                >
                  <span className="font-mono text-xs text-neutral-600 dark:text-neutral-300 truncate">
                    {item.expression}
                  </span>
                  <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums shrink-0">
                    = {formatWithGroups(item.formatted)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}

        {/* RichEdit Input with Real-Time Bracket Highlighting & Ghost Auto-Close */}
        <div className="relative rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#2b2b2b] focus-within:border-blue-600 dark:focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all overflow-hidden">
          <div
            ref={backdropRef}
            aria-hidden="true"
            className="pointer-events-none px-3 py-2.5 font-mono text-lg leading-7 whitespace-pre overflow-hidden text-neutral-900 dark:text-neutral-100 tabular-nums"
          >
            <div
              className="inline-block will-change-transform"
              style={{ transform: `translateX(-${scrollLeft}px)` }}
            >
              {expression.length > 0 ? (
                <>
                  {renderedChars}
                  {preview.autoClosed > 0 && (
                    <span className="text-neutral-400/75 dark:text-neutral-500/80">
                      {')'.repeat(preview.autoClosed)}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-neutral-400 dark:text-neutral-500 text-base">
                  Введите выражение…
                </span>
              )}
            </div>
          </div>

          <input
            ref={inputRef}
            type="text"
            value={expression}
            spellCheck={false}
            autoComplete="off"
            aria-label="Поле ввода выражения"
            onChange={(e) => {
              onJustCommittedChange(false);
              setHistoryCursor(-1);
              onExpressionChange(e.target.value);
              setCaretPos(e.target.selectionStart ?? e.target.value.length);
              setScrollLeft(e.target.scrollLeft);
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={syncCaret}
            onClick={syncCaret}
            onSelect={syncCaret}
            onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
            className="absolute inset-0 w-full h-full px-3 py-2.5 font-mono text-lg leading-7 bg-transparent text-transparent caret-neutral-900 dark:caret-neutral-100 focus:outline-none tabular-nums selection:bg-blue-500/25"
          />
        </div>

        {/* Live Preview Bar (Grouped Thousands Display -> Copies Raw Unspaced Number) */}
        <button
          type="button"
          onClick={() => {
            void copyRawResult(lastRawResult);
            inputRef.current?.focus();
          }}
          title={`Нажмите, чтобы скопировать чистое число: ${lastRawResult}`}
          className="group w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md hover:bg-neutral-200/70 dark:hover:bg-neutral-800/80 transition-colors text-right"
        >
          <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 dark:text-neutral-500 group-hover:text-neutral-600 dark:group-hover:text-neutral-300 transition-colors whitespace-nowrap">
            {copiedFlash ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  Скопировано
                </span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 opacity-70" />
                <span>Клик — копировать</span>
              </>
            )}
          </span>

          <span
            className={`font-mono text-base font-semibold tabular-nums truncate ${
              copiedFlash || preview.eval.status === 'ok'
                ? 'text-emerald-700 dark:text-emerald-400'
                : preview.eval.status === 'error'
                  ? 'text-red-600 dark:text-red-400 text-xs font-sans font-medium'
                  : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {preview.eval.status === 'ok' && (
              <>
                = {formatWithGroups(preview.eval.formatted)}
                {preview.autoClosed > 0 && (
                  <span className="ml-1.5 text-xs font-normal text-neutral-500 dark:text-neutral-400">
                    (+{preview.autoClosed} &apos;)&apos;)
                  </span>
                )}
              </>
            )}
            {preview.eval.status === 'empty' && (
              <>Ans = {formatWithGroups(formatRawNumber(ans))}</>
            )}
            {preview.eval.status === 'incomplete' && '...'}
            {preview.eval.status === 'error' && preview.eval.error}
          </span>
        </button>

        {/* Standard / Scientific Keypads */}
        {viewMode !== 'compact' && (
          <div
            className={`grid gap-1.5 pt-0.5 ${
              viewMode === 'scientific' ? 'grid-cols-7' : 'grid-cols-4'
            }`}
          >
            {viewMode === 'scientific' ? (
              <>
                {[0, 1, 2, 3, 4].map((rowIdx) => {
                  const sciSlice = SCI_KEYS.slice(rowIdx * 3, rowIdx * 3 + 3);
                  const stdSlice =
                    rowIdx < 4
                      ? STD_KEYS.slice(rowIdx * 4, rowIdx * 4 + 4)
                      : STD_KEYS.slice(16);

                  return (
                    <React.Fragment key={rowIdx}>
                      {sciSlice.map((def) => (
                        <button
                          key={def.id}
                          type="button"
                          onClick={() => handleButtonPress(def)}
                          className="h-9 rounded-md border border-neutral-300/80 dark:border-neutral-700 bg-neutral-200/70 dark:bg-[#2d2d2d] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-300/70 dark:hover:bg-[#383838] active:scale-[0.97] text-xs font-mono font-medium transition-all"
                        >
                          {def.label}
                        </button>
                      ))}
                      {stdSlice.map((def) => (
                        <div
                          key={def.id}
                          className={`relative ${def.colSpan === 2 ? 'col-span-2' : ''}`}
                          onMouseEnter={() => def.isAns && setAnsHover(true)}
                          onMouseLeave={() => def.isAns && setAnsHover(false)}
                        >
                          <button
                            type="button"
                            onClick={() => handleButtonPress(def)}
                            className={`w-full h-9 rounded-md text-sm font-medium active:scale-[0.97] transition-all ${
                              def.isAccent
                                ? 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 font-semibold'
                                : def.isAns
                                  ? 'border border-blue-400/50 dark:border-blue-500/40 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 font-mono text-xs font-semibold'
                                  : 'border border-neutral-300/90 dark:border-neutral-700 bg-white dark:bg-[#363636] text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-[#404040]'
                            }`}
                          >
                            {def.label}
                          </button>
                          {def.isAns && ansHover && (
                            <div className="pointer-events-none absolute -top-9 left-0 z-20 px-2 py-1 rounded bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-mono whitespace-nowrap shadow-lg">
                              Ans = {formatWithGroups(formatRawNumber(ans))} · Tab / Alt+A
                            </div>
                          )}
                        </div>
                      ))}
                    </React.Fragment>
                  );
                })}
              </>
            ) : (
              STD_KEYS.map((def) => (
                <div
                  key={def.id}
                  className={`relative ${def.colSpan === 2 ? 'col-span-2' : ''}`}
                  onMouseEnter={() => def.isAns && setAnsHover(true)}
                  onMouseLeave={() => def.isAns && setAnsHover(false)}
                >
                  <button
                    type="button"
                    onClick={() => handleButtonPress(def)}
                    className={`w-full h-10 rounded-md text-sm font-medium active:scale-[0.97] transition-all ${
                      def.isAccent
                        ? 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 font-semibold'
                        : def.isAns
                          ? 'border border-blue-400/50 dark:border-blue-500/40 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 font-mono text-xs font-semibold'
                          : 'border border-neutral-300/90 dark:border-neutral-700 bg-white dark:bg-[#363636] text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-[#404040]'
                    }`}
                  >
                    {def.label}
                  </button>
                  {def.isAns && ansHover && (
                    <div className="pointer-events-none absolute -top-9 left-0 z-20 px-2 py-1 rounded bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-[11px] font-mono whitespace-nowrap shadow-lg">
                      Ans = {formatWithGroups(formatRawNumber(ans))} · Tab / Alt+A
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
