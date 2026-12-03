import { setSession, useSession } from '../lib/session'

export function AccountButton({ onLogin }: { onLogin: () => void }) {
  const session = useSession()
  const style: React.CSSProperties = {
    padding: '6px 10px', borderRadius: 6, border: '1px solid #555', cursor: 'pointer', background: '#26272d', color: '#ccc', fontSize: 12,
  }
  if (!session) {
    return <button style={style} onClick={onLogin}>로그인</button>
  }
  return (
    <button style={style} title="로그아웃" onClick={() => setSession(null)}>
      👤 {session.displayName || '로그인됨'} · 로그아웃
    </button>
  )
}
