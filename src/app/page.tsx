import Link from "next/link";
import { Wordmark } from "@/components/Brand";
import { Icon } from "@/components/ui";
import { Reveal } from "@/components/Reveal";
import { IsoSite } from "@/components/art/IsoSite";
import { LiveTwinCard } from "@/components/art/LiveTwinCard";
import { IsoPipeline } from "@/components/art/IsoPipeline";
import { LifecycleRing } from "@/components/art/LifecycleRing";
import { SCREENS } from "@/components/art/screens";
import { SignalGraph } from "@/components/art/SignalGraph";
import { EscalationLanes } from "@/components/art/EscalationLanes";
import { GapGauge, RATIO } from "@/components/art/GapGauge";
import w from "./welcome.module.css";

/** The five questions the platform is built to answer, each linked to where it is answered. */
const QUESTIONS = [
  {
    q: "What is happening to my equipment right now?",
    a: "Live readings from every device, health by site on a 3D map, and the alerts that need a person.",
    href: "/dashboard",
    go: "Fleet dashboard",
  },
  {
    q: "Which assets require investigation first?",
    a: "A ranked queue: safety first, then the money at stake, then how sure the evidence is.",
    href: "/assets",
    go: "Investigation queue",
  },
  {
    q: "How much money am I losing?",
    a: "Each finding is priced from its own intervals and tariff, with exclusions shown, not a guess.",
    href: "/investigations/INV-2007",
    go: "Priced case",
  },
  {
    q: "Which assets run inefficiently despite appearing healthy?",
    a: "Efficiency against each asset's own reference finds the losses that never trip an alarm.",
    href: "/ai?q=Which%20assets%20look%20healthy%20but%20run%20inefficiently%3F",
    go: "Quiet losses",
  },
  {
    q: "Can we combine millions of readings from different systems in real time?",
    a: "Every reading is validated, counted and stored; the stress test measures throughput in real time.",
    href: "/processing",
    go: "Processing",
  },
];

const STEPS = [
  { n: "01", title: "Devices report", body: "Motors, pumps, gearboxes, generator sets and meters send readings every 1 to 5 seconds, configurable per device type." },
  { n: "02", title: "Ingest checks every record", body: "Missing, malformed and implausible values are rejected and counted, not silently stored." },
  { n: "03", title: "History is kept", body: "Live readings join stored history, so a chart shows the last minute and the last week on one axis." },
  { n: "04", title: "Rules evaluate", body: "Thresholds, ranges, sudden changes and sustained conditions run on every reading, scoped by type or device." },
  { n: "05", title: "Alerts are raised once", body: "A repeating condition updates one alert instead of flooding the inbox; acknowledge and resolve with a note." },
  { n: "06", title: "Someone decides", body: "Open the asset as an investigation with evidence, an owner and the money at stake, then tune the rule." },
];

export default function Welcome() {
  return (
    <div className={w.page}>
      <header className={w.bar}>
        <Wordmark compact />
        <div className={w.barRight}>
          <Link href="/dashboard" className="btn btn-primary">
            Open the platform <Icon name="chevron" />
          </Link>
        </div>
      </header>

      <main className={w.wrap}>
        {/* ---------------- hero ---------------- */}
        <section className={w.hero}>
          <div className="reveal">
            <span className="kicker">Industrial IoT · Asset intelligence</span>
            <h1 className={w.h1}>
              Sensor data, turned into <em className="serif-accent">commercial intelligence.</em>
            </h1>
            <p className={w.lede}>
              Monitor motors, pumps, gearboxes, generator sets and energy meters across India, Malaysia and the Netherlands,
              with live readings, rules and alerts in one place and the money at stake beside every finding.
            </p>
            <div className={w.cta}>
              <Link href="/dashboard" className="btn btn-lg btn-primary">
                Open the platform <Icon name="chevron" />
              </Link>
              <a href="#questions" className="btn btn-lg">
                What it answers
              </a>
            </div>
            <ul className={w.heroProof}>
              <li>
                <span className={w.proofIco}>
                  <Icon name="pulse" size={15} />
                </span>
                <span>
                  <strong>Live readings every 1 to 5 seconds</strong>
                  Every record validated and counted on ingest, never silently stored.
                </span>
              </li>
              <li>
                <span className={w.proofIco}>
                  <Icon name="rules" size={15} />
                </span>
                <span>
                  <strong>Rules, alerts and priced cases in one place</strong>
                  A condition fires once, becomes an alert, and opens a case with the money at stake.
                </span>
              </li>
              <li>
                <span className={w.proofIco}>
                  <Icon name="globe" size={15} />
                </span>
                <span>
                  <strong>India, Malaysia and the Netherlands, one fleet</strong>
                  Twenty-five devices across seven sites on a single operating picture.
                </span>
              </li>
            </ul>
          </div>
          <div className={`${w.heroArt} reveal`} data-d="1">
            <div className={w.heroStage}>
              <div className={w.heroStageHead}>
                <span className={w.heroStageDot} aria-hidden />
                Live fleet · Shah Alam, Malaysia
              </div>
              <div className={w.heroScene}>
                <IsoSite />
              </div>
              <LiveTwinCard className={w.heroTwin} />
            </div>
          </div>
        </section>

        <Reveal delay={2}>
          <div className={w.metrics}>
            <div className={w.metric}>
              <b>3</b>
              <span>Countries · India, Malaysia, Netherlands</span>
            </div>
            <div className={w.metric}>
              <b>25</b>
              <span>Devices across seven sites</span>
            </div>
            <div className={w.metric}>
              <b>5</b>
              <span>Configurable device types</span>
            </div>
            <div className={w.metric}>
              <b>7</b>
              <span>Screens, end to end</span>
            </div>
            <div className={w.metricNote}>Live fleet</div>
          </div>
        </Reveal>

        {/* ---------------- five questions ---------------- */}
        <section className={w.section} aria-labelledby="questions-title" id="questions">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">What it answers</span>
                <h2 id="questions-title" className={w.h2}>
                  Five questions, each <em className="serif-accent">one click</em> away.
                </h2>
              </div>
              <p className={w.sectionLede}>
                Operations teams ask the same five things every morning. Each one below opens the screen that answers it,
                across the live fleet.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <ol className={w.questions}>
              {QUESTIONS.map((x, i) => (
                <li key={x.q}>
                  <Link href={x.href} className={w.question}>
                    <span className={w.qN}>{String(i + 1).padStart(2, "0")}</span>
                    <span className={w.qText}>{x.q}</span>
                    <span className={w.qAnswer}>{x.a}</span>
                    <span className={w.qGo}>
                      {x.go} <Icon name="chevron" size={13} />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </Reveal>
        </section>

        {/* ---------------- how it works ---------------- */}
        <section className={w.section} aria-labelledby="how">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">How it works</span>
                <h2 id="how" className={w.h2}>
                  From a reading to a <em className="serif-accent">decision</em>, in six steps.
                </h2>
              </div>
              <p className={w.sectionLede}>
                The same path runs for a pump in Pasir Gudang and a generator set in Amsterdam. What you see on the dashboard is
                the output of this pipeline; nothing is hand-placed.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <div className={w.how}>
              <div className={`${w.card} ${w.cardPad}`}>
                <IsoPipeline />
              </div>
              <ol className={w.steps}>
                {STEPS.map((s) => (
                  <li key={s.n}>
                    <span className={w.stepN}>{s.n}</span>
                    <div>
                      <strong>{s.title}</strong>
                      <p>{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </Reveal>
        </section>

        {/* ---------------- seven screens ---------------- */}
        <section className={w.section} aria-labelledby="screens">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">The platform</span>
                <h2 id="screens" className={w.h2}>
                  Seven screens, one <em className="serif-accent">lifecycle.</em>
                </h2>
              </div>
              <p className={w.sectionLede}>
                Monitor, configure, analyse, then back to monitoring with better rules. Open any screen to go straight to it.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <div className={w.screens}>
              <LifecycleRing />
              <div className={w.screenGrid}>
                {SCREENS.map((sc) => (
                  <Link key={sc.n} href={sc.href} className={w.screenCard}>
                    <span className={w.screenN}>{sc.n}</span>
                    <span>
                      <strong>{sc.title}</strong>
                      <p>{sc.desc}</p>
                    </span>
                    <Icon name="chevron" size={14} />
                  </Link>
                ))}
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------------- signal to decision ---------------- */}
        <section className={w.section} aria-labelledby="signal">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">From signal to decision</span>
                <h2 id="signal" className={w.h2}>
                  Context arrives <em className="serif-accent">with</em> the alert.
                </h2>
              </div>
              <p className={w.sectionLede}>
                An alert names the device, where it sits, the rule that fired and the reading that tripped it. Severity decides how
                loudly it reaches you.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <div className={w.signal}>
              <div className={`${w.card} ${w.cardPad}`}>
                <p className={w.cardTitle}>One reading, traced</p>
                <p className={w.cardSub}>Motor 113 at Shah Alam · live sequence</p>
                <SignalGraph />
              </div>
              <div className={`${w.card} ${w.cardPad} ${w.lanes}`}>
                <div>
                  <p className={w.cardTitle}>Three levels of severity</p>
                  <p className={w.cardSub}>Every rule carries one; the inbox sorts by it.</p>
                  <ul className={w.laneNotes}>
                    <li>
                      <b>Info</b>: kept in history for trend and audit.
                    </li>
                    <li>
                      <b>Warning</b>: an alert to acknowledge; repeats update the same alert.
                    </li>
                    <li>
                      <b>Critical</b>: a live notification, top of the inbox, and a case to open.
                    </li>
                  </ul>
                </div>
                <EscalationLanes />
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------------- what it's worth ---------------- */}
        <section className={w.section} aria-labelledby="worth">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">What it&rsquo;s worth</span>
                <h2 id="worth" className={w.h2}>
                  The quiet losses are the <em className="serif-accent">expensive</em> ones.
                </h2>
              </div>
              <p className={w.sectionLede}>
                A generator set that delivers less than the load asks for raises no fault. The platform finds the gap, removes
                what is not equipment loss, and puts a number on the rest.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <div className={`${w.card} ${w.worth}`}>
              <div className={w.worthStory}>
                <span className="kicker">Case · INV-2007</span>
                <h3 className="t-panel" style={{ marginTop: 8 }}>
                  Genset 07, Eemshaven Energy Centre
                </h3>
                <p className="t-body muted" style={{ marginTop: 8, maxWidth: "52ch" }}>
                  Running, no active alarm, and delivering {RATIO} % of expected power on the eligible intervals. One interval was
                  held back by a grid export limit and one is missing; both are excluded, not counted as loss. A mapped
                  borescope inspection sits alongside as context for the reviewer.
                </p>
                <div className={w.worthFigures}>
                  <div className={w.fig}>
                    <b>0.4 MWh</b>
                    <span>Eligible generation gap</span>
                  </div>
                  <div className={w.fig}>
                    <b>€30</b>
                    <span>At €75/MWh</span>
                  </div>
                  <div className={w.fig}>
                    <b>6 of 8</b>
                    <span>Intervals eligible</span>
                  </div>
                </div>
                <div className="row wrap" style={{ gap: 10 }}>
                  <Link href="/investigations/INV-2007" className="btn btn-primary">
                    Open the GEN-07 case <Icon name="chevron" />
                  </Link>
                  <Link href="/concept/integration" className="btn">
                    Integration concept
                  </Link>
                </div>
                <p className="t-meta" style={{ marginTop: 14 }}>
                  Change the tariff to €100/MWh inside the case and the exposure becomes €40; the 0.4 MWh does not move.
                </p>
              </div>
              <div className={w.worthArt}>
                <GapGauge />
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------------- capabilities / roadmap ---------------- */}
        <section className={w.section} aria-labelledby="scope">
          <Reveal>
            <div className={w.sectionHead}>
              <div>
                <span className="kicker">Capabilities</span>
                <h2 id="scope" className={w.h2}>
                  What runs today, and what <em className="serif-accent">comes next.</em>
                </h2>
              </div>
              <p className={w.sectionLede}>
                The platform covers the full loop from ingestion to a priced decision. Performance is tracked continuously, and
                the roadmap extends it to your own systems, scale and teams.
              </p>
            </div>
          </Reveal>
          <Reveal>
            <div className={w.scope}>
              <div className={`${w.card} ${w.cardPad}`}>
                <p className={w.cardTitle}>On the platform today</p>
                <ul className={w.scopeList}>
                  {[
                    "Configurable hierarchy, device types, attributes and devices",
                    "Live simulation at 1, 3 or 5 s with seven scenarios, up to 30 minutes",
                    "Rule engine: >, <, =, range, sudden change, sustained, with execution history",
                    "Alert workflow: acknowledge, resolve with a note, filter, audit",
                    "Ingestion rate, latency and failed records, tracked continuously",
                    "Deterministic analytics that show the rows they used, plus CSV exports",
                    "3D fleet map and a priced investigation with € impact",
                  ].map((t) => (
                    <li key={t}>
                      <span className={w.tick}>
                        <Icon name="check" size={12} />
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className={`${w.card} ${w.cardPad} ${w.scopeNext}`}>
                <p className={w.cardTitle}>On the roadmap</p>
                <ul className={w.scopeList}>
                  {[
                    "Server ingestion tier, benchmarked against the target device and reading rates",
                    "Connectors for your SCADA, historian and inspection sources",
                    "Your asset classes and baselines, configured as device types",
                    "Sign-in, roles and per-site access control",
                    "Notifications by email or messaging, once destinations are agreed",
                  ].map((t) => (
                    <li key={t}>
                      <span className={w.next}>
                        <Icon name="chevron" size={12} />
                      </span>
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------------- closing band ---------------- */}
        <Reveal>
          <div className={w.band}>
            <div>
              <h2>
                See your own fleet in it <em className="serif-accent">next.</em>
              </h2>
              <p>
                Start on the dashboard, run a simulation on a device, and watch the rule engine, alerts and analytics react.
              </p>
            </div>
            <div className={w.bandCta}>
              <Link href="/dashboard" className={`btn btn-lg ${w.white}`}>
                Open the platform <Icon name="chevron" />
              </Link>
            </div>
          </div>
        </Reveal>

        <footer className={w.footer}>
          <span>Asset Performance</span>
          <span>© 2026 Asset Performance. All rights reserved.</span>
        </footer>
      </main>
    </div>
  );
}
