import { build } from 'vite';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

async function main() {
  console.log('[ego-video] Building HTML entry points (popup, sidepanel, offscreen, studio)...');
  await build({
    configFile: resolve(rootDir, 'vite.config.ts'),
  });

  const standaloneScripts = [
    { name: 'background', entry: 'src/background/background.ts', fileName: 'background.js', format: 'es' },
    { name: 'contentMain', entry: 'src/content/content-main.ts', fileName: 'content-main.js', format: 'iife' },
    { name: 'contentBridge', entry: 'src/content/content-bridge.ts', fileName: 'content-bridge.js', format: 'iife' },
    { name: 'gifWorker', entry: 'src/workers/gif-worker.ts', fileName: 'gif-worker.js', format: 'iife' },
  ];

  for (const script of standaloneScripts) {
    console.log(`[ego-video] Building standalone script: ${script.fileName} (${script.format})...`);
    await build({
      configFile: false,
      publicDir: false,
      build: {
        outDir: resolve(rootDir, 'dist'),
        emptyOutDir: false,
        sourcemap: false,
        minify: true,
        lib: {
          entry: resolve(rootDir, script.entry),
          name: script.name,
          formats: [script.format],
          fileName: () => script.fileName,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  console.log('[ego-video] Build completed successfully -> dist/');
}

main().catch((err) => {
  console.error('[ego-video] Build failed:', err);
  process.exit(1);
});
