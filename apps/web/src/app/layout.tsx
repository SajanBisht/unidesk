import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "UniDesk — Campus IT Operations",
  description: "University IT service management and asset operations",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning className={`${geist.variable} h-full antialiased`}><head><script dangerouslySetInnerHTML={{ __html: `try{document.documentElement.dataset.theme=localStorage.getItem("unidesk.theme")||"system"}catch{document.documentElement.dataset.theme="system"}` }} /></head><body>{children}</body></html>;
}
