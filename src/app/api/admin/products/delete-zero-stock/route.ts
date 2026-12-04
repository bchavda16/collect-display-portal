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

    // Find which have order history
    const withOrders = await prisma.orderItem.findMany({
      where: { productId: { in: ids } },
      select: { productId: true },
      distinct: ["productId"]
    })
    const withOrderIds = new Set(withOrders.map(o => o.productId))
    const hardDeleteIds = ids.filter(id => !withOrderIds.has(id))
    const softDeleteIds = ids.filter(id => withOrderIds.has(id))

    // Hard delete products with no orders
    if (hardDeleteIds.length > 0) {
      await prisma.productImage.deleteMany({ where: { productId: { in: hardDeleteIds } } })
      await prisma.savedBasketItem.deleteMany({ where: { productId: { in: hardDeleteIds } } })
      await prisma.productOffer.deleteMany({ where: { productId: { in: hardDeleteIds } } })
      await prisma.product.deleteMany({ where: { id: { in: hardDeleteIds } } })
    }

    // Soft delete products with order history
    if (softDeleteIds.length > 0) {
      await prisma.product.updateMany({
        where: { id: { in: softDeleteIds } },
        data: { status: "DISCONTINUED" }
      })
    }

    return NextResponse.json({
      success: true,
      deleted: hardDeleteIds.length,
      discontinued: softDeleteIds.length
    })
  } catch (e) {
    console.error("[DELETE /api/admin/products/delete-zero-stock]", e)
    return NextResponse.json({ error: "Failed" }, { status: 500 })
  }
}
