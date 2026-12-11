'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium, webkit } = require('playwright');

const browserName = process.env.E2E_BROWSER || 'chromium';
const browserType = { chromium, webkit }[browserName];
const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:8788';
const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
let passed = 0;
let failed = 0;

async function test(name, run) {
  try {
    await run();
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed++;
    console.error(`FAIL ${name}\n${error.stack || error}`);
  }
}

async function withPage(browser, run, beforeLoad = () => {}) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  try {
    await beforeLoad(page);
    await page.goto(baseURL, { waitUntil: 'load' });
    await page.locator('.cm-editor').waitFor({ state: 'visible' });
    await run(page);
  } finally {
    await context.close();
  }
}

async function clickFileAction(page, action) {
  await page.locator('#file-menu summary').click();
  await page.locator(`[data-file-action="${action}"]`).click();
}

async function main() {
  if (!browserType) throw new Error(`Unsupported browser: ${browserName}`);
  const browser = await browserType.launch({ headless: process.env.INSTABOX_HEADLESS === '1' });
  try {
    await test('app loads editor and preview without serious browser errors', () => {
      const errors = [];
      return withPage(browser, async page => {
      await page.locator('.cm-editor').waitFor({ state: 'visible' });
      await page.locator('#preview').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#editor .cm-content').count(), 1, 'CodeMirror editor should render');
      assert.equal(await page.locator('#preview').count(), 1, 'Markdown preview should render');
      await page.waitForTimeout(150);
      assert.deepEqual(errors, [], errors.join('\n'));
      }, page => {
        page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
        page.on('console', message => {
          if (message.type() === 'error') errors.push(`console: ${message.text()}`);
        });
      });
    });

    await test('switches vi/en and UI contains no Chinese text', () => withPage(browser, async page => {
      for (const locale of ['vi', 'en']) {
        await page.locator(`#locale-${locale}`).click();
        assert.equal(await page.locator('html').getAttribute('lang'), locale);
        assert.equal(
          await page.locator('#toolbar [data-cmd="view-editor"]').innerText(),
          locale === 'vi' ? 'Soạn thảo' : 'Editor'
        );
        const ui = await page.locator('body').evaluate(element => {
          const attrs = [...element.querySelectorAll('*')].flatMap(node =>
            ['title', 'aria-label', 'placeholder'].map(name => node.getAttribute(name) || '')
          );
          return `${element.innerText}\n${attrs.join('\n')}`;
        });
        assert.equal(cjk.test(ui), false, `${locale} UI text should not contain CJK/Chinese characters`);
      }
    }));

    await test('opens the localized Markdown guide and loads its sample', () => withPage(browser, async page => {
      await page.locator('#locale-vi').click();
      await page.locator('#markdown-guide').click();
      assert.equal(await page.locator('#dialog-title').innerText(), 'Hướng dẫn Markdown');
      await page.locator('#dialog-content h1').getByText('Hướng dẫn Markdown').waitFor();
      await page.getByRole('button', { name: 'Mở bản mẫu trong editor' }).click();
      assert.match(await page.locator('#editor .cm-content').innerText(), /# Hướng dẫn Markdown/);
      await page.locator('#app-dialog').waitFor({ state: 'hidden' });
    }));

    await test('saves a new Untitled document through Download', () => withPage(browser, async page => {
      await page.locator('#editor .cm-content').fill('# New local document');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        (async () => {
          await page.locator('#file-menu summary').click();
          await page.locator('[data-file-action="save"]').click();
          await page.getByRole('button', { name: /Download a copy|Tải bản sao xuống/ }).click();
        })()
      ]);
      assert.equal(download.suggestedFilename(), 'Untitled.md');
      assert.match(await fs.readFile(await download.path(), 'utf8'), /# New local document/);
      await page.locator('#st-save-status[data-dirty="false"]').waitFor();
    }, page => page.addInitScript(() => {
      // Exercise the fallback local provider regardless of File System Access support.
      Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
    })));

    await test('opens Markdown, marks edits dirty, and saves with Download provider', () => withPage(browser, async page => {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        clickFileAction(page, 'open-local')
      ]);
      await chooser.setFiles({
        name: 'e2e-fixture.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('# E2E fixture\n\nOriginal text', 'utf8')
      });
      await page.locator('#preview h1').getByText('E2E fixture').waitFor();
      const editor = page.locator('#editor .cm-content');
      await editor.fill('# E2E fixture\n\nEdited content');
      await page.locator('#st-save-status[data-dirty="true"]').waitFor();
      assert.match(await page.locator('#st-save-status').innerText(), /Unsaved changes|Thay đổi chưa lưu/);

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        (async () => {
          await page.locator('#file-menu summary').click();
          await page.locator('[data-file-action="save"]').click();
          await page.getByRole('button', { name: /Download a copy|Tải bản sao xuống/ }).click();
        })()
      ]);
      assert.equal(download.suggestedFilename(), 'e2e-fixture.md');
      await page.locator('#st-save-status[data-dirty="false"]').waitFor();
      assert.match(await page.locator('#st-save-status').innerText(), /Saved|Đã lưu/);
    }, page => page.addInitScript(() => {
      // Keep this test on the Download provider in browsers that expose the File System Access API.
      Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
    })));

    await test('exports HTML asynchronously with no file URL', () => withPage(browser, async page => {
      await page.locator('#editor .cm-content').fill('# Exported E2E\n\nSafe HTML');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        clickFileAction(page, 'export-html')
      ]);
      assert.match(download.suggestedFilename(), /\.html$/i);
      const html = await fs.readFile(await download.path(), 'utf8');
      assert.match(html, /<h1>Exported E2E<\/h1>/);
      assert.doesNotMatch(html, /file:/i, 'export should not contain file: URLs');
    }));

    await test('switches theme and counts words through Intl.Segmenter', () => withPage(browser, async page => {
      assert.equal(await page.evaluate(() => typeof Intl.Segmenter), 'function', 'Intl.Segmenter is required');
      const initialTheme = await page.locator('body').getAttribute('class');
      await page.locator('#toolbar [data-cmd="theme"]').click();
      const changedTheme = await page.locator('body').getAttribute('class');
      assert.notEqual(changedTheme, initialTheme);
      assert.match(changedTheme, /dark/);

      await page.locator('#editor .cm-content').fill('one two three');
      await page.waitForFunction(() => document.querySelector('#st-count').textContent.includes('3'));
      const count = await page.locator('#st-count').innerText();
      assert.match(count, /3 words · 13 characters|3 từ · 13 ký tự/);
      const segmentedCount = await page.evaluate(() => [...new Intl.Segmenter(document.documentElement.lang, { granularity: 'word' }).segment('one two three')].filter(part => part.isWordLike).length);
      assert.equal(segmentedCount, 3);
    }));
  } finally {
    await browser.close();
  }

  console.log(`\n${browserName} specs: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(error => {
  console.error(`${browserName} E2E startup failed: ${error.stack || error}`);
  process.exitCode = 1;
});
