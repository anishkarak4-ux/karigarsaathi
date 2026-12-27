import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        VitePWA({
            // A new version takes over once every tab is closed, so a half-filled form is never reloaded
            registerType: 'prompt',
            injectRegister: null, // registered in main.tsx
            manifest: false, // uses public/manifest/manifest.json
            workbox: {
                globPatterns: ['**/*.{js,css,html,svg,json}', 'icons/*.png'],
                maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api\//],
                runtimeCaching: [
                    {
                        // Indian-language fonts, so text stays readable offline
                        urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/,
                        handler: 'StaleWhileRevalidate',
                        options: {
                            cacheName: 'fonts',
                            expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 365 },
                            cacheableResponse: { statuses: [0, 200] },
                        },
                    },
                    {
                        urlPattern: function (_a) {
                            var request = _a.request, sameOrigin = _a.sameOrigin;
                            return sameOrigin && request.destination === 'image';
                        },
                        handler: 'StaleWhileRevalidate',
                        options: {
                            cacheName: 'app-images',
                            expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
                        },
                    },
                ],
            },
        }),
    ],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
        },
    },
    server: {
        port: 3000,
        host: true,
        fs: {
            allow: ['..', '../..'],
        },
    },
    build: {
        rollupOptions: {
            output: {
                manualChunks: {
                    'vendor-react': ['react', 'react-dom', 'react-router-dom'],
                    'vendor-firebase': ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/storage'],
                    'vendor-icons': ['lucide-react'],
                },
            },
        },
    },
    // @ts-expect-error - vitest environment config
    test: {
        globals: true,
        environment: 'node',
        environmentMatchGlobs: [
            ['src/test/rules/**', 'node'],
            ['../../firebase/tests/**', 'node'],
            ['src/test/**', 'jsdom'],
        ],
        setupFiles: './src/test/setup.ts',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
        fileParallelism: false,
        css: false,
    },
});
