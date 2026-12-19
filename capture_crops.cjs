const { chromium } = require('C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/node_modules/playwright-core');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const SHOT_DIR = 'C:/Users/ITAdministrator/AppData/Local/Temp/arms-manual/shots/';
const CROP_DIR = path.join(SHOT_DIR, 'crops');
if (!fs.existsSync(CROP_DIR)) fs.mkdirSync(CROP_DIR, { recursive: true });

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();

  // Helper to crop an element with padding
  async function cropElement(selector, name, pad = 15) {
    try {
      const el = page.locator(selector).first();
      await el.waitFor({ state: 'visible', timeout: 5000 });
      const box = await el.boundingBox();
      if (!box) return;
      const fullShotPath = path.join(SHOT_DIR, `${name}-full.png`);
      await page.screenshot({ path: fullShotPath, fullPage: true });

      // Clip box coordinates safely
      const left = Math.max(0, Math.floor(box.x - pad));
      const top = Math.max(0, Math.floor(box.y - pad));
      const width = Math.ceil(box.width + pad * 2);
      const height = Math.ceil(box.height + pad * 2);

      const dest = path.join(CROP_DIR, `${name}.png`);
      await sharp(fullShotPath)
        .extract({ left: left * 2, top: top * 2, width: width * 2, height: height * 2 })
        .toFile(dest);
      console.log(`Cropped: ${name}`);
    } catch (e) {
      console.log(`Failed crop ${name}:`, e.message);
    }
  }

  // 1. Login
  await page.goto('http://localhost:3000/');
  await page.screenshot({ path: path.join(SHOT_DIR, 'login.png') });
  await cropElement('#email', 'crop-login-email');
  await cropElement('button[type=submit]', 'crop-login-button');

  await page.fill('#email', 'admin.adsiait.com');
  await page.fill('#password', 'adsiait@2026');
  await page.click('button[type=submit]');
  await page.waitForTimeout(1000);

  // 2. Dashboard
  await page.screenshot({ path: path.join(SHOT_DIR, 'dashboard-populated.png') });
  await cropElement('text=DASHBOARD', 'crop-nav-dashboard');

  // 3. Log Book
  await page.click('text=LOG BOOK');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOT_DIR, 'logbook-inbound.png') });
  await cropElement('select', 'crop-logbook-select');
  await cropElement('button:has-text("Save Entry")', 'crop-logbook-save');

  // 4. Find File & Search
  await page.click('text=FIND FILE');
  await page.waitForTimeout(600);
  await page.fill('input[placeholder*="Search"]', 'IB26');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOT_DIR, 'findfile-results.png') });
  await cropElement('input[placeholder*="Search"]', 'crop-findfile-search');
  await cropElement('button:has-text("Search")', 'crop-findfile-btn');

  // Record Drawer
  await page.click('text=IB26-26510001');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOT_DIR, 'findfile-record-drawer.png') });
  await cropElement('button:has-text("Requisition / Pull Out")', 'crop-drawer-pullout');
  await cropElement('button:has-text("Mark as Borrowed")', 'crop-drawer-borrow');
  await cropElement('button:has-text("Print Record Sheet")', 'crop-drawer-print');

  // Close drawer
  await page.click('.fixed.inset-0.z-50 button.p-2.rounded-lg');
  await page.waitForTimeout(400);

  // 5. Notifications
  await page.click('text=NOTIFICATIONS');
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOT_DIR, 'notifications-list.png') });

  // 6. Reports & Downloads
  await page.click('text=DOWNLOAD / REPORTS');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOT_DIR, 'reports-dashboard.png') });
  await cropElement('button:has-text("CSV")', 'crop-reports-csv');

  console.log('All crops & screenshots generated successfully.');
  await browser.close();
}

run().catch(err => {
  console.error('Capture script error:', err);
  process.exit(1);
});
