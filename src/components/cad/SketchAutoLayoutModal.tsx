import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  ImagePlus,
  Loader2,
  MapPin,
  RotateCcw,
  RotateCw,
  ScanText,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CatalogRoom } from '../../types/autoLayout';
import {
  assembleRoomsFromPoints,
  runLocalSketchOcr,
  type SketchAssemblyResult,
  type SketchOcrLang,
  type SketchOcrProgress,
  type SketchPinPoint,
} from '../../utils/sketchLayoutEngine';

export interface SketchCommitPayload {
  assembly: SketchAssemblyResult;
  keepUnderlay: boolean;
  /** In-memory transformed image blob/file (owned by parent once committed). */
  imageFile: Blob | null;
  naturalWidth: number;
  naturalHeight: number;
}

interface SketchAutoLayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: CatalogRoom[];
  floorLabel: string;
  onCommitAssembly: (payload: SketchCommitPayload) => void;
}

type ModalPin = SketchPinPoint & {
  rawX: number;
  rawY: number;
};

interface BakeMeta {
  srcW: number;
  srcH: number;
  outW: number;
  outH: number;
  scale: number;
  rad: number;
  flipX: boolean;
}

function computeBakeMeta(
  srcW: number,
  srcH: number,
  rotation90: number,
  fineAngle: number,
  flipX: boolean
): BakeMeta {
  const totalDeg = (((rotation90 + fineAngle) % 360) + 360) % 360;
  const rad = (totalDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rawOutW = Math.max(1, Math.round(srcW * cos + srcH * sin));
  const rawOutH = Math.max(1, Math.round(srcW * sin + srcH * cos));
  const maxDim = 2000;
  const scale = Math.max(rawOutW, rawOutH) > maxDim ? maxDim / Math.max(rawOutW, rawOutH) : 1;
  const outW = Math.max(1, Math.round(rawOutW * scale));
  const outH = Math.max(1, Math.round(rawOutH * scale));
  return { srcW, srcH, outW, outH, scale, rad, flipX };
}

function rawToDisplayNorm(rx: number, ry: number, m: BakeMeta): { normX: number; normY: number } {
  const px = (rx - 0.5) * m.srcW;
  const py = (ry - 0.5) * m.srcH;
  const sx = px * (m.flipX ? -m.scale : m.scale);
  const sy = py * m.scale;
  const c = Math.cos(m.rad);
  const s = Math.sin(m.rad);
  const dx = sx * c - sy * s;
  const dy = sx * s + sy * c;
  return {
    normX: Math.min(0.98, Math.max(0.02, (m.outW / 2 + dx) / Math.max(1, m.outW))),
    normY: Math.min(0.98, Math.max(0.02, (m.outH / 2 + dy) / Math.max(1, m.outH))),
  };
}

function displayToRawNorm(nx: number, ny: number, m: BakeMeta): { rawX: number; rawY: number } {
  const dx = (nx - 0.5) * m.outW;
  const dy = (ny - 0.5) * m.outH;
  const c = Math.cos(-m.rad);
  const s = Math.sin(-m.rad);
  const sx = dx * c - dy * s;
  const sy = dx * s + dy * c;
  const px = sx / (m.flipX ? -m.scale : m.scale);
  const py = sy / m.scale;
  return {
    rawX: Math.min(0.99, Math.max(0.01, 0.5 + px / Math.max(1, m.srcW))),
    rawY: Math.min(0.99, Math.max(0.01, 0.5 + py / Math.max(1, m.srcH))),
  };
}

export const SketchAutoLayoutModal: React.FC<SketchAutoLayoutModalProps> = ({
  isOpen,
  onClose,
  catalog,
  floorLabel,
  onCommitAssembly,
}) => {
  const validCatalog = useMemo(() => catalog.filter((r) => r.hasValidDims), [catalog]);
  const catalogById = useMemo(() => {
    const map = new Map<string, CatalogRoom>();
    validCatalog.forEach((r) => map.set(r.roomId, r));
    return map;
  }, [validCatalog]);
  const refNumberById = useMemo(() => {
    const map = new Map<string, number>();
    catalog.forEach((r, idx) => map.set(r.roomId, idx + 1));
    return map;
  }, [catalog]);

  const [sourceImageEl, setSourceImageEl] = useState<HTMLImageElement | null>(null);
  const [hasImage, setHasImage] = useState(false);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [rotation90, setRotation90] = useState<0 | 90 | 180 | 270>(0);
  const [fineAngle, setFineAngle] = useState<number>(0);
  const [flipX, setFlipX] = useState<boolean>(false);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [ocrLang, setOcrLang] = useState<SketchOcrLang>('eng');
  const [keepUnderlay, setKeepUnderlay] = useState(true);
  const [pins, setPins] = useState<ModalPin[]>([]);
  const [pendingTap, setPendingTap] = useState<{ normX: number; normY: number } | null>(null);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [armedRoomId, setArmedRoomId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<SketchOcrProgress | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rawUrlRef = useRef<string | null>(null);
  const bakedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bakeMetaRef = useRef<BakeMeta | null>(null);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (rawUrlRef.current) {
        URL.revokeObjectURL(rawUrlRef.current);
        rawUrlRef.current = null;
      }
    };
  }, []);

  // Draw the transformed sketch SYNCHRONOUSLY onto both the offscreen OCR/commit canvas
  // and the visible preview canvas so rotation, tilt, flip, pin overlays, tap hit-testing,
  // local OCR, and underlay export ALWAYS share the exact same frame-accurate geometry.
  useEffect(() => {
    if (!sourceImageEl || !isOpen) return;

    const srcW = sourceImageEl.naturalWidth || sourceImageEl.width;
    const srcH = sourceImageEl.naturalHeight || sourceImageEl.height;
    if (srcW <= 0 || srcH <= 0) return;

    const meta = computeBakeMeta(srcW, srcH, rotation90, fineAngle, flipX);
    bakeMetaRef.current = meta;

    const offscreen = bakedCanvasRef.current ?? document.createElement('canvas');
    offscreen.width = meta.outW;
    offscreen.height = meta.outH;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, meta.outW, meta.outH);
    ctx.save();
    ctx.translate(meta.outW / 2, meta.outH / 2);
    ctx.rotate(meta.rad);
    ctx.scale(meta.flipX ? -meta.scale : meta.scale, meta.scale);
    ctx.drawImage(sourceImageEl, -meta.srcW / 2, -meta.srcH / 2);
    ctx.restore();

    bakedCanvasRef.current = offscreen;

    const preview = previewCanvasRef.current;
    if (preview) {
      preview.width = meta.outW;
      preview.height = meta.outH;
      const pCtx = preview.getContext('2d');
      if (pCtx) {
        pCtx.drawImage(offscreen, 0, 0);
      }
    }

    setNaturalSize({ w: meta.outW, h: meta.outH });

    // Reproject every pin deterministically from its exact original unrotated pixel location
    setPins((prev) =>
      prev.length === 0
        ? prev
        : prev.map((p) => {
            const disp = rawToDisplayNorm(p.rawX, p.rawY, meta);
            return {
              ...p,
              normX: Math.round(disp.normX * 1000) / 1000,
              normY: Math.round(disp.normY * 1000) / 1000,
            };
          })
    );
  }, [sourceImageEl, rotation90, fineAngle, flipX, isOpen]);

  if (!isOpen) return null;

  const pinnedRoomIds = new Set(pins.map((p) => p.roomId));
  const missingCount = validCatalog.filter((r) => !pinnedRoomIds.has(r.roomId)).length;

  const handleLoadFile = (file: File | undefined) => {
    if (!file) return;
    if (rawUrlRef.current) {
      URL.revokeObjectURL(rawUrlRef.current);
    }
    const rawUrl = URL.createObjectURL(file);
    rawUrlRef.current = rawUrl;

    setIsLoadingImage(true);
    setHasImage(false);
    setRotation90(0);
    setFineAngle(0);
    setFlipX(false);
    setPreviewZoom(1);
    setPins([]);
    setPendingTap(null);
    setActivePinId(null);
    setArmedRoomId(null);

    const loader = new Image();
    loader.onload = () => {
      if (rawUrlRef.current !== rawUrl) return;
      setSourceImageEl(loader);
      setHasImage(true);
      setIsLoadingImage(false);
      setFeedback({
        tone: 'info',
        text: 'تم تحميل الصورة في الذاكرة فقط. يمكنك تدويرها أو تعديل ميلانها أولاً ثم القراءة التلقائية أو التحديد بالدبوس.',
      });
    };
    loader.onerror = () => {
      if (rawUrlRef.current !== rawUrl) return;
      setIsLoadingImage(false);
      setFeedback({
        tone: 'err',
        text: 'تعذّر قراءة ملف الصورة. جرّب اختيار صورة أخرى بصيغة JPG أو PNG.',
      });
    };
    loader.src = rawUrl;
  };

  const handleRotate90 = (dir: 'cw' | 'ccw') => {
    if (!hasImage || isScanning) return;
    setRotation90((prev) => (((prev + (dir === 'cw' ? 90 : 270)) % 360) as 0 | 90 | 180 | 270));
    setPendingTap(null);
    setActivePinId(null);
  };

  const handleFlipHorizontal = () => {
    if (!hasImage || isScanning) return;
    setFlipX((prev) => !prev);
    setPendingTap(null);
    setActivePinId(null);
  };

  const handleResetTransform = () => {
    if (!hasImage || isScanning) return;
    setRotation90(0);
    setFineAngle(0);
    setFlipX(false);
    setPreviewZoom(1);
    setPendingTap(null);
    setActivePinId(null);
  };

  const handleClearImage = () => {
    if (rawUrlRef.current) {
      URL.revokeObjectURL(rawUrlRef.current);
    }
    rawUrlRef.current = null;
    bakedCanvasRef.current = null;
    bakeMetaRef.current = null;
    setSourceImageEl(null);
    setHasImage(false);
    setIsLoadingImage(false);
    setNaturalSize({ w: 0, h: 0 });
    setRotation90(0);
    setFineAngle(0);
    setFlipX(false);
    setPreviewZoom(1);
    setPins([]);
    setPendingTap(null);
    setActivePinId(null);
    setArmedRoomId(null);
    setFeedback(null);
  };

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!previewCanvasRef.current || !bakeMetaRef.current || isScanning) return;
    const rect = previewCanvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.min(0.98, Math.max(0.02, (e.clientX - rect.left) / rect.width));
    const normY = Math.min(0.98, Math.max(0.02, (e.clientY - rect.top) / rect.height));

    // If a room is armed from the reference list, place its pin immediately in 1 tap!
    if (armedRoomId) {
      assignPin(armedRoomId, normX, normY, 'manual');
      // Advance armed selection to the next unplaced room automatically for fast batch pinning
      const nextUnplaced = validCatalog.find(
        (r) => r.roomId !== armedRoomId && !pinnedRoomIds.has(r.roomId)
      );
      setArmedRoomId(nextUnplaced ? nextUnplaced.roomId : null);
      setPendingTap(null);
      setActivePinId(null);
      return;
    }

    setActivePinId(null);
    setPendingTap({ normX, normY });
  };

  const assignPin = (
    roomId: string,
    normX: number,
    normY: number,
    source: 'manual' | 'ocr'
  ) => {
    const meta = bakeMetaRef.current;
    const rawPt = meta ? displayToRawNorm(normX, normY, meta) : { rawX: normX, rawY: normY };
    const newId = `pin-${roomId}-${Date.now().toString(36)}`;
    setPins((prev) => [
      ...prev.filter((p) => p.roomId !== roomId),
      {
        id: newId,
        roomId,
        normX: Math.round(normX * 1000) / 1000,
        normY: Math.round(normY * 1000) / 1000,
        rawX: rawPt.rawX,
        rawY: rawPt.rawY,
        source,
      },
    ]);
    setPendingTap(null);
    setActivePinId(null);
    const room = catalogById.get(roomId);
    if (room) {
      setFeedback({
        tone: 'ok',
        text: `تم وضع دبوس «${room.displayName}».`,
      });
    }
  };

  const reassignExistingPin = (pinId: string, newRoomId: string) => {
    const existing = pins.find((p) => p.id === pinId);
    if (!existing) return;
    setPins((prev) => [
      ...prev.filter((p) => p.id !== pinId && p.roomId !== newRoomId),
      {
        ...existing,
        roomId: newRoomId,
        source: 'manual',
      },
    ]);
    setActivePinId(null);
  };

  const deletePin = (pinId: string) => {
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setActivePinId(null);
  };

  const commitFromPins = async (targetPins: ModalPin[]) => {
    if (targetPins.length === 0) {
      setFeedback({
        tone: 'warn',
        text: 'ضع دبوساً واحداً على الأقل فوق السكتش أو جرّب القراءة التلقائية أولاً.',
      });
      return;
    }
    const meta = bakeMetaRef.current;
    const natW = meta?.outW || naturalSize.w || 1000;
    const natH = meta?.outH || naturalSize.h || 750;
    const assembly = assembleRoomsFromPoints(targetPins, catalog, natW / Math.max(1, natH));
    if (assembly.boxes.length === 0) {
      setFeedback({
        tone: 'warn',
        text: 'الغرف المحددة لا تحتوي على أبعاد صافية صالحة بعد.',
      });
      return;
    }

    // Export the exact synchronous baked canvas lazily at commit time so underlay matches 1:1
    let finalBlob: Blob | null = null;
    if (keepUnderlay && bakedCanvasRef.current) {
      finalBlob = await new Promise<Blob | null>((resolve) =>
        bakedCanvasRef.current!.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
    }

    onCommitAssembly({
      assembly,
      keepUnderlay,
      imageFile: finalBlob,
      naturalWidth: natW,
      naturalHeight: natH,
    });
    onClose();
  };

  const handleRunOcrAndAssemble = async () => {
    if (!hasImage || !bakedCanvasRef.current || !bakeMetaRef.current || isScanning) return;
    if (validCatalog.length === 0) {
      setFeedback({
        tone: 'warn',
        text: 'لا توجد فراغات بأبعاد صافية مدخلة في هذا الطابق بعد.',
      });
      return;
    }

    setIsScanning(true);
    setPendingTap(null);
    setActivePinId(null);
    setOcrProgress({ statusText: 'جاري تشغيل القراءة المحلية (أوفلاين)...', progress: 0.05 });
    setFeedback(null);

    try {
      const currentMeta = bakeMetaRef.current;
      const isTransformed = rotation90 !== 0 || fineAngle !== 0 || flipX;

      const avgConfOf = (list: SketchPinPoint[]) =>
        list.length === 0
          ? 0
          : list.reduce((sum, p) => sum + (p.confidence ?? 0), 0) / list.length;

      // Pass 1: Read the current displayed (rotated/tilted/flipped) canvas directly
      const pass1 = await runLocalSketchOcr(
        bakedCanvasRef.current,
        ocrLang,
        catalog,
        (prog) =>
          setOcrProgress({
            statusText: prog.statusText,
            progress: isTransformed ? prog.progress * 0.55 : prog.progress,
          })
      );

      let chosenPins: ModalPin[] = pass1.pins.map((p) => {
        const rawPt = displayToRawNorm(p.normX, p.normY, currentMeta);
        return { ...p, rawX: rawPt.rawX, rawY: rawPt.rawY };
      });
      let chosenAvgConf = avgConfOf(pass1.pins);
      let usedOriginalOrientation = false;

      // Pass 2 (orientation-safe fallback): If the engineer rotated/flipped the photo and
      // OCR missed rooms or scored weak confidence (because the handwriting became sideways/upside-down),
      // read the unrotated 0° original image and reproject detected pins onto the current rotated view!
      if (
        isTransformed &&
        sourceImageEl &&
        (pass1.pins.length < validCatalog.length || chosenAvgConf < 68)
      ) {
        setOcrProgress({
          statusText: 'جاري تجربة قراءة الاتجاه الأصلي للصورة...',
          progress: 0.58,
        });
        const passOrig = await runLocalSketchOcr(
          sourceImageEl,
          ocrLang,
          catalog,
          (prog) =>
            setOcrProgress({
              statusText: 'جاري مطابقة اتجاه الكتابة الأصلي...',
              progress: 0.58 + prog.progress * 0.4,
            })
        );
        const origAvgConf = avgConfOf(passOrig.pins);
        const score1 = pass1.pins.length * 100 + chosenAvgConf;
        const scoreOrig = passOrig.pins.length * 100 + origAvgConf;
        if (scoreOrig > score1) {
          chosenPins = passOrig.pins.map((p) => {
            const disp = rawToDisplayNorm(p.normX, p.normY, currentMeta);
            return {
              ...p,
              rawX: p.normX,
              rawY: p.normY,
              normX: Math.round(disp.normX * 1000) / 1000,
              normY: Math.round(disp.normY * 1000) / 1000,
            };
          });
          chosenAvgConf = origAvgConf;
          usedOriginalOrientation = true;
        }
      }

      if (chosenPins.length === 0) {
        setFeedback({
          tone: 'warn',
          text:
            ocrLang === 'eng'
              ? 'لم يتم التعرف على أرقام واضحة. إذا كانت الأسماء مكتوبة بالعربية جرّب «عربي أوفلاين»، أو انقر مباشرة فوق كل غرفة لتحديدها بالدبوس.'
              : 'لم يتم التعرف على أرقام أو أسماء واضحة. انقر مباشرة فوق كل غرفة لتحديدها بالدبوس ثم اضغط «تجميع المخطط».',
        });
        return;
      }

      // Merge newly detected OCR pins with any manual pins the engineer already placed
      const manualPins = pins.filter((p) => p.source === 'manual');
      const manualIds = new Set(manualPins.map((p) => p.roomId));
      const mergedPins: ModalPin[] = [
        ...manualPins,
        ...chosenPins.filter((p) => !manualIds.has(p.roomId)),
      ];
      setPins(mergedPins);

      const minOcrConf =
        chosenPins.length > 0 ? Math.min(...chosenPins.map((p) => p.confidence ?? 0)) : 0;
      const missingNow = validCatalog.length - mergedPins.length;

      // Only auto-close & commit when EVERY room is matched with strong OCR confidence;
      // otherwise keep the modal open so the engineer can inspect/fix pins before assembling.
      if (missingNow === 0 && chosenAvgConf >= 68 && minOcrConf >= 40) {
        void commitFromPins(mergedPins);
        return;
      }

      if (missingNow === 0) {
        setFeedback({
          tone: 'warn',
          text: usedOriginalOrientation
            ? 'تمت قراءة كل الغرف من الاتجاه الأصلي وإسقاطها على دورانك الحالي — تأكد من مواقع الدبابيس ثم اضغط «تجميع المخطط».'
            : 'تمت قراءة كل الغرف ولكن بثقة متوسطة — راجع مواقع الدبابيس على الصورة (أو عدّل أي دبوس بنقرة) ثم اضغط «تجميع المخطط».',
        });
      } else {
        setFeedback({
          tone: 'ok',
          text: usedOriginalOrientation
            ? `تم التعرف على ${mergedPins.length} من ${validCatalog.length} غرفة (مطابَقة مع الاتجاه الأصلي). أكمل الباقي بالنقر ثم اضغط «تجميع المخطط».`
            : `تم التعرف على ${mergedPins.length} من ${validCatalog.length} غرفة. أكمل الباقي بالنقر على الصورة أو اضغط «تجميع المخطط».`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? `تعذّرت القراءة المحلية: ${err.message}`
            : 'تعذّرت القراءة المحلية. يمكنك التحديد المباشر بالنقر على الصورة.',
      });
    } finally {
      setIsScanning(false);
      setOcrProgress(null);
    }
  };

  const activePin = activePinId ? pins.find((p) => p.id === activePinId) : null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-xs"
      dir="rtl"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isScanning) onClose();
      }}
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0d1420] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3 bg-[#111a2b]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <ScanText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white leading-tight">
                تخطيط تلقائي من سكتش (صورة)
              </h2>
              <p className="text-[11px] text-slate-400">
                أوفلاين 100% — {floorLabel} ({validCatalog.length} فراغ بأبعاد صافية)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isScanning}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Friendly Tip */}
        <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-[12px] text-amber-200 flex items-start gap-2">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
          <span>
            لأفضل نتيجة: اكتب رقم كل غرفة (1، 2، 3...) أو اسمها بخط واضح ومنفصل داخل المربع على الورقة.
          </span>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            handleLoadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleLoadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {/* Main Body */}
        <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[1fr_290px] overflow-hidden">
          {/* Canvas / Preview area */}
          <div className="flex flex-col min-h-0 overflow-auto p-3 gap-2.5 bg-[#080d16]">
            {/* Top image action strip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                >
                  <Camera className="h-3.5 w-3.5 text-sky-300" />
                  تصوير بالكاميرا
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-emerald-300" />
                  اختيار صورة
                </button>
                {hasImage && (
                  <button
                    type="button"
                    onClick={handleClearImage}
                    disabled={isScanning}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 px-2.5 py-1.5 text-xs font-semibold text-rose-200 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف الصورة
                  </button>
                )}
              </div>

              {/* Offline OCR Language Mode */}
              <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => setOcrLang('eng')}
                  className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                    ocrLang === 'eng'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  أرقام (سريع)
                </button>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => setOcrLang('ara')}
                  className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                    ocrLang === 'ara'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  عربي أوفلاين
                </button>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => setOcrLang('eng+ara')}
                  className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                    ocrLang === 'eng+ara'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  الاثنان
                </button>
              </div>
            </div>

            {/* Image Rotation / Flip / Fine Tilt / Zoom Strip */}
            {hasImage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => handleRotate90('ccw')}
                    title="تدوير 90° يسار"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 font-semibold text-slate-100 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
                    <span>يسار 90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => handleRotate90('cw')}
                    title="تدوير 90° يمين"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 font-semibold text-slate-100 disabled:opacity-40"
                  >
                    <RotateCw className="h-3.5 w-3.5 text-amber-300" />
                    <span>يمين 90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={handleFlipHorizontal}
                    title="قلب أفقي"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold disabled:opacity-40 ${
                      flipX
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    <span>قلب</span>
                  </button>
                  {(rotation90 !== 0 || fineAngle !== 0 || flipX || previewZoom !== 1) && (
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={handleResetTransform}
                      className="rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-slate-300 disabled:opacity-40"
                    >
                      إعادة ضبط
                    </button>
                  )}
                </div>

                {/* Fine Tilt Slider */}
                <label className="flex items-center gap-1.5 text-slate-300">
                  <span>ميلان</span>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={0.5}
                    disabled={isScanning}
                    value={fineAngle}
                    onChange={(e) => setFineAngle(Number(e.target.value))}
                    className="w-24 accent-amber-400"
                  />
                  <span className="font-mono w-10 text-center text-amber-300" dir="ltr">
                    {fineAngle > 0 ? `+${fineAngle}` : fineAngle}°
                  </span>
                </label>

                {/* Preview Zoom */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100))}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
                    title="تصغير المعاينة"
                  >
                    <ZoomOut className="h-3.5 w-3.5 text-slate-200" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom(1)}
                    className="min-w-[44px] rounded-lg border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
                    title="إعادة التكبير لـ 100%"
                  >
                    {Math.round(previewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100))}
                    className="rounded-lg border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
                    title="تكبير المعاينة"
                  >
                    <ZoomIn className="h-3.5 w-3.5 text-slate-200" />
                  </button>
                </div>
              </div>
            )}

            {/* Progress bar */}
            {isScanning && ocrProgress && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2">
                <div className="flex items-center justify-between text-xs text-sky-200 mb-1.5">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {ocrProgress.statusText}
                  </span>
                  <span className="font-mono font-bold">
                    {Math.round(ocrProgress.progress * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.round(ocrProgress.progress * 100))}%` }}
                  />
                </div>
              </div>
            )}

            {/* Status feedback */}
            {feedback && !isScanning && (
              <div
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  feedback.tone === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : feedback.tone === 'warn'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : feedback.tone === 'err'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                        : 'border-slate-700 bg-slate-900/70 text-slate-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Interactive Sketch Image Stage */}
            {!hasImage ? (
              <div className="flex flex-1 min-h-[260px] flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-900/40 p-6 text-center gap-3">
                {isLoadingImage ? (
                  <div className="flex flex-col items-center gap-2 text-slate-300">
                    <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
                    <p className="text-xs font-semibold">جاري تجهيز الصورة محلياً...</p>
                  </div>
                ) : (
                  <>
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-slate-400">
                      <ImagePlus className="h-7 w-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-200">
                        أضف صورة السكتش اليدوي للبدء
                      </p>
                      <p className="text-xs text-slate-400 max-w-sm">
                        تُحفظ الصورة مؤقتاً في الذاكرة فقط أثناء العمل ولا تُرسل لأي جهة خارجية.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-colors"
                      >
                        <Camera className="h-4 w-4" />
                        تصوير السكتش بالكاميرا
                      </button>
                      <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 px-4 py-2 text-xs font-bold text-white transition-colors"
                      >
                        <ImagePlus className="h-4 w-4" />
                        اختيار من الجهاز
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="relative flex flex-1 min-h-[260px] items-center justify-center overflow-auto rounded-xl border border-slate-800 bg-slate-950/80 p-2">
                <div
                  className="relative inline-block select-none cursor-crosshair shrink-0"
                  onClick={handleImageClick}
                  style={{
                    width: previewZoom === 1 ? 'auto' : `${Math.round(previewZoom * 100)}%`,
                    maxWidth: previewZoom === 1 ? '100%' : 'none',
                  }}
                >
                  <canvas
                    ref={previewCanvasRef}
                    style={
                      naturalSize.w > 0 && naturalSize.h > 0
                        ? { aspectRatio: `${naturalSize.w} / ${naturalSize.h}` }
                        : undefined
                    }
                    className={`block rounded-lg border border-slate-700 bg-white ${
                      previewZoom === 1 ? 'max-h-[50vh] w-auto max-w-full' : 'w-full h-auto'
                    }`}
                  />

                  {/* Placed Pins (compact numbered dots so hand-drawn walls & text stay readable) */}
                  {pins.map((pin) => {
                    const room = catalogById.get(pin.roomId);
                    const refNum = refNumberById.get(pin.roomId) ?? '?';
                    const isSelected = activePinId === pin.id;
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setPendingTap(null);
                          setActivePinId(isSelected ? null : pin.id);
                        }}
                        style={{
                          left: `${pin.normX * 100}%`,
                          top: `${pin.normY * 100}%`,
                        }}
                        title={room ? `${refNum} - ${room.displayName}` : ''}
                        className="group absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 z-20 focus:outline-none"
                      >
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px] font-extrabold shadow-lg border-2 transition-transform group-hover:scale-110 ${
                            isSelected
                              ? 'bg-rose-500 text-white border-white scale-115'
                              : pin.source === 'ocr'
                                ? 'bg-sky-500/90 text-slate-950 border-white/95'
                                : 'bg-emerald-500/90 text-slate-950 border-white/95'
                          }`}
                        >
                          {refNum}
                        </span>
                        <span className="max-w-[66px] truncate rounded bg-slate-950/75 px-1 py-px text-[9px] font-semibold text-white/95 shadow backdrop-blur-[1px]">
                          {room?.displayName}
                        </span>
                      </button>
                    );
                  })}

                  {/* Pending Tap Marker */}
                  {pendingTap && (
                    <div
                      style={{
                        left: `${pendingTap.normX * 100}%`,
                        top: `${pendingTap.normY * 100}%`,
                      }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-slate-950 shadow-xl"
                    >
                      <MapPin className="h-4 w-4" />
                    </div>
                  )}
                </div>

                {/* Inline Room Picker Popup for Pending Tap */}
                {pendingTap && (
                  <div
                    className="fixed bottom-4 left-1/2 z-[140] w-[min(92vw,360px)] -translate-x-1/2 rounded-2xl border border-amber-500/50 bg-[#121c2e] p-3 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-300">
                        اختر الفراغ لهذه النقطة
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingTap(null)}
                        className="rounded p-0.5 text-slate-400 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid max-h-52 grid-cols-1 gap-1 overflow-y-auto pr-0.5">
                      {validCatalog.map((room) => {
                        const num = refNumberById.get(room.roomId) ?? 0;
                        const alreadyPlaced = pinnedRoomIds.has(room.roomId);
                        return (
                          <button
                            key={room.roomId}
                            type="button"
                            onClick={() =>
                              assignPin(room.roomId, pendingTap.normX, pendingTap.normY, 'manual')
                            }
                            className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-right text-xs transition-colors ${
                              alreadyPlaced
                                ? 'border-slate-700/70 bg-slate-800/40 text-slate-300 hover:bg-slate-700/70'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20'
                            }`}
                          >
                            <span className="flex items-center gap-2 font-semibold">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-900 font-mono text-[11px] text-amber-300">
                                {num}
                              </span>
                              <span>{room.displayName}</span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {room.length.toFixed(2)}×{room.width.toFixed(2)}م
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Inline Editor for Clicking an Existing Pin */}
                {activePin && (
                  <div
                    className="fixed bottom-4 left-1/2 z-[140] w-[min(92vw,340px)] -translate-x-1/2 rounded-2xl border border-slate-600 bg-[#121c2e] p-3 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-white">
                        تعديل دبوس «{catalogById.get(activePin.roomId)?.displayName}»
                      </span>
                      <button
                        type="button"
                        onClick={() => deletePin(activePin.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/30"
                      >
                        <Trash2 className="h-3 w-3" />
                        حذف
                      </button>
                    </div>
                    <div className="grid max-h-40 grid-cols-1 gap-1 overflow-y-auto">
                      {validCatalog.map((room) => {
                        const num = refNumberById.get(room.roomId) ?? 0;
                        const isCur = room.roomId === activePin.roomId;
                        return (
                          <button
                            key={room.roomId}
                            type="button"
                            onClick={() => reassignExistingPin(activePin.id, room.roomId)}
                            className={`flex items-center justify-between rounded-lg border px-2.5 py-1 text-xs ${
                              isCur
                                ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                                : 'border-slate-700 bg-slate-800/60 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span className="flex items-center gap-2 font-semibold">
                              <span className="font-mono text-amber-300">{num}</span>
                              <span>{room.displayName}</span>
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {room.length.toFixed(2)}×{room.width.toFixed(2)}م
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar: Quick Numbered Reference List */}
          <div className="flex flex-col min-h-0 border-t lg:border-t-0 lg:border-r border-slate-800 bg-[#0f1726]">
            <div className="border-b border-slate-800 px-3 py-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-white">قائمة الترقيم المرجعية</h3>
                <span className="font-mono text-[11px] font-bold text-emerald-300">
                  {pins.length}/{validCatalog.length}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                اختر فراغاً ثم انقر فوق مكانه في السكتش، أو انقر مباشرة على الصورة.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {validCatalog.map((room) => {
                const num = refNumberById.get(room.roomId) ?? 0;
                const isPinned = pinnedRoomIds.has(room.roomId);
                const isArmed = armedRoomId === room.roomId;
                return (
                  <button
                    key={room.roomId}
                    type="button"
                    disabled={!hasImage || isScanning}
                    onClick={() => {
                      setPendingTap(null);
                      setActivePinId(null);
                      setArmedRoomId(isArmed ? null : room.roomId);
                    }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-right transition-colors disabled:opacity-60 ${
                      isArmed
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : isPinned
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/15'
                          : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-extrabold ${
                          isPinned
                            ? 'bg-emerald-500 text-slate-950'
                            : isArmed
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-amber-300 border border-slate-700'
                        }`}
                      >
                        {num}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold">{room.displayName}</div>
                        <div className="font-mono text-[10px] text-slate-400">
                          {room.length.toFixed(2)}×{room.width.toFixed(2)} م •{' '}
                          {room.isSubSpace ? 'جدار 10سم' : 'جدار 15سم'}
                        </div>
                      </div>
                    </div>
                    {isPinned ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : isArmed ? (
                      <MapPin className="h-4 w-4 shrink-0 text-amber-300" />
                    ) : null}
                  </button>
                );
              })}

              {validCatalog.length === 0 && (
                <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-center text-xs text-slate-400">
                  أدخل أبعاد الفراغات في المسح أولاً.
                </div>
              )}
            </div>

            {pins.length > 0 && (
              <div className="border-t border-slate-800 px-3 py-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {missingCount === 0
                    ? 'جميع الغرف محددة وجاهزة.'
                    : `بقي ${missingCount} فراغ بدون دبوس`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPins([]);
                    setActivePinId(null);
                    setPendingTap(null);
                  }}
                  className="text-rose-300 hover:text-rose-200 font-semibold"
                >
                  مسح الدبابيس
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800 bg-[#111a2b] px-4 py-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={keepUnderlay}
              onChange={(e) => setKeepUnderlay(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-slate-800 accent-amber-500"
            />
            <span>إبقاء السكتش كخلفية شفافة للمطابقة بعد التجميع</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasImage || isScanning || validCatalog.length === 0}
              onClick={handleRunOcrAndAssemble}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors"
            >
              {isScanning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ScanText className="h-4 w-4" />
              )}
              قراءة وتجميع تلقائي
            </button>
            <button
              type="button"
              disabled={pins.length === 0 || isScanning}
              onClick={() => commitFromPins(pins)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors"
            >
              <CheckCircle2 className="h-4 w-4" />
              تجميع المخطط {pins.length > 0 ? `(${pins.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
