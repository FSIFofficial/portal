import { Suspense } from 'react'
import { EventsScreen } from '@/components/kouhou/screens/events-screen'

export const metadata = { title: 'イベント' }

export default function Page() {
  return (
    <Suspense>
      <EventsScreen />
    </Suspense>
  )
}
