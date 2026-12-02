// 로그인 사용자 저장소 (M0-1). 메모리 구현은 여기, Prisma 구현은 users.prisma.ts. 고르는 곳은 db.ts 한 군데.
export interface UserRecord {
  userId: string;
  /** 소문자로 정규화한 이메일 */
  email: string;
  passwordHash: string;
  displayName: string;
  /** ISO 8601 UTC */
  createdAt: string;
}

export interface UserStore {
  findByEmail(email: string): Promise<UserRecord | undefined>;
  /** 같은 이메일이 이미 있으면 새로 만들지 않고 저장된 사용자를 돌려준다 (동시 첫 로그인 대비) */
  createIfAbsent(user: UserRecord): Promise<UserRecord>;
}

export class MemoryUserStore implements UserStore {
  private byEmail = new Map<string, UserRecord>();

  async findByEmail(email: string) {
    const user = this.byEmail.get(email);
    return user && { ...user };
  }

  async createIfAbsent(user: UserRecord) {
    const existing = this.byEmail.get(user.email);
    if (existing) return { ...existing };
    this.byEmail.set(user.email, { ...user });
    return { ...user };
  }
}
