# Lookout Documentation Site

Documentation site for [Lookout](https://github.com/TheRohit/lookout), built with Next.js and Fumadocs.

## Development

```bash
bun install
bun run dev
```

Open `http://localhost:3000/` in your browser.

## Production build

```bash
bun run build
bun run start
```

## Type check

```bash
bun run types:check
```

## Content

Documentation pages live in `content/docs/` (ordered via `content/docs/meta.json`). Dashboard screenshots are served from `public/screens/`.

## UI components

The docs app uses shadcn with the Base UI Nova preset. Run `bunx shadcn add <component>` in this directory to add a component to `components/ui/`. The shared colors in `styles/shadcn.css` follow the docs theme. Keep page-specific typography and layout in the route.

## Check downloads locally

The download page reads the same per-platform versions as the phone. See [mobile releases](../mobile/RELEASE.md) for approval and verification. For a local preview, put the files to test in the ignored `public/mobile/builds/` directory. Use `Lookout.ipa` or `Lookout.apk`, a plain `VERSION` file such as `0.1.0`, and `SHA256SUMS` generated in that directory with `shasum -a 256 Lookout.ipa` (include the APK if present). Run `bun run dev` for staging. Local files take precedence in development only and are served publicly by the local site. Exclude the staging directory from any deployment.
