-- CreateTable
CREATE TABLE "rooms" (
    "room_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("room_id")
);

-- CreateTable
CREATE TABLE "layouts" (
    "layout_id" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "layouts_pkey" PRIMARY KEY ("layout_id")
);

-- CreateTable
CREATE TABLE "invites" (
    "invite_token" TEXT NOT NULL,
    "room_id" TEXT NOT NULL,
    "layout_id" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invites_pkey" PRIMARY KEY ("invite_token")
);

-- CreateIndex
CREATE INDEX "rooms_owner_id_idx" ON "rooms"("owner_id");

-- CreateIndex
CREATE INDEX "layouts_room_id_idx" ON "layouts"("room_id");

-- CreateIndex
CREATE INDEX "invites_room_id_idx" ON "invites"("room_id");

-- AddForeignKey
ALTER TABLE "layouts" ADD CONSTRAINT "layouts_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("room_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("room_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invites" ADD CONSTRAINT "invites_layout_id_fkey" FOREIGN KEY ("layout_id") REFERENCES "layouts"("layout_id") ON DELETE CASCADE ON UPDATE CASCADE;

