import "./erp-theme.css";
import Link from "next/link";
export default function L({ children, modal }: { children: React.ReactNode; modal: React.ReactNode }) {
  return <html><body className="erp"><nav><Link id="nav-other" href="/other">다른메뉴</Link></nav>{children}<div id="slot">{modal}</div></body></html>;
}
