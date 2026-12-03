// 주인 로그인 (M0-1). POST /auth/login → JWT 를 localStorage 에 둔다.
// 개발 서버는 ALLOW_DEMO_AUTH=true 라서 "demo" 같은 아무 Bearer 도 받아 준다 (iOS 업로드와 같은 사용자로 맞추려면 같은 값을 쓴다).
import { useSyncExternalStore } from 'react'

const KEY = 'zipchak_access_token'
const NAME_KEY = 'zipchak_display_name'
const listeners = new Set<() => void>()

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export interface Session {
  token: string
  displayName: string
}

let cache: Session | null = null
let cacheKey = ''
function snapshot(): Session | null {
  const token = read(KEY)
  const name = read(NAME_KEY) ?? ''
  const k = `${token}|${name}`
  if (k !== cacheKey) {
    cacheKey = k
    cache = token ? { token, displayName: name } : null
  }
  return cache
}

export function setSession(s: Session | null) {
  try {
    if (s) {
      localStorage.setItem(KEY, s.token)
      localStorage.setItem(NAME_KEY, s.displayName)
    } else {
      localStorage.removeItem(KEY)
      localStorage.removeItem(NAME_KEY)
    }
  } catch {
    /* 저장소를 못 쓰는 브라우저: 새로고침하면 다시 로그인 */
  }
  listeners.forEach((l) => l())
}

export function useSession(): Session | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    snapshot,
    () => null,
  )
}
