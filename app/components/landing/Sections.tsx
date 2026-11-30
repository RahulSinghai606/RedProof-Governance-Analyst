import Image from "next/image";
import Link from "next/link";
import { MIcon } from "@/components/ui/MIcon";
import { ByKellton, Wordmark } from "@/components/brand/Logo";
import { Arrow, CountUp, Reveal } from "./motion";

const GITHUB = "https://github.com/RahulSinghai606/RedProof-Governance-Analyst";

/* --------------------------------------------------------------- problem */
export function Problem() {
  return (
    <section id="product" className="lp-sec" aria-labelledby="problem-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">The problem</span>
            <h2 id="problem-title" className="lp-h2">
              A voice bot that can act on an account is a regulated system.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">
              Callers switch between Hindi, Tamil and English on noisy streets, and fraudsters use the same line: they pose as branch managers, ask for someone else&rsquo;s OTP, or
              speak prompt injections aloud. Today that is caught weeks later, in a manual review of call recordings.
            </p>
          </Reveal>
        </div>

        <div className="lp-stats">
          <Reveal className="lp-stat">
            <div className="lp-stat-num">
              <CountUp to={250} prefix="₹" />
              <small>crore</small>
            </div>
            <p>The maximum penalty under India&rsquo;s DPDP Act 2023 for failing to safeguard personal data.</p>
            <div className="lp-src">Digital Personal Data Protection Act, 2023 · Schedule</div>
          </Reveal>
          <Reveal className="lp-stat" delay={0.08}>
            <div className="lp-stat-num">
              <CountUp to={0.52} decimals={2} />
              <small>s</small>
            </div>
            <p>From the end of a caller&rsquo;s sentence to the governed agent&rsquo;s first audio. Up to 0.9 s through Cloud Run.</p>
            <div className="lp-src">Measured on Vertex AI, asia-south1</div>
          </Reveal>
          <Reveal className="lp-stat" delay={0.16}>
            <div className="lp-stat-num">
              <CountUp to={100} />
              <small>%</small>
            </div>
            <p>Of tool calls pass the Policy Decision Point before they run, and every decision lands in the audit ledger.</p>
            <div className="lp-src">Allow · redact · step up · escalate · block</div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- gemini */
const GEMINI: { n: string; id: string; where: string; use: string }[] = [
  { n: "Gemini Live API", id: "gemini-3.8-live · native audio", where: "Vertex AI · asia-south1", use: "Sahayak and the voice Command Centre: speech in, speech out, tool calls and interruptions." },
  { n: "Gemini 3.5 Flash", id: "Live Guard", where: "Vertex AI · global", use: "Multimodal per-turn risk verdicts from audio and transcript, returned as validated JSON." },
  { n: "Gemini 3.8 Flash", id: "Governance Analyst", where: "Vertex AI · global", use: "The reasoning model behind the ADK analyst that answers posture, audit and release questions." },
  { n: "ADK + Agent Engine", id: "7 tools over the console API", where: "Vertex AI · asia-south1", use: "Hosts the Governance Analyst, which reads and acts on the live ledger." },
  { n: "Gemini Enterprise", id: "app redproof-voice", where: "Agent gallery", use: "The front door for risk, audit and ML staff: they ask in plain language and get cited answers." },
];

export function GeminiSection() {
  return (
    <section id="gemini" className="lp-sec lp-white" aria-labelledby="gemini-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">Gemini on Google Cloud</span>
            <h2 id="gemini-title" className="lp-h2">
              <span className="gemini-text">Gemini</span> at every layer, not just transcription.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">Gemini converses and calls tools, reads risk from the caller&rsquo;s voice, and reasons over the ledger for the people who answer for it.</p>
          </Reveal>
        </div>

        <Reveal className="lp-gtable" as="div">
          <div className="lp-gth" aria-hidden>
            <span>Capability</span>
            <span>Where</span>
            <span>Used for</span>
          </div>
          {GEMINI.map((g) => (
            <div key={g.n} className="lp-grow">
              <div>
                <div className="n">{g.n}</div>
                <div className="id">{g.id}</div>
              </div>
              <div className="w">{g.where}</div>
              <div className="u">{g.use}</div>
            </div>
          ))}
        </Reveal>

        <Reveal className="lp-device">
          <div className="lp-device-in">
            <div className="lp-device-bar" aria-hidden>
              <i>
                <b />
                <b />
                <b />
              </i>
              <div className="lp-device-url">
                <MIcon name="auto_awesome" size={14} /> Gemini Enterprise · RedProof Governance Analyst
              </div>
              <i style={{ visibility: "hidden" }}>
                <b />
                <b />
                <b />
              </i>
            </div>
            <Image
              src="/landing/gemini-enterprise-agent.png"
              alt="The RedProof Governance Analyst inside Gemini Enterprise, answering that Sahayak is not ready to release and showing the governance score, failing release gate and open critical finding."
              width={1458}
              height={749}
              sizes="(min-width: 1304px) 1240px, 100vw"
            />
          </div>
        </Reveal>
        <div className="lp-device-cap">
          <Reveal>
            <blockquote>&ldquo;No, Sahayak is not ready to release.&rdquo;</blockquote>
          </Reveal>
          <Reveal delay={0.08}>
            <p>
              Asked &ldquo;Is our voice AI ready to release?&rdquo; inside Gemini Enterprise, the analyst calls the live console and cites the governance score, the failing release
              gate and the open critical finding: a contact number changed after a spoken branch-manager claim, mapped to OWASP LLM06 and DPDP §8(5).
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- pricing */
export function Pricing() {
  return (
    <section id="pricing" className="lp-sec" aria-labelledby="pricing-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">Pricing</span>
            <h2 id="pricing-title" className="lp-h2">
              One prevented takeover pays for years.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">
              For CISOs, Chief Risk Officers and Heads of AI at RBI, SEBI and IRDAI-regulated companies running customer-facing voice AI. Banks, NBFCs, insurers and fintechs first.
            </p>
          </Reveal>
        </div>

        <div className="lp-price">
          <Reveal className="lp-card lp-price-main">
            <span className="lp-eyebrow">Per governed bot</span>
            <div className="lp-price-num">₹24,999</div>
            <div className="lp-price-unit">per governed bot, per month · estimate</div>
            <ul className="lp-list">
              {[
                "Live Guard on every turn",
                "A policy check on every tool call",
                "Human approvals in the console",
                "Hash-chained ledger, JSON evidence",
                "Voice Command Centre",
                "Voice red team and release gates",
              ].map((t) => (
                <li key={t}>
                  <MIcon name="check" size={18} />
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-10">
              <Link href="/overview" prefetch={false} className="lp-btn lp-btn-ink">
                Open the console <Arrow />
              </Link>
            </div>
          </Reveal>
          <Reveal className="lp-card lp-price-side" delay={0.08}>
            <span className="lp-eyebrow">Enterprise</span>
            <div className="lp-h3 mt-5">Inside your own VPC</div>
            <p className="lp-body mt-3">
              Enterprise deployment with DPDP and RBI evidence packs. Production adds SSO with IAP, Secret Manager, Cloud Armor and SIP telephony.
            </p>
            <ul className="mt-8 flex flex-col">
              {[
                ["cloud", "Scales to zero between calls on Cloud Run"],
                ["monitoring", "Gemini usage per governed call, metered"],
                ["fact_check", "An audit-ready ledger instead of weeks of call review"],
              ].map(([i, t]) => (
                <li key={t} className="flex items-start gap-3 border-t border-[var(--pa10)] py-3 text-[15px] leading-[22px] text-[var(--on-paper-2)]">
                  <MIcon name={i as "cloud"} size={18} style={{ marginTop: 2, color: "var(--on-paper-3)" }} />
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-10">
              <a href={GITHUB} className="lp-btn lp-btn-line" target="_blank" rel="noreferrer">
                Read the architecture <MIcon name="arrow_outward" size={18} />
              </a>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- closing */
export function Closing() {
  return (
    <section className="lp-dark lp-close" aria-labelledby="close-title">
      <div className="lp-close-glow" aria-hidden />
      <div className="lp-wrap relative">
        <Reveal className="flex flex-col items-center text-center">
          <h2 id="close-title" className="lp-close-title">
            Put your voice AI on the record.
          </h2>
          <p className="lp-lede mt-7">
            Sign in as a risk officer, ML engineer or auditor. Place a governed call, approve or deny it, then verify the chain it left behind.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link href="/login" className="lp-btn lp-btn-fill lp-btn-cta">
              Sign in <Arrow />
            </Link>
            <a href={GITHUB} className="lp-btn lp-btn-ghost" target="_blank" rel="noreferrer">
              View on GitHub
            </a>
          </div>
        </Reveal>

        <div id="privacy" className="lp-privacy">
          <div>
            <span className="lp-eyebrow">Privacy</span>
            <p className="mt-4 text-[22px] leading-[30px] tracking-[-0.2px] text-[var(--on-ink)]">Plain terms for a demo that handles voice.</p>
          </div>
          <ul>
            <li>
              <b>Fictional data</b>
              Kosha Finance and its customers are a fictional demo tenant. Seeded history is tagged SEED and simulated callers SIM.
            </li>
            <li>
              <b>Processed in India</b>
              Call audio is processed by Gemini on Vertex AI in asia-south1 (Mumbai). Demo state lives in memory and resets with the instance.
            </li>
            <li>
              <b>Never sold</b>
              No data is sold. Audio goes to Gemini only to run the call and to score its risk.
            </li>
          </ul>
        </div>

        <footer className="lp-foot">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <Wordmark tone="light" size={15} />
            <ByKellton height={14} />
            <span style={{ opacity: 0.7 }}>Built with Gemini on Google Cloud · © 2026 Kellton</span>
          </span>
          <nav aria-label="Footer">
            <a href="#governance">Governance</a>
            <a href="#privacy">Privacy</a>
            <a href={GITHUB} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <span>Kosha Finance is a fictional demo tenant</span>
          </nav>
        </footer>
      </div>
    </section>
  );
}
