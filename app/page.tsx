import { AuthGate } from "@/components/AuthGate";
import { Console } from "@/components/Console";
import { Header } from "@/components/Header";

export default function HomePage() {
  return (
    <>
      <Header active="console" />
      <main className="shell">
        <AuthGate>
          <Console />
        </AuthGate>
      </main>
    </>
  );
}
