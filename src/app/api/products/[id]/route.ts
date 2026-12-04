import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import prisma from "@/lib/prisma"

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth()
  if (!session?.user || (session.user as any).role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  try {
    // Check if product has order history
    const orderItems = await prisma.orderItem.count({ where: { productId: params.id } })
    if (orderItems > 0) {
      // Soft delete — mark discontinued instead
      await prisma.product.update({
        where: { id: params.id },
        data: { status: "DISCONTINUED", stockUnits: 0 }
      })
      return NextResponse.json({ success: true, softDeleted: true })
    }
    // Hard delete — no order history
    await prisma.productImage.deleteMany({ where: { productId: params.id } })
    await prisma.savedBasketItem.deleteMany({ where: { productId: params.id } })
    await prisma.productOffer.deleteMany({ where: { productId: params.id } })
    await prisma.product.delete({ where: { id: params.id } })
    return NextResponse.json({ success: true, softDeleted: false })
  } catch (e) {
    console.error("[DELETE /api/products/[id]]", e)
    return NextResponse.json({ error: "Failed to delete" }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth()
  if (!session?.user || (session.user as any).role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  try {
    const data = await req.json()
    const updated = await prisma.product.update({
      where: { id: params.id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.status !== undefined && { status: data.status }),
        ...(data.stockUnits !== undefined && { stockUnits: data.stockUnits }),
        ...(data.unitCostPence !== undefined && { unitCostPence: data.unitCostPence }),
        ...(data.rrpPence !== undefined && { rrpPence: data.rrpPence }),
        ...(data.cduSize !== undefined && { cduSize: data.cduSize }),
      },
    })
    return NextResponse.json({ success: true, data: updated })
  } catch (e) {
    return NextResponse.json({ error: "Failed to update" }, { status: 500 })
  }
}
