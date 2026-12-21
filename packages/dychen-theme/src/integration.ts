import type { AstroIntegration } from 'astro';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type ThemeFaviconFilename = 'favicon.ico' | 'site-icon.png' | 'apple-touch-icon.png';

export type ThemeFaviconAsset = {
    readonly filename: ThemeFaviconFilename;
    readonly pathname: `/${ThemeFaviconFilename}`;
    readonly contentType: 'image/x-icon' | 'image/png';
    readonly filePath: string;
};

const ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');

const FAVICON_ASSETS: readonly ThemeFaviconAsset[] = [
    {
        filename: 'favicon.ico',
        pathname: '/favicon.ico',
        contentType: 'image/x-icon',
        filePath: path.join(ASSETS_DIR, 'favicon.ico')
    },
    {
        filename: 'site-icon.png',
        pathname: '/site-icon.png',
        contentType: 'image/png',
        filePath: path.join(ASSETS_DIR, 'site-icon.png')
    },
    {
        filename: 'apple-touch-icon.png',
        pathname: '/apple-touch-icon.png',
        contentType: 'image/png',
        filePath: path.join(ASSETS_DIR, 'apple-touch-icon.png')
    }
];

const FAVICON_BY_PATH = new Map<string, ThemeFaviconAsset>(
    FAVICON_ASSETS.map((asset) => [asset.pathname, asset])
);

export function resolveThemeFaviconAsset(pathname: string): ThemeFaviconAsset | null {
    const cleanPath = pathname.split('?')[0] ?? '';
    return FAVICON_BY_PATH.get(cleanPath) ?? null;
}

export function emitThemeFavicons(outputDir: string): ThemeFaviconFilename[] {
    fs.mkdirSync(outputDir, { recursive: true });
    const emitted: ThemeFaviconFilename[] = [];
    for (const asset of FAVICON_ASSETS) {
        const destination = path.join(outputDir, asset.filename);
        if (fs.existsSync(destination)) continue;
        fs.copyFileSync(asset.filePath, destination);
        emitted.push(asset.filename);
    }
    return emitted;
}

export function dychenTheme(): AstroIntegration {
    return {
        name: '@harrinive/dychen-theme',
        hooks: {
            'astro:config:setup': ({ config, updateConfig }) => {
                const publicDir = fileURLToPath(config.publicDir);
                updateConfig({
                    vite: {
                        plugins: [
                            {
                                name: 'dychen-theme-favicons',
                                configureServer(server) {
                                    server.middlewares.use((req, res, next) => {
                                        if (req.method !== 'GET' && req.method !== 'HEAD') {
                                            next();
                                            return;
                                        }
                                        const asset = req.url ? resolveThemeFaviconAsset(req.url) : null;
                                        if (!asset) {
                                            next();
                                            return;
                                        }
                                        if (fs.existsSync(path.join(publicDir, asset.filename))) {
                                            next();
                                            return;
                                        }
                                        const payload = fs.readFileSync(asset.filePath);
                                        res.setHeader('Content-Type', asset.contentType);
                                        res.setHeader('Cache-Control', 'public, max-age=3600');
                                        if (req.method === 'HEAD') {
                                            res.end();
                                            return;
                                        }
                                        res.end(payload);
                                    });
                                }
                            }
                        ]
                    }
                });
            },
            'astro:build:done': ({ dir }) => {
                emitThemeFavicons(fileURLToPath(dir));
            }
        }
    };
}

export default dychenTheme;
