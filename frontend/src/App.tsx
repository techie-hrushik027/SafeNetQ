import { useEffect, useRef, useState, type MouseEvent } from "react";
import { OperatorView } from "./components/operatotview";
import { TechnicianView } from "./components/TechnicianView";
import { ViewStage, ViewSwitcher, type DashboardMode } from "./components/ViewSwitcher";
import { AuroraField } from "./components/AuroraField";
import { TelemetryIntroSequence, TelemetryTitleReveal } from "./components/TelemetryIntroSequence";
import { useTelemetry } from "./hooks/useTelemetry";
import { ZapOff } from "lucide-react";

function App() {
  const [currentView, setCurrentView] = useState<DashboardMode>("monitor");
  const [hasScrolled, setHasScrolled] = useState(false);
  const [isButtonLoading, setIsButtonLoading] = useState(false);
  const loadingTimer = useRef<number | null>(null);

  useEffect(() => {
    const appTopbar = document.querySelector<HTMLElement>(".app-topbar");
    const updateScrollState = () => {
      setHasScrolled(window.scrollY > 80);
      if (appTopbar) {
        const height = `${appTopbar.offsetHeight}px`;
        if (document.documentElement.style.getPropertyValue("--app-topbar-height") !== height) {
          document.documentElement.style.setProperty("--app-topbar-height", height);
        }
      }
    };
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    const resizeObserver = appTopbar ? new ResizeObserver(updateScrollState) : null;
    if (appTopbar) resizeObserver?.observe(appTopbar);
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
      resizeObserver?.disconnect();
      if (loadingTimer.current !== null) window.clearTimeout(loadingTimer.current);
    };
  }, []);

  const {
    isConnected, mqttConnected, databaseConnected, logsError, logs, deviceMessages, commandResult,
    rmsHistory, pzemData, hifData, detectorData, detectorState, tripReason, relayState, sendCommand
  } = useTelemetry();

  const handleTripRelay = () => sendCommand('trip');
  const handleResetRelay = () => sendCommand('reset');
  const handleButtonClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element) || !event.target.closest('button')) return;
    setIsButtonLoading(true);
    if (loadingTimer.current !== null) window.clearTimeout(loadingTimer.current);
    loadingTimer.current = window.setTimeout(() => setIsButtonLoading(false), 2000);
  };

  return (
    <div className="app-shell min-h-screen text-gray-100 font-sans" onClickCapture={handleButtonClick}>
      <AuroraField />

      {isButtonLoading && (
        <div className="button-loading-overlay" role="status" aria-live="assertive" aria-label="Loading">
          <div className="button-loading-card">
            <div className="button-loading-icon">
              <span className="electric-ring electric-ring--outer" aria-hidden="true" />
              <span className="electric-ring electric-ring--inner" aria-hidden="true" />
              <svg className="lightning-bolt" viewBox="0 0 64 86" aria-hidden="true">
                <defs>
                  <linearGradient id="lightning-gradient" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#fff7ae" />
                    <stop offset="0.45" stopColor="#facc15" />
                    <stop offset="1" stopColor="#f97316" />
                  </linearGradient>
                  <filter id="lightning-glow" x="-80%" y="-80%" width="260%" height="260%">
                    <feGaussianBlur stdDeviation="3" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <path className="lightning-bolt__arc" d="M42 2 10 47h21L18 84l36-51H33Z" />
                <path className="lightning-bolt__core" d="M42 2 10 47h21L18 84l36-51H33Z" />
              </svg>
              <span className="electric-spark electric-spark--one" aria-hidden="true" />
              <span className="electric-spark electric-spark--two" aria-hidden="true" />
              <span className="electric-spark electric-spark--three" aria-hidden="true" />
            </div>
            <div className="button-loading-copy">Loading<span aria-hidden="true">...</span></div>
            <div className="button-loading-progress" aria-hidden="true"><span /></div>
          </div>
        </div>
      )}

      {/* Top Navbar (LogicMonitor Style) */}
      <nav className={`app-topbar bg-[#0b1426] text-white px-6 py-4 flex justify-between items-center shadow-md${hasScrolled ? " is-scrolled" : ""}`}>
        <div className="flex items-center gap-3">
          <ZapOff className={`app-brand-mark text-emerald-400${hasScrolled ? " is-scrolled" : ""}`} size={28} aria-hidden="true" />
          <span className="safenetq-brand text-xl font-bold tracking-wider">SafeNetQ</span>
        </div>

        <div className="app-nav-controls">

          {/* Dynamic Broker Status Badge */}
          <div className="app-nav-statuses">
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${isConnected
              ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20'
              : 'text-red-400 bg-red-400/10 border-red-400/20'
              }`}>
              Bridge: {isConnected ? 'Connected' : 'Disconnected'}
            </div>
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${mqttConnected ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' : 'text-red-400 bg-red-400/10 border-red-400/20'}`}>
              MQTT: {mqttConnected ? 'Connected' : 'Disconnected'}
            </div>
            <div className={`connection-badge text-xs font-medium px-3 py-1 rounded-full border ${databaseConnected ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20' : 'text-amber-300 bg-amber-400/10 border-amber-400/20'}`}>
              MySQL: {databaseConnected ? 'Connected' : 'Unavailable'}
            </div>
          </div>

        </div>
      </nav>

      <TelemetryIntroSequence />
      <TelemetryTitleReveal />

      {/* Main Content Area */}
      <main className="app-main p-8 max-w-7xl mx-auto">
        <div className="view-switcher-dock" id="telemetry-views">
          <ViewSwitcher activeView={currentView} onViewChange={setCurrentView} />
        </div>

        <section className="telemetry-dashboard" id="telemetry-dashboard" aria-label="SafeNetQ dashboard">
          <ViewStage activeView={currentView}>
            <OperatorView pzemData={pzemData} hifData={hifData} detectorData={detectorData} rmsHistory={rmsHistory} detectorState={detectorState} tripReason={tripReason} relayState={relayState} />
            <TechnicianView
              logs={logs}
              deviceMessages={deviceMessages}
              logsError={logsError}
              mqttConnected={mqttConnected}
              databaseConnected={databaseConnected}
              commandResult={commandResult}
              relayState={relayState}
              onTripRelay={handleTripRelay}
              onResetRelay={handleResetRelay}
            />
          </ViewStage>
        </section>
      </main>
    </div>
  );
}

export default App;
