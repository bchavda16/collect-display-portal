import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import prisma from "@/lib/prisma"

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user || (session.user as any).role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  try {
    const zeroStock = await prisma.product.findMany({
      where: { stockUnits: 0 },
      select: { id: true }
    })
    const ids = zeroStock.map(p => p.id)
    await prisma.productImage.deleteMany({ where: { productId: { in: ids } } })
    await prisma.savedBasketItem.deleteMany({ where: { productId: { in: ids } } })
    const { count } = await prisma.product.deleteMany({ where: { id: { in: ids } } })
    return NextResponse.json({ success: true, deleted: count })
  } catch (e) {
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}
