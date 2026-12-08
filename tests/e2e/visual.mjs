import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

await mkdir('test-results', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', (error) => console.error('PAGE ERROR:', error.message));
page.on('console', (message) => { if (message.type() === 'error') console.error('CONSOLE:', message.text()); });
await page.goto('http://127.0.0.1:5173', { waitUntil: 'networkidle' });
await page.screenshot({ path: 'test-results/home-desktop.png', fullPage: true });
console.log('TITLE:', await page.title());
console.log('H1:', await page.locator('h1').first().textContent());
await browser.close();
