import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' — сайт лежит в подпапке /TarkovHub/, пути должны быть относительными
export default defineConfig({ plugins: [react()], base: './', build: { chunkSizeWarningLimit: 700 } });
