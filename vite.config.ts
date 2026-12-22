import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function readAppOfflineVersion(rootDir: string): string {
  try {
    const src = fs.readFileSync(path.resolve(rootDir, 'src/services/firebaseService.ts'), 'utf8');
    const match = src.match(/APP_OFFLINE_VERSION\s*=\s*['"]([^'"]+)['"]/);
    return match?.[1] || '2.1';
  } catch {
    return '2.1';
  }
}

function getLatestMtimeMs(targetPath: string): number {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let maxMs = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const childMs = getLatestMtimeMs(path.join(targetPath, entry.name));
    if (childMs > maxMs) maxMs = childMs;
  }
  return maxMs;
}

let pendingStandaloneBuild: Promise<void> | null = null;

function ensureFreshStandaloneHtml(rootDir: string): Promise<string> {
  const outPath = path.resolve(rootDir, 'dist/BOQ-Offline-App.html');
  const latestSrcMs = Math.max(
    getLatestMtimeMs(path.resolve(rootDir, 'src')),
    getLatestMtimeMs(path.resolve(rootDir, 'public')),
    getLatestMtimeMs(path.resolve(rootDir, 'index.html')),
    getLatestMtimeMs(path.resolve(rootDir, 'vite.config.ts'))
  );
  const outMs = fs.existsSync(outPath) ? fs.statSync(outPath).mtimeMs : 0;

  if (outMs > 0 && outMs >= latestSrcMs) {
    return Promise.resolve(outPath);
  }

  if (!pendingStandaloneBuild) {
    const viteBin = path.resolve(rootDir, 'node_modules/vite/bin/vite.js');
    pendingStandaloneBuild = new Promise<void>((resolve, reject) => {
      execFile(process.execPath, [viteBin, 'build'], { cwd: rootDir }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    }).finally(() => {
      pendingStandaloneBuild = null;
    });
  }

  return pendingStandaloneBuild.then(() => outPath);
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'logo.png',
          'survey-logo.png',
          'quick-measure-logo.png',
          'summary-logo.png',
          'pricing-logo.png',
          'mechanics-logo.png',
          'photos-logo.png',
          'registry-logo.png',
          'calculator-logo.png',
          'excel-logo.png',
          'trash-logo.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'tesseract/worker.min.js',
          'tesseract/tesseract-core-lstm.wasm.js',
          'tesseract/eng.traineddata.gz',
          'tesseract/ara.traineddata.gz',
        ],
        manifest: {
          id: './',
          name: 'حصر الكميات الهندسي - BOQ',
          short_name: 'حصر BOQ',
          description:
            'تطبيق حصر كميات ميداني يعمل بدون إنترنت تماماً لمشاريع تأهيل الأبنية مع تصدير Excel RTL.',
          theme_color: '#0B1622',
          background_color: '#0b0f19',
          display: 'standalone',
          start_url: './',
          scope: './',
          dir: 'rtl',
          lang: 'ar',
          orientation: 'portrait-primary',
          categories: ['productivity', 'utilities', 'business'],
          icons: [
            {
              src: './pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: './pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: './pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/BOQ-Offline-App\.html/],
          ignoreURLParametersMatching: [/.*/],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json,gz}'],
          globIgnores: ['**/BOQ-Offline-App.html', '**/assets/aistudio/**'],
          runtimeCaching: [],
        },
        devOptions: {
          enabled: false,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      // Generates dist/BOQ-Offline-App.html on build AND serves it on /BOQ-Offline-App.html in dev mode
      // so the owner can download the single self-contained offline file with 1 click anytime.
      {
        name: 'generate-standalone-offline-html',
        configureServer(server) {
          server.middlewares.use('/BOQ-Offline-App.html', (_req, res, next) => {
            void ensureFreshStandaloneHtml(__dirname)
              .then((filePath) => {
                if (!fs.existsSync(filePath)) {
                  next();
                  return;
                }
                const html = fs.readFileSync(filePath, 'utf8');
                const appVersion = readAppOfflineVersion(__dirname);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.setHeader(
                  'Content-Disposition',
                  `attachment; filename="BOQ-Offline-v${appVersion}.html"`
                );
                res.setHeader('Cache-Control', 'no-store');
                res.end(html);
              })
              .catch((err) => {
                res.statusCode = 500;
                res.end(err instanceof Error ? err.message : 'Build failed');
              });
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          const indexHtmlPath = path.join(distDir, 'index.html');
          if (!fs.existsSync(indexHtmlPath)) return;

          let html = fs.readFileSync(indexHtmlPath, 'utf8');

          // Inline PNG logo favicon as base64 data URI and strip external file/manifest references
          const logoPngPath = path.join(distDir, 'logo.png');
          const logoDataUri = fs.existsSync(logoPngPath)
            ? `data:image/png;base64,${fs.readFileSync(logoPngPath).toString('base64')}`
            : '';
          if (logoDataUri) {
            html = html.replace(
              /<link[^>]+rel=["']icon["'][^>]*>/gi,
              () => `<link rel="icon" type="image/png" href="${logoDataUri}" />`
            );
          } else {
            html = html.replace(/<link[^>]+rel=["']icon["'][^>]*>/gi, '');
          }
          html = html.replace(/<link[^>]+rel=["'](apple-touch-icon|manifest|modulepreload)["'][^>]*>/gi, '');
          html = html.replace(/<script[^>]+id=["']vite-plugin-pwa:register-sw["'][^>]*><\/script>/gi, '');

          // Inline CSS stylesheets (support both ./assets/... and /assets/...)
          html = html.replace(
            /<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/gi,
            (match, href: string) => {
              const relPath = href.replace(/^(?:\.\/|\/)/, '');
              const cssPath = path.join(distDir, relPath);
              if (!fs.existsSync(cssPath)) return match;
              const cssContent = fs.readFileSync(cssPath, 'utf8').replace(/<\/style/gi, '\\3C/style');
              return `<style>\n${cssContent}\n</style>`;
            }
          );

          // Extract and inline JS module scripts safely, placing them right before </body>
          const inlinedScripts: string[] = [];
          html = html.replace(
            /<script([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi,
            (match, _before: string, src: string) => {
              const relPath = src.replace(/^(?:\.\/|\/)/, '');
              const jsPath = path.join(distDir, relPath);
              if (!fs.existsSync(jsPath)) return match;
              const jsContent = fs.readFileSync(jsPath, 'utf8').replace(/<\/script/gi, '\\x3C/script');
              inlinedScripts.push(`<script type="module">\n${jsContent}\n</script>`);
              return '';
            }
          );

          if (inlinedScripts.length > 0) {
            const scriptBlock = `${inlinedScripts.join('\n')}\n</body>`;
            html = html.replace('</body>', () => scriptBlock);
          }

          if (logoDataUri) {
            html = html.replaceAll('"./logo.png"', () => `"${logoDataUri}"`);
            html = html.replaceAll("'./logo.png'", () => `'${logoDataUri}'`);
          }

          const surveyLogoPath = path.join(distDir, 'survey-logo.png');
          if (fs.existsSync(surveyLogoPath)) {
            const surveyLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(surveyLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./survey-logo.png"', () => `"${surveyLogoDataUri}"`);
            html = html.replaceAll("'./survey-logo.png'", () => `'${surveyLogoDataUri}'`);
          }

          const quickMeasureLogoPath = path.join(distDir, 'quick-measure-logo.png');
          if (fs.existsSync(quickMeasureLogoPath)) {
            const quickMeasureLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(quickMeasureLogoPath)
              .toString('base64')}`;
            html = html.replaceAll(
              '"./quick-measure-logo.png"',
              () => `"${quickMeasureLogoDataUri}"`
            );
            html = html.replaceAll(
              "'./quick-measure-logo.png'",
              () => `'${quickMeasureLogoDataUri}'`
            );
          }

          const summaryLogoPath = path.join(distDir, 'summary-logo.png');
          if (fs.existsSync(summaryLogoPath)) {
            const summaryLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(summaryLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./summary-logo.png"', () => `"${summaryLogoDataUri}"`);
            html = html.replaceAll("'./summary-logo.png'", () => `'${summaryLogoDataUri}'`);
          }

          const pricingLogoPath = path.join(distDir, 'pricing-logo.png');
          if (fs.existsSync(pricingLogoPath)) {
            const pricingLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(pricingLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./pricing-logo.png"', () => `"${pricingLogoDataUri}"`);
            html = html.replaceAll("'./pricing-logo.png'", () => `'${pricingLogoDataUri}'`);
          }

          const mechanicsLogoPath = path.join(distDir, 'mechanics-logo.png');
          if (fs.existsSync(mechanicsLogoPath)) {
            const mechanicsLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(mechanicsLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./mechanics-logo.png"', () => `"${mechanicsLogoDataUri}"`);
            html = html.replaceAll("'./mechanics-logo.png'", () => `'${mechanicsLogoDataUri}'`);
          }

          const photosLogoPath = path.join(distDir, 'photos-logo.png');
          if (fs.existsSync(photosLogoPath)) {
            const photosLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(photosLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./photos-logo.png"', () => `"${photosLogoDataUri}"`);
            html = html.replaceAll("'./photos-logo.png'", () => `'${photosLogoDataUri}'`);
          }

          const registryLogoPath = path.join(distDir, 'registry-logo.png');
          if (fs.existsSync(registryLogoPath)) {
            const registryLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(registryLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./registry-logo.png"', () => `"${registryLogoDataUri}"`);
            html = html.replaceAll("'./registry-logo.png'", () => `'${registryLogoDataUri}'`);
          }

          const calculatorLogoPath = path.join(distDir, 'calculator-logo.png');
          if (fs.existsSync(calculatorLogoPath)) {
            const calculatorLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(calculatorLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./calculator-logo.png"', () => `"${calculatorLogoDataUri}"`);
            html = html.replaceAll("'./calculator-logo.png'", () => `'${calculatorLogoDataUri}'`);
          }

          const excelLogoPath = path.join(distDir, 'excel-logo.png');
          if (fs.existsSync(excelLogoPath)) {
            const excelLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(excelLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./excel-logo.png"', () => `"${excelLogoDataUri}"`);
            html = html.replaceAll("'./excel-logo.png'", () => `'${excelLogoDataUri}'`);
          }

          const trashLogoPath = path.join(distDir, 'trash-logo.png');
          if (fs.existsSync(trashLogoPath)) {
            const trashLogoDataUri = `data:image/png;base64,${fs
              .readFileSync(trashLogoPath)
              .toString('base64')}`;
            html = html.replaceAll('"./trash-logo.png"', () => `"${trashLogoDataUri}"`);
            html = html.replaceAll("'./trash-logo.png'", () => `'${trashLogoDataUri}'`);
          }

          fs.writeFileSync(path.join(distDir, 'BOQ-Offline-App.html'), html, 'utf8');
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const distAiStudioAssets = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAiStudioAssets)) {
            fs.rmSync(distAiStudioAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
