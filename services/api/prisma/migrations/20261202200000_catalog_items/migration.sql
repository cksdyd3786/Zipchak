-- CreateTable
CREATE TABLE "catalog_items" (
    "item_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "depth" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "catalog_items_pkey" PRIMARY KEY ("item_id")
);

-- CreateIndex
CREATE INDEX "catalog_items_status_category_idx" ON "catalog_items"("status", "category");
