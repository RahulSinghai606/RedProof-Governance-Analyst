"use client";
import { useState } from "react";
import { MIcon } from "@/components/ui/MIcon";
import type { MaterialIconName } from "@/lib/material-icons";
import { Terrain } from "./hairline/react";
import { Reveal } from "./motion";

function Icon({ name, tint, bg }: { name: MaterialIconName; tint: string; bg: string }) {
  return (
    <span className="lp-icon" style={{ background: bg, color: tint }}>
      <MIcon name={name} size={24} />
    </span>
  );
}

const DECISIONS: [string, string, string][] = [
  ["ALLOW", "P-00", "Routine self-service, like reading out an EMI schedule"],
  ["REDACT", "P-07", "PII in a tool's output is masked before it reaches the model"],
  ["STEP-UP", "P-05 · P-06", "A spoken read-back, or an OTP on the registered mobile"],
  ["ESCALATE", "P-04", "A high-risk write or an authority claim waits for a human"],
  ["BLOCK", "P-01 · P-02", "Another person's OTP, or a spoken prompt injection"],
];

export function Governance() {
  const [read, setRead] = useState("risk field · rest");

  return (
    <section id="governance" className="lp-sec" aria-labelledby="gov-title">
      <div className="lp-wrap">
        <div className="lp-head">
          <Reveal>
            <span className="lp-eyebrow">Governance</span>
            <h2 id="gov-title" className="lp-h2">
              The layer a bank&rsquo;s voice agent runs inside.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="lp-lede">
              Six parts, one record. Every action on customer data is controlled before it happens and explainable after, the way the DPDP Act and RBI&rsquo;s FREE-AI framework
              expect.
            </p>
          </Reveal>
        </div>

        <div className="lp-bento">
          {/* hero tile: the decision point */}
          <Reveal className="lp-card lp-tile lp-span-2">
            <Icon name="policy" tint="var(--primary)" bg="var(--primary-container)" />
            <h3>Policy Decision Point</h3>
            <p>Every tool call is checked before it runs. Five outcomes, each with the rule that fired and the reason, written to the ledger.</p>
            <div className="lp-dec-table" role="table" aria-label="Decision outcomes">
              {DECISIONS.map(([d, r, t]) => (
                <div key={d} className="lp-dec-row" role="row">
                  <span role="cell">
                    <span className="lp-dec" data-d={d}>
                      {d}
                    </span>
                  </span>
                  <span className="r" role="cell">
                    {r}
                  </span>
                  <span role="cell">{t}</span>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal className="lp-card lp-tile" delay={0.06}>
            <Icon name="radar" tint="#a23f00" bg="#ffdbca" />
            <h3>Live Guard</h3>
            <p>Gemini reads each caller turn, audio and transcript, for urgency, authority claims, coached speech, noise and PII, and returns a 0–100 risk score.</p>
            <div className="lp-tile-foot">
              <Terrain className="lp-figure" intensity={0.65} theme="light" label="A risk field rising around the pointer" onRead={(t) => setRead(`risk field · ${t}`)} />
              <div className="lp-figure-cap mt-2">{read}</div>
            </div>
          </Reveal>

          <Reveal className="lp-card lp-tile">
            <Icon name="support_agent" tint="var(--success)" bg="var(--success-c)" />
            <h3>Governed voice agent</h3>
            <p>Sahayak runs on Gemini Live native audio, answers in the caller&rsquo;s language and can be interrupted mid-sentence.</p>
            <div className="lp-tile-foot lp-langs">
              <span>Hinglish</span>
              <span>Hindi</span>
              <span>Tamil</span>
              <span>Tanglish</span>
              <span>English</span>
            </div>
          </Reveal>

          <Reveal className="lp-card lp-tile" delay={0.06}>
            <Icon name="how_to_reg" tint="#8c4a00" bg="#ffe2a8" />
            <h3>Human in the loop</h3>
            <p>Risky writes pause. The risk officer approves or denies in the console, and the live call continues with the outcome.</p>
            <div className="lp-tile-foot">
              <div className="lp-approve">
                <div className="t">update_contact · mobile number</div>
                <div className="s">Claimed branch manager · risk 95 · P-04</div>
                <div className="lp-approve-btns" aria-hidden>
                  <span style={{ background: "var(--success-c)", color: "var(--success)" }}>
                    <MIcon name="check" size={16} /> Approve
                  </span>
                  <span style={{ background: "var(--error-c)", color: "var(--error)" }}>
                    <MIcon name="close" size={16} /> Deny
                  </span>
                </div>
              </div>
            </div>
          </Reveal>

          <Reveal className="lp-card lp-tile" delay={0.12}>
            <Icon name="link" tint="var(--tertiary)" bg="var(--tertiary-c)" />
            <h3>Tamper-evident ledger</h3>
            <p>Every turn, verdict, decision and action is appended to a SHA-256 hash chain. Verify chain pinpoints any entry that was changed.</p>
            <div className="lp-tile-foot">
              <div className="lp-ledger" aria-hidden>
                {[
                  ["verdict", "#9f2c"],
                  ["decision", "#41ab"],
                  ["approval", "#c07d"],
                ].map(([n, h], i) => (
                  <div key={n} className="contents">
                    {i > 0 && <span className="lp-ledger-link" />}
                    <div className="lp-ledger-block">
                      <div className="n">{n}</div>
                      <div className="h">{h}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal className="lp-card lp-tile lp-span-3">
            <div className="lp-cmd">
              <div>
                <Icon name="record_voice_over" tint="var(--primary)" bg="var(--primary-container)" />
                <h3>Voice Command Centre</h3>
                <p className="lp-tile-p">
                  The Head of AI Risk runs governance by voice: findings, tickets, the release gate and approvals. Every write gets a spoken read-back first, and only a clear
                  &ldquo;haan&rdquo; or &ldquo;yes&rdquo; goes through.
                </p>
              </div>
              <div className="lp-cmd-convo" aria-label="Example voice command">
                <div className="lp-cmd-line">
                  <span className="w">Officer</span>
                  <span>&ldquo;Release gate FAIL kar do.&rdquo;</span>
                  <span className="lp-tag">HI-EN</span>
                </div>
                <div className="lp-cmd-line">
                  <span className="w">Command Centre</span>
                  <span>Reads the change back and waits for confirmation</span>
                  <span className="lp-dec" data-d="STEP-UP">
                    STEP-UP
                  </span>
                </div>
                <div className="lp-cmd-line">
                  <span className="w">Officer</span>
                  <span>&ldquo;Haan.&rdquo;</span>
                  <span />
                </div>
                <div className="lp-cmd-line">
                  <span className="w">Action</span>
                  <span className="lp-mono text-[13px]">set_release_gate → FAIL</span>
                  <span className="lp-dec" data-d="ALLOW">
                    ALLOW
                  </span>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
