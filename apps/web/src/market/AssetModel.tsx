// M3-5 상품 .glb 모델. 주소가 없거나 로딩에 실패하면 반투명 박스로 대신한다.
import { useGLTF } from '@react-three/drei'
import { Component, Suspense, type ReactNode } from 'react'

class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function Gltf({ url }: { url: string }) {
  const { scene } = useGLTF(url)
  // 같은 모델을 여러 개 놓을 수 있게 복제 (원점 = 바닥면 중심, 단위 m — catalog asset.originAtFootprintCenter)
  return <primitive object={scene.clone()} />
}

/** url이 있으면 모델, 없거나 실패하면 fallback(반투명 박스) */
export function AssetModel({ url, fallback }: { url: string | null; fallback: ReactNode }) {
  if (!url) return <>{fallback}</>
  return (
    <LoadBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Gltf url={url} />
      </Suspense>
    </LoadBoundary>
  )
}
