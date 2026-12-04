import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import prisma from "@/lib/prisma"

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user || (session.user as any).role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const body = await req.json()
    const { rows, preview } = body

    if (!rows || !Array.isArray(rows)) {
      return NextResponse.json({ error: "No rows provided" }, { status: 400 })
    }

    const results = { valid: 0, invalid: 0, errors: [] as string[] }

    for (const row of rows) {
      if (!row.sku || !row.name || !row.unit_cost || !row.cdu_size || !row.rrp) {
        results.invalid++
        results.errors.push(`Row ${row._rowNum ?? "?"}: Missing required fields`)
      } else {
        results.valid++
      }
    }

    if (preview) return NextResponse.json({ preview: true, ...results })

    const validRows = rows.filter(r => r.sku && r.name && r.unit_cost && r.cdu_size && r.rrp)

    // Step 1: collect unique brand names
    const brandNames = [...new Set(validRows.map(r => r.brand).filter(Boolean))] as string[]

    // Step 2: upsert all brands in parallel
    const brandMap: Record<string, string> = {}
    await Promise.all(brandNames.map(async name => {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      const brand = await prisma.brand.upsert({
        where: { slug },
        update: { name },
        create: { name, slug },
      })
      brandMap[name] = brand.id
    }))

    // Fallback brand if none provided
    let fallbackBrandId: string | null = null
    const getFallback = async () => {
      if (!fallbackBrandId) {
        const b = await prisma.brand.findFirst({ orderBy: { createdAt: "asc" } })
        fallbackBrandId = b!.id
      }
      return fallbackBrandId
    }

    // Step 3: get all existing SKUs in one query
    const skus = validRows.map(r => r.sku)
    const existing = await prisma.product.findMany({
      where: { sku: { in: skus } },
      select: { sku: true }
    })
    const existingSkus = new Set(existing.map(p => p.sku))

    const toCreate = validRows.filter(r => !existingSkus.has(r.sku))
    const toUpdate = validRows.filter(r => existingSkus.has(r.sku))

    // Step 4: bulk create new products
    if (toCreate.length > 0) {
      const fallback = await getFallback()
      await prisma.product.createMany({
        data: toCreate.map(row => ({
          sku: row.sku,
          name: row.name,
          description: row.description ?? null,
          brandId: (row.brand && brandMap[row.brand]) ? brandMap[row.brand] : fallback,
          productType: row.type?.toUpperCase().replace(/\s+/g, "_") ?? "BLIND_BOX",
          unitCostPence: Math.round(parseFloat(row.unit_cost) * 100),
          cduSize: parseInt(row.cdu_size ?? "6"),
          rrpPence: Math.round(parseFloat(row.rrp) * 100),
          stockUnits: parseInt(row.stock ?? "0"),
          badges: [],
        })),
        skipDuplicates: true,
      })
    }

    // Step 5: batch update existing products in parallel (chunks of 20)
    const chunkSize = 20
    for (let i = 0; i < toUpdate.length; i += chunkSize) {
      const chunk = toUpdate.slice(i, i + chunkSize)
      await Promise.all(chunk.map(row =>
        prisma.product.update({
          where: { sku: row.sku },
          data: {
            name: row.name,
            unitCostPence: Math.round(parseFloat(row.unit_cost) * 100),
            rrpPence: Math.round(parseFloat(row.rrp) * 100),
            stockUnits: parseInt(row.stock ?? "0"),
            cduSize: parseInt(row.cdu_size ?? "6"),
          },
        })
      ))
    }

    const imported = toCreate.length + toUpdate.length
    return NextResponse.json({ success: true, imported, created: toCreate.length, updated: toUpdate.length, ...results })

  } catch (error) {
    console.error("[POST /api/imports]", error)
    return NextResponse.json({ error: "Import failed" }, { status: 500 })
  }
}
