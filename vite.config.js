import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // bibliotecas grandes em arquivos separados (melhor cache no navegador)
        manualChunks: {
          supabase: ['@supabase/supabase-js'],
          graficos: ['chart.js', 'react-chartjs-2'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
})
