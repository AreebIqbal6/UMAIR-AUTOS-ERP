import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallbackDenylist: [/^\/api\//],
      },
      includeAssets: [
        'brand/umair-autos-logo.png',
        'brand/umair-autos-logo-dark.png',
        'brand/umair-autos-mark-192.png',
        'brand/umair-autos-mark-512.png',
        'brand/umair-autos-og.png',
        'robots.txt',
      ],
      manifest: {
        name: 'Umair Autos — Wholesale Radiator Dealer ERP (Karachi)',
        short_name: 'Umair Autos',
        description:
          'Karachi Wholesale Radiator Dealer ERP for Umair Autos (Madina Plaza, M.A. Jinnah Road & Korangi) — 7 warehouses, billing, party accounts, cash drawer & reports.',
        theme_color: '#181b20',
        background_color: '#f5f6f8',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/brand/umair-autos-mark-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/brand/umair-autos-mark-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
  build: {
    sourcemap: false,
    // ExcelJS (export-excel) is dynamically imported only on export click, never in the initial bundle.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/exceljs')) {
            return 'export-excel';
          }
          if (id.includes('node_modules/html-to-image')) {
            return 'export-image';
          }
          if (
            id.includes('node_modules/jspdf') ||
            id.includes('node_modules/canvg') ||
            id.includes('node_modules/fflate') ||
            id.includes('node_modules/pako') ||
            id.includes('node_modules/dompurify') ||
            id.includes('node_modules/core-js')
          ) {
            return 'export-pdf';
          }
          if (id.includes('node_modules/@phosphor-icons')) return 'icons';
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/@tanstack/')) return 'tanstack-vendor';
          if (
            id.includes('node_modules/zod') ||
            id.includes('node_modules/zustand') ||
            id.includes('node_modules/idb-keyval') ||
            id.includes('node_modules/sonner')
          ) {
            return 'state-vendor';
          }
          if (id.includes('node_modules')) return 'vendor';
        },
      },
    },
  },
});
