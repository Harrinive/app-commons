#!/usr/bin/env node
/**
 * Build favicon assets from assets/icon-source.png (single source of truth).
 * Run: npm run build:icons (requires optional sharp and to-ico packages).
 */
import sharp from 'sharp';
import toIco from 'to-ico';
import { unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'assets');
const source = path.join(assetsDir, 'icon-source.png');
const faviconSize = 32;
const touchSize = 180;
const touchPad = 30;
const touchBg = { r: 247, g: 243, b: 238, alpha: 255 }; // --bg-main

const trimmed = await sharp(source).trim({ threshold: 1 }).png().toBuffer();

const faviconPng = await sharp(trimmed)
    .resize(faviconSize, faviconSize, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png()
    .toBuffer();

const siteIconPath = path.join(assetsDir, 'site-icon.png');
await sharp(faviconPng).toFile(siteIconPath);

// Safari probes /favicon.ico automatically; keep in sync with site-icon.png.
const resizeFavicon = (size) =>
    sharp(trimmed)
        .resize(size, size, {
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toBuffer();

const faviconIco = await toIco([await resizeFavicon(16), await resizeFavicon(32)]);
writeFileSync(path.join(assetsDir, 'favicon.ico'), faviconIco);

try {
    unlinkSync(path.join(assetsDir, 'favicon.png'));
} catch {
    /* legacy file */
}

const markSize = touchSize - touchPad * 2;
await sharp(trimmed)
    .resize(markSize, markSize, { fit: 'inside', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
        top: touchPad,
        bottom: touchPad,
        left: touchPad,
        right: touchPad,
        background: touchBg
    })
    .resize(touchSize, touchSize, { fit: 'cover' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(assetsDir, 'apple-touch-icon.png'));

console.log('Built assets/site-icon.png, assets/favicon.ico, assets/apple-touch-icon.png from assets/icon-source.png');
