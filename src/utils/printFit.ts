import { useEffect } from 'react';

/**
 * A4 landscape printable box (297mm x 210mm minus 5mm margins) in CSS px at
 * 96dpi: 287mm ~= 1084px, 200mm ~= 755px. Every print sheet must fit inside it.
 */
const PRINT_BOX_WIDTH = 1084;
const PRINT_BOX_HEIGHT = 755;

const clearFit = (sheet: HTMLElement) => {
  sheet.style.zoom = '';
  sheet.style.transform = '';
};

/**
 * Measure the sheet's natural content size against the printable box and scale
 * it down (never up) so it can never overflow onto a second printed page.
 */
export const fitSheetToPage = (sheetId: string): void => {
  const sheet = document.getElementById(sheetId);
  if (!sheet) return;
  clearFit(sheet);
  const contentWidth = Math.max(sheet.scrollWidth, sheet.offsetWidth);
  const contentHeight = Math.max(sheet.scrollHeight, sheet.offsetHeight);
  const scale = Math.min(1, PRINT_BOX_WIDTH / contentWidth, PRINT_BOX_HEIGHT / contentHeight);
  if (scale < 1) {
    // zoom reflows (unlike transform), so the scaled sheet paints from the
    // sheet's top-left with no second-page spill.
    sheet.style.zoom = String(scale);
    sheet.style.transformOrigin = 'top left';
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
