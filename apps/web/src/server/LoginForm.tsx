// M0-1 주인 로그인. 이메일·비밀번호 → POST /auth/login (처음이면 자동 가입).
// 개발 서버(ALLOW_DEMO_AUTH)에서는 iOS 앱에 넣은 토큰(예: demo)을 그대로 써도 된다 → 같은 사람으로 인식돼 iOS 에서 올린 방이 보인다.
import { useState, type FormEvent } from 'react'
import { login } from '../lib/serverApi'
import { setSession } from '../lib/session'

const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', marginTop: 4, borderRadius: 6,
  border: '1px solid #555', background: '#1b1c21', color: '#eee',
}
const button: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: '#2f6fed', color: '#fff',
}

export function LoginForm({ message }: { message?: string }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [token, setToken] = useState('demo')
  const [showToken, setShowToken] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const res = await login(email.trim(), password)
      setSession({ token: res.accessToken, displayName: res.user.displayName })
    } catch (err) {
      setError(err instanceof Error ? err.message : '로그인 실패')
    } finally {
      setPending(false)
    }
  }

  return (
    <div style={{ color: '#eee', fontSize: 14 }}>
      <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>로그인</h2>
      <p style={{ margin: '0 0 12px', color: '#aaa' }}>{message ?? '방을 서버에 저장하고 친구를 초대하려면 로그인하세요. 처음이면 자동으로 가입돼요.'}</p>
      <form onSubmit={submit}>
        <label>
          이메일
          <input style={input} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label style={{ display: 'block', marginTop: 8 }}>
          비밀번호
          <input style={input} type="password" required minLength={8} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" style={{ color: '#ff8a80', margin: '8px 0 0' }}>{error}</p>}
        <button type="submit" style={{ ...button, marginTop: 12 }} disabled={pending}>
          {pending ? '로그인 중…' : '로그인'}
        </button>
      </form>
      <details open={showToken} onToggle={(e) => setShowToken(e.currentTarget.open)} style={{ marginTop: 14, color: '#aaa' }}>
        <summary style={{ cursor: 'pointer' }}>개발용: 토큰으로 계속 (iOS 앱과 같은 토큰)</summary>
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input style={{ ...input, marginTop: 0 }} aria-label="개발용 토큰" value={token} onChange={(e) => setToken(e.target.value)} />
          <button
            type="button"
            style={{ ...button, background: '#444' }}
            disabled={!token.trim()}
            onClick={() => setSession({ token: token.trim(), displayName: token.trim() })}
          >
            계속
          </button>
        </div>
      </details>
    </div>
  )
}
