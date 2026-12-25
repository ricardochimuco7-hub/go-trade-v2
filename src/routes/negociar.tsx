import { createFileRoute } from '@tanstack/react-router'
import { Dashboard } from './index'

export const Route = createFileRoute('/negociar')({ component: Dashboard })
