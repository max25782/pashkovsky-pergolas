import './globals.css'
import type { Metadata } from 'next'
import Script from 'next/script'
import { Providers } from '@/components/providers'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_CRM_URL || 'http://localhost:3001'),
  title: {
    default: 'AluminCRM - CRM для строительных компаний',
    template: '%s | AluminCRM',
  },
  description: 'Управляйте сделками, клиентами и проектами по алюминиевым конструкциям',
  applicationName: 'AluminCRM',
  keywords: ['CRM', 'pergola', 'aluminum', 'construction', 'алюминий', 'пергола'],
  robots: {
    index: false,
    follow: false,
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="he" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="icon" href="/logo-icon.svg" type="image/svg+xml" />
      </head>
      <body className="antialiased bg-neutral-50 dark:bg-neutral-900" suppressHydrationWarning>
        {/* beforeInteractive: same timing as inline IIFE, but matches server/client tree for hydration */}
        <Script
          id="crm-theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `!function(){try{var d=document.documentElement,c=d.classList;c.remove('light','dark');var e=localStorage.getItem('theme');var p=e==='auto'||e==='system'?'system':(e==='light'||e==='dark'?e:'dark');var r=p==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;c.add(r);d.style.colorScheme=r;}catch(t){}}();`,
          }}
        />
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  )
}
