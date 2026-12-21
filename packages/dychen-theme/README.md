# @harrinive/dychen-theme

Shared Teahouse theme package for `dychen.net`, `surveys.dychen.net`, and `cycloud.dychen.net`.

## Contents

- Tailwind v4 theme tokens, typography utilities, status badges, and self-hosted Fontsource fonts (`./styles/base.css`).
- Astro integration that serves and emits shared favicons (`./integration`).
- Astro components for head bootstrap, 3-state theme toggle, and `sunlit-monstera` background canvas (`./components/*`).
- Client runtimes for the 3-state theme toggle (`./runtime/theme-toggle`) and desktop scroll shell (`./runtime/scroll-shell`).
- Tree-shakeable `sunlit-monstera` background runner (`./background/sunlit-monstera`), sunlight optics modules (`./background/sunlight`), and shared animation loop helpers (`./background/core`).

## Setup in an Astro app

Add the integration in `astro.config.mjs`:

```js
import { defineConfig } from 'astro/config';
import { dychenTheme } from '@harrinive/dychen-theme/integration';

export default defineConfig({
	integrations: [dychenTheme()]
});
```

Import the base stylesheet in your app CSS:

```css
@import '@harrinive/dychen-theme/styles/base.css';
```

Render the shared head, background, and theme toggle in your layout:

```astro
---
import ThemeHead from '@harrinive/dychen-theme/components/ThemeHead.astro';
import BackgroundCanvas from '@harrinive/dychen-theme/components/BackgroundCanvas.astro';
import ThemeToggle from '@harrinive/dychen-theme/components/ThemeToggle.astro';
---

<html lang="en" class="bg-main bg-scroll-shell antialiased">
	<head>
		<ThemeHead title="Example" />
	</head>
	<body class="text-main font-serif">
		<BackgroundCanvas persist />
		<div id="page-scroll" tabindex="-1">
			<div class="page-frame flex min-h-screen flex-col">
				<ThemeToggle id="theme-toggle" />
				<slot />
			</div>
		</div>
	</body>
</html>
```

## Subpath exports

| Subpath | Purpose |
|---------|---------|
| `.` | Integration, theme-toggle runtime, scroll-shell runtime, and Monstera runner |
| `./integration` | `dychenTheme()` Astro integration plus `emitThemeFavicons` and `resolveThemeFaviconAsset` |
| `./styles/base.css` | Fontsource imports, Tailwind v4 `@theme inline`, Teahouse tokens, and shared utilities |
| `./components/ThemeHead.astro` | Font preloads, favicon links, inline FOUC bootstrap, and runtime init |
| `./components/ThemeToggle.astro` | 16x16 circular 3-state theme toggle button (`en` or `zh` labels) |
| `./components/BackgroundCanvas.astro` | Fixed background canvas stack wired to `ensureMonsteraBackground` |
| `./runtime/theme-toggle` | Pure theme-mode helpers and `initThemeToggle()` |
| `./runtime/scroll-shell` | Desktop `#page-scroll` keyboard and history scroll restoration |
| `./background/sunlit-monstera` | Production singleton runner (`ensureMonsteraBackground`, `stopMonsteraBackground`) |
| `./background/sunlight` | Sunlight projection, optics, breeze, solar transition, and variant builders |
| `./background/core` | Canvas loop, crossfade, palette interpolation, and extensible animation types |
| `./assets/*` | Source mark and generated `favicon.ico`, `site-icon.png`, and `apple-touch-icon.png` |

## Development

```bash
npm install
npm run typecheck
npm test
```

Regenerate favicon files from `assets/icon-source.png` (requires `sharp` and `to-ico`):

```bash
npm run build:icons
```
