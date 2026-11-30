// Public landing page for RedProof Voice. Sections live in components/landing.
import { Feature } from "@/components/landing/Feature";
import { Governance } from "@/components/landing/Governance";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { Nav } from "@/components/landing/Nav";
import { Closing, GeminiSection, Pricing, Problem } from "@/components/landing/Sections";
import "@/components/landing/landing.css";

export default function Landing() {
  return (
    <div className="lp" data-theme="light">
      <Nav />
      <main>
        <Hero />
        <Problem />
        <HowItWorks />
        <Feature />
        <Governance />
        <GeminiSection />
        <Pricing />
        <Closing />
      </main>
    </div>
  );
}
