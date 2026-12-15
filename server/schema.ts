import { z } from 'zod'

// One collection = one stop at a farm. The id is a UUID generated on the phone,
// so the same record keeps the same id no matter how many times it is sent.
export const collectionSchema = z.object({
  id: z.uuid(),
  producerId: z.string().min(1),
  driverId: z.string().min(1),
  fruit: z.string().min(1).max(60),
  boxes: z.int().min(0).max(10_000),
  weightKg: z.number().min(0).max(100_000),
  notes: z.string().max(500).default(''),
  collectedAt: z.iso.datetime(),
})

export type Collection = z.infer<typeof collectionSchema>

export const pushSchema = z.object({
  collections: z.array(collectionSchema).max(500),
})

export type StoredCollection = Collection & { seq: number; receivedAt: string }
