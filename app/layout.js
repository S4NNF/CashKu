import { Roboto } from 'next/font/google';
import './globals.css';
const font = Roboto({ subsets: ['latin'], weight: ['400', '500', '700', '900'] });
export const metadata = { title: 'Cashku – Catat uang, putuskan lebih tenang' };
export default function RootLayout({ children }) {
  return (<html lang="id"><body className={font.className}>{children}</body></html>);
}
