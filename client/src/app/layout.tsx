import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PrintFlow — Online Document Printing & Order Management',
  description:
    'Upload PDF documents, choose printing preferences, receive verified shop quotations, pay online, and track pickup readiness.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
