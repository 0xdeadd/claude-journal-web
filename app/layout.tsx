import type { Metadata } from "next"
import "./globals.css"

export const metadata: Metadata = {
  title: "journal",
  description: "Personal journal and therapy. Local, private, on your Claude Code subscription.",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
