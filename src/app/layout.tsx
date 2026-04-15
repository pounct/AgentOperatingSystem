import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Phoenix Agent OS",
  description:
    "Self-healing LLM Gateway + Agent Execution Platform. Intelligent provider routing, circuit breakers, adaptive policies, failure intelligence, and 22+ real-time monitoring views.",
  keywords: [
    "Phoenix",
    "Agent OS",
    "LLM Gateway",
    "AI",
    "Agent Execution",
    "Self-healing",
    "Circuit Breaker",
    "Provider Routing",
    "Failure Intelligence",
    "Signal Layer",
    "Runtime Observability",
  ],
  authors: [{ name: "Phoenix Team" }],
  icons: {
    icon: "/phoenix-logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
