import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ command }) => ({
    plugins: [
        react(),
        {
            name: 'knot-development-csp',
            transformIndexHtml(html) {
                if (command !== 'serve')
                    return html;
                return html
                    .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
                    .replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:* http://127.0.0.1:*");
            },
        },
    ],
    base: './',
    server: {
        port: 5173,
        strictPort: true,
    },
}));
