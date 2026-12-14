import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Delete,
  History,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  type AngleUnit,
  evaluateScientificExpression,
  formatCalculatorNumber,
} from '../utils/scientificMath';

interface CalcHistoryEntry {
  id: string;
  expr: string;
  result: string;
  angleUnit: AngleUnit;
}

interface ScientificCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

type CalcMode = 'standard' | 'scientific';

const HISTORY_STORAGE_KEY = 'boq_sci_calc_history_v1';
const MEMORY_STORAGE_KEY = 'boq_sci_calc_memory_v1';
const ANGLE_STORAGE_KEY = 'boq_sci_calc_angle_v1';
const MODE_STORAGE_KEY = 'boq_calc_mode_v1';

const TOKEN_SUFFIXES = [
  'tenpow(',
  'asin(',
  'acos(',
  'atan(',
  'sqrt(',
  'cbrt(',
  'sin(',
  'cos(',
  'tan(',
  'log(',
  'exp(',
  'abs(',
  'ln(',
  'Ans',
  '√(',
  '∛(',
];

function loadSavedHistory(): CalcHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 25) : [];
  } catch {
    return [];
  }
}

function loadSavedMemory(): number {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function loadSavedAngle(): AngleUnit {
  try {
    return localStorage.getItem(ANGLE_STORAGE_KEY) === 'RAD' ? 'RAD' : 'DEG';
  } catch {
    return 'DEG';
  }
}

function loadSavedMode(): CalcMode {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'scientific' ? 'scientific' : 'standard';
  } catch {
    return 'standard';
  }
}

function formatReadableExpression(expr: string): string {
  return expr
    .replace(/tenpow\(/g, '10^(')
    .replace(/exp\(/g, 'e^(')
    .replace(/sqrt\(/g, '√(')
    .replace(/cbrt\(/g, '∛(')
    .replace(/asin\(/g, 'sin⁻¹(')
    .replace(/acos\(/g, 'cos⁻¹(')
    .replace(/atan\(/g, 'tan⁻¹(');
}

export const ScientificCalculatorModal: React.FC<ScientificCalculatorModalProps> = ({
  open,
  onClose,
  onNotify,
}) => {
  const [expr, setExpr] = useState<string>('');
  const [displayResult, setDisplayResult] = useState<string>('0');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [justEvaluated, setJustEvaluated] = useState<boolean>(false);
  const [ansValue, setAnsValue] = useState<number>(0);
  const [angleUnit, setAngleUnit] = useState<AngleUnit>(() => loadSavedAngle());
  const [calcMode, setCalcMode] = useState<CalcMode>(() => loadSavedMode());
  const [secondMode, setSecondMode] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [history, setHistory] = useState<CalcHistoryEntry[]>(() => loadSavedHistory());
  const [memory, setMemory] = useState<number>(() => loadSavedMemory());
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 25)));
    } catch {
      // ignore storage quota issues
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(MEMORY_STORAGE_KEY, String(memory));
    } catch {
      // ignore
    }
  }, [memory]);

  useEffect(() => {
    try {
      localStorage.setItem(ANGLE_STORAGE_KEY, angleUnit);
    } catch {
      // ignore
    }
  }, [angleUnit]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, calcMode);
    } catch {
      // ignore
    }
  }, [calcMode]);

  const liveEval = useMemo(() => {
    if (!expr.trim() || justEvaluated) return null;
    const res = evaluateScientificExpression(expr, angleUnit, ansValue);
    return res.ok ? res : null;
  }, [expr, angleUnit, ansValue, justEvaluated]);

  const appendInput = useCallback(
    (token: string, opts?: { continueWithLast?: boolean }) => {
      setErrorMsg('');
      setExpr((prev) => {
        if (justEvaluated) {
          setJustEvaluated(false);
          if (opts?.continueWithLast) {
            const base = displayResult !== 'خطأ رياضي' ? displayResult : '0';
            return `${base}${token}`;
          }
          return token;
        }
        return `${prev}${token}`;
      });
    },
    [justEvaluated, displayResult]
  );

  const handleDigit = useCallback(
    (digit: string) => {
      setErrorMsg('');
      setExpr((prev) => {
        if (justEvaluated) {
          setJustEvaluated(false);
          return digit === '.' ? '0.' : digit;
        }
        if (digit === '.') {
          // Prevent multiple dots inside the same trailing number segment
          const match = prev.match(/([0-9.]+)$/);
          if (match && match[1].includes('.')) return prev;
          if (!match) return `${prev}0.`;
        }
        return `${prev}${digit}`;
      });
    },
    [justEvaluated]
  );

  const handleOperator = useCallback(
    (op: string) => {
      setErrorMsg('');
      setExpr((prev) => {
        if (justEvaluated) {
          setJustEvaluated(false);
          const base = displayResult !== 'خطأ رياضي' ? displayResult : '0';
          return `${base}${op}`;
        }
        if (!prev) {
          return op === '−' || op === '-' ? '−' : `0${op}`;
        }
        const lastChar = prev.slice(-1);
        if (['+', '−', '-', '×', '÷', '*', '/', '^'].includes(lastChar)) {
          return `${prev.slice(0, -1)}${op}`;
        }
        return `${prev}${op}`;
      });
    },
    [justEvaluated, displayResult]
  );

  const handleBackspace = useCallback(() => {
    setErrorMsg('');
    if (justEvaluated) {
      setJustEvaluated(false);
      setExpr('');
      setDisplayResult('0');
      return;
    }
    setExpr((prev) => {
      if (!prev) return '';
      for (const suffix of TOKEN_SUFFIXES) {
        if (prev.endsWith(suffix)) {
          return prev.slice(0, prev.length - suffix.length);
        }
      }
      return prev.slice(0, -1);
    });
  }, [justEvaluated]);

  const handleClearAll = useCallback(() => {
    setExpr('');
    setDisplayResult('0');
    setErrorMsg('');
    setJustEvaluated(false);
  }, []);

  const handleToggleSign = useCallback(() => {
    setErrorMsg('');
    if (justEvaluated) {
      const numeric = Number(displayResult);
      if (Number.isFinite(numeric)) {
        const flipped = formatCalculatorNumber(-numeric);
        setDisplayResult(flipped);
        setExpr(flipped);
        setAnsValue(-numeric);
      }
      return;
    }
    setExpr((prev) => {
      if (!prev) return '−';
      if (prev.endsWith('−')) return prev.slice(0, -1);
      const match = prev.match(/^(.*?)(−?\d+(?:\.\d+)?)$/);
      if (match) {
        const prefix = match[1];
        const num = match[2];
        if (num.startsWith('−')) {
          return `${prefix}${num.slice(1)}`;
        }
        return `${prefix}(−${num})`;
      }
      return `${prev}−`;
    });
  }, [justEvaluated, displayResult]);

  const handleReciprocal = useCallback(() => {
    setErrorMsg('');
    if (justEvaluated) {
      const base = displayResult !== 'خطأ رياضي' ? displayResult : '0';
      setJustEvaluated(false);
      setExpr(`1÷(${base})`);
      return;
    }
    setExpr((prev) => {
      if (!prev) return '1÷(';
      const match = prev.match(/^(.*?)(\d+(?:\.\d+)?)$/);
      if (match) {
        return `${match[1]}(1÷${match[2]})`;
      }
      return `1÷(${prev})`;
    });
  }, [justEvaluated, displayResult]);

  const handleEvaluate = useCallback(() => {
    const targetExpr = expr.trim();
    if (!targetExpr) return;

    const res = evaluateScientificExpression(targetExpr, angleUnit, ansValue);
    if (!res.ok || res.value === undefined || !res.formatted) {
      setErrorMsg(res.error || 'خطأ في الصيغة');
      return;
    }

    setErrorMsg('');
    setDisplayResult(res.formatted);
    setAnsValue(res.value);
    setJustEvaluated(true);

    const entry: CalcHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      expr: targetExpr,
      result: res.formatted,
      angleUnit,
    };
    setHistory((prev) => [entry, ...prev].slice(0, 25));
  }, [expr, angleUnit, ansValue]);

  const getCurrentNumericValue = useCallback((): number | null => {
    if (justEvaluated) {
      const n = Number(displayResult);
      return Number.isFinite(n) ? n : null;
    }
    if (liveEval?.ok && liveEval.value !== undefined) {
      return liveEval.value;
    }
    const direct = Number(expr.replace(/−/g, '-'));
    return expr.trim() && Number.isFinite(direct) ? direct : null;
  }, [justEvaluated, displayResult, liveEval, expr]);

  const handleMemoryOp = useCallback(
    (op: 'MC' | 'MR' | 'M+' | 'M-') => {
      if (op === 'MC') {
        setMemory(0);
        return;
      }
      if (op === 'MR') {
        const formatted = formatCalculatorNumber(memory);
        appendInput(formatted);
        return;
      }
      const current = getCurrentNumericValue();
      if (current === null) return;
      setMemory((prev) => (op === 'M+' ? prev + current : prev - current));
    },
    [memory, appendInput, getCurrentNumericValue]
  );

  const handleCopyResult = useCallback(async () => {
    const valueToCopy = justEvaluated
      ? displayResult
      : liveEval?.formatted || (expr.trim() ? expr : displayResult);
    if (!valueToCopy || valueToCopy === 'خطأ رياضي') return;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(valueToCopy);
      } else {
        const ta = document.createElement('textarea');
        ta.value = valueToCopy;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      onNotify?.(`تم نسخ الناتج (${valueToCopy}) للحافظة`);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onNotify?.('تعذر النسخ التلقائي — يمكنك تحديد الرقم ونسخه يدوياً');
    }
  }, [justEvaluated, displayResult, liveEval, expr, onNotify]);

  // Desktop keyboard support when modal is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEvaluate();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
        return;
      }
      if (/^[0-9.]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
        return;
      }
      if (e.key === '+') {
        e.preventDefault();
        handleOperator('+');
      } else if (e.key === '-') {
        e.preventDefault();
        handleOperator('−');
      } else if (e.key === '*') {
        e.preventDefault();
        handleOperator('×');
      } else if (e.key === '/') {
        e.preventDefault();
        handleOperator('÷');
      } else if (e.key === '^') {
        e.preventDefault();
        handleOperator('^');
      } else if (e.key === '%' || e.key === '(' || e.key === ')') {
        e.preventDefault();
        appendInput(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, handleEvaluate, handleBackspace, handleDigit, handleOperator, appendInput]);

  if (!open) return null;

  const isScientific = calcMode === 'scientific';
  const sciBtnClass =
    'h-11 rounded-xl border border-slate-800 bg-[#0b0f19] hover:bg-slate-800/80 active:scale-95 text-xs sm:text-sm font-semibold text-cyan-300 transition-all duration-100 select-none touch-manipulation flex items-center justify-center';
  const primaryKeyHeight = isScientific ? 'h-12 sm:h-[52px]' : 'h-14 sm:h-[58px]';
  const numBtnClass = `${primaryKeyHeight} rounded-xl border border-slate-800 bg-slate-800/65 hover:bg-slate-700/75 active:scale-95 text-lg sm:text-xl font-bold text-slate-100 font-num transition-all duration-100 select-none touch-manipulation flex items-center justify-center`;
  const opBtnClass = `${primaryKeyHeight} rounded-xl border border-cyan-500/30 bg-cyan-500/12 hover:bg-cyan-500/20 active:scale-95 text-xl font-bold text-cyan-300 font-num transition-all duration-100 select-none touch-manipulation flex items-center justify-center`;

  const shownMainValue = errorMsg
    ? errorMsg
    : justEvaluated
    ? displayResult
    : liveEval?.formatted || (expr ? '' : '0');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-sm md:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="الحاسبة"
        className="w-full md:max-w-[430px] rounded-t-3xl md:rounded-2xl bg-[#111827] border-t md:border border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[93dvh]"
      >
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2 pb-0.5 flex justify-center">
          <div className="h-1 w-10 rounded-full bg-slate-700" />
        </div>

        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/90">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="./calculator-logo.png"
              alt="الحاسبة"
              className="h-6 w-6 object-contain shrink-0"
            />
            <h2 className="text-sm sm:text-base font-bold text-slate-100 truncate">
              الحاسبة
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isScientific && (
              <>
                <button
                  type="button"
                  onClick={() => setAngleUnit((u) => (u === 'DEG' ? 'RAD' : 'DEG'))}
                  className="min-h-[36px] min-w-[52px] rounded-lg border border-slate-700 bg-[#0b0f19] px-2.5 text-xs font-bold font-num text-emerald-300 hover:bg-slate-800 transition-colors"
                  title="تبديل وحدة الزاوية (درجات / راديان)"
                >
                  {angleUnit}
                </button>

                <button
                  type="button"
                  onClick={() => setSecondMode((s) => !s)}
                  className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                    secondMode
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:bg-slate-800'
                  }`}
                  title="تبديل الدوال العكسية والجذور التكعيبية"
                >
                  2nd
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setShowHistory((h) => !h)}
              className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center gap-1 rounded-lg border px-2 text-xs font-bold transition-colors ${
                showHistory
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-300'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:bg-slate-800'
              }`}
              aria-label="سجل العمليات"
              title="سجل العمليات السابقة"
            >
              <History className="h-4 w-4" />
              {history.length > 0 && <span className="font-num text-[11px]">{history.length}</span>}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الحاسبة"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-100 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher: Standard vs Scientific */}
        <div className="px-4 py-2 bg-[#0f1624] border-b border-slate-800/80">
          <div
            role="tablist"
            aria-label="نوع الحاسبة"
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#0b0f19] border border-slate-800 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isScientific}
              onClick={() => {
                setCalcMode('standard');
                setShowHistory(false);
              }}
              className={`rounded-lg py-1.5 px-3 text-xs sm:text-sm font-bold transition-all ${
                !isScientific
                  ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              حاسبة عادية
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isScientific}
              onClick={() => {
                setCalcMode('scientific');
                setShowHistory(false);
              }}
              className={`rounded-lg py-1.5 px-3 text-xs sm:text-sm font-bold transition-all ${
                isScientific
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/45 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              حاسبة علمية
            </button>
          </div>
        </div>

        {/* Display Screen */}
        <div className="px-4 py-3 bg-[#0b0f19] border-b border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 text-slate-400 font-num">
              {isScientific && <span>{angleUnit}</span>}
              {memory !== 0 && (
                <span className="text-amber-300 font-semibold">
                  M={formatCalculatorNumber(memory)}
                </span>
              )}
              {ansValue !== 0 && (
                <span className="text-slate-500">Ans={formatCalculatorNumber(ansValue)}</span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyResult()}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'تم النسخ' : 'نسخ الناتج'}</span>
            </button>
          </div>

          {/* Expression row (scrollable horizontally in LTR) */}
          <div
            dir="ltr"
            className="w-full overflow-x-auto whitespace-nowrap text-right font-num text-base sm:text-lg text-slate-300 min-h-[28px] leading-7"
          >
            {expr ? formatReadableExpression(expr) : <span className="text-slate-600">0</span>}
          </div>

          {/* Result / Live Preview row */}
          <div
            dir="ltr"
            className={`w-full overflow-x-auto whitespace-nowrap text-right font-num min-h-[40px] leading-10 font-bold tracking-tight ${
              errorMsg
                ? 'text-sm sm:text-base text-rose-400 font-sans'
                : justEvaluated
                ? 'text-3xl sm:text-4xl text-emerald-300'
                : 'text-2xl sm:text-3xl text-slate-400'
            }`}
          >
            {shownMainValue ? (
              <>
                {!justEvaluated && !errorMsg && <span className="text-slate-600 mr-1.5">=</span>}
                {shownMainValue}
              </>
            ) : (
              <span className="text-slate-700">0</span>
            )}
          </div>
        </div>

        {/* Optional History Drawer */}
        {showHistory ? (
          <div className="p-3 space-y-2.5 overflow-y-auto max-h-[380px] min-h-[300px]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300">
                سجل العمليات الحسابية ({history.length})
              </span>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>مسح السجل</span>
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                لا توجد عمليات محفوظة بعد. اضغط على أي عملية لاحقاً لإعادة استخدامها.
              </div>
            ) : (
              <div className="space-y-1.5">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0b0f19] px-3 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setExpr(item.expr);
                        setJustEvaluated(false);
                        setErrorMsg('');
                        setShowHistory(false);
                      }}
                      className="min-w-0 flex-1 text-left font-num"
                      dir="ltr"
                    >
                      <div className="text-xs text-slate-400 truncate">
                        {formatReadableExpression(item.expr)}
                      </div>
                      <div className="text-base font-bold text-emerald-300 truncate">
                        = {item.result}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendInput(item.result);
                        setShowHistory(false);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                      title="إدراج الناتج"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>إدراج</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Thumb-Zone Keypad (always LTR grid so math layout matches standard calculators) */
          <div dir="ltr" className="p-3 pb-safe space-y-2">
            {isScientific && (
              <>
                {/* Memory compact controls */}
                <div className="grid grid-cols-4 gap-1.5">
                  {(['MC', 'MR', 'M+', 'M-'] as const).map((memOp) => (
                    <button
                      key={memOp}
                      type="button"
                      onClick={() => handleMemoryOp(memOp)}
                      className="h-9 rounded-lg border border-slate-800/90 bg-[#0b0f19] hover:bg-slate-800 active:scale-95 text-[11px] font-bold font-num text-slate-300 transition-all duration-100 select-none touch-manipulation"
                    >
                      {memOp}
                    </button>
                  ))}
                </div>

                {/* Scientific Functions Rows (15 spacious buttons: 3 rows × 5 cols) */}
                <div className="grid grid-cols-5 gap-1.5">
                  <button type="button" onClick={() => appendInput('(')} className={sciBtnClass}>
                    (
                  </button>
                  <button type="button" onClick={() => appendInput(')')} className={sciBtnClass}>
                    )
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'asin(' : 'sin(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? 'sin⁻¹' : 'sin'}
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'acos(' : 'cos(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? 'cos⁻¹' : 'cos'}
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'atan(' : 'tan(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? 'tan⁻¹' : 'tan'}
                  </button>

                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'cbrt(' : 'sqrt(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? '∛x' : '√x'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOperator(secondMode ? '^3' : '^2')}
                    className={sciBtnClass}
                  >
                    {secondMode ? 'x³' : 'x²'}
                  </button>
                  <button type="button" onClick={() => handleOperator('^')} className={sciBtnClass}>
                    xʸ
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'tenpow(' : 'log(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? '10ˣ' : 'log'}
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput(secondMode ? 'exp(' : 'ln(')}
                    className={sciBtnClass}
                  >
                    {secondMode ? 'eˣ' : 'ln'}
                  </button>

                  <button type="button" onClick={() => appendInput('π')} className={sciBtnClass}>
                    π
                  </button>
                  <button type="button" onClick={() => appendInput('e')} className={sciBtnClass}>
                    e
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput('!', { continueWithLast: true })}
                    className={sciBtnClass}
                  >
                    n!
                  </button>
                  <button type="button" onClick={handleReciprocal} className={sciBtnClass}>
                    1/x
                  </button>
                  <button
                    type="button"
                    onClick={() => appendInput('Ans')}
                    className="h-11 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 active:scale-95 text-xs font-bold font-num text-emerald-300 transition-all duration-100 select-none touch-manipulation flex items-center justify-center"
                  >
                    Ans
                  </button>
                </div>
              </>
            )}

            {/* Primary Numeric & Operator Keypad (4 cols × 5 rows — large thumb hitboxes) */}
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                className={`${primaryKeyHeight} rounded-xl border border-rose-500/35 bg-rose-500/15 hover:bg-rose-500/25 active:scale-95 text-base font-bold text-rose-300 transition-all duration-100 select-none touch-manipulation flex items-center justify-center`}
              >
                AC
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="حذف"
                className={`${primaryKeyHeight} rounded-xl border border-amber-500/35 bg-amber-500/12 hover:bg-amber-500/20 active:scale-95 text-amber-300 transition-all duration-100 select-none touch-manipulation flex items-center justify-center`}
              >
                <Delete className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => appendInput('%', { continueWithLast: true })}
                className={opBtnClass}
              >
                %
              </button>
              <button type="button" onClick={() => handleOperator('÷')} className={opBtnClass}>
                ÷
              </button>

              <button type="button" onClick={() => handleDigit('7')} className={numBtnClass}>
                7
              </button>
              <button type="button" onClick={() => handleDigit('8')} className={numBtnClass}>
                8
              </button>
              <button type="button" onClick={() => handleDigit('9')} className={numBtnClass}>
                9
              </button>
              <button type="button" onClick={() => handleOperator('×')} className={opBtnClass}>
                ×
              </button>

              <button type="button" onClick={() => handleDigit('4')} className={numBtnClass}>
                4
              </button>
              <button type="button" onClick={() => handleDigit('5')} className={numBtnClass}>
                5
              </button>
              <button type="button" onClick={() => handleDigit('6')} className={numBtnClass}>
                6
              </button>
              <button type="button" onClick={() => handleOperator('−')} className={opBtnClass}>
                −
              </button>

              <button type="button" onClick={() => handleDigit('1')} className={numBtnClass}>
                1
              </button>
              <button type="button" onClick={() => handleDigit('2')} className={numBtnClass}>
                2
              </button>
              <button type="button" onClick={() => handleDigit('3')} className={numBtnClass}>
                3
              </button>
              <button type="button" onClick={() => handleOperator('+')} className={opBtnClass}>
                +
              </button>

              <button
                type="button"
                onClick={handleToggleSign}
                className={`${primaryKeyHeight} rounded-xl border border-slate-800 bg-slate-800/65 hover:bg-slate-700/75 active:scale-95 text-base font-bold text-slate-200 font-num transition-all duration-100 select-none touch-manipulation flex items-center justify-center`}
              >
                +/−
              </button>
              <button type="button" onClick={() => handleDigit('0')} className={numBtnClass}>
                0
              </button>
              <button type="button" onClick={() => handleDigit('.')} className={numBtnClass}>
                .
              </button>
              <button
                type="button"
                onClick={handleEvaluate}
                className={`${primaryKeyHeight} rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-2xl font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.7)] transition-all duration-100 select-none touch-manipulation flex items-center justify-center`}
              >
                =
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
