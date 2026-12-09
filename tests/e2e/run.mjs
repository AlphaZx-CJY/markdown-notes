import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect as playwrightExpect } from '@playwright/test';

const expect = playwrightExpect.configure({ timeout: 60000 });
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173';
await mkdir('test-results', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
context.setDefaultNavigationTimeout(60000);
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('requestfailed', (request) => console.log('REQUEST FAILED:', request.url(), request.failure()));
async function openBlankNote(locator) {
  const previousHash = await page.evaluate(() => window.location.hash);
  await locator.click();
  await page.waitForFunction((previous) => window.location.hash !== previous, previousHash);
  await expect(page.getByLabel('笔记标题')).toHaveValue('未命名笔记');
  await expect(page.locator('.cm-content')).toBeVisible();
}
page.setDefaultTimeout(60000);

async function assertGrayscale(selectors) {
  const violations = await page.evaluate((targets) => {
    const failures = [];
    const parse = (value) => {
      const match = /rgba?\(\s*(\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)[, ]+\s*(\d+(?:\.\d+)?)/.exec(value);
      return match ? match.slice(1, 4).map(Number) : null;
    };
    for (const selector of targets) {
      for (const element of [...document.querySelectorAll(selector)].slice(0, 25)) {
        const style = getComputedStyle(element);
        for (const property of ['color', 'backgroundColor', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'outlineColor']) {
          const channels = parse(style[property]);
          if (channels && !(channels[0] === channels[1] && channels[1] === channels[2])) {
            failures.push(`${selector} ${property}: ${style[property]}`);
          }
        }
      }
    }
    return failures;
  }, selectors);
  assert.deepEqual(violations, [], `发现非灰度 UI：${violations.join('; ')}`);
}

const gitHubCalls = [];
let remotePostSha = null;
let headSha = 'head-1';
let treeSha = 'tree-1';
let objectCounter = 0;
let createdBlobShas = [];
const nextSha = (prefix) => `${prefix}-${++objectCounter}`;
await page.route('https://api.github.com/**', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const method = request.method();
  let body;
  try { body = request.postDataJSON(); } catch { body = undefined; }
  gitHubCalls.push({ method, path: url.pathname, body });
  const respond = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  if (method === 'GET' && url.pathname === '/repos/AlphaZx-CJY/blog') return respond({ permissions: { push: true } });
  if (method === 'GET' && url.pathname === '/repos/AlphaZx-CJY/blog/branches/main') {
    createdBlobShas = [];
    return respond({ commit: { sha: headSha } });
  }
  if (method === 'GET' && url.pathname === `/repos/AlphaZx-CJY/blog/git/commits/${headSha}`) return respond({ tree: { sha: treeSha } });
  if (method === 'GET' && url.pathname.startsWith('/repos/AlphaZx-CJY/blog/contents/posts/')) {
    return remotePostSha ? respond({ sha: remotePostSha }) : respond({ message: 'Not Found' }, 404);
  }
  if (method === 'POST' && url.pathname === '/repos/AlphaZx-CJY/blog/git/blobs') {
    const sha = nextSha('blob');
    createdBlobShas.push(sha);
    return respond({ sha });
  }
  if (method === 'POST' && url.pathname === '/repos/AlphaZx-CJY/blog/git/trees') {
    treeSha = nextSha('tree');
    return respond({ sha: treeSha });
  }
  if (method === 'POST' && url.pathname === '/repos/AlphaZx-CJY/blog/git/commits') {
    headSha = nextSha('commit');
    return respond({ sha: headSha, html_url: `https://github.com/AlphaZx-CJY/blog/commit/${headSha}` });
  }
  if (method === 'PATCH' && url.pathname === '/repos/AlphaZx-CJY/blog/git/refs/heads/main') {
    [remotePostSha] = createdBlobShas;
    return respond({ ref: 'refs/heads/main', object: { sha: headSha } });
  }
  return respond({ message: `Unhandled mock: ${method} ${url.pathname}` }, 500);
});

try {
  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.home-hero h1')).toContainText('让想法');
  await page.keyboard.press('Control+K');
  await expect(page.getByRole('dialog', { name: '命令中心' })).toBeVisible();
  await page.getByLabel('搜索笔记或命令').fill('>日记');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('笔记标题')).toHaveValue(/日记/);
  await expect(page.locator('.cm-content')).toContainText('今日待办');
  await page.locator('.breadcrumb button').click();
  await page.keyboard.press('Control+K');
  await page.getByLabel('搜索笔记或命令').fill('>会议');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('笔记标题')).toHaveValue(/会议记录/);
  await expect(page.locator('.cm-content')).toContainText('行动项');
  await page.locator('.breadcrumb button').click();
  await page.keyboard.press('Control+K');
  await page.getByLabel('搜索笔记或命令').fill('>回收站');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: '回收站' })).toBeVisible();
  await page.getByRole('button', { name: '关闭对话框' }).click();
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByRole('dialog', { name: '在所有笔记中搜索' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.heatmap-card')).toBeVisible();
  await expect(page.locator('.category-shell[data-category-id="category-inbox"]')).toContainText('欢迎使用拾墨');
  const repositoryLink = page.getByRole('link', { name: '在 GitHub 中打开开源项目' });
  await expect(repositoryLink).toBeVisible();
  await expect(repositoryLink).toHaveAttribute('href', 'https://github.com/AlphaZx-CJY/markdown-notes');
  await expect(repositoryLink).toHaveAttribute('target', '_blank');
  await expect(repositoryLink).toHaveAttribute('rel', /noopener noreferrer/);
  await page.getByRole('button', { name: '切换侧栏' }).click();
  await expect(page.locator('.app-shell')).toHaveClass(/sidebar-collapsed/);
  await expect(page.locator('.sidebar')).toBeHidden();
  await page.getByRole('button', { name: '切换侧栏' }).click();
  await expect(page.locator('.app-shell')).not.toHaveClass(/sidebar-collapsed/);
  await expect(page.locator('.sidebar')).toBeVisible();
  const homeFont = await page.locator('body').evaluate((element) => getComputedStyle(element).fontFamily);
  assert.match(homeFont, /Microsoft YaHei UI/);
  await page.screenshot({ path: 'test-results/notion-home-desktop.png', fullPage: true });
  const desktopLayout = await page.evaluate(() => {
    const box = (selector) => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom };
    };
    const homeButton = document.querySelector('.breadcrumb button');
    const homeIcon = homeButton.querySelector('svg').getBoundingClientRect();
    const homeRect = homeButton.getBoundingClientRect();
    return {
      dateX: box('.hero-date').x,
      titleX: box('.home-hero h1').x,
      homeGridBottom: box('.home-grid').bottom,
      heatmapTop: box('.heatmap-card').y,
      footerWidth: box('.sync-footer').width,
      sidebarWidth: box('.sidebar').width,
      footerBottom: box('.sync-footer').bottom,
      footerTextTop: box('.sidebar-footer > p').y,
      breadcrumbRight: box('.breadcrumb').right,
      actionsLeft: box('.topbar-actions').x,
      homeIconCenter: homeIcon.y + homeIcon.height / 2,
      homeButtonCenter: homeRect.y + homeRect.height / 2,
      navFontSize: parseFloat(getComputedStyle(document.querySelector('.nav-item')).fontSize),
      noteFontSize: parseFloat(getComputedStyle(document.querySelector('.note-title')).fontSize),
      categoryFontSize: parseFloat(getComputedStyle(document.querySelector('.category-header')).fontSize),
      newCategoryRight: box('.section-heading button').right,
      categoryCountRight: box('.category-add').right,
      categoryCursor: getComputedStyle(document.querySelector('.category-header')).cursor,
      sidebarTransition: getComputedStyle(document.querySelector('.sidebar')).transitionDuration,
      pageAnimation: getComputedStyle(document.querySelector('.home-page')).animationName,
      cardAnimation: getComputedStyle(document.querySelector('.note-card')).animationName,
      topbarBlur: getComputedStyle(document.querySelector('.topbar')).backdropFilter,
    };
  });
  assert.ok(Math.abs(desktopLayout.dateX - desktopLayout.titleX) <= 1, '日期应与主标题左对齐');
  assert.ok(desktopLayout.heatmapTop - desktopLayout.homeGridBottom >= 31, '热力图与卡片区域至少间隔 31px');
  assert.ok(desktopLayout.footerWidth > desktopLayout.sidebarWidth * 0.75, '设置按钮应占满侧栏内容宽度');
  assert.ok(desktopLayout.footerTextTop >= desktopLayout.footerBottom, '底栏说明应位于设置按钮下方');
  assert.ok(desktopLayout.breadcrumbRight <= desktopLayout.actionsLeft, '面包屑不应与操作按钮重叠');
  assert.ok(Math.abs(desktopLayout.homeIconCenter - desktopLayout.homeButtonCenter) <= 1.5, '首页图标应垂直居中');
  assert.ok(desktopLayout.navFontSize >= 14 && desktopLayout.noteFontSize >= 14, '侧栏主要中文应至少 14px');
  assert.ok(desktopLayout.categoryFontSize >= 14, '分类标题应至少 14px');
  assert.ok(Math.abs(desktopLayout.newCategoryRight - desktopLayout.categoryCountRight) <= 1, '分类操作按钮应统一右对齐');
  assert.equal(desktopLayout.categoryCursor, 'pointer');
  assert.ok(desktopLayout.sidebarTransition.includes('0.22s'), '侧栏应保留展开收起过渡');
  assert.equal(desktopLayout.pageAnimation, 'none');
  assert.equal(desktopLayout.cardAnimation, 'none');
  assert.ok(desktopLayout.topbarBlur === 'none' || desktopLayout.topbarBlur === '');
  await assertGrayscale(['.nav-item', '.new-note-button', '.note-title', '.note-meta', '.category-header', '.sync-footer', '.breadcrumb', '.topbar-search', '.hero-date', '.hero-subtitle', '.note-card', '.note-card-category', '.note-card-title', '.note-card-excerpt', '.dashboard-card', '.heat-day', '.heatmap-header']);
  await page.locator('.nav-item:not(.active)').first().hover();
  const navHover = await page.locator('.nav-item:not(.active)').first().evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, borderWidth: getComputedStyle(element).borderTopWidth }));
  await page.locator('.topbar-new').hover();
  const iconHover = await page.locator('.topbar-new').evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, borderWidth: getComputedStyle(element).borderTopWidth }));
  assert.deepEqual(navHover, iconHover, '导航和图标按钮应使用相同无边框灰底 hover');
  assert.equal(navHover.background, 'rgb(229, 229, 229)');
  assert.equal(navHover.borderWidth, '0px');
  await page.locator('.topbar-new').focus();
  assert.equal(await page.locator('.topbar-new').evaluate((element) => getComputedStyle(element).outlineStyle), 'none');
  const selectedControl = await page.locator('.nav-item.active').evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, borderWidth: getComputedStyle(element).borderTopWidth, fontWeight: Number(getComputedStyle(element).fontWeight) }));
  assert.equal(selectedControl.background, navHover.background);
  assert.equal(selectedControl.borderWidth, '0px');
  const primaryControl = await page.locator('.new-note-button').evaluate((element) => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }));
  assert.equal(primaryControl.background, 'rgb(55, 55, 55)');
  assert.equal(primaryControl.color, 'rgb(255, 255, 255)');
  for (const selector of ['.hero-actions .button-ghost', '.nav-item:not(.active)', '.new-note-button']) {
    const button = page.locator(selector).first();
    const before = await button.boundingBox();
    await button.hover();
    const after = await button.boundingBox();
    assert.ok(before && after, `${selector} 应可测量`);
    for (const key of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(before[key] - after[key]) < 0.05, `${selector} hover 不应改变 ${key}: ${before[key]} → ${after[key]}`);
    }
  }
  const heatmapControls = await page.evaluate(() => {
    const centers = [...document.querySelectorAll('.heatmap-year-controls > *')].map((element) => {
      const rect = element.getBoundingClientRect();
      return rect.y + rect.height / 2;
    });
    return { weekdayCount: document.querySelectorAll('.heatmap-weekdays').length, centers };
  });
  assert.equal(heatmapControls.weekdayCount, 0);
  assert.ok(Math.max(...heatmapControls.centers) - Math.min(...heatmapControls.centers) <= 1, '年份文字与箭头应垂直居中');
  const legendColors = await page.locator('.heatmap-legend .heat-day').evaluateAll((cells) => cells.map((cell) => getComputedStyle(cell).backgroundColor));
  assert.equal(new Set(legendColors).size, 5, '少到多应显示五个不同灰度等级');
  await page.getByRole('button', { name: '应用设置' }).click();
  await expect(page.locator('.settings-section-title h3').first()).toBeVisible();
  const readableFonts = await page.evaluate(() => ({
    settingsHeading: parseFloat(getComputedStyle(document.querySelector('.settings-section-title h3')).fontSize),
    settingsBody: parseFloat(getComputedStyle(document.querySelector('.settings-section-title p')).fontSize),
    settingsButton: parseFloat(getComputedStyle(document.querySelector('.settings-section .button')).fontSize),
    sidebarSection: parseFloat(getComputedStyle(document.querySelector('.section-heading')).fontSize),
    sidebarMeta: parseFloat(getComputedStyle(document.querySelector('.note-meta')).fontSize),
  }));
  assert.ok(readableFonts.settingsHeading >= 15 && readableFonts.settingsBody >= 13 && readableFonts.settingsButton >= 13);
  assert.ok(readableFonts.sidebarSection >= 12 && readableFonts.sidebarMeta >= 12);
  await expect(page.getByRole('progressbar', { name: '浏览器存储使用率' })).toBeVisible();
  await expect(page.locator('.settings-split select')).toBeVisible();
  const settingsControls = await page.evaluate(() => {
    const progress = document.querySelector('.storage-progress');
    const select = document.querySelector('.settings-split select');
    return {
      progressBackground: getComputedStyle(progress).backgroundColor,
      progressBorder: getComputedStyle(progress).borderTopWidth,
      selectPadding: parseFloat(getComputedStyle(select).paddingRight),
      arrowPosition: getComputedStyle(select).backgroundPosition,
      selectBorder: getComputedStyle(select).borderTopWidth,
    };
  });
  assert.notEqual(settingsControls.progressBackground, 'rgba(0, 0, 0, 0)');
  assert.equal(settingsControls.progressBorder, '1px');
  assert.ok(settingsControls.selectPadding >= 40 && settingsControls.arrowPosition.includes('14px'));
  assert.equal(settingsControls.selectBorder, '1px');
  await page.getByLabel('博客仓库').fill('AlphaZx-CJY/blog');
  await page.getByLabel('博客分支').fill('main');
  await page.getByLabel('博客公开地址').fill('https://www.congjiye.com/blog/');
  await page.getByLabel('GitHub Token', { exact: true }).fill('test-token');
  await page.getByRole('button', { name: '保存博客设置', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('博客设置已保存');
  await page.getByRole('button', { name: '测试连接', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('连接成功');
  await page.getByRole('button', { name: '关闭对话框' }).click();
  const navigation = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd ?? 0);
  console.log(`PERF 首页 DOMContentLoaded: ${navigation.toFixed(1)}ms`);
  console.log('PASS Notion 首页、微软雅黑与热力图');

  const noteOpenStarted = performance.now();
  await openBlankNote(page.locator('.hero-actions .button-primary'));
  console.log(`PERF 新建并打开编辑器: ${(performance.now() - noteOpenStarted).toFixed(1)}ms（含自动化等待）`);
  await expect(page.locator('.mode-switch')).toHaveCount(0);
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('格式化文本');
  await page.keyboard.press('Control+A');
  await page.getByRole('button', { name: '粗体', exact: true }).click();
  await expect(page.locator('.cm-content')).toContainText('**格式化文本**');
  await page.keyboard.press('Control+Z');
  await page.keyboard.press('Control+A');
  await page.getByRole('button', { name: '一级标题', exact: true }).click();
  await expect(page.locator('.cm-live-heading-1')).toHaveText('格式化文本');
  await page.getByTitle('复制完整 Markdown', { exact: true }).click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /# 格式化文本/);
  await page.keyboard.press('Control+Z');
  await page.keyboard.press('Control+A');
  await page.getByRole('button', { name: '链接', exact: true }).click();
  await page.getByTitle('复制完整 Markdown', { exact: true }).click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /\[格式化文本\]\(https:\/\/example.com\)/);
  await expect(page.locator('.format-tools')).toHaveCSS('border-right-width', '0px');
  await openBlankNote(page.locator('.topbar-new'));
  await page.getByLabel('笔记标题').fill('人工智能阅读笔记');
  await page.getByLabel('笔记分类').selectOption('category-inbox');
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('# 第一篇\n\n这是**人工智能**笔记。\n第三行目标\n\n- [ ] 待办事项\n\n| 名称 | 状态 |\n| --- | --- |\n| 第一项 | 进行中 |');
  await expect(page.locator('.save-state')).toContainText('已保存');
  await page.keyboard.press('Control+Home');
  await expect(page.locator('.cm-live-heading-1')).toContainText('第一篇');
  await expect(page.locator('.cm-strong')).toHaveText('人工智能');
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  await expect(page.locator('.cm-live-table')).toBeVisible();
  await expect(page.locator('.markdown-preview')).toHaveCount(0);
  const taskLine = page.locator('.cm-line').filter({ has: page.locator('.cm-task-checkbox') });
  await taskLine.click({ position: { x: 180, y: 10 } });
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  await page.locator('.cm-live-heading').click();
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  const editorFont = await page.locator('.cm-scroller').evaluate((element) => getComputedStyle(element).fontFamily);
  const monoFont = await page.locator('.note-meta').first().evaluate((element) => getComputedStyle(element).fontFamily);
  assert.match(editorFont, /Microsoft YaHei UI/);
  assert.match(monoFont, /JetBrains Mono/);
  const toolbarFonts = await page.evaluate(() => ({
    tool: parseFloat(getComputedStyle(document.querySelector('.editor-tools > button')).fontSize),
    save: parseFloat(getComputedStyle(document.querySelector('.save-state')).fontSize),
    kicker: parseFloat(getComputedStyle(document.querySelector('.workspace-kicker')).fontSize),
    categoryBorder: getComputedStyle(document.querySelector('.category-select')).borderTopWidth,
  }));
  assert.ok(toolbarFonts.tool >= 13 && toolbarFonts.save >= 12 && toolbarFonts.kicker >= 12);
  assert.equal(toolbarFonts.categoryBorder, '0px', '文章页顶栏分类下拉不需要边框');
  await page.screenshot({ path: 'test-results/notion-live-preview.png', fullPage: true });
  await assertGrayscale(['.workspace-header', '.workspace-toolbar', '.cm-editor', '.cm-live-heading', '.cm-strong', '.cm-task-checkbox', '.cm-live-table th', '.cm-live-table td']);
  console.log('PASS 单页即时渲染、无模式切换及中英文字体');

  page.once('dialog', (dialog) => dialog.accept('初始版本'));
  await page.getByTitle('保存命名版本 Ctrl+S').click();
  await expect(page.locator('.toast').last()).toContainText('版本已保存');
  await page.getByTitle('版本历史').click();
  await expect(page.locator('.version-item').filter({ hasText: '初始版本' })).toBeVisible();
  const versionHeights = await page.evaluate(() => ({
    left: document.querySelector('.version-list').getBoundingClientRect().height,
    right: document.querySelector('.version-detail').getBoundingClientRect().height,
    container: document.querySelector('.version-layout').clientHeight,
  }));
  assert.ok(Math.abs(versionHeights.left - versionHeights.right) <= 1, '版本历史左右栏应等高');
  assert.ok(Math.abs(versionHeights.left - versionHeights.container) <= 1, '左右栏应填满统一容器');
  await expect(page.locator('.version-diff')).toBeVisible();

  const historyChrome = await page.evaluate(() => ({
    outerOverflow: getComputedStyle(document.querySelector('.modal-panel')).overflowY,
    layoutBorder: getComputedStyle(document.querySelector('.version-layout')).borderTopWidth,
    listOverflow: getComputedStyle(document.querySelector('.version-list')).overflowY,
    detailOverflow: getComputedStyle(document.querySelector('.version-diff')).overflowY,
  }));
  assert.equal(historyChrome.outerOverflow, 'hidden', '历史弹窗外层不应产生滚动条');
  assert.equal(historyChrome.layoutBorder, '0px', '历史内容区不应呈现补丁式边框');
  assert.equal(historyChrome.listOverflow, 'auto');
  assert.equal(historyChrome.detailOverflow, 'auto');
  await page.getByRole('button', { name: '关闭对话框' }).click();

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('# 新版本\n\n被替换的内容');
  await expect(page.locator('.save-state')).toContainText('已保存');
  await page.getByTitle('版本历史').click();
  await page.locator('.version-item').filter({ hasText: '初始版本' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '恢复此版本' }).click();
  await expect(page.locator('.toast').last()).toContainText('已恢复所选版本');
  await expect(page.locator('.cm-content')).toContainText('人工智能');
  console.log('PASS 即时渲染下的版本差异与安全回退');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await page.locator('.cm-task-checkbox').click();
  await expect(page.locator('.cm-task-checkbox')).toBeChecked();
  await page.keyboard.press('Control+G');
  await page.locator('.line-jump-popover input').fill('6:1');
  await page.locator('.line-jump-popover button[type=submit]').click();
  await page.keyboard.press('End');
  await page.keyboard.type('X');
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.locator('.cm-task-checkbox')).toBeVisible();
  const editableCell = page.locator('.cm-live-table td.cm-table-cell').first();
  await editableCell.fill('第一项更新');
  await editableCell.press('Enter');
  await expect(page.locator('.cm-live-table td.cm-table-cell').first()).toHaveText('第一项更新');
  console.log('PASS 渲染任务切换与表格单元格直接编辑');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.locator('.cm-content').evaluate((element) => {
    const transfer = new DataTransfer();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    transfer.items.add(new File([bytes], '粘贴截图.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.cm-live-media img')).toBeVisible();
  await page.getByTitle('插入图片或视频').locator('..').locator('input[type=file]').setInputFiles({
    name: '演示视频.mp4', mimeType: 'video/mp4', buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]),
  });
  await expect(page.locator('.cm-live-media video')).toBeVisible();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+Home');
  await expect(page.locator('.cm-live-media img')).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.cm-live-media video')).toHaveAttribute('src', /^blob:/);
  console.log('PASS 同一文档中的贴图、视频与 Blob 即时渲染');

  await expect(page.getByTitle('全选并复制完整 Markdown')).toHaveCount(0);
  await page.getByTitle('复制完整 Markdown', { exact: true }).click();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(clipboard, /\*\*人工智能\*\*/);
  assert.match(clipboard, /\[x\]/);
  assert.match(clipboard, /第一项更新/);
  assert.match(clipboard, /asset:/);
  await page.locator('.workspace-header-actions .icon-button[title="置顶"]').click();
  await expect(page.locator('.pinned-section')).toContainText('人工智能阅读笔记');
  await expect(page.locator('.category-shell[data-category-id="category-inbox"]')).toContainText('人工智能阅读笔记');
  await expect(page.locator('.pinned-section .pin-button.pinned').first()).toHaveCSS('opacity', '1');
  console.log('PASS 全选复制源文保真与笔记置顶');

  await page.keyboard.press('Control+Shift+F');
  await expect(page.locator('.search-dialog-input input')).toBeVisible();
  const searchLayout = await page.evaluate(() => {
    const wrapper = document.querySelector('.search-dialog-input').getBoundingClientRect();
    const input = document.querySelector('.search-dialog-input input').getBoundingClientRect();
    const select = document.querySelector('.filter-row > select');
    const style = getComputedStyle(select);
    return {
      display: getComputedStyle(document.querySelector('.search-dialog-input')).display,
      inputLeft: input.x, inputRight: input.right, inputCenter: input.y + input.height / 2,
      wrapperLeft: wrapper.x, wrapperRight: wrapper.right, wrapperCenter: wrapper.y + wrapper.height / 2,
      selectWidth: select.getBoundingClientRect().width,
      selectFontSize: parseFloat(style.fontSize),
      selectPadding: parseFloat(style.paddingRight),
      arrowPosition: style.backgroundPosition,
      selectOutline: style.outlineStyle,
      selectShadow: style.boxShadow,
      selectBorder: style.borderTopWidth,
      optionText: [...select.options].map((option) => option.textContent),
    };
  });
  assert.equal(searchLayout.display, 'flex');
  assert.ok(searchLayout.inputLeft >= searchLayout.wrapperLeft && searchLayout.inputRight <= searchLayout.wrapperRight);
  assert.ok(Math.abs(searchLayout.inputCenter - searchLayout.wrapperCenter) <= 1);
  assert.ok(searchLayout.selectWidth >= 189 && searchLayout.selectFontSize >= 13);
  assert.ok(searchLayout.selectPadding >= 40 && searchLayout.arrowPosition.includes('14px'));
  assert.equal(searchLayout.selectBorder, '1px');
  assert.ok(searchLayout.optionText.includes('全部分类') && searchLayout.optionText.includes('随笔记'));
  await page.locator('.filter-row > select').focus();
  assert.equal(await page.locator('.filter-row > select').evaluate((element) => getComputedStyle(element).outlineStyle), 'none');
  assert.equal(await page.locator('.filter-row > select').evaluate((element) => getComputedStyle(element).boxShadow), 'none');
  await page.locator('.search-dialog-input input').focus();
  await page.locator('.search-dialog-input input').fill('第三行目标');
  await expect(page.locator('.search-result')).toHaveCount(1);
  const resultLayout = await page.locator('.search-result').evaluate((element) => {
    const icons = element.querySelectorAll(':scope > svg');
    const content = element.querySelector('.search-result-content').getBoundingClientRect();
    const first = icons[0].getBoundingClientRect();
    const last = icons[icons.length - 1].getBoundingClientRect();
    return { columns: getComputedStyle(element).gridTemplateColumns, firstRight: first.right, contentLeft: content.left, contentRight: content.right, lastLeft: last.left };
  });
  assert.equal(resultLayout.columns.split(' ').length, 3);
  assert.ok(resultLayout.firstRight <= resultLayout.contentLeft && resultLayout.contentRight <= resultLayout.lastLeft);
  await page.locator('.search-result').click();
  await page.keyboard.press('Control+G');
  const lineJumpStyle = await page.locator('.line-jump-input').evaluate((element) => ({
    display: getComputedStyle(element).display,
    height: getComputedStyle(element).height,
    border: getComputedStyle(element).borderTopWidth,
    inputBackground: getComputedStyle(element.querySelector('input')).backgroundColor,
  }));
  assert.equal(lineJumpStyle.display, 'flex');
  assert.equal(lineJumpStyle.height, '44px');
  assert.equal(lineJumpStyle.border, '1px');
  assert.equal(lineJumpStyle.inputBackground, 'rgba(0, 0, 0, 0)');
  const jumpControls = await page.locator('.line-jump-controls').evaluate((element) => {
    const input = element.querySelector('.line-jump-input').getBoundingClientRect();
    const button = element.querySelector('.button').getBoundingClientRect();
    return { display: getComputedStyle(element).display, wrap: getComputedStyle(element).flexWrap, gap: parseFloat(getComputedStyle(element).columnGap), inputRight: input.right, buttonLeft: button.x, inputCenter: input.y + input.height / 2, buttonCenter: button.y + button.height / 2 };
  });
  assert.equal(jumpControls.display, 'flex');
  assert.equal(jumpControls.wrap, 'nowrap');
  assert.ok(jumpControls.gap >= 8 && jumpControls.buttonLeft - jumpControls.inputRight >= 8, '输入框与跳转按钮必须保留单行间距');
  assert.ok(Math.abs(jumpControls.inputCenter - jumpControls.buttonCenter) <= 1, '输入框与按钮应垂直居中');
  await page.locator('.line-jump-popover input').fill('2:1');
  await page.locator('.line-jump-popover button[type=submit]').click();
  await expect(page.locator('.line-jump-popover')).toHaveCount(0);
  const editorTopBeforeSearch = await page.locator('.editor-layout').evaluate((element) => element.getBoundingClientRect().y);
  await page.keyboard.press('Control+F');
  await expect(page.locator('.inline-search')).toHaveCSS('position', 'absolute');
  const editorTopAfterSearch = await page.locator('.editor-layout').evaluate((element) => element.getBoundingClientRect().y);
  assert.equal(editorTopAfterSearch, editorTopBeforeSearch, '页内搜索浮层不能推动编辑区');
  await expect(page.getByRole('button', { name: '上一个匹配' })).toBeVisible();
  await expect(page.getByRole('button', { name: '下一个匹配' })).toBeVisible();
  assert.equal(await page.locator('.search-nav-button').first().textContent(), '', '搜索导航应使用图标而非文字');
  await page.locator('.inline-search input').fill('人工智能');
  await expect(page.locator('.search-count')).toContainText('1 / 1');
  await page.getByRole('button', { name: '展开替换' }).click();
  await page.getByLabel('替换为').fill('AI');
  await page.getByRole('button', { name: '替换当前', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('已替换当前匹配');
  await expect(page.locator('.search-count')).toContainText('0 / 0');
  await page.getByLabel('查找内容').fill('AI');
  await page.getByLabel('替换为').fill('人工智能');
  await page.getByRole('button', { name: '全部替换', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('已替换 1 处匹配');
  await expect(page.locator('.search-count')).toContainText('1 / 1');
  const editorTopAfterReplace = await page.locator('.editor-layout').evaluate((element) => element.getBoundingClientRect().y);
  assert.equal(editorTopAfterReplace, editorTopBeforeSearch, '展开替换行也不能推动编辑区');
  await page.getByRole('button', { name: '关闭页内搜索' }).click();
  console.log('PASS 全局搜索、源文行号跳转与页内匹配');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('\n[[');
  await expect(page.locator('.cm-tooltip-autocomplete')).toBeVisible();
  await page.locator('.cm-tooltip-autocomplete li').filter({ hasText: '欢迎使用拾墨' }).first().click();
  await page.keyboard.press('Control+Home');
  await expect(page.locator('.cm-wiki-link')).toHaveText('欢迎使用拾墨');
  await page.locator('.cm-wiki-link').click();
  await expect(page.getByLabel('笔记标题')).toHaveValue('欢迎使用拾墨');
  await expect(page.locator('.relation-panel')).toContainText('人工智能阅读笔记');
  await assertGrayscale(['.cm-wiki-link', '.cm-inline-code', '.cm-content span[class*="cmt-"]', '.relation-panel']);
  const relationFonts = await page.evaluate(() => ({
    heading: parseFloat(getComputedStyle(document.querySelector('.relation-heading')).fontSize),
    section: parseFloat(getComputedStyle(document.querySelector('.relation-section h3')).fontSize),
    title: parseFloat(getComputedStyle(document.querySelector('.relation-item strong')).fontSize),
    meta: parseFloat(getComputedStyle(document.querySelector('.relation-item small')).fontSize),
    tip: parseFloat(getComputedStyle(document.querySelector('.relation-tip')).fontSize),
    family: getComputedStyle(document.querySelector('.relation-panel')).fontFamily,
    width: document.querySelector('.relation-panel').getBoundingClientRect().width,
  }));
  assert.ok(relationFonts.heading >= 14 && relationFonts.section >= 12 && relationFonts.title >= 13 && relationFonts.meta >= 12 && relationFonts.tip >= 12);
  assert.match(relationFonts.family, /Microsoft YaHei UI/);
  assert.ok(relationFonts.width >= 260);
  console.log('PASS 双链补全、即时链接、内部导航与反向链接');

  await page.locator('.note-row').filter({ hasText: '人工智能阅读笔记' }).locator('.note-main').last().click();
  await expect(page.getByLabel('笔记标题')).toHaveValue('人工智能阅读笔记');
  remotePostSha = 'existing-unrelated-post';
  await page.getByTitle('发布到个人博客', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: '发布到个人博客' })).toBeVisible();
  await expect(page.getByLabel('发布用 GitHub Token')).toHaveValue('test-token');
  await page.getByRole('button', { name: '发布文章', exact: true }).click();
  await expect(page.locator('.publish-conflict')).toContainText('远端已存在同名文章');
  await page.getByLabel('我已检查并确认覆盖远端文章').check();
  await page.getByRole('button', { name: '确认覆盖并发布', exact: true }).click();
  await expect(page.locator('.publish-success')).toContainText('文章提交成功');
  assert.match(await page.getByRole('link', { name: '打开文章' }).getAttribute('href'), /\/posts\/note-[a-f0-9-]+\.html$/);
  await page.getByRole('button', { name: '关闭对话框' }).click();

  await page.getByTitle('发布到个人博客', { exact: true }).click();
  await expect(page.getByRole('dialog', { name: '更新博客文章' })).toBeVisible();
  await page.getByLabel('博客文章摘要').fill('第二次发布摘要');
  await page.getByRole('button', { name: '更新文章', exact: true }).click();
  await expect(page.locator('.publish-success')).toContainText('文章提交成功');
  await page.getByRole('button', { name: '关闭对话框' }).click();

  remotePostSha = 'remote-manual-edit';
  await page.getByTitle('发布到个人博客', { exact: true }).click();
  await page.getByLabel('博客文章摘要').fill('第三次发布摘要');
  await page.getByRole('button', { name: '更新文章', exact: true }).click();
  await expect(page.locator('.publish-conflict')).toContainText('远端文章在上次发布后已被修改');
  await page.getByLabel('我已检查并确认覆盖远端文章').check();
  await page.getByRole('button', { name: '确认覆盖并发布', exact: true }).click();
  await expect(page.locator('.publish-success')).toContainText('文章提交成功');
  await page.getByRole('button', { name: '关闭对话框' }).click();

  const publishCommits = gitHubCalls.filter((call) => call.method === 'POST' && call.path.endsWith('/git/commits'));
  const refUpdates = gitHubCalls.filter((call) => call.method === 'PATCH' && call.path.includes('/git/refs/heads/'));
  const treeCreations = gitHubCalls.filter((call) => call.method === 'POST' && call.path.endsWith('/git/trees'));
  assert.equal(publishCommits.length, 3, '三次发布应各只有一个 commit');
  assert.equal(refUpdates.length, 3);
  assert.ok(refUpdates.every((call) => call.body.force === false), '所有分支更新必须 force:false');
  assert.equal(treeCreations.length, 3);
  assert.ok(treeCreations[0].body.tree.some((file) => /^posts\/note-.*\.md$/.test(file.path)));
  assert.ok(treeCreations[0].body.tree.some((file) => file.path.startsWith('images/posts/')));
  const firstMarkdownBlob = gitHubCalls.find((call) => call.method === 'POST' && call.path.endsWith('/git/blobs'));
  const publishedMarkdown = Buffer.from(firstMarkdownBlob.body.content, 'base64').toString('utf8');
  assert.match(publishedMarkdown, /title: "人工智能阅读笔记"/);
  assert.match(publishedMarkdown, /published: true/);
  assert.ok(!publishedMarkdown.includes('asset:'), '发布正文不能残留本地 asset 协议');
  assert.match(publishedMarkdown, /\/images\/posts\//);
  console.log('PASS 博客同名确认、更新、远端冲突、附件与单提交发布');

  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '应用设置' }).click();
  await expect(page.getByLabel('博客仓库')).toHaveValue('AlphaZx-CJY/blog');
  await expect(page.getByLabel('博客分支')).toHaveValue('main');
  await expect(page.getByLabel('博客公开地址')).toHaveValue('https://www.congjiye.com/blog');
  await expect(page.getByLabel('GitHub Token', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: '关闭对话框' }).click();
  console.log('PASS 博客设置持久化且 Token 仅保存在内存');
  await expect(page.locator('.home-hero')).toBeVisible();
  await expect(page.locator('.note-card-grid')).toContainText('人工智能阅读笔记');
  const cardGap = await page.locator('.note-card').evaluateAll((cards) => {
    if (cards.length < 2) return 16;
    const first = cards[0].getBoundingClientRect();
    const second = cards[1].getBoundingClientRect();
    return second.y === first.y ? second.x - first.right : second.y - first.bottom;
  });
  assert.ok(cardGap >= 15, `笔记卡片间距应至少 15px，实际 ${cardGap}`);
  const todaySessions = await page.locator('.heat-day').evaluateAll((days) => days.reduce((sum, day) => sum + (day.getAttribute('title')?.includes(new Date().toISOString().slice(0, 10)) ? Number(/(\d+) 次编辑会话/.exec(day.getAttribute('title'))?.[1] ?? 0) : 0), 0));
  assert.ok(todaySessions > 0, '今天应有真实编辑会话');
  await page.screenshot({ path: 'test-results/notion-home-after-editing.png', fullPage: true });
  console.log('PASS 刷新后的数据、常用笔记与活动热力图');

  await openBlankNote(page.locator('.topbar-new'));
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('# 删除测试\n\n```ts\nconst x = 1;\n```');
  await expect(page.locator('.save-state')).toContainText('已保存');
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.getByTitle('复制完整 Markdown', { exact: true }).click();
  const afterBackspace = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(afterBackspace, /^# 删除测\r?\n/, '标题 Backspace 只能删除一个字符');
  assert.match(afterBackspace, /const x = 1;/, '删除标题字符不能影响代码块');
  await expect(page.locator('.cm-code-widget')).toBeVisible();
  await expect(page.locator('.cm-code-language')).toHaveText('ts');
  await expect(page.locator('.cm-code-line-number').first()).toHaveText('1');
  await expect(page.locator('.cm-code-line-content').first()).toHaveText('const x = 1;');
  const codeBlockStyle = await page.locator('.cm-code-widget').evaluate((element) => ({
    borderWidth: getComputedStyle(element).borderTopWidth,
    background: getComputedStyle(element).backgroundColor,
    bodyFont: getComputedStyle(element.querySelector('.cm-code-widget-body')).fontFamily,
  }));
  assert.match(codeBlockStyle.bodyFont, /JetBrains Mono/);
  assert.notEqual(codeBlockStyle.background, 'rgba(0, 0, 0, 0)');
  assert.equal(codeBlockStyle.borderWidth, '1px');
  await page.getByRole('button', { name: '复制代码' }).click();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).trim(), 'const x = 1;');
  await page.getByRole('button', { name: '编辑源码' }).click();
  await expect(page.locator('.cm-code-widget')).toHaveCount(0);
  await expect(page.locator('.cm-content')).toContainText('```ts');
  console.log('PASS 标题单字符删除、代码块边界行号与快速复制');

  await page.locator('.breadcrumb button').click();
  await expect(page.locator('.home-hero')).toBeVisible();
  const inboxCategory = page.locator('.category-shell').filter({ hasText: '随笔记' }).first();
  await inboxCategory.hover();
  await openBlankNote(page.getByRole('button', { name: '在随笔记下新建笔记' }));
  await expect(page.getByLabel('笔记分类')).toHaveValue('category-inbox');
  await page.getByLabel('笔记标题').fill('分类快捷笔记');
  await expect(page.locator('.save-state')).toContainText('已保存');
  await page.locator('.breadcrumb button').click();
  const quickNote = page.locator('.note-row').filter({ hasText: '分类快捷笔记' });
  await quickNote.hover();
  await page.getByRole('button', { name: '移动 分类快捷笔记 到分类' }).click();
  await expect(page.getByRole('dialog', { name: '移动笔记' })).toBeVisible();
  await page.locator('.category-move-list > button').filter({ hasText: '未分类' }).click();
  await expect(page.locator('.toast').last()).toContainText('已移动到未分类');
  await quickNote.locator('.note-main').click();
  await expect(page.getByLabel('笔记分类')).toHaveValue('');
  console.log('PASS 分类内新建与笔记快捷移动分类');

  const manageCategories = page.getByRole('button', { name: '管理分类', exact: true });
  await expect(manageCategories).toHaveText('');
  await expect(manageCategories).toHaveCSS('width', '28px');
  await expect(manageCategories).toHaveCSS('height', '28px');
  await manageCategories.click();
  await expect(page.getByRole('dialog', { name: '管理笔记分类' })).toBeVisible();
  const newCategoryInput = page.getByLabel('新分类名称');
  await expect(newCategoryInput).toBeFocused();
  await expect(page.locator('.category-create-input')).toHaveCSS('height', '48px');
  await expect(page.locator('.category-create-input')).toHaveCSS('border-radius', '6px');
  await expect(page.locator('.category-create-input')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('.category-create-input')).toHaveCSS('border-color', 'rgb(111, 111, 111)');
  await newCategoryInput.pressSequentially('FocusTest', { delay: 35 });
  await expect(newCategoryInput).toHaveValue('FocusTest');
  await expect(newCategoryInput).toBeFocused();
  await newCategoryInput.fill('临时分类');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await expect(page.locator('.category-edit-row')).toHaveCount(2);
  await expect(newCategoryInput).toHaveValue('');
  await expect(newCategoryInput).toBeFocused();
  await newCategoryInput.pressSequentially('NextDraft', { delay: 25 });
  await expect(newCategoryInput).toHaveValue('NextDraft');
  await expect(newCategoryInput).toBeFocused();
  await newCategoryInput.fill('');

  const renamedCategoryInput = page.locator('.category-edit-row').nth(1).getByLabel('分类名称');
  await expect(renamedCategoryInput).toHaveValue('临时分类');
  await expect(page.locator('.category-edit-row').nth(1).locator('.category-name-field')).toHaveCSS('border-radius', '6px');
  await expect(page.locator('.category-edit-row').nth(1).locator('.category-name-field')).toHaveCSS('background-color', 'rgb(247, 247, 247)');
  await renamedCategoryInput.fill('临时分类改名');
  await expect(page.locator('.category-edit-row').nth(1).locator('.category-name-field')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await renamedCategoryInput.press('Enter');
  await expect(page.locator('.sidebar-scroll')).toContainText('临时分类改名');
  await expect(page.locator('.category-edit-row').nth(1).locator('.category-name-field')).toHaveCSS('background-color', 'rgb(247, 247, 247)');
  await renamedCategoryInput.fill('不保存的名称');
  await renamedCategoryInput.press('Escape');
  await expect(renamedCategoryInput).toHaveValue('临时分类改名');
  await expect(page.getByRole('dialog', { name: '管理笔记分类' })).toBeVisible();
  await renamedCategoryInput.fill('   ');
  await renamedCategoryInput.press('Enter');
  await expect(renamedCategoryInput).toHaveValue('临时分类改名');
  await expect(page.locator('.toast').last()).toContainText('分类名称不能为空');
  await page.locator('.category-edit-row').nth(1).getByRole('button', { name: '删除分类 临时分类改名', exact: true }).click();
  const categoryConfirm = page.getByRole('dialog', { name: /删除分类“/ });
  await expect(categoryConfirm).toBeVisible();
  await categoryConfirm.getByRole('button', { name: '删除分类', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('分类已删除');
  await expect(page.locator('.sidebar-scroll')).not.toContainText('临时分类改名');

  await manageCategories.click();
  await page.getByLabel('新分类名称').fill('侧栏管理分类');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await page.getByRole('button', { name: '关闭对话框' }).click();
  await expect(manageCategories).toBeFocused();
  const sideShell = page.locator('.category-shell').filter({ hasText: '侧栏管理分类' });
  await sideShell.hover();
  await expect(sideShell.locator('.category-tools > button')).toHaveCount(2);
  await expect(sideShell.locator('.category-header')).toHaveCSS('padding-right', '84px');
  const categoryActionGap = await sideShell.evaluate((shell) => {
    const count = shell.querySelector('.category-header > small').getBoundingClientRect();
    const tools = shell.querySelector('.category-tools').getBoundingClientRect();
    return tools.left - count.right;
  });
  assert.ok(categoryActionGap >= 12, `分类数字与操作按钮间距不足：${categoryActionGap}px`);
  await page.getByRole('button', { name: '管理分类 侧栏管理分类', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '管理笔记分类' })).toBeVisible();
  const focusedCategoryInput = page.locator('.category-edit-row').nth(1).getByLabel('分类名称');
  await expect(focusedCategoryInput).toHaveValue('侧栏管理分类');
  await expect(focusedCategoryInput).toBeFocused();
  assert.ok(await focusedCategoryInput.evaluate((input) => input.selectionStart === 0 && input.selectionEnd === input.value.length), '目标分类名称应被选中以便直接重命名');
  await page.getByRole('button', { name: '删除分类 侧栏管理分类', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /删除分类“/ })).toBeVisible();
  await page.getByRole('dialog', { name: /删除分类“/ }).getByRole('button', { name: '删除分类', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('分类已删除');
  await expect(page.locator('.sidebar-scroll')).not.toContainText('侧栏管理分类');
  console.log('PASS 分类弹窗逐字输入、统一输入样式、重命名与删除');

  await page.locator('.workspace-header-actions .icon-button[title="删除笔记"]').click();
  const deleteDialog = page.getByRole('dialog', { name: '将笔记移至回收站？' });
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog.getByRole('button', { name: '移至回收站', exact: true })).toHaveClass(/button-primary/);
  await expect(deleteDialog.getByRole('button', { name: '移至回收站', exact: true })).not.toHaveClass(/button-danger/);
  await deleteDialog.getByRole('button', { name: '取消', exact: true }).click();

  await page.locator('.workspace-header-actions .icon-button[title="删除笔记"]').click();
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: '移至回收站', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('已移至回收站');
  await page.keyboard.press('Control+K');
  await page.getByLabel('搜索笔记或命令').fill('>回收站');
  await page.keyboard.press('Enter');
  await expect(page.locator('.recycle-item').filter({ hasText: '分类快捷笔记' })).toBeVisible();
  await page.locator('.recycle-item').filter({ hasText: '分类快捷笔记' }).getByRole('button', { name: '恢复', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('笔记已恢复');
  await page.getByRole('button', { name: '关闭对话框' }).click();
  await quickNote.locator('.note-main').click();
  await expect(page.getByLabel('笔记标题')).toHaveValue('分类快捷笔记');
  await page.locator('.workspace-header-actions .icon-button[title="删除笔记"]').click();
  await expect(deleteDialog).toBeVisible();
  await deleteDialog.getByRole('button', { name: '移至回收站', exact: true }).click();
  await page.getByRole('button', { name: '回收站', exact: false }).first().click();
  await expect(page.locator('.recycle-item').filter({ hasText: '分类快捷笔记' })).toBeVisible();
  await page.locator('.recycle-item').filter({ hasText: '分类快捷笔记' }).getByRole('button', { name: '彻底删除', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '彻底删除这篇笔记？' })).toBeVisible();
  await page.getByRole('dialog', { name: '彻底删除这篇笔记？' }).getByRole('button', { name: '彻底删除', exact: true }).click();
  await expect(page.locator('.recycle-item').filter({ hasText: '分类快捷笔记' })).toHaveCount(0);
  await page.getByRole('button', { name: '关闭对话框' }).click();
  console.log('PASS 命令中心模板、回收站恢复与彻底删除');

  if (baseURL.includes('127.0.0.1:5173')) {
    const delayedSettings = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await delayedSettings.route('**/src/components/settings/SettingsDialog.tsx*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await delayedSettings.goto(baseURL, { waitUntil: 'domcontentloaded' });
    await delayedSettings.getByRole('button', { name: '应用设置' }).click();
    await expect(delayedSettings.getByRole('status')).toHaveText('正在加载设置…');
    await expect(delayedSettings.locator('.settings-section-title h3').first()).toBeVisible();
    await delayedSettings.close();
  }

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.goto(baseURL, { waitUntil: 'domcontentloaded' });
  await expect(mobile.locator('.home-hero')).toBeVisible();
  await expect(mobile.getByRole('link', { name: '在 GitHub 中打开开源项目' })).toBeVisible();
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `移动端横向溢出 ${overflow}px`);
  const mobileLayout = await mobile.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    return {
      dateX: rect('.hero-date').x,
      titleX: rect('.home-hero h1').x,
      menuRight: rect('.mobile-menu').right,
      breadcrumbLeft: rect('.breadcrumb').x,
      breadcrumbRight: rect('.breadcrumb').right,
      actionsLeft: rect('.topbar-actions').x,
    };
  });
  assert.ok(Math.abs(mobileLayout.dateX - mobileLayout.titleX) <= 1);
  assert.ok(mobileLayout.menuRight <= mobileLayout.breadcrumbLeft);
  assert.ok(mobileLayout.breadcrumbRight <= mobileLayout.actionsLeft);
  await mobile.getByRole('button', { name: '切换侧栏' }).click();
  await expect(mobile.locator('.sidebar.mobile-open')).toBeVisible();
  const mobileFooter = await mobile.evaluate(() => {
    const sidebar = document.querySelector('.sidebar').getBoundingClientRect();
    const button = document.querySelector('.sync-footer').getBoundingClientRect();
    return { width: button.width, left: button.left, right: button.right, sidebarRight: sidebar.right };
  });
  assert.ok(mobileFooter.width > 200 && mobileFooter.right <= mobileFooter.sidebarRight + 1);
  const mobileCategoryGap = await mobile.locator('.category-shell').first().evaluate((shell) => {
    const count = shell.querySelector('.category-header > small').getBoundingClientRect();
    const tools = shell.querySelector('.category-tools').getBoundingClientRect();
    return tools.left - count.right;
  });
  assert.ok(mobileCategoryGap >= 12, `移动端分类数字与操作按钮间距不足：${mobileCategoryGap}px`);
  await mobile.getByRole('button', { name: '管理分类', exact: true }).click();
  await expect(mobile.getByRole('dialog', { name: '管理笔记分类' })).toBeVisible();
  const mobileCategoryLayout = await mobile.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    return {
      viewport: window.innerWidth,
      panel: rect('.modal-panel'),
      createInput: rect('.category-create-input'),
      createButton: rect('.category-create > .button'),
      nameInput: rect('.category-name-field'),
      deleteButton: rect('.category-edit-row > .icon-button'),
    };
  });
  assert.ok(mobileCategoryLayout.panel.left >= 0 && mobileCategoryLayout.panel.right <= mobileCategoryLayout.viewport + 1, '分类弹窗不应超出移动端视口');
  assert.ok(mobileCategoryLayout.createInput.right <= mobileCategoryLayout.createButton.left, '新建分类输入与添加按钮不应重叠');
  assert.ok(mobileCategoryLayout.nameInput.right <= mobileCategoryLayout.deleteButton.left, '分类名称与删除按钮不应重叠');
  await mobile.getByRole('button', { name: '关闭对话框' }).click();
  await mobile.screenshot({ path: 'test-results/notion-home-mobile.png', fullPage: true });
  await mobile.close();
  console.log('PASS 390px 移动端 Notion 布局与抽屉');

  assert.deepEqual(pageErrors, [], `页面脚本错误：${pageErrors.join('; ')}`);
  assert.deepEqual(consoleErrors, [], `控制台错误：${consoleErrors.join('; ')}`);
  console.log('PASS 无页面异常，控制台错误 0 条');
  console.log('E2E COMPLETE');
} catch (error) {
  console.error(error);
  console.error('PAGE ERRORS:', pageErrors);
  console.error('CONSOLE ERRORS:', consoleErrors);
  await page.screenshot({ path: 'test-results/e2e-failure.png', fullPage: true });
  process.exitCode = 1;
} finally {
  await browser.close();
}
