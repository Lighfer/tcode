const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

// 原版 HTML 可引用 CDN，浏览器也会自行下载资源；离线渲染必须在导航前封闭这些入口。
const offlineBrowserArgs = [
  '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability',
  '--disable-sync', '--disable-extensions', '--no-default-browser-check', '--metrics-recording-only',
  '--disable-features=MediaRouter,OptimizationHints,AutofillServerCommunication',
];

function isLocalRenderResource(value) {
  try { return ['file:', 'data:', 'blob:', 'about:'].includes(new URL(value).protocol); }
  catch { return false; }
}

async function installOfflineRenderPolicy(page) {
  await page.route('**/*', route => isLocalRenderResource(route.request().url())
    ? route.continue() : route.abort('blockedbyclient'));
  if (typeof page.routeWebSocket === 'function') await page.routeWebSocket('**/*', socket => socket.close());
  if (typeof page.addInitScript === 'function') await page.addInitScript(() => {
    const blocked = class { constructor() { throw new Error('离线文档渲染禁止网络连接'); } };
    window.WebSocket = blocked;
    window.RTCPeerConnection = blocked;
  });
}

async function resolveLocalChromium(chromium, options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? (async file => { try { await fs.access(file); return true; } catch { return false; } });
  let executablePath = '';
  try { executablePath = chromium.executablePath(); } catch {}
  if (executablePath && await exists(executablePath)) return {status: 'ok', executablePath};
  const candidates = [env.PLAYWRIGHT_CHROMIUM_PATH];
  if (platform === 'win32') {
    for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) {
      if (root) candidates.push(path.join(root, 'Google/Chrome/Application/chrome.exe'), path.join(root, 'Microsoft/Edge/Application/msedge.exe'));
    }
  } else candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome');
  for (const file of candidates) if (file && await exists(file)) return {status: 'fallback', executablePath: file};
  return {status: 'missing', executablePath: ''};
}

async function addLocalMathAssets(page) {
  let css, script, autoRender;
  try {
    css = require.resolve('katex/dist/katex.min.css');
    script = require.resolve('katex/dist/katex.min.js');
    autoRender = require.resolve('katex/dist/contrib/auto-render.min.js');
  } catch { throw new Error('缺少本地 KaTeX；请离线准备依赖后重试，公式未完成渲染'); }
  const content = (await fs.readFile(css, 'utf8')).replace(/url\(([^)]+)\)/g, (_match, raw) => {
    const resource = raw.trim().replace(/^["']|["']$/g, '');
    return `url("${pathToFileURL(path.resolve(path.dirname(css), resource)).href}")`;
  });
  await page.addStyleTag({content});
  await page.addScriptTag({path: script});
  await page.addScriptTag({path: autoRender});
}

async function renderLocalMarkup(page) {
  const unfinishedDiagrams = await page.evaluate(() =>
    [...document.querySelectorAll('.mermaid')].filter(node => !node.querySelector('svg')).length);
  if (unfinishedDiagrams) {
    let script;
    try {
      script = path.join(path.dirname(require.resolve('mermaid')), 'mermaid.min.js');
      await fs.access(script);
    } catch { throw new Error('缺少本地 Mermaid；请离线准备依赖后重试，图表未完成渲染'); }
    await page.addScriptTag({path: script});
    try {
      await page.evaluate(async () => {
        const nodes = [...document.querySelectorAll('.mermaid')].filter(node => !node.querySelector('svg'));
        // 旧等待逻辑把 data-processed 当作成功，网络库未加载时会导出原始代码。
        // 仅实际 SVG 证明图表完成；残留标记先清除，再等待本地渲染返回。
        for (const node of nodes) node.removeAttribute('data-processed');
        mermaid.initialize({startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true});
        await mermaid.run({nodes});
        if (nodes.some(node => !node.querySelector('svg'))) throw new Error('存在未渲染的 Mermaid 图表');
      });
    } catch (error) { throw new Error('Mermaid 图表未完成渲染，请检查图表语法', {cause: error}); }
  }
  // Mermaid 的透明提示层会在正文末尾占用额外的 6px，导致短海报出现空白第二页。
  // PDF 没有悬停交互，完成静态图表后移除该提示层，再进行页面尺寸测量。
  await page.evaluate(() => document.querySelectorAll('.mermaidTooltip').forEach(node => node.remove()));

  const hasRawMath = await page.evaluate(() =>
    /\$[^$]+\$|\$\$[^$]+\$\$|\\\(.*?\\\)|\\\[.*?\\\]/.test(document.body.innerText));
  if (hasRawMath) {
    // 已有部分 KaTeX 节点不能代表其余公式完成；两个导出入口都渲染剩余公式。
    await addLocalMathAssets(page);
    await page.evaluate(() => renderMathInElement(document.body, {
      delimiters: [
        {left: '$$', right: '$$', display: true}, {left: '$', right: '$', display: false},
        {left: '\\(', right: '\\)', display: false}, {left: '\\[', right: '\\]', display: true},
      ],
      throwOnError: true,
      // KaTeX 自动渲染默认会捕获 ParseError 并保留原公式；导出必须明确失败。
      errorCallback(_message, error) { throw error; },
    }));
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

module.exports = {offlineBrowserArgs, isLocalRenderResource, installOfflineRenderPolicy, resolveLocalChromium, addLocalMathAssets, renderLocalMarkup};
