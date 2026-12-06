import type { MetadataRoute } from 'next';

/**
 * The app as installed on a phone ("Add to Home Screen") and as packaged for
 * Google Play / the App Store (same name, icons and colours). The id stays
 * '/count' so phones that installed it earlier keep the same app.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Inverse — ინვენტარიზაცია',
    short_name: 'Inverse',
    description: 'მარაგების, ძირითადი საშუალებების და ვადების ინვენტარიზაცია ტელეფონით',
    id: '/count',
    start_url: '/count',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#1f7a4d',
    categories: ['business', 'productivity'],
    lang: 'ka',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
