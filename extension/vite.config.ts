import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type BuildTarget = 'popup' | 'content' | 'background';

const __dirname = dirname(fileURLToPath(import.meta.url));
const target = (process.env.NS_BUILD_TARGET as BuildTarget) || 'popup';

export default defineConfig((): UserConfig => {
  const common: UserConfig = {
    plugins: [react()],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
  };

  if (target === 'content') {
    return {
      ...common,
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        sourcemap: false,
        cssCodeSplit: false,
        lib: {
          entry: resolve(__dirname, 'src/content.tsx'),
          name: 'NutriShieldContent',
          formats: ['iife'],
          fileName: () => 'content.js',
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
            extend: true,
          },
        },
      },
    };
  }

  if (target === 'background') {
    return {
      ...common,
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        sourcemap: false,
        lib: {
          entry: resolve(__dirname, 'src/background.ts'),
          name: 'NutriShieldBackground',
          formats: ['iife'],
          fileName: () => 'background.js',
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
            extend: true,
          },
        },
      },
    };
  }

  return {
    ...common,
    base: './',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          popup: resolve(__dirname, 'popup.html'),
        },
      },
    },
  };
});
