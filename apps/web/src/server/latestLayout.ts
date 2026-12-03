type Stamped = { updatedAt?: string; createdAt?: string }

/** 서버 초대 규칙과 같게: updatedAt 최신, 같으면 createdAt 최신 (서버 응답에는 두 시간이 있다) */
export function latestLayout<T>(layouts: T[]): T | null {
  const t = (x: T) => x as Stamped
  const sorted = [...layouts].sort(
    (a, b) => (t(b).updatedAt ?? '').localeCompare(t(a).updatedAt ?? '') || (t(b).createdAt ?? '').localeCompare(t(a).createdAt ?? ''),
  )
  return sorted[0] ?? null
}
