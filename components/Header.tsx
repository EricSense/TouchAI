import Link from "next/link";
import { Mark } from "./Mark";

export function Header({ active }: { active: "console" | "protocol" | "developers" }) {
  return (
    <header className="site-header">
      <Link href="/" className="brand">
        <Mark />
        <span className="wordmark">TouchAI</span>
      </Link>
      <nav className="site-nav" aria-label="Primary">
        <Link href="/" aria-current={active === "console" ? "page" : undefined}>
          Gateway
        </Link>
        <Link
          href="/protocol"
          aria-current={active === "protocol" ? "page" : undefined}
        >
          Protocol
        </Link>
        <Link
          href="/developers"
          aria-current={active === "developers" ? "page" : undefined}
        >
          Developers
        </Link>
      </nav>
    </header>
  );
}
