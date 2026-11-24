// PDF Toolkit 単一ファイル版ビルダー
// apps/pdf-toolkit(-en).html + pdf-toolkit.css + pdf-toolkit.js + vendorライブラリ一式を
// 1枚のHTMLへ埋め込み、apps/pdf-toolkit-standalone(-en).html を生成する。
// オンライン版が常にソースオブトゥルース。生成物は手で編集しない。
// 出力は決定的（タイムスタンプ等を含まない）で、check-pdf-toolkit.mjs が鮮度を検証する。
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = resolve(root, 'apps');
const pdfjsDir = resolve(appsDir, 'vendor/pdfjs');

const readText = path => readFile(path, 'utf8');
const readBase64 = async path => (await readFile(path)).toString('base64');

async function readAssetDirectory(directory) {
  const names = (await readdir(directory)).filter(name => !name.startsWith('LICENSE')).sort();
  const assets = {};
  for (const name of names) assets[name] = await readBase64(resolve(directory, name));
  return assets;
}

function replaceOnce(source, search, replacement, label) {
  const index = source.indexOf(search);
  if (index < 0 || source.indexOf(search, index + search.length) >= 0) {
    throw new Error(`Standalone build: expected exactly one occurrence of ${label}. Update tools/build-pdf-toolkit-standalone.mjs to match the current sources.`);
  }
  return source.slice(0, index) + replacement + source.slice(index + search.length);
}

const ONLINE_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; media-src 'none'">`;
// 単一ファイル版はインラインスクリプトとdata:モジュールが必須のためオンライン版よりCSPが緩い。
// 外部への通信は引き続き一切許可しない（connect-srcはdefault-src 'none'に落ちる）。
// 'wasm-unsafe-eval' はWebAssemblyのコンパイルだけを許可する（JavaScriptのeval等は引き続き禁止）。
// pdf.jsは白黒スキャン（CCITT・JBIG2）とJPEG 2000の画像をWebAssemblyで復号する。単一ファイル版のワーカーは
// blob: URLから起動するためこのページのCSPを引き継ぎ、これが無いと該当する画像が白紙になっていた。
// オンライン版のワーカーは自身のURLから読み込まれ、このページのCSPを受けないので変更不要。
const STANDALONE_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' data: blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; media-src 'none'">`;

const GENERATED_NOTICE = `<!--
  This is the generated single-file (standalone) build of PDF Toolkit. Do not edit by hand.
  Source of truth: apps/pdf-toolkit(-en).html, pdf-toolkit.css, pdf-toolkit.js and apps/vendor/.
  Regenerate with: pnpm run build:standalone (tools/build-pdf-toolkit-standalone.mjs)
  Bundled third-party components: pdf.js incl. standard fonts and wasm decoders (Apache License 2.0,
  https://github.com/mozilla/pdf.js) and pdf-lib (MIT License, https://pdf-lib.js.org). Full license
  texts ship with the source repository under apps/vendor/.
-->`;

// 単一ファイル版はimport map・data: URLモジュール・モジュールワーカーを必要とする。
// 非対応ブラウザでは静的HTMLだけが表示されて操作しても無反応になるため、
// モジュール外の古典スクリプトで起動を監視し、失敗時に理由を伝えるバナーを出す。
// 配布先で外部サイトの存在を示さないため、ここには一切リンクを置かない。
// 生成物に残る唯一の外部URLは、ライセンス表記としてHTMLコメントに書かれた2件のみ。
const BOOT_WARNING_TEXT = {
  ja: {
    heading: '⚠ このブラウザでは単一ファイル版を起動できません',
    body: 'お使いのブラウザは、単一ファイル版が必要とする機能（インポートマップ、data: URLのモジュール読み込み）に対応していないか、読み込みに失敗しました。このファイルを Chrome または Edge で開き直してください。',
  },
  en: {
    heading: '⚠ This browser cannot run the single-file version',
    body: 'Your browser either lacks the features this build needs (import maps and data: URL module loading) or failed to load them. Please reopen this file in Chrome or Edge.',
  },
};

function buildBootWarningMarkup(language) {
  const text = BOOT_WARNING_TEXT[language];
  return `<div id="standalone-unsupported" role="alert" hidden>
<strong>${text.heading}</strong>
<p>${text.body}</p>
</div>
<style>
#standalone-unsupported { padding: 18px 20px; background: #3a1d1d; color: #ffd5d5; border-bottom: 2px solid #ff6b6b; font: 14px/1.7 -apple-system, BlinkMacSystemFont, 'Hiragino Sans', Meiryo, sans-serif; }
#standalone-unsupported p { margin: 6px 0 0; }
</style>`;
}

const BOOT_DETECTOR = `<script>
(function () {
  function reveal() {
    var banner = document.getElementById('standalone-unsupported');
    if (banner) banner.hidden = false;
  }
  function revealWhenReady() {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', reveal);
    else reveal();
  }
  var supportsImportMap = typeof HTMLScriptElement !== 'undefined'
    && typeof HTMLScriptElement.supports === 'function'
    && HTMLScriptElement.supports('importmap');
  if (!supportsImportMap) {
    revealWhenReady();
    return;
  }
  window.addEventListener('load', function () {
    setTimeout(function () { if (!window.__pdfToolkitBooted) reveal(); }, 2000);
  });
})();
</script>`;

function buildPrelude() {
  return `
// ---- standalone build prelude (generated by tools/build-pdf-toolkit-standalone.mjs) ----
const __standaloneAssets = JSON.parse(document.getElementById('standalone-assets').textContent);
function __standaloneBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
class __StandaloneBinaryDataFactory {
  constructor(_options) {}
  async fetch({ kind, filename }) {
    const store = {
      cMapUrl: __standaloneAssets.cmaps,
      standardFontDataUrl: __standaloneAssets.fonts,
      wasmUrl: __standaloneAssets.wasm,
    }[kind];
    const data = store && store[filename];
    if (!data) throw new Error('Missing embedded asset: ' + kind + '/' + filename);
    return __standaloneBytes(data);
  }
}
// ----------------------------------------------------------------------------------------
`;
}

function patchAppJs(appJs) {
  let patched = replaceOnce(
    appJs,
    "import { PDFDocument, PDFDict, PDFName, PDFNumber, PDFStream, degrees } from './vendor/pdf-lib/pdf-lib.esm.min.js';\n",
    "import { PDFDocument, PDFDict, PDFName, PDFNumber, PDFStream, degrees } from './vendor/pdf-lib/pdf-lib.esm.min.js';\n" + buildPrelude(),
    'the pdf-lib import line',
  );
  patched = replaceOnce(
    patched,
    "GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', PDFJS_ROOT).href;",
    "GlobalWorkerOptions.workerSrc = 'data:text/javascript;base64,' + __standaloneAssets.worker;",
    'the worker source assignment',
  );
  patched = replaceOnce(
    patched,
    "    cMapUrl: new URL('cmaps/', PDFJS_ROOT).href,\n    cMapPacked: true,\n    standardFontDataUrl: new URL('standard_fonts/', PDFJS_ROOT).href,\n    wasmUrl: new URL('wasm/', PDFJS_ROOT).href,\n    useWasm: true,",
    "    cMapPacked: true,\n    useWorkerFetch: false,\n    BinaryDataFactory: __StandaloneBinaryDataFactory,\n    useWasm: true,",
    'the pdf.js asset URL options',
  );
  patched += '\nwindow.__pdfToolkitBooted = true;\n';
  if (patched.includes('</script')) {
    throw new Error('Standalone build: the application script contains "</script", which cannot be inlined safely.');
  }
  return patched;
}

export async function buildStandalonePages() {
  const [css, appJs, pdfjsBase64, pdfLibBase64, workerBase64] = await Promise.all([
    readText(resolve(appsDir, 'pdf-toolkit.css')),
    readText(resolve(appsDir, 'pdf-toolkit.js')),
    readBase64(resolve(pdfjsDir, 'pdf.mjs')),
    readBase64(resolve(appsDir, 'vendor/pdf-lib/pdf-lib.esm.min.js')),
    readBase64(resolve(pdfjsDir, 'pdf.worker.mjs')),
  ]);
  const assets = {
    worker: workerBase64,
    cmaps: await readAssetDirectory(resolve(pdfjsDir, 'cmaps')),
    fonts: await readAssetDirectory(resolve(pdfjsDir, 'standard_fonts')),
    wasm: await readAssetDirectory(resolve(pdfjsDir, 'wasm')),
  };
  const importMap = JSON.stringify({
    imports: {
      './vendor/pdfjs/pdf.mjs': 'data:text/javascript;base64,' + pdfjsBase64,
      './vendor/pdf-lib/pdf-lib.esm.min.js': 'data:text/javascript;base64,' + pdfLibBase64,
    },
  });
  const scriptsBlock = [
    '<script type="importmap">',
    importMap,
    '</script>',
    '<script id="standalone-assets" type="application/json">',
    JSON.stringify(assets),
    '</script>',
    BOOT_DETECTOR,
    '<script type="module">',
    patchAppJs(appJs),
    '</script>',
  ].join('\n');

  const pages = {};
  for (const [sourceName, outputName, language] of [
    ['pdf-toolkit.html', 'pdf-toolkit-standalone.html', 'ja'],
    ['pdf-toolkit-en.html', 'pdf-toolkit-standalone-en.html', 'en'],
  ]) {
    let html = await readText(resolve(appsDir, sourceName));
    html = replaceOnce(html, '<!DOCTYPE html>\n', '<!DOCTYPE html>\n' + GENERATED_NOTICE + '\n', 'the doctype');
    html = replaceOnce(html, '<body>\n', '<body>\n' + buildBootWarningMarkup(language) + '\n', 'the body tag');
    html = replaceOnce(html, ONLINE_CSP, STANDALONE_CSP, 'the CSP meta tag');
    html = replaceOnce(html, '<title>PDF Toolkit</title>', '<title>PDF Toolkit (Standalone)</title>', 'the page title');
    html = replaceOnce(html, '<link rel="stylesheet" href="pdf-toolkit.css">', '<style>\n' + css + '</style>', 'the stylesheet link');
    html = replaceOnce(html, '<script type="module" src="pdf-toolkit.js"></script>', scriptsBlock, 'the module script tag');
    pages[outputName] = html;
  }
  return pages;
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const pages = await buildStandalonePages();
  for (const [name, content] of Object.entries(pages)) {
    await writeFile(resolve(appsDir, name), content);
    console.log(`Wrote apps/${name} (${(Buffer.byteLength(content) / 1048576).toFixed(1)} MB)`);
  }
}
