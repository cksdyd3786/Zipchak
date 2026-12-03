import type { ReactNode } from 'react'

export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', display: 'grid', placeItems: 'center', zIndex: 50 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ position: 'relative', width: 'min(440px, calc(100vw - 24px))', maxHeight: 'calc(100vh - 24px)', overflow: 'auto', background: '#16171b', border: '1px solid #333', borderRadius: 12, padding: 20 }}
      >
        <button
          aria-label="닫기"
          onClick={onClose}
          style={{ position: 'absolute', top: 8, right: 8, background: 'none', border: 'none', color: '#aaa', fontSize: 20, cursor: 'pointer' }}
        >
          ×
        </button>
        {children}
      </div>
    </div>
  )
}
