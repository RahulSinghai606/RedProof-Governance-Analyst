// Landing page placeholder (replaced by the landing build).
import Link from "next/link";
export default function Landing() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <Link href="/login" className="btn btn-primary">Sign in</Link>
    </main>
  );
}
