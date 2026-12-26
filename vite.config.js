// Relative paths let the build run from any folder (itch.io, GitHub Pages, Vercel).
// Link previews need a full image address, so set SITE_URL when building; Vercel provides its own.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.SITE_URL ?? (host ? `https://${host}` : '');
export default {
  base: './',
  build: { chunkSizeWarningLimit: 6000 }, // the physics engine is embedded; ~1.8 MB zipped in total
  plugins: [{ name: 'share-url', transformIndexHtml: (html) => html.replace(/content="[^"]*share\.jpg"/, `content="${site.replace(/\/$/, '')}/share.jpg"`) }],
};
