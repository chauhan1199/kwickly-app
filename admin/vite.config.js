import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Framework code changes rarely; its own chunk stays cached across deploys.
        manualChunks: { vendor: ['react', 'react-dom', 'react-router-dom', 'axios', 'socket.io-client'] }
      }
    }
  },
  server: {
    allowedHosts: ['.monkeycode-ai.live'],
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true
      }
    }
  }
})
