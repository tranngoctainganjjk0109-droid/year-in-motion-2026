# 2026: Our Year in Motion

A cozy, shared 2026 life wrap-up and 2027 reflection space. Look back on work projects, everyday life, and the fun details worth keeping. Built with Vite, React, TypeScript, and Tailwind CSS v4 using the pastel-blue design tokens.

## Start locally

1. Install dependencies with `npm install`.
2. Start the dev server with `npm run dev`.
3. Open the printed local URL. A room code is generated automatically; copy the invite link to share it.

## Desktop app for macOS

- Build a macOS installer with `npm run desktop:build`; the DMG will be written to `release/`.
- For Supabase room sync in a packaged desktop build, configure `.env` before building so Vite embeds the project URL and anon key. Set `VITE_PUBLIC_APP_URL` to your deployed web app URL so desktop invites copy a link the other device can open; without it, the app copies the room code and explains how to join.
- The generated macOS DMG is unsigned unless you build with an Apple Developer signing identity; macOS may require Control-click → Open on first launch.

The packaged app serves its bundled web UI from a stable localhost origin, keeping browser storage available between launches and allowing Supabase requests without using Electron's Node APIs in the renderer.

The local demo works offline after the app is loaded. `BroadcastChannel` syncs open tabs in the same browser, and `localStorage` keeps a local backup. Use `?room=your-code` to open a specific room. Add the optional Supabase values from `.env.example` to enable realtime sharing and room persistence across devices. See [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

## What’s inside

- Month-by-month Vietnamese reflection prompts with concrete memory hints, one monthly re-draw, notes, independent two-person career/life check-ins, tags, and lockable chapters.
- Paste, drop, or select images; choose a month photo, a draggable custom sticker, or a tag thumbnail. Images are resized to 1400px and WebP-compressed in the browser.
- A score timeline, year collage, and PNG export for the 2026 reveal.
- A three-card 2027 tarot reflection about work, energy, and joy, with practical micro-dares and a shared Keep / Drop / Try board.
- JSON room backup and restore.

## Scripts

- `npm run dev` — start Vite.
- `npm run build` — type-check and create the production build in `dist/`.
- `npm run preview` — preview the production build.
- `npm run desktop:build` — produce the macOS DMG installer.

No account is required. Anyone with the room link can contribute, so avoid adding sensitive notes or media.