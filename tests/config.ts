import type { Config } from '../src/server/config.ts'

export const testConfig: Config = {
  port: 4317, claudeDir: '/x/.claude', dataDir: '/x/data',
  repos: [
    { name: 'ever-admin', path: '/x/ever-admin', liaisonAgent: 'ever-admin-liaison' },
    { name: 'ever-news', path: '/x/ever-news', liaisonAgent: 'ever-news-liaison' },
  ],
  people: [
    { id: 'admin-worker', repo: 'ever-admin', role: 'worker', name: 'Alex W Admin', photo: '/faces/alex.jpg' },
    { id: 'admin-liaison', repo: 'ever-admin', role: 'liaison', name: 'Robin L Admin', photo: '/faces/robin.jpg' },
    { id: 'news-liaison', repo: 'ever-news', role: 'liaison', name: 'Nora L News', photo: '/faces/nora.jpg' },
    { id: 'news-worker', repo: 'ever-news', role: 'worker', name: 'Sam W News', photo: '/faces/sam.jpg' },
  ],
}
