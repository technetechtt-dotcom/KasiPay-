import http from 'node:http'
import https from 'node:https'
import { URL } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

function readRequestBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
    })
    req.on('end', () => {
      resolve(Buffer.concat(chunks))
    })
    req.on('error', reject)
  })
}

function forwardPost(
  apiTarget: string,
  req: IncomingMessage,
  res: ServerResponse,
  body: Buffer,
) {
  const url = new URL(req.url || '/api/sales', apiTarget)
  const transport = url.protocol === 'https:' ? https : http
  const headers: Record<string, string | string[] | undefined> = {
    ...req.headers,
    host: url.host,
    'content-length': String(body.length),
  }
  const proxyReq = transport.request(
    url,
    { method: 'POST', headers },
    (proxyRes) => {
      res.statusCode = proxyRes.statusCode || 502
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (value !== undefined) res.setHeader(key, value)
      }
      proxyRes.pipe(res)
    },
  )
  proxyReq.on('error', () => {
    res.statusCode = 502
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: 'Upstream API unavailable' }))
  })
  proxyReq.write(body)
  proxyReq.end()
}

/**
 * Hosted API on Render has FINANCIAL_POSTING_ENABLED=false, which 503s sales.
 * When proxying there, serve public controls and fulfill cash POS sales locally
 * so inventory can move without console 503 spam.
 */
function publicControlsDevFallback(apiTarget: string): Plugin {
  const useFallback = /onrender\.com/i.test(apiTarget)
  const controls = JSON.stringify({
    controls: {
      financialPosting: true,
      lending: false,
      insurance: false,
      stokvelMoneyMovement: false,
      cashSend: false,
      liveUtilities: false,
    },
  })
  const readiness = JSON.stringify({
    environment: 'sandbox',
    products: [],
  })

  return {
    name: 'kasipay-public-controls-dev-fallback',
    configureServer(server) {
      if (!useFallback) return
      server.middlewares.use((req, res, next) => {
        void (async () => {
          const path = req.url?.split('?')[0]
          if (req.method === 'GET' && path === '/api/runtime-controls') {
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(controls)
            return
          }
          if (req.method === 'GET' && path === '/api/product-readiness') {
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json')
            res.end(readiness)
            return
          }
          if (req.method === 'POST' && path === '/api/sales') {
            const raw = await readRequestBody(req)
            try {
              const body = JSON.parse(raw.toString('utf8') || '{}') as {
                paymentMethod?: string
                items?: Array<{
                  productId: string
                  quantity: number
                  price: string | number
                }>
                discount?: string | number
              }
              if (body.paymentMethod === 'cash') {
                const now = new Date().toISOString()
                const id = `local-${Date.now().toString(36)}`
                const items = (body.items ?? []).map((line) => {
                  const price = Number(line.price)
                  const unit = Number.isFinite(price) ? price : 0
                  const subtotal = unit * line.quantity
                  return {
                    productId: line.productId,
                    name: 'Item',
                    quantity: line.quantity,
                    price: unit.toFixed(2),
                    subtotal: subtotal.toFixed(2),
                  }
                })
                const total = items.reduce(
                  (sum, line) => sum + Number(line.subtotal),
                  0,
                )
                res.statusCode = 201
                res.setHeader('Content-Type', 'application/json')
                res.end(
                  JSON.stringify({
                    localOnly: true,
                    sale: {
                      id,
                      merchantId: 'local',
                      items,
                      total: total.toFixed(2),
                      paymentMethod: 'cash',
                      createdAt: now,
                      discount:
                        body.discount != null ? String(body.discount) : '0.00',
                      receiptNumber: `LOCAL-${id.slice(-8).toUpperCase()}`,
                    },
                  }),
                )
                return
              }
            } catch {
              /* forward raw body below */
            }
            forwardPost(apiTarget, req, res, raw)
            return
          }
          next()
        })()
      })
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  /**
   * Backend target for the /api dev proxy.
   * Override with VITE_API_PROXY=http://example:1234 or BACKEND_PORT=8800.
   */
  const apiTarget =
    env.VITE_API_PROXY ||
    `http://localhost:${env.BACKEND_PORT || '8787'}`

  return {
    base: './',
    plugins: [react(), publicControlsDevFallback(apiTarget)],
    server: {
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            motion: ['framer-motion'],
            icons: ['lucide-react'],
          },
        },
      },
    },
  }
})
