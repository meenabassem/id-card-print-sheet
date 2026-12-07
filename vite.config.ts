import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// `base: './'` keeps asset paths relative so the build works on GitHub Pages
// (served from /<repo>/) as well as Firebase Hosting (served from /).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // OpenCV.js is a single ~13 MB file, loaded lazily only for auto-detect.
    chunkSizeWarningLimit: 16000,
  },
})
