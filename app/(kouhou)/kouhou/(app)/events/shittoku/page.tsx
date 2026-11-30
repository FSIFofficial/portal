import { Suspense } from 'react'
import { ShittokuEpisodeRoute } from '@/components/kouhou/shittoku/episode-screen'

export const metadata = { title: '宇宙知っトク' }

export default function Page() {
  return (
    <Suspense>
      <ShittokuEpisodeRoute />
    </Suspense>
  )
}
