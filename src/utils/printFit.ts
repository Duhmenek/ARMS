import { useEffect } from 'react';

/**
 * A4 landscape printable box (297mm x 210mm minus 5mm margins) in CSS px at
 * 96dpi: 287mm ~= 1084px, 200mm ~= 755px. Every print sheet must fit inside it.
 */
const PRINT_BOX_WIDTH = 1084;
const PRINT_BOX_HEIGHT = 755;

const clearFit = (sheet: HTMLElement) => {
  sheet.style.zoom = '';
  for (const prop of ['width', 'min-width', 'max-width', 'height', 'max-height']) {
    sheet.style.removeProperty(prop);
  }
};

/**
 * The sheet is locked to the full 287mm x 200mm printable box in CSS, so width
 * never needs shrinking. Measure the natural content height; only if it
 * overflows past 755px, zoom down by the height ratio alone and enlarge the
 * box by 1/scale so that after zooming it still renders at exactly
 * 1084px x 755px — the form spans the full landscape page and stays on 1 of 1.
 */
export const fitSheetToPage = (sheetId: string): void => {
  const sheet = document.getElementById(sheetId);
  if (!sheet) return;
  clearFit(sheet);
  const contentHeight = Math.max(sheet.scrollHeight, sheet.offsetHeight);
  if (contentHeight > PRINT_BOX_HEIGHT + 1) {
    const scale = PRINT_BOX_HEIGHT / contentHeight;
    // zoom reflows (unlike transform), so the scaled sheet paints from the
    // sheet's top-left with no second-page spill.
    sheet.style.zoom = String(scale);
    sheet.style.setProperty('width', `${PRINT_BOX_WIDTH / scale}px`, 'important');
    sheet.style.setProperty('min-width', `${PRINT_BOX_WIDTH / scale}px`, 'important');
    sheet.style.setProperty('max-width', `${PRINT_BOX_WIDTH / scale}px`, 'important');
    sheet.style.setProperty('height', `${PRINT_BOX_HEIGHT / scale}px`, 'important');
    sheet.style.setProperty('max-height', 'none', 'important');
  }
};

export const resetSheetFit = (sheetId: string): void => {
  const sheet = document.getElementById(sheetId);
  if (sheet) clearFit(sheet);
};

/**
 * Re-apply the fit on every print (including Ctrl+P) and clear it afterwards,
 * so screen layout is never left scaled.
 */
export const usePrintSheetFit = (sheetId: string): void => {
  useEffect(() => {
    const onBeforePrint = () => fitSheetToPage(sheetId);
    const onAfterPrint = () => resetSheetFit(sheetId);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, [sheetId]);
};
