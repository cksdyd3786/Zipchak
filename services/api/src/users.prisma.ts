// Prisma(PostgreSQL) 사용자 저장소 (M0-1). db.ts 가 DATABASE_URL 이 있을 때만 불러온다.
import type { PrismaClient } from "@prisma/client";
import type { UserRecord, UserStore } from "./users.js";

type Row = { userId: string; email: string; passwordHash: string; displayName: string; createdAt: Date };
const toRecord = (row: Row): UserRecord => ({ ...row, createdAt: row.createdAt.toISOString() });

export class PrismaUserStore implements UserStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findByEmail(email: string) {
    const row = await this.prisma.user.findUnique({ where: { email } });
    return row ? toRecord(row) : undefined;
  }

  async findById(userId: string) {
    const row = await this.prisma.user.findUnique({ where: { userId } });
    return row ? toRecord(row) : undefined;
  }

  async createIfAbsent(user: UserRecord) {
    // email unique — 이미 있으면 바꾸지 않고 그대로 돌려준다
    const row = await this.prisma.user.upsert({
      where: { email: user.email },
      update: {},
      create: { ...user, createdAt: new Date(user.createdAt) },
    });
    return toRecord(row);
  }
}
