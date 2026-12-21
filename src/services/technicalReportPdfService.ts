import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas-pro';
import type {
  ReportFloorSection,
  ReportSpaceItem,
  TechnicalReportData,
} from './technicalReportEngine';
import { getManyPhotoData } from './photoStorageService';
import { formatNum } from '../utils/calculations';
import {
  type DownloadOfflineResult,
  downloadBlobOffline,
} from '../utils/mobileDownload';

export const PDF_MIME_TYPE = 'application/pdf';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 10;
const CONTENT_W_MM = A4_WIDTH_MM - MARGIN_MM * 2; // 190mm
const CONTENT_H_MM = A4_HEIGHT_MM - MARGIN_MM * 2 - 6; // 271mm (6mm reserved for footer)
const RENDER_WIDTH_PX = 760;

const C_GREEN = '#1F5347';
const C_SLATE = '#0F172A';
const C_SUB = '#334155';
const C_MUTED = '#475569';
const C_BORDER = '#CBD5E1';
const C_SOFT = '#F1F5F9';
const C_GREEN_SOFT = '#ECFDF5';
const C_NOTE_BG = '#FEF9C3';
const C_NOTE_BORDER = '#EAB308';
const C_DEFECT_BG = '#FEE2E2';
const C_DEFECT_BORDER = '#FCA5A5';
const C_DEFECT_TEXT = '#991B1B';

const FONT_STACK = 'Tahoma, "Noto Sans Arabic", "Geeza Pro", Arial, sans-serif';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration> = {},
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, styles);
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function makeBaseBlock(): HTMLDivElement {
  return el('div', {
    width: `${RENDER_WIDTH_PX}px`,
    boxSizing: 'border-box',
    backgroundColor: '#FFFFFF',
    color: C_SLATE,
    direction: 'rtl',
    textAlign: 'right',
    fontFamily: FONT_STACK,
    padding: '8px 4px',
    margin: '0',
    lineHeight: '1.5',
  });
}

function buildCoverBlock(report: TechnicalReportData): HTMLDivElement {
  const root = makeBaseBlock();
  root.style.padding = '16px 8px';

  // Header Banner
  const banner = el('div', {
    backgroundColor: C_GREEN,
    color: '#FFFFFF',
    borderRadius: '10px',
    padding: '28px 20px',
    textAlign: 'center',
    marginBottom: '22px',
  });
  banner.appendChild(
    el(
      'div',
      { fontSize: '24px', fontWeight: '700', marginBottom: '8px' },
      'تقرير الكشف والتقييم الفني الهندسي'
    )
  );
  banner.appendChild(
    el(
      'div',
      { fontSize: '14px', fontWeight: '600', color: '#A7F3D0' },
      `مرحلة ما قبل التأهيل — ${report.rehabTypeLabel}`
    )
  );
  root.appendChild(banner);

  // Metadata Table
  const metaTable = el('table', {
    width: '100%',
    borderCollapse: 'collapse',
    marginBottom: '24px',
    fontSize: '13px',
  });
  const metaRows: Array<[string, string]> = [
    ['اسم المشروع', report.projectName],
    [
      'البناء / النطاق',
      `${report.buildingLabel}${report.scope.kind !== 'block' ? ` (${report.scopeLabel})` : ''}`,
    ],
    ['الموقع', report.location || 'غير محدد'],
    ['تاريخ الكشف', report.inspectionDate],
    ['أسماء المهندسين', report.engineers || 'غير محددة'],
    ['نوع التأهيل', report.rehabTypeLabel],
  ];
  metaRows.forEach(([k, v]) => {
    const tr = el('tr');
    const tdK = el(
      'td',
      {
        width: '32%',
        backgroundColor: C_SOFT,
        color: C_GREEN,
        fontWeight: '700',
        padding: '10px 14px',
        border: `1px solid ${C_BORDER}`,
      },
      k
    );
    const tdV = el(
      'td',
      {
        width: '68%',
        color: C_SLATE,
        fontWeight: '600',
        padding: '10px 14px',
        border: `1px solid ${C_BORDER}`,
      },
      v
    );
    tr.append(tdK, tdV);
    metaTable.appendChild(tr);
  });
  root.appendChild(metaTable);

  // KPI Section
  root.appendChild(
    el(
      'div',
      { fontSize: '16px', fontWeight: '700', color: C_GREEN, marginBottom: '10px' },
      'المؤشرات الفنية العامة'
    )
  );
  const kpiGrid = el('div', {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: '12px',
    marginBottom: '24px',
  });
  [
    ['عدد الطوابق', String(report.totalFloors)],
    ['عدد الفراغات', String(report.totalSpaces)],
    ['المساحة (م²)', formatNum(report.totalArea)],
    ['الصور الموثّقة', String(report.totalPhotos)],
  ].forEach(([label, val]) => {
    const box = el('div', {
      border: `1px solid ${C_BORDER}`,
      backgroundColor: '#F8FAFC',
      borderRadius: '8px',
      padding: '14px 8px',
      textAlign: 'center',
    });
    box.appendChild(el('div', { fontSize: '11px', color: C_MUTED, fontWeight: '600' }, label));
    box.appendChild(
      el('div', { fontSize: '20px', color: C_GREEN, fontWeight: '700', marginTop: '6px' }, val)
    );
    kpiGrid.appendChild(box);
  });
  root.appendChild(kpiGrid);

  // Financial Summary Table
  root.appendChild(
    el(
      'div',
      { fontSize: '16px', fontWeight: '700', color: C_GREEN, marginBottom: '10px' },
      `الملخص المالي التقديري (${report.currency})`
    )
  );
  const finTable = el('table', {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  });
  const finHead = el('tr');
  finHead.append(
    el(
      'th',
      {
        backgroundColor: C_GREEN,
        color: '#FFFFFF',
        textAlign: 'right',
        padding: '10px 14px',
        border: `1px solid ${C_GREEN}`,
        width: '62%',
      },
      'البند / التخصص'
    ),
    el(
      'th',
      {
        backgroundColor: C_GREEN,
        color: '#FFFFFF',
        textAlign: 'center',
        padding: '10px 14px',
        border: `1px solid ${C_GREEN}`,
        width: '38%',
      },
      `الكلفة التقديرية (${report.currency})`
    )
  );
  finTable.appendChild(finHead);

  const finRows: Array<[string, string, boolean?]> = [
    ['الأعمال المعمارية والتشطيبات', formatNum(report.financials.archAndFinishes)],
    ['أعمال الميكانيك والتكييف والتهوية', formatNum(report.financials.mechanicsHvacVent)],
    ['الأعمال الصحية (سواد وبياض)', formatNum(report.financials.plumbing)],
    [
      'الإجمالي العام التقديري',
      `${formatNum(report.financials.grandTotal)} ${report.currency}`,
      true,
    ],
  ];
  finRows.forEach(([label, val, isTotal], idx) => {
    const tr = el('tr');
    const bg = isTotal ? C_GREEN_SOFT : idx % 2 === 1 ? C_SOFT : '#FFFFFF';
    const tdL = el(
      'td',
      {
        backgroundColor: bg,
        padding: isTotal ? '12px 14px' : '10px 14px',
        border: `1px solid ${C_BORDER}`,
        fontWeight: '700',
        fontSize: isTotal ? '15px' : '13px',
        color: isTotal ? C_GREEN : C_SLATE,
      },
      label
    );
    const tdR = el(
      'td',
      {
        backgroundColor: bg,
        padding: isTotal ? '12px 14px' : '10px 14px',
        border: `1px solid ${C_BORDER}`,
        textAlign: 'center',
        fontWeight: isTotal ? '700' : '600',
        fontSize: isTotal ? '15px' : '13px',
        color: isTotal ? C_GREEN : C_SLATE,
      },
      val
    );
    tr.append(tdL, tdR);
    finTable.appendChild(tr);
  });
  root.appendChild(finTable);

  return root;
}

function buildFloorHeaderBlock(
  floor: ReportFloorSection,
  currency: string
): HTMLDivElement {
  const root = makeBaseBlock();

  const header = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: `2px solid ${C_GREEN}`,
    paddingBottom: '8px',
    marginBottom: '12px',
  });
  header.appendChild(
    el(
      'div',
      { fontSize: '18px', fontWeight: '700', color: C_GREEN },
      `الطابق: ${floor.floorName} — ${floor.blockName}`
    )
  );
  header.appendChild(
    el(
      'div',
      { fontSize: '11px', fontWeight: '600', color: C_MUTED },
      `${floor.spaces.length} فراغ · ${floor.totalPhotos} صورة`
    )
  );
  root.appendChild(header);

  const table = el('table', {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '11px',
  });
  const thead = el('tr');
  [
    ['اسم الفراغ', 'right', '22%'],
    ['المساحة (م²)', 'center', '12%'],
    ['الأولوية', 'center', '13%'],
    ['الأعمال الرئيسية', 'right', '37%'],
    [`الكلفة (${currency})`, 'center', '16%'],
  ].forEach(([lbl, align, w]) => {
    thead.appendChild(
      el(
        'th',
        {
          backgroundColor: C_GREEN,
          color: '#FFFFFF',
          textAlign: align,
          width: w,
          padding: '7px 8px',
          border: `1px solid ${C_GREEN}`,
          fontWeight: '700',
        },
        lbl
      )
    );
  });
  table.appendChild(thead);

  floor.spaces.forEach((sp, i) => {
    const tr = el('tr');
    const bg = i % 2 === 1 ? C_SOFT : '#FFFFFF';
    tr.append(
      el(
        'td',
        {
          backgroundColor: bg,
          padding: '6px 8px',
          border: `1px solid ${C_BORDER}`,
          fontWeight: '700',
        },
        `${sp.name}${sp.multiplier > 1 ? ` (×${sp.multiplier})` : ''}`
      ),
      el(
        'td',
        {
          backgroundColor: bg,
          padding: '6px 8px',
          border: `1px solid ${C_BORDER}`,
          textAlign: 'center',
        },
        formatNum(sp.totalArea)
      ),
      el(
        'td',
        {
          backgroundColor: bg,
          padding: '6px 8px',
          border: `1px solid ${C_BORDER}`,
          textAlign: 'center',
          fontWeight: '600',
          color: sp.priority === 'urgent' ? C_DEFECT_TEXT : sp.priority === 'medium' ? '#B45309' : C_SLATE,
        },
        sp.priorityLabel
      ),
      el(
        'td',
        {
          backgroundColor: bg,
          padding: '6px 8px',
          border: `1px solid ${C_BORDER}`,
          color: C_SUB,
        },
        sp.mainWorksSummary
      ),
      el(
        'td',
        {
          backgroundColor: bg,
          padding: '6px 8px',
          border: `1px solid ${C_BORDER}`,
          textAlign: 'center',
          fontWeight: '700',
        },
        formatNum(sp.totalCost)
      )
    );
    table.appendChild(tr);
  });

  const totTr = el('tr');
  totTr.append(
    el(
      'td',
      { backgroundColor: C_GREEN_SOFT, padding: '8px', border: `1px solid ${C_BORDER}`, fontWeight: '700', color: C_GREEN },
      'إجمالي الطابق'
    ),
    el(
      'td',
      { backgroundColor: C_GREEN_SOFT, padding: '8px', border: `1px solid ${C_BORDER}`, textAlign: 'center', fontWeight: '700', color: C_GREEN },
      formatNum(floor.totalArea)
    ),
    el(
      'td',
      { backgroundColor: C_GREEN_SOFT, padding: '8px', border: `1px solid ${C_BORDER}`, textAlign: 'center' },
      '-'
    ),
    el(
      'td',
      { backgroundColor: C_GREEN_SOFT, padding: '8px', border: `1px solid ${C_BORDER}`, fontWeight: '600' },
      `${floor.spaces.length} فراغ · ${floor.totalPhotos} صورة`
    ),
    el(
      'td',
      { backgroundColor: C_GREEN_SOFT, padding: '8px', border: `1px solid ${C_BORDER}`, textAlign: 'center', fontWeight: '700', color: C_GREEN },
      `${formatNum(floor.totalCost)} ${currency}`
    )
  );
  table.appendChild(totTr);
  root.appendChild(table);
  return root;
}

function buildSpaceCardDetailsBlock(sp: ReportSpaceItem, currency: string): HTMLDivElement {
  const root = makeBaseBlock();
  const card = el('div', {
    border: `1px solid ${C_BORDER}`,
    borderRadius: '8px',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  });

  // Title bar
  const bar = el('div', {
    backgroundColor: C_SUB,
    color: '#FFFFFF',
    padding: '8px 12px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  });
  bar.appendChild(
    el(
      'div',
      { fontSize: '13px', fontWeight: '700' },
      `${sp.name} — ${sp.spaceTypeLabel}${sp.multiplier > 1 ? ` (تكرار ×${sp.multiplier})` : ''}`
    )
  );
  bar.appendChild(
    el(
      'div',
      { fontSize: '11px', fontWeight: '700', color: '#A7F3D0' },
      `${formatNum(sp.totalCost)} ${currency}`
    )
  );
  card.appendChild(bar);

  // Metrics strip
  const metrics = el('div', {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    backgroundColor: C_SOFT,
    borderBottom: `1px solid ${C_BORDER}`,
    fontSize: '11px',
    textAlign: 'center',
  });
  [
    `المساحة: ${formatNum(sp.singleArea)} م²`,
    `الارتفاع: ${formatNum(sp.height)} م`,
    `المحيط: ${formatNum(sp.perimeter)} م`,
    `الأولوية: ${sp.priorityLabel}`,
  ].forEach((txt, i) => {
    metrics.appendChild(
      el(
        'div',
        {
          padding: '6px 4px',
          fontWeight: '700',
          borderLeft: i < 3 ? `1px solid ${C_BORDER}` : 'none',
          color: i === 3 && sp.priority === 'urgent' ? C_DEFECT_TEXT : C_SLATE,
        },
        txt
      )
    );
  });
  card.appendChild(metrics);

  // Body
  const body = el('div', {
    padding: '10px 12px',
    fontSize: '11px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  });

  if (sp.proposedWorks.length > 0) {
    const p = el('div');
    p.appendChild(el('span', { fontWeight: '700', color: C_GREEN }, 'الأعمال المقترحة: '));
    p.appendChild(el('span', { color: C_SLATE }, sp.proposedWorks.join(' • ')));
    body.appendChild(p);
  }
  if (sp.mepWorks.length > 0) {
    const p = el('div');
    p.appendChild(el('span', { fontWeight: '700', color: '#0369A1' }, 'الميكانيك والصحية: '));
    p.appendChild(el('span', { color: C_SLATE }, sp.mepWorks.join(' • ')));
    body.appendChild(p);
  }
  if (sp.defectNotes) {
    const box = el('div', {
      backgroundColor: C_DEFECT_BG,
      border: `1px solid ${C_DEFECT_BORDER}`,
      borderRadius: '6px',
      padding: '7px 10px',
      color: C_DEFECT_TEXT,
    });
    box.appendChild(el('strong', {}, 'ملاحظات العيوب الراهنة: '));
    box.appendChild(document.createTextNode(sp.defectNotes));
    body.appendChild(box);
  }
  if (sp.photosGeneralNotes) {
    const box = el('div', {
      backgroundColor: C_NOTE_BG,
      border: `1px solid ${C_NOTE_BORDER}`,
      borderRadius: '6px',
      padding: '7px 10px',
      color: C_SLATE,
    });
    box.appendChild(
      el(
        'div',
        { fontWeight: '700', color: '#854D0E', marginBottom: '2px' },
        'ملاحظات عامة على الصور / الحالة الراهنة للفراغ:'
      )
    );
    box.appendChild(el('div', { whiteSpace: 'pre-wrap' }, sp.photosGeneralNotes));
    body.appendChild(box);
  }

  if (body.childNodes.length > 0) {
    card.appendChild(body);
  }
  root.appendChild(card);
  return root;
}

function buildPhotoPairBlock(
  sp: ReportSpaceItem,
  pair: [ReportSpaceItem['photos'][number] | undefined, ReportSpaceItem['photos'][number] | undefined],
  photoMap: Record<string, string>
): HTMLDivElement {
  const root = makeBaseBlock();
  root.style.padding = '4px 4px';

  const grid = el('div', {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '10px',
  });

  pair.forEach((ph) => {
    if (!ph) {
      grid.appendChild(el('div'));
      return;
    }
    const fig = el('div', {
      border: `1px solid ${C_BORDER}`,
      borderRadius: '6px',
      padding: '8px',
      backgroundColor: '#FFFFFF',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '6px',
    });
    const src = photoMap[ph.id];
    if (src) {
      const img = el('img', {
        maxWidth: '100%',
        maxHeight: '220px',
        width: 'auto',
        height: 'auto',
        objectFit: 'contain',
        borderRadius: '4px',
        display: 'block',
      });
      img.src = src;
      fig.appendChild(img);
    } else {
      fig.appendChild(
        el(
          'div',
          {
            width: '100%',
            height: '110px',
            backgroundColor: C_SOFT,
            color: C_MUTED,
            fontSize: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '4px',
          },
          'الصورة غير متوفرة محلياً'
        )
      );
    }
    if (ph.caption?.trim()) {
      fig.appendChild(
        el(
          'div',
          { fontSize: '11px', fontWeight: '700', color: C_SLATE, textAlign: 'center' },
          ph.caption.trim()
        )
      );
    }
    const timeText = (() => {
      try {
        return new Date(ph.takenAt).toLocaleString('ar-EG', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return ph.takenAt.slice(0, 10);
      }
    })();
    fig.appendChild(
      el('div', { fontSize: '9px', color: '#64748B', textAlign: 'center' }, `${sp.name} · ${timeText}`)
    );
    grid.appendChild(fig);
  });

  root.appendChild(grid);
  return root;
}

function buildApprovalBlock(report: TechnicalReportData): HTMLDivElement {
  const root = makeBaseBlock();
  root.style.padding = '36px 8px';

  root.appendChild(
    el(
      'div',
      {
        fontSize: '20px',
        fontWeight: '700',
        color: C_GREEN,
        textAlign: 'center',
        marginBottom: '28px',
      },
      'صفحة الاعتماد والتوقيعات الرسمية'
    )
  );

  const table = el('table', {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  });
  const headTr = el('tr');
  [
    'إعداد المهندس الميداني',
    'مراجعة المكتب الفني / الدراسات',
    'اعتماد الإدارة',
  ].forEach((title) => {
    headTr.appendChild(
      el(
        'th',
        {
          width: '33.33%',
          backgroundColor: C_GREEN,
          color: '#FFFFFF',
          textAlign: 'center',
          padding: '12px 10px',
          border: `1px solid ${C_GREEN}`,
          fontWeight: '700',
        },
        title
      )
    );
  });
  table.appendChild(headTr);

  const bodyTr = el('tr');
  [
    [
      `الاسم: ${report.engineers || '........................'}`,
      'التوقيع: ........................',
      `التاريخ: ${report.inspectionDate}`,
    ],
    [
      'الاسم: ........................',
      'التوقيع: ........................',
      'التاريخ: ..... / ..... / 202...',
    ],
    [
      'الاسم: ........................',
      'التوقيع والختم: .................',
      'التاريخ: ..... / ..... / 202...',
    ],
  ].forEach((lines) => {
    const td = el('td', {
      padding: '18px 14px',
      border: `1px solid ${C_BORDER}`,
      verticalAlign: 'top',
    });
    lines.forEach((line, idx) => {
      td.appendChild(
        el('div', { marginBottom: idx < lines.length - 1 ? '32px' : '8px', color: C_SLATE }, line)
      );
    });
    bodyTr.appendChild(td);
  });
  table.appendChild(bodyTr);
  root.appendChild(table);

  root.appendChild(
    el(
      'div',
      {
        fontSize: '11px',
        color: '#64748B',
        textAlign: 'center',
        marginTop: '48px',
      },
      report.ownerSignature
    )
  );
  return root;
}

async function renderBlockToCanvas(
  container: HTMLDivElement,
  block: HTMLDivElement
): Promise<HTMLCanvasElement> {
  container.innerHTML = '';
  container.appendChild(block);

  // Ensure any embedded data-URL images finish decoding before snapshotting
  const imgs = Array.from(block.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        });
      }
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // ignore decode error
        }
      }
    })
  );

  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  return html2canvas(block, {
    scale: 2,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#FFFFFF',
    logging: false,
    scrollX: 0,
    scrollY: 0,
    windowWidth: RENDER_WIDTH_PX + 40,
  });
}

function addCanvasToPdf(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  cursorY: number,
  allowPageBreakBefore: boolean
): number {
  const aspect = canvas.height / Math.max(1, canvas.width);
  let drawW = CONTENT_W_MM;
  let drawH = drawW * aspect;

  // Cap single block to full usable page height so it never overflows
  if (drawH > CONTENT_H_MM) {
    const shrink = CONTENT_H_MM / drawH;
    drawH = CONTENT_H_MM;
    drawW = drawW * shrink;
  }

  let y = cursorY;
  if (allowPageBreakBefore && y > MARGIN_MM + 1 && y + drawH > MARGIN_MM + CONTENT_H_MM) {
    pdf.addPage();
    y = MARGIN_MM;
  }

  const x = MARGIN_MM + (CONTENT_W_MM - drawW) / 2;
  const imgData = canvas.toDataURL('image/jpeg', 0.86);
  pdf.addImage(imgData, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
  return y + drawH + 2;
}

export async function generateTechnicalReportPdfBlob(
  report: TechnicalReportData
): Promise<Blob> {
  const allPhotoIds: string[] = [];
  for (const fl of report.floors) {
    for (const sp of fl.spaces) {
      for (const ph of sp.photos) {
        allPhotoIds.push(ph.id);
      }
    }
  }
  const photoMap = allPhotoIds.length > 0 ? await getManyPhotoData(allPhotoIds) : {};

  // Mount offscreen container cleanly (visible to layout engine, hidden from viewport)
  const container = el('div', {
    position: 'fixed',
    top: '0',
    left: '-10000px',
    width: `${RENDER_WIDTH_PX + 16}px`,
    backgroundColor: '#FFFFFF',
    zIndex: '-1',
    pointerEvents: 'none',
  });
  document.body.appendChild(container);

  try {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.setProperties({
      title: report.suggestedBaseFilename,
      subject: `تقرير الكشف والتقييم الفني — ${report.buildingLabel}`,
      creator: report.ownerSignature,
    });

    // 1) Cover Page
    const coverCanvas = await renderBlockToCanvas(container, buildCoverBlock(report));
    addCanvasToPdf(pdf, coverCanvas, MARGIN_MM, false);

    // 2) Each Floor on a fresh page
    for (const floor of report.floors) {
      pdf.addPage();
      let cursorY = MARGIN_MM;

      const floorHeaderCanvas = await renderBlockToCanvas(
        container,
        buildFloorHeaderBlock(floor, report.currency)
      );
      cursorY = addCanvasToPdf(pdf, floorHeaderCanvas, cursorY, false);

      for (const sp of floor.spaces) {
        const spDetailsCanvas = await renderBlockToCanvas(
          container,
          buildSpaceCardDetailsBlock(sp, report.currency)
        );
        cursorY = addCanvasToPdf(pdf, spDetailsCanvas, cursorY, true);

        for (let i = 0; i < sp.photos.length; i += 2) {
          const pairCanvas = await renderBlockToCanvas(
            container,
            buildPhotoPairBlock(sp, [sp.photos[i], sp.photos[i + 1]], photoMap)
          );
          cursorY = addCanvasToPdf(pdf, pairCanvas, cursorY, true);
        }
        cursorY += 2;
      }
    }

    // 3) Final Approval & Signatures Page
    pdf.addPage();
    const approvalCanvas = await renderBlockToCanvas(container, buildApprovalBlock(report));
    addCanvasToPdf(pdf, approvalCanvas, MARGIN_MM, false);

    // 4) Stamp subtle footer page numbers on every page (LTR numeric safe)
    const pageCount = pdf.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      pdf.setPage(i);
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`Page ${i} / ${pageCount}`, A4_WIDTH_MM / 2, A4_HEIGHT_MM - 5, {
        align: 'center',
      });
    }

    return pdf.output('blob');
  } finally {
    container.remove();
  }
}

export async function exportTechnicalReportPdf(
  report: TechnicalReportData
): Promise<DownloadOfflineResult> {
  const blob = await generateTechnicalReportPdfBlob(report);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fileName = `${report.suggestedBaseFilename}.pdf`;
  return downloadBlobOffline(blob, fileName, PDF_MIME_TYPE, bytes);
}
