import { PrismaClient } from '@prisma/client'
import { runtimeLog } from '@/lib/runtime-supervisor'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query', 'error', 'warn'],
  })

// ── Prisma Stability Guard ───────────────────────────────────
// Catches internal Prisma engine errors that could crash the process.

db.$on('error', (e: Error) => {
  runtimeLog('error', `Prisma engine error: ${e.message}`, { component: 'Prisma' })
})

// Graceful disconnect on shutdown
if (typeof process !== 'undefined') {
  process.on('beforeExit', async () => {
    try {
      await db.$disconnect()
    } catch {
      // Best-effort disconnect
    }
  })
}

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
