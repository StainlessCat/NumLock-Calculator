import type React from 'react';
import { Check, LogOut } from 'lucide-react';
import { AngleMode } from '../core/calcEngine';
import { ViewMode } from './CalculatorWindow';

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppContextMenuProps {
  calcVisible: boolean;
  viewMode: ViewMode;
  angleMode: AngleMode;
  themeMode: ThemeMode;
  showHistory: boolean;
  copyOnEnter: boolean;
  autoStart: boolean;
  onToggleVisibility: () => void;
  onSetViewMode: (mode: ViewMode) => void;
  onSetAngleMode: (mode: AngleMode) => void;
  onSetThemeMode: (mode: ThemeMode) => void;
  onToggleHistory: () => void;
  onToggleCopyOnEnter: () => void;
  onToggleAutoStart: () => void;
  onExit: () => void;
  onClose: () => void;
  className?: string;
  style?: React.CSSProperties;
  menuRef?: React.Ref<HTMLDivElement>;
}

export function AppContextMenu({
  calcVisible,
  viewMode,
  angleMode,
  themeMode,
  showHistory,
  copyOnEnter,
  autoStart,
  onToggleVisibility,
  onSetViewMode,
  onSetAngleMode,
  onSetThemeMode,
  onToggleHistory,
  onToggleCopyOnEnter,
  onToggleAutoStart,
  onExit,
  onClose,
  className = '',
  style,
  menuRef,
}: AppContextMenuProps) {
  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Меню NumLock Calculator"
      onClick={(e) => e.stopPropagation()}
      style={style}
      className={`w-64 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#252525] shadow-xl py-1 z-50 text-xs text-neutral-800 dark:text-neutral-200 select-none overflow-y-auto ${className}`}
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleVisibility();
          onClose();
        }}
        className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between font-medium"
      >
        <span>{calcVisible ? 'Скрыть' : 'Показать'}</span>
        <span className="font-mono text-[11px] text-neutral-400">NumLock</span>
      </button>

      <div className="my-1 border-t border-neutral-200 dark:border-neutral-700" />
      <div className="px-3 py-0.5 text-[10px] font-medium uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
        Вид окна
      </div>
      {(
        [
          ['compact', 'Компактный'],
          ['standard', 'Обычный'],
          ['scientific', 'Инженерный'],
        ] as const
      ).map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          role="menuitemradio"
          aria-checked={viewMode === mode}
          onClick={() => {
            onSetViewMode(mode);
            onClose();
          }}
          className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
        >
          <span>{label}</span>
          {viewMode === mode && (
            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          )}
        </button>
      ))}

      <div className="my-1 border-t border-neutral-200 dark:border-neutral-700" />
      <div className="px-3 py-0.5 text-[10px] font-medium uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
        Единицы углов
      </div>
      {(
        [
          ['deg', 'Градусы (DEG)'],
          ['rad', 'Радианы (RAD)'],
          ['grad', 'Грады (GRAD)'],
        ] as const
      ).map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          role="menuitemradio"
          aria-checked={angleMode === mode}
          onClick={() => {
            onSetAngleMode(mode);
            onClose();
          }}
          className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
        >
          <span>{label}</span>
          {angleMode === mode && (
            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          )}
        </button>
      ))}

      <div className="my-1 border-t border-neutral-200 dark:border-neutral-700" />
      <div className="px-3 py-0.5 text-[10px] font-medium uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
        Тема оформления
      </div>
      {(
        [
          ['system', 'Системная'],
          ['light', 'Светлая'],
          ['dark', 'Тёмная'],
        ] as const
      ).map(([theme, label]) => (
        <button
          key={theme}
          type="button"
          role="menuitemradio"
          aria-checked={themeMode === theme}
          onClick={() => {
            onSetThemeMode(theme);
            onClose();
          }}
          className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
        >
          <span>{label}</span>
          {themeMode === theme && (
            <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          )}
        </button>
      ))}

      <div className="my-1 border-t border-neutral-200 dark:border-neutral-700" />

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={showHistory}
        onClick={() => {
          onToggleHistory();
          onClose();
        }}
        className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
      >
        <span>История вычислений</span>
        {showHistory && (
          <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        )}
      </button>

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={copyOnEnter}
        onClick={() => {
          onToggleCopyOnEnter();
          onClose();
        }}
        className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
      >
        <span>Копировать результат по Enter</span>
        {copyOnEnter && (
          <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        )}
      </button>

      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={autoStart}
        onClick={() => {
          onToggleAutoStart();
          onClose();
        }}
        className="w-full px-3 py-1 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700/60 flex items-center justify-between"
      >
        <span>Запускать вместе с Windows</span>
        {autoStart && (
          <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        )}
      </button>

      <div className="my-1 border-t border-neutral-200 dark:border-neutral-700" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          onExit();
        }}
        className="w-full px-3 py-1 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 flex items-center justify-between font-medium"
      >
        <span>Выход</span>
        <LogOut className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
