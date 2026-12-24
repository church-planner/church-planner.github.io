import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const SUPABASE = 'vjigzlatvnjfwkbxskni.supabase.co'

// The published site only loads its own code and allows Spotify metadata and cover art, and
// Google's animated emoji pictures and GIPHY's search and pictures for the chat stickers.
// (Static hosting cannot send security headers, so the policy is written into the page.)
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.scdn.co https://image-cdn-ak.spotifycdn.com https://image-cdn-fa.spotifycdn.com https://mosaic.scdn.co https://i.ytimg.com https://fonts.gstatic.com/s/e/notoemoji/ https://*.giphy.com",
  "font-src 'self' data:",
  `connect-src 'self' https://${SUPABASE} wss://${SUPABASE} https://accounts.spotify.com/api/token https://api.spotify.com/v1/playlists/ https://api.spotify.com/v1/search https://api.spotify.com/v1/me/playlists https://open.spotify.com/oembed https://api.reccobeats.com/v1/track https://api.reccobeats.com/v1/track/ https://api.giphy.com/v1/`,
  "frame-src https://open.spotify.com https://www.youtube.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  'upgrade-insecure-requests',
].join('; ')

const securityHeaders = (): Plugin => ({
  name: 'security-headers',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
    ),
})

// base './' lets the built site work from any folder on any static host.
export default defineConfig({
  base: './',
  plugins: [react(), securityHeaders()],
})
