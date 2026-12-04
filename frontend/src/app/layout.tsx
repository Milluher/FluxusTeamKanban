import './globals.css'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'FluxusTeam Kanban',
  description: 'Multi-user Kanban board',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="bg-white text-ink min-h-screen antialiased">{children}</body>
    </html>
  )
}
