# syntax=docker/dockerfile:1
# 집착 REST API (services/api) 프로덕션 이미지.
#
# 빌드 컨텍스트는 **저장소 루트**다 — 서버가 packages/schema(스키마·템플릿·카탈로그 fixture)를 읽기 때문.
#   docker build -f services/api/Dockerfile -t zipchak-api .
# 시작하면 DATABASE_URL 이 있을 때 prisma migrate deploy 후 서버를 띄운다 (scripts/start.mjs). 시드는 자동으로 돌리지 않는다.
# .env 는 이미지에 넣지 않는다 — 환경변수는 호스팅(Render) 설정이나 docker run --env-file 로 준다.

ARG NODE_IMAGE=node:20-bookworm-slim

# ── 1. 빌드: 전체 의존성 + prisma generate + tsc ──
FROM ${NODE_IMAGE} AS build
# Prisma 엔진이 openssl 을 찾는다
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/services/api
COPY services/api/package.json services/api/package-lock.json ./
# postinstall = prisma generate 이므로 스키마를 먼저 넣는다
COPY services/api/prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY services/api/tsconfig.json ./
COPY services/api/src ./src
RUN npm run build

# ── 2. 실행: 운영 의존성(+ prisma CLI) + dist ──
FROM ${NODE_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app/services/api
COPY services/api/package.json services/api/package-lock.json ./
COPY services/api/prisma ./prisma
# --omit=dev 이어도 prisma(CLI)는 dependencies 라 설치되고, postinstall 의 prisma generate 가 이 이미지용 클라이언트를 만든다
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY services/api/scripts ./scripts
COPY --from=build /app/services/api/dist ./dist
# paths.ts: dist 에서 세 단계 위(/app)가 저장소 루트 → /app/packages/schema
COPY packages/schema/room.schema.json packages/schema/market-furniture-item.schema.json packages/schema/furniture-layout.schema.json /app/packages/schema/
COPY packages/schema/fixtures /app/packages/schema/fixtures

USER node
# Render 는 PORT 를 넣어 준다 (config.ts 가 읽음). 기본 4000
EXPOSE 4000
CMD ["node", "scripts/start.mjs"]
