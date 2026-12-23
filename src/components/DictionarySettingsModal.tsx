import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  createRuleId,
  type DictionaryRule,
  type DictionarySettings,
  loadDictionarySettings,
  resetDictionaryToDefaults,
  saveDictionarySettings,
  subscribeDictionarySettings,
} from '../services/autoReplaceService';

interface DictionarySettingsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

export const DictionarySettingsModal: React.FC<DictionarySettingsModalProps> = ({
  open,
  onClose,
  onNotify,
}) => {
  const [settings, setSettings] = useState<DictionarySettings>(() => loadDictionarySettings());
  const [search, setSearch] = useState('');
  const [newFrom, setNewFrom] = useState('');
  const [newTo, setNewTo] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFrom, setEditFrom] = useState('');
  const [editTo, setEditTo] = useState('');

  useEffect(() => {
    setSettings(loadDictionarySettings());
    return subscribeDictionarySettings(setSettings);
  }, [open]);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return settings.rules;
    return settings.rules.filter(
      (r) => r.from.toLowerCase().includes(q) || r.to.toLowerCase().includes(q)
    );
  }, [settings.rules, search]);

  if (!open) return null;

  const commit = (next: DictionarySettings) => {
    setSettings(saveDictionarySettings(next));
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const fromClean = newFrom.trim();
    const toClean = newTo.trim();
    if (!fromClean || !toClean) return;
    const rule: DictionaryRule = {
      id: createRuleId(),
      from: fromClean,
      to: toClean,
      enabled: true,
      isDefault: false,
    };
    commit({
      ...settings,
      rules: [rule, ...settings.rules],
    });
    setNewFrom('');
    setNewTo('');
    onNotify?.('تمت إضافة المصطلح إلى قاموس الإملاء الصوتي');
  };

  const startEdit = (rule: DictionaryRule) => {
    setEditingId(rule.id);
    setEditFrom(rule.from);
    setEditTo(rule.to);
  };

  const saveEdit = (ruleId: string) => {
    if (!editFrom.trim() || !editTo.trim()) return;
    commit({
      ...settings,
      rules: settings.rules.map((r) =>
        r.id === ruleId
          ? { ...r, from: editFrom.trim(), to: editTo.trim() }
          : r
      ),
    });
    setEditingId(null);
    onNotify?.('تم تحديث المصطلح الهندسي');
  };

  const deleteRule = (ruleId: string) => {
    commit({
      ...settings,
      rules: settings.rules.filter((r) => r.id !== ruleId),
    });
    onNotify?.('تم حذف المصطلح من القاموس');
  };

  const toggleRule = (ruleId: string) => {
    commit({
      ...settings,
      rules: settings.rules.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r
      ),
    });
  };

  const handleReset = () => {
    const restored = resetDictionaryToDefaults();
    setSettings(restored);
    onNotify?.('تمت استعادة المصطلحات الهندسية الافتراضية');
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-2.5 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="قاموس الإملاء الصوتي (Auto-Replace)"
        className="w-full max-w-3xl max-h-[90dvh] rounded-2xl border border-slate-700 bg-[#111827] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/15 text-cyan-300">
              <Wand2 className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-100 truncate">
                قاموس الإملاء الصوتي (Auto-Replace)
              </h3>
              <p className="text-[11px] text-slate-400">
                يُحفظ محلياً أوفلاين ويعمل تلقائياً بعد الإملاء الصوتي أو عبر زر العصا السحرية
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Enable/Disable Toggles + Reset */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#0b0f19]/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => commit({ ...settings, enabled: e.target.checked })}
                  className="h-5 w-5 accent-emerald-500 rounded cursor-pointer"
                />
                <div>
                  <div className="text-xs sm:text-sm font-bold text-slate-100">
                    تفعيل القاموس المخصص للمصطلحات الهندسية والكلمات
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {settings.enabled
                      ? `مفعّل · ${settings.rules.filter((r) => r.enabled).length} قاعدة نشطة`
                      : 'معطّل مؤقتاً (يُمكنك تشغيله يدوياً بزر العصا السحرية)'}
                  </div>
                </div>
              </label>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl border border-slate-700 bg-[#111827] px-3 text-xs font-semibold text-slate-300 hover:border-amber-400/60 hover:text-amber-300 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>استعادة الافتراضي</span>
              </button>
            </div>

            <div className="border-t border-slate-800/80 pt-2.5">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={settings.generalAutoCorrectEnabled !== false}
                  onChange={(e) =>
                    commit({ ...settings, generalAutoCorrectEnabled: e.target.checked })
                  }
                  className="h-5 w-5 accent-cyan-500 rounded cursor-pointer"
                />
                <div>
                  <div className="text-xs sm:text-sm font-bold text-slate-100">
                    التصحيح التلقائي للكلام العادي والإملاء العربي
                  </div>
                  <div className="text-[11px] text-slate-400">
                    يصحّح الهمزات، التاء المربوطة، الياء والألف المقصورة، التنوين، الأخطاء الشائعة، التكرار وعلامات الترقيم تلقائياً
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Add New Rule Form */}
          <form
            onSubmit={handleAddRule}
            className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2.5"
          >
            <div className="text-xs font-bold text-emerald-300">إضافة مصطلح جديد</div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={newFrom}
                onChange={(e) => setNewFrom(e.target.value)}
                placeholder="العبارة المنطوقة (مثال: بلاط ستين)"
                className="sm:col-span-5 min-h-[40px] rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 outline-none"
              />
              <input
                type="text"
                value={newTo}
                onChange={(e) => setNewTo(e.target.value)}
                placeholder="البديل الهندسي (مثال: 60×60 سم)"
                className="sm:col-span-5 min-h-[40px] rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 outline-none"
              />
              <button
                type="submit"
                disabled={!newFrom.trim() || !newTo.trim()}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 text-xs font-bold text-white transition-colors disabled:opacity-45"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة</span>
              </button>
            </div>
          </form>

          {/* Search */}
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث داخل القاموس..."
              className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#0b0f19] pr-9 pl-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 outline-none"
            />
          </div>

          {/* Rules List */}
          <div className="space-y-1.5">
            {filteredRules.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#0b0f19]/50 py-8 text-center text-xs text-slate-500">
                لا توجد مصطلحات مطابقة للبحث
              </div>
            ) : (
              filteredRules.map((rule) => {
                const isEditing = editingId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border px-3 py-2 transition-colors ${
                      rule.enabled
                        ? 'border-slate-800 bg-[#0b0f19]/80'
                        : 'border-slate-800/50 bg-[#0b0f19]/35 opacity-60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => toggleRule(rule.id)}
                      aria-label={`تفعيل قاعدة ${rule.from}`}
                      className="h-4 w-4 shrink-0 accent-emerald-500 cursor-pointer"
                    />

                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap sm:flex-nowrap items-center gap-1.5 min-w-0">
                        <input
                          type="text"
                          value={editFrom}
                          onChange={(e) => setEditFrom(e.target.value)}
                          className="flex-1 min-w-[120px] min-h-[34px] rounded-lg border border-cyan-500/60 bg-[#111827] px-2 text-xs text-slate-100 outline-none"
                        />
                        <span className="text-slate-500 text-xs">←</span>
                        <input
                          type="text"
                          value={editTo}
                          onChange={(e) => setEditTo(e.target.value)}
                          className="flex-1 min-w-[120px] min-h-[34px] rounded-lg border border-emerald-500/60 bg-[#111827] px-2 text-xs text-emerald-200 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => saveEdit(rule.id)}
                          aria-label="حفظ التعديل"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="إلغاء التعديل"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0 text-xs sm:text-sm">
                          <span className="text-slate-300 font-medium break-words">
                            {rule.from}
                          </span>
                          <span className="text-cyan-400 font-bold" aria-hidden="true">
                            ←
                          </span>
                          <span className="text-emerald-300 font-bold break-words">
                            {rule.to}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEdit(rule)}
                            aria-label={`تعديل ${rule.from}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-[#111827] text-slate-300 hover:border-cyan-400 hover:text-cyan-300"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteRule(rule.id)}
                            aria-label={`حذف ${rule.from}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-slate-400">
            إجمالي القواعد: {settings.rules.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 text-xs font-bold text-white transition-colors"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  );
};
