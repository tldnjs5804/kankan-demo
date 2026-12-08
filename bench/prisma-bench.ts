import { PrismaClient } from './generated/client'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
const mk = () => new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: 'file:./p.db' }) })
async function main() {
  const a = mk(), b = mk()
  await a.slotHold.deleteMany(); await a.offer.deleteMany()
  const N = 2000
  await a.offer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: i, status: 'PENDING' })) })
  const accept = async (c: PrismaClient, id: number, room: number, slot: number) => {
    try { await c.$transaction(async tx => {
      const u = await tx.offer.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'ACCEPTED' } })
      if (u.count !== 1) throw new Error('taken')
      await tx.slotHold.create({ data: { room, slot, rid: id } })
    }); return true } catch { return false }
  }
  const t = performance.now()
  for (let i = 0; i < N; i++) await accept(a, i, i % 3, i)
  const ms = performance.now() - t
  await a.offer.createMany({ data: [{ id: 90001, status: 'PENDING' }, { id: 90002, status: 'PENDING' }] })
  const race = await Promise.all([accept(a, 90001, 9, 1), accept(b, 90002, 9, 1)])
  const re = await accept(b, 90001, 9, 2)
  console.log(JSON.stringify({ kind: 'prisma', txPerSec: Math.round(N / (ms / 1000)), msTotal: Math.round(ms), raceSameSlot: race, reacceptSameOffer: re }))
  await a.$disconnect(); await b.$disconnect()
}
main()
