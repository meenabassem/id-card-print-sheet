import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Identifies this build. In GitHub Actions it is the commit; locally, the build time.
const buildId = process.env.GITHUB_SHA?.slice(0, 12) ?? new Date().toISOString()

/**
 * Emits `version.json` next to index.html. The app fetches it with caching disabled to notice
 * when a newer build has been deployed (see src/lib/updates.ts).
 */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ buildId }) })
    },
  }
}

// `base: './'` keeps asset paths relative so the build works on GitHub Pages
// (served from /<repo>/) as well as Firebase Hosting (served from /).
export default defineConfig({
  base: './',
  plugins: [react(), versionFile()],
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
  },
  build: {
    // OpenCV.js is a single ~13 MB file, loaded lazily only for auto-detect.
    chunkSizeWarningLimit: 16000,
  },
})
