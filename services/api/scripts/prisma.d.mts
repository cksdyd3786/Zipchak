// scripts/prisma.mjs 타입 선언 (테스트 globalSetup 이 불러온다)
export function withConnectTimeout(url: string | undefined, seconds?: number): string | undefined;
export function prismaEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function runPrisma(args: string[], env?: NodeJS.ProcessEnv, options?: { quiet?: boolean }): { status: number; output: string };
