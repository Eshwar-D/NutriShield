import { build } from 'vite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');
const configFile = resolve(rootDir, 'vite.config.ts');

async function runBuild() {
  const targets = ['popup', 'content', 'background'];

  for (const target of targets) {
    process.env.NS_BUILD_TARGET = target;
    console.log(`[NutriShield] Building target: ${target}`);
    await build({
      configFile,
      mode: 'production',
    });
  }

  if (!existsSync(distDir)) {
    mkdirSync(distDir, { recursive: true });
  }

  const srcManifest = resolve(rootDir, 'manifest.json');
  const destManifest = resolve(distDir, 'manifest.json');
  copyFileSync(srcManifest, destManifest);
  console.log('[NutriShield] Copied manifest.json -> dist/manifest.json');
}

runBuild().catch((err) => {
  console.error('[NutriShield] Build failed:', err);
  process.exit(1);
});
