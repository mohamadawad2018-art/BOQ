import React from 'react';
import {
  Building2,
  CalendarDays,
  Check,
  Moon,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  AppThemeConfig,
  DARK_THEME_PRESET,
  isLightHexColor,
  LIGHT_THEME_PRESET,
} from '../services/themeService';

interface ThemeCustomizerModalProps {
  open: boolean;
  theme: AppThemeConfig;
  onChangeTheme: (next: AppThemeConfig) => void;
  onClose: () => void;
}

const LIGHT_AND_SOFT_SWATCHES = [
  '#ffffff',
  '#f8fafc',
  '#f1f5f9',
  '#e2e8f0',
  '#f5f5f4',
  '#fffbeb',
  '#fefce8',
  '#fef3c7',
  '#fff1f2',
  '#fdf2f8',
  '#fce7f3',
  '#faf5ff',
  '#f3e8ff',
  '#eef2ff',
  '#eff6ff',
  '#dbeafe',
  '#e0f2fe',
  '#ecfeff',
  '#f0fdf4',
  '#dcfce7',
];

const DARK_SWATCHES = [
  '#0b0f19',
  '#111827',
  '#0f172a',
  '#1e293b',
  '#18181b',
  '#172554',
  '#064e3b',
  '#312e81',
  '#3b0764',
  '#451a03',
];

const TEXT_SWATCHES = [
  '#0f172a',
  '#1e293b',
  '#334155',
  '#475569',
  '#064e3b',
  '#1e3a8a',
  '#7c2d12',
  '#f8fafc',
  '#e2e8f0',
  '#fef3c7',
  '#ecfeff',
];

const ACCENT_SWATCHES = [
  '#10b981',
  '#059669',
  '#0d9488',
  '#06b6d4',
  '#0284c7',
  '#2563eb',
  '#4f46e5',
  '#7c3aed',
  '#db2777',
  '#e11d48',
  '#d97706',
  '#65a30d',
];

const READY_THEME_TEMPLATES: { name: string; config: AppThemeConfig }[] = [
  {
    name: 'نهاري نقي',
    config: { ...LIGHT_THEME_PRESET, mode: 'custom' },
  },
  {
    name: 'كريمي دافئ',
    config: {
      mode: 'custom',
      pageBg: '#fef3c7',
      surfaceBg: '#fffbeb',
      spaceBg: '#fefce8',
      inputBg: '#ffffff',
      textColor: '#451a03',
      borderColor: '#fcd34d',
      accentColor: '#d97706',
    },
  },
  {
    name: 'سماوي ناعم',
    config: {
      mode: 'custom',
      pageBg: '#dbeafe',
      surfaceBg: '#eff6ff',
      spaceBg: '#e0f2fe',
      inputBg: '#ffffff',
      textColor: '#0f172a',
      borderColor: '#93c5fd',
      accentColor: '#0284c7',
    },
  },
  {
    name: 'نعناعي هادئ',
    config: {
      mode: 'custom',
      pageBg: '#d1fae5',
      surfaceBg: '#ecfdf5',
      spaceBg: '#f0fdf4',
      inputBg: '#ffffff',
      textColor: '#064e3b',
      borderColor: '#6ee7b7',
      accentColor: '#059669',
    },
  },
  {
    name: 'وردي خفيف',
    config: {
      mode: 'custom',
      pageBg: '#fce7f3',
      surfaceBg: '#fdf2f8',
      spaceBg: '#fff1f2',
      inputBg: '#ffffff',
      textColor: '#500724',
      borderColor: '#f9a8d4',
      accentColor: '#db2777',
    },
  },
  {
    name: 'لافندر هادئ',
    config: {
      mode: 'custom',
      pageBg: '#ede9fe',
      surfaceBg: '#f5f3ff',
      spaceBg: '#faf5ff',
      inputBg: '#ffffff',
      textColor: '#2e1065',
      borderColor: '#c4b5fd',
      accentColor: '#7c3aed',
    },
  },
  {
    name: 'رمادي هندسي',
    config: {
      mode: 'custom',
      pageBg: '#cbd5e1',
      surfaceBg: '#f1f5f9',
      spaceBg: '#e2e8f0',
      inputBg: '#ffffff',
      textColor: '#0f172a',
      borderColor: '#94a3b8',
      accentColor: '#2563eb',
    },
  },
  {
    name: 'كحلي ليلي',
    config: {
      mode: 'custom',
      pageBg: '#090d16',
      surfaceBg: '#0f172a',
      spaceBg: '#1e293b',
      inputBg: '#0b1120',
      textColor: '#f8fafc',
      borderColor: '#334155',
      accentColor: '#06b6d4',
    },
  },
  {
    name: 'ليلي كلاسيكي',
    config: DARK_THEME_PRESET,
  },
];

export const ThemeCustomizerModal: React.FC<ThemeCustomizerModalProps> = ({
  open,
  theme,
  onChangeTheme,
  onClose,
}) => {
  if (!open) return null;

  const updateCustomField = (field: keyof Omit<AppThemeConfig, 'mode'>, value: string) => {
    const next: AppThemeConfig = {
      ...theme,
      mode: 'custom',
      [field]: value,
    };

    // Only auto-flip text/border contrast when surface/page actually crosses light <-> dark threshold
    if (field === 'surfaceBg' || field === 'pageBg') {
      const prevLight = isLightHexColor(theme[field]);
      const nextLight = isLightHexColor(value);
      if (prevLight !== nextLight) {
        next.textColor = nextLight ? '#0f172a' : '#f8fafc';
        next.borderColor = nextLight ? '#cbd5e1' : '#1e293b';
      }
    }

    onChangeTheme(next);
  };

  const fields: {
    key: keyof Omit<AppThemeConfig, 'mode'>;
    label: string;
    hint: string;
    swatches: string[];
  }[] = [
    {
      key: 'pageBg',
      label: 'لون الخلفية العامة',
      hint: 'خلفية الصفحة والشاشات الرئيسية كاملة',
      swatches: [...LIGHT_AND_SOFT_SWATCHES, ...DARK_SWATCHES],
    },
    {
      key: 'surfaceBg',
      label: 'لون الواجهة والبطاقات',
      hint: 'شريط الرأس ولوحات الأبنية والجداول والأقسام',
      swatches: [...LIGHT_AND_SOFT_SWATCHES, ...DARK_SWATCHES],
    },
    {
      key: 'spaceBg',
      label: 'لون بطاقات الفراغات',
      hint: 'بطاقات الغرف والحمامات والممرات والأدراج',
      swatches: [...LIGHT_AND_SOFT_SWATCHES, ...DARK_SWATCHES],
    },
    {
      key: 'inputBg',
      label: 'لون خانات الإدخال واللوحات الفرعية',
      hint: 'مربعات الكتابة والأرقام والجداول الفرعية',
      swatches: [...LIGHT_AND_SOFT_SWATCHES, ...DARK_SWATCHES],
    },
    {
      key: 'textColor',
      label: 'لون النص الأساسي',
      hint: 'لون العناوين والكتابات في كل الواجهات',
      swatches: TEXT_SWATCHES,
    },
    {
      key: 'borderColor',
      label: 'لون الحدود والفواصل',
      hint: 'خطوط الإطارات والفواصل حول كل البطاقات',
      swatches: [...LIGHT_AND_SOFT_SWATCHES.slice(2, 14), ...DARK_SWATCHES.slice(0, 6)],
    },
    {
      key: 'accentColor',
      label: 'اللون التمييزي',
      hint: 'لون الأزرار الرئيسية والتبويبات النشطة',
      swatches: ACCENT_SWATCHES,
    },
  ];

  const previewMutedColor = isLightHexColor(theme.surfaceBg) ? '#475569' : '#94a3b8';
  const previewSpaceMuted = isLightHexColor(theme.spaceBg) ? '#475569' : '#94a3b8';
  const previewInputText = isLightHexColor(theme.inputBg) ? '#0f172a' : '#f8fafc';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-2.5 sm:p-4">
      <div className="w-full max-w-5xl rounded-2xl bg-[#111827] border border-slate-700/80 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
              <Palette className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-100">
                تصميم واجهة وألوان التطبيق حسب الطلب
              </h3>
              <p className="text-[11px] text-slate-400">
                أي اقتراح أو لون تختاره يطبّق مباشرة على كامل الواجهة والأقسام وتظهر معاينته هنا فوراً
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 text-slate-400 hover:text-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body: 2 Columns on Desktop (Controls + Live Mini Preview) */}
        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Live Miniature Interface Preview (Sticky on Desktop, Top on Mobile) */}
          <div className="lg:col-span-5 lg:sticky lg:top-0 space-y-3 order-1 lg:order-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>معاينة مصغرة مباشرة للواجهة كاملة</span>
              </span>
              <span className="text-[10px] text-slate-400">تطبّق على كامل التطبيق</span>
            </div>

            {/* Miniature App Shell */}
            <div
              style={{
                backgroundColor: theme.pageBg,
                color: theme.textColor,
                borderColor: theme.borderColor,
              }}
              className="rounded-2xl border-2 overflow-hidden shadow-xl transition-colors duration-150"
            >
              {/* Mini Top Strip (Day + Date + Clock) */}
              <div
                style={{
                  backgroundColor: theme.surfaceBg,
                  borderColor: theme.borderColor,
                }}
                className="border-b px-3 py-1.5 flex items-center justify-between gap-2 text-[9px]"
              >
                <div className="flex items-center gap-1" style={{ color: previewMutedColor }}>
                  <CalendarDays className="h-3 w-3" style={{ color: theme.accentColor }} />
                  <span>السبت · 2026/12/05 · 02:05 م</span>
                </div>
                <span
                  style={{ backgroundColor: theme.accentColor, color: '#ffffff' }}
                  className="rounded px-1.5 py-0.5 font-bold"
                >
                  تصدير Excel
                </span>
              </div>

              {/* Mini Nav Header */}
              <div
                style={{
                  backgroundColor: theme.surfaceBg,
                  borderColor: theme.borderColor,
                }}
                className="border-b px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="text-xs font-extrabold" style={{ color: theme.textColor }}>
                  حصر الكميات
                </div>
                <div className="flex items-center gap-2 text-[9px] font-semibold">
                  <span
                    style={{
                      color: theme.accentColor,
                      borderBottom: `2px solid ${theme.accentColor}`,
                    }}
                    className="pb-0.5"
                  >
                    المسح الميداني
                  </span>
                  <span style={{ color: previewMutedColor }}>الكميات</span>
                  <span style={{ color: previewMutedColor }}>الميكانيك</span>
                </div>
              </div>

              {/* Mini Body Area */}
              <div className="p-3 space-y-2.5">
                {/* Mini Block / Interface Surface Card */}
                <div
                  style={{
                    backgroundColor: theme.surfaceBg,
                    borderColor: theme.borderColor,
                  }}
                  className="rounded-xl border p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        style={{
                          backgroundColor: `${theme.accentColor}22`,
                          color: theme.accentColor,
                        }}
                        className="flex h-6 w-6 items-center justify-center rounded-lg"
                      >
                        <Building2 className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <div className="text-[11px] font-bold" style={{ color: theme.textColor }}>
                          البناء 1 — قيد المسح
                        </div>
                        <div className="text-[9px]" style={{ color: previewMutedColor }}>
                          طابق أرضي · طابق أول
                        </div>
                      </div>
                    </div>
                    <span
                      style={{ backgroundColor: theme.accentColor, color: '#ffffff' }}
                      className="rounded-lg px-2 py-1 text-[9px] font-bold"
                    >
                      + إضافة فراغ
                    </span>
                  </div>

                  {/* Mini Space Card (Shows spaceBg independently) */}
                  <div
                    style={{
                      backgroundColor: theme.spaceBg,
                      borderColor: theme.borderColor,
                    }}
                    className="rounded-lg border p-2 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold" style={{ color: theme.textColor }}>
                        فراغ: مكتب الإدارة 101
                      </span>
                      <span
                        style={{ color: theme.accentColor }}
                        className="text-[9px] font-bold font-num"
                      >
                        23.10 م²
                      </span>
                    </div>

                    {/* Mini Input Fields (Shows inputBg & borderColor) */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        ['الطول', '5.5'],
                        ['العرض', '4.2'],
                        ['الارتفاع', '3.2'],
                      ].map(([lbl, val]) => (
                        <div key={lbl} className="space-y-0.5">
                          <div className="text-[8px]" style={{ color: previewSpaceMuted }}>
                            {lbl}
                          </div>
                          <div
                            style={{
                              backgroundColor: theme.inputBg,
                              borderColor: theme.borderColor,
                              color: previewInputText,
                            }}
                            className="rounded border px-1.5 py-1 text-[9px] font-num font-bold text-center"
                          >
                            {val}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Color Legend Chips */}
            <div className="grid grid-cols-2 gap-1.5 text-[10px] text-slate-400 pt-1">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border border-slate-500"
                  style={{ backgroundColor: theme.pageBg }}
                />
                <span>الخلفية العامة</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border border-slate-500"
                  style={{ backgroundColor: theme.surfaceBg }}
                />
                <span>الواجهة والبطاقات</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border border-slate-500"
                  style={{ backgroundColor: theme.spaceBg }}
                />
                <span>بطاقة الفراغ</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded border border-slate-500"
                  style={{ backgroundColor: theme.inputBg }}
                />
                <span>خانات الإدخال</span>
              </div>
            </div>
          </div>

          {/* Left/Right Controls Column */}
          <div className="lg:col-span-7 space-y-4 order-2 lg:order-1">
            {/* 3 Primary Modes: ليلي / نهاري / حسب الطلب */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme(DARK_THEME_PRESET)}
                className={`theme-mode-pill flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border text-xs sm:text-sm font-bold transition-all ${
                  theme.mode === 'dark'
                    ? 'border-emerald-400 bg-emerald-600 text-white shadow-lg'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                }`}
              >
                <Moon className="h-4 w-4" />
                <span>ليلي</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeTheme(LIGHT_THEME_PRESET)}
                className={`theme-mode-pill flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border text-xs sm:text-sm font-bold transition-all ${
                  theme.mode === 'light'
                    ? 'border-amber-400 bg-amber-500 text-slate-950 shadow-lg'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                }`}
              >
                <Sun className="h-4 w-4" />
                <span>نهاري</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeTheme({ ...theme, mode: 'custom' })}
                className={`theme-mode-pill flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border text-xs sm:text-sm font-bold transition-all ${
                  theme.mode === 'custom'
                    ? 'border-cyan-400 bg-cyan-600 text-white shadow-lg'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                }`}
              >
                <Palette className="h-4 w-4" />
                <span>حسب الطلب</span>
              </button>
            </div>

            {/* Ready Light & Soft Templates (Full UI Cohesive Palettes) */}
            <div className="rounded-xl border border-slate-800 bg-[#0b0f19]/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-200">
                  اقتراحات ألوان متكاملة لكامل الواجهة:
                </span>
                <button
                  type="button"
                  onClick={() => onChangeTheme(DARK_THEME_PRESET)}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-300 transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>إعادة الافتراضي</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {READY_THEME_TEMPLATES.map((tpl) => {
                  const isMatch =
                    tpl.config.pageBg.toLowerCase() === theme.pageBg.toLowerCase() &&
                    tpl.config.surfaceBg.toLowerCase() === theme.surfaceBg.toLowerCase() &&
                    tpl.config.spaceBg.toLowerCase() === theme.spaceBg.toLowerCase() &&
                    tpl.config.accentColor.toLowerCase() === theme.accentColor.toLowerCase();
                  return (
                    <button
                      key={tpl.name}
                      type="button"
                      onClick={() =>
                        onChangeTheme(
                          tpl.config.mode === 'dark' ? DARK_THEME_PRESET : { ...tpl.config, mode: 'custom' }
                        )
                      }
                      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-all ${
                        isMatch
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/50'
                          : 'border-slate-700 bg-[#111827] text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <div className="flex items-center -space-x-1 space-x-reverse shrink-0">
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-500/60"
                            style={{ backgroundColor: tpl.config.pageBg }}
                            title="الخلفية"
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-500/60"
                            style={{ backgroundColor: tpl.config.surfaceBg }}
                            title="الواجهة"
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-500/60"
                            style={{ backgroundColor: tpl.config.spaceBg }}
                            title="الفراغات"
                          />
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-500/60"
                            style={{ backgroundColor: tpl.config.accentColor }}
                            title="التمييز"
                          />
                        </div>
                        <span className="truncate">{tpl.name}</span>
                      </div>
                      {isMatch && <Check className="h-3.5 w-3.5 shrink-0 text-cyan-400" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Individual Color Pickers with Full Light + Dark Swatches */}
            <div className="space-y-2.5">
              {fields.map((f) => {
                const currentVal = theme[f.key];
                return (
                  <div
                    key={f.key}
                    className="rounded-xl border border-slate-800 bg-[#0b0f19]/60 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-100">{f.label}</div>
                        <div className="text-[10px] text-slate-400">{f.hint}</div>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer shrink-0">
                        <span className="font-num text-[11px] text-slate-300 uppercase">
                          {currentVal}
                        </span>
                        <input
                          type="color"
                          value={currentVal}
                          onChange={(e) => updateCustomField(f.key, e.target.value)}
                          title="اختر أي درجة لون بحرية"
                          className="h-8 w-11 rounded-lg border border-slate-600 bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {f.swatches.map((sw) => {
                        const selected = currentVal.toLowerCase() === sw.toLowerCase();
                        return (
                          <button
                            key={sw}
                            type="button"
                            onClick={() => updateCustomField(f.key, sw)}
                            title={sw}
                            style={{ backgroundColor: sw }}
                            className={`h-5 w-5 rounded-md border transition-transform hover:scale-110 ${
                              selected
                                ? 'border-cyan-400 ring-2 ring-cyan-400 scale-110'
                                : 'border-slate-500/60'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-slate-400">
            يُحفظ اختيارك تلقائياً ويطبّق على كامل التطبيق عند إغلاق هذه النافذة أو أثناء التعديل
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 text-xs font-bold text-white transition-colors"
          >
            اعتماد الألوان
          </button>
        </div>
      </div>
    </div>
  );
};
